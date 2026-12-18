import { issue, validProof } from './captcha.js';
import { createHmac } from 'node:crypto';
import { isIP } from 'node:net';
import { createStore } from './store.js';

// All field lengths fit even when JSON encodes each code unit as a six-byte escape.
const MAX_BODY = 18 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[A-Z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[A-Z0-9](?:[A-Z0-9-]{0,61}[A-Z0-9])?\.)+[A-Z](?:[A-Z0-9-]{0,61}[A-Z0-9])?$/i;
const ALLOWED_KEYS = new Set(['name', 'email', 'company', 'message', 'website', 'requestId']);
const UNSAFE_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\ud800-\udfff]/u;
const NO_LINE_BREAKS = /[\t\r\n\u2028\u2029]/u;

function json(status, body, headers) {
  return Response.json(body, {
    status,
    headers: {
      'Cache-Control': 'no-store, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'X-Robots-Tag': 'noindex, nofollow',
      ...headers,
    },
  });
}

function storageConfig(env, mode) {
  try {
    const url = new URL(env.REDROCK_INTAKE_DATABASE_URL);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname ||
        !url.username || !url.pathname.slice(1) || url.hash) return null;
    const nodePort = url.port === '' ? 5432 : Number(url.port);
    if (nodePort < 1 || nodePort > 65535) return null;

    const loopback = url.hostname === '127.0.0.1';
    if (mode === 'test' && (!loopback || url.search)) return null;
    if (mode === 'live' && (loopback || !url.password || url.search !== '?sslmode=verify-full')) return null;

    const database = decodeURIComponent(url.pathname.slice(1));
    const user = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);
    if ([database, user, password].some((value) => /[\u0000\r\n]/.test(value))) return null;
    return {
      host: url.hostname,
      port: nodePort,
      database,
      user,
      password,
      ssl: mode === 'live' ? { rejectUnauthorized: true } : false,
    };
  } catch {
    return null;
  }
}

function httpsOrigin(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === value ? url.origin : null;
  } catch {
    return null;
  }
}

function getConfig(env, runtime) {
  // The public demo uses a production alias, but must never open a database.
  if (env.REDROCK_PUBLIC_DEMO === 'yes') {
    if (runtime !== 'vercel' || env.VERCEL_ENV !== 'production' ||
        !(env.REDROCK_PREVIEW_KEY?.length >= 32)) return null;
    return {mode:'preview', origin:'https://redrock-nocturne.vercel.app'};
  }
  if (env.REDROCK_PREVIEW_KEY?.length >= 32) {
    if (runtime === 'loopback' && !env.VERCEL) return {mode:'preview'};
    if (runtime === 'vercel' && env.VERCEL_ENV === 'preview' && env.VERCEL_URL) {
      return {mode:'preview', origin:httpsOrigin('https://' + env.VERCEL_URL)};
    }
  }
  if (Buffer.byteLength(env.REDROCK_INTAKE_HASH_KEY ?? '') < 32) return null;

  if (runtime === 'loopback' && env.REDROCK_INTAKE_MODE === 'test' && env.VERCEL !== '1') {
    const storage = storageConfig(env, 'test');
    if (storage) return { mode: 'test', storage };
  }

  if (runtime === 'vercel' && env.VERCEL === '1' && env.VERCEL_ENV === 'production' &&
      (!env.VERCEL_TARGET_ENV || env.VERCEL_TARGET_ENV === 'production') &&
      env.REDROCK_INTAKE_MODE === 'live' && env.REDROCK_INTAKE_APPROVED === 'yes') {
    const origin = httpsOrigin(env.REDROCK_INTAKE_ORIGIN);
    const storage = storageConfig(env, 'live');
    if (origin && storage) return { mode: 'live', origin, storage };
  }
  return null;
}

async function readJson(request) {
  const mediaType = request.headers.get('content-type') ?? '';
  const encoding = request.headers.get('content-encoding');
  const declaredLength = request.headers.get('content-length');
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:"utf-8"|utf-8))?$/i.test(mediaType) ||
      (encoding && encoding.toLowerCase() !== 'identity') ||
      (declaredLength !== null && (!/^[1-9]\d{0,4}$/.test(declaredLength) || Number(declaredLength) > MAX_BODY)) ||
      (declaredLength !== null && request.headers.has('transfer-encoding')) ||
      !request.body) throw new Error('Invalid request framing');

  const reader = request.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0;
  let value = '';
  try {
    for (;;) {
      const { done, value: chunk } = await reader.read();
      if (done) break;
      bytes += chunk.byteLength;
      if (bytes > MAX_BODY) throw new Error('Request exceeds size limit');
      value += decoder.decode(chunk, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  if (declaredLength !== null && bytes !== Number(declaredLength)) throw new Error('Invalid content length');
  return JSON.parse(value + decoder.decode());
}

function normalizeText(value, min, max, multiline = false) {
  if (typeof value !== 'string' || UNSAFE_CHARACTERS.test(value) ||
      (!multiline && NO_LINE_BREAKS.test(value))) return null;
  const normalized = value.trim().normalize('NFC').replaceAll('\r\n', '\n');
  if (normalized.length < min || normalized.length > max) return null;
  return normalized;
}

function validatedInquiry(body) {
  if (!body || Object.getPrototypeOf(body) !== Object.prototype ||
      Object.keys(body).some((key) => !ALLOWED_KEYS.has(key)) ||
      body.website !== '' || typeof body.requestId !== 'string' || !UUID.test(body.requestId)) return null;

  const name = normalizeText(body.name, 2, 120);
  const company = normalizeText(body.company, 2, 160);
  const email = normalizeText(body.email, 3, 254);
  const message = normalizeText(body.message, 12, 2400, true);
  const fields = {};
  if (!name) fields.name = 'Enter a name between 2 and 120 characters.';
  if (!company) fields.company = 'Enter a company name between 2 and 160 characters.';
  if (!email || !EMAIL.test(email) || email.indexOf('@') > 64) fields.email = 'Enter a valid work email address.';
  if (!message) fields.message = 'Describe your inquiry in 12 to 2,400 characters.';
  return { fields, inquiry: { name, company, email, message, requestId: body.requestId.toLowerCase() } };
}

function privateKey(key, scope, value) {
  return createHmac('sha256', key).update(scope).update('\0').update(value).digest('hex');
}

export function createIntakeHandler(runtime, env) {
  const config = getConfig(env, runtime);
  const store = config?.storage ? createStore(config.storage) : null;
  const secretKey = config?.mode === 'preview' ? env.REDROCK_PREVIEW_KEY : env.REDROCK_INTAKE_HASH_KEY;

  return {
    async fetch(request, local) {
      const url = new URL(request.url);
      const origin = local?.origin ?? config?.origin;
      const mode = origin && url.origin === origin ? config?.mode ?? 'off' : 'off';

      if (url.search) return json(400, { error: 'invalid_request' });
      const challengeId = request.headers.get('x-redrock-challenge');
      if (request.method === 'GET' && challengeId && ['live','preview'].includes(mode)) {
        if (!UUID.test(challengeId)) return json(400, {error:'invalid_request'});
        return json(200, await issue(secretKey, challengeId));
      }
      if (request.method === 'GET') return json(200, { enabled: mode !== 'off', mode });
      if (request.method !== 'POST') {
        return json(405, { error: 'invalid_request' }, { Allow: 'GET, POST' });
      }
      if (mode === 'off') return json(503, { error: 'unavailable' });

      const fetchSite = request.headers.get('sec-fetch-site');
      const ip = runtime === 'loopback' ? local?.ip : request.headers.get('x-vercel-forwarded-for');
      if (request.headers.get('origin') !== origin || (fetchSite && fetchSite !== 'same-origin') || !isIP(ip ?? '')) {
        return json(400, { error: 'invalid_request' });
      }

      let parsed;
      try {
        const body = await readJson(request);
        if (mode === 'live' || mode === 'preview') {
          if (typeof body?.requestId !== 'string' || !UUID.test(body.requestId) ||
              !await validProof(body.proof, secretKey, body.requestId)) {
            return json(403, {error:'verification_failed'});
          }
          if (mode === 'preview') return json(200, {status:'verified'});
          delete body.proof;
        }
        parsed = validatedInquiry(body);
      } catch {
        return json(400, { error: 'invalid_request' });
      }
      if (!parsed) return json(400, { error: 'invalid_request' });
      const { fields, inquiry } = parsed;
      if (Object.keys(fields).length) return json(422, { error: 'validation', fields });

      try {
        const result = await store.accept(inquiry, privateKey(secretKey, 'ip', ip),
          privateKey(secretKey, 'email', inquiry.email.toLowerCase()));
        if (result.conflict) return json(409, { error: 'conflict' });
        if (result.retryAfter) {
          return json(429, { error: 'rate_limited' }, { 'Retry-After': String(result.retryAfter) });
        }
        return json(201, { status: 'accepted', reference: result.reference });
      } catch {
        return json(503, { error: 'unavailable' });
      }
    },
    close() {
      return store?.close();
    },
  };
}
