import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import { createLocalServer } from '../server/local.js';

const sample = {
  name: 'Synthetic Tester',
  email: 'tester@example.invalid',
  company: 'Synthetic Company',
  message: 'Synthetic inquiry used to verify committed persistence.',
  website: '',
};
const temp = mkdtempSync(join(tmpdir(), 'rr-intake-'));
const cluster = join(temp, 'database');
const password = randomBytes(27).toString('hex');
const hashKey = randomBytes(32).toString('hex');
const publicRoot = join(temp, 'public');
let pgPort;
let started = false;
let dsn;

function run(program, args) {
  return execFileSync(program, args, {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, PGPASSWORD: password, LC_ALL: 'C' },
  });
}

function psql(...args) {
  return run('psql', ['-X', '-v', 'ON_ERROR_STOP=1', '-p', String(pgPort), '-h', '127.0.0.1',
    '-U', 'rr_test', '-d', 'postgres', ...args]).trim();
}

function query(sql) {
  return psql('-At', '-c', sql);
}

async function freePort() {
  const listener = createServer();
  await new Promise((resolve, reject) => {
    listener.once('error', reject).listen(0, '127.0.0.1', resolve);
  });
  const { port } = listener.address();
  await new Promise((resolve) => listener.close(resolve));
  return port;
}

before(async () => {
  pgPort = await freePort();
  writeFileSync(join(temp, 'password'), password + '\n', { mode: 0o600 });
  mkdirSync(join(publicRoot, 'privacy'), { recursive: true });
  writeFileSync(join(publicRoot, 'index.html'), '<title>Fixture landing</title>');
  writeFileSync(join(publicRoot, '404.html'), '<title>Fixture 404</title>');
  writeFileSync(join(publicRoot, 'fixture.ttf'), 'Test payload used for static MIME verification');
  writeFileSync(join(publicRoot, 'privacy', 'index.html'), '<title>Fixture privacy</title>');
  run('initdb', ['-D', cluster, '-U', 'rr_test', '--auth=scram-sha-256',
    '--pwfile=' + join(temp, 'password'), '--no-locale', '--encoding=UTF8']);
  run('pg_ctl', ['-D', cluster, '-w', '-l', join(temp, 'postgres.log'),
    '-o', `-p ${pgPort} -h 127.0.0.1 -k ${temp} -c log_statement=none -c log_parameter_max_length_on_error=0`, 'start']);
  started = true;
  dsn = `postgresql://rr_test:${password}@127.0.0.1:${pgPort}/postgres`;
  psql('-q', '-f', fileURLToPath(new URL('../db/intake.sql', import.meta.url)));
});

after(() => {
  if (started) run('pg_ctl', ['-D', cluster, '-w', '-m', 'fast', 'stop']);
  rmSync(temp, { recursive: true, force: true });
});

async function withServer(action, env = {}, dbName = 'postgres') {
  const server = createLocalServer({ publicRoot, env: {
    REDROCK_INTAKE_MODE: 'test',
    REDROCK_INTAKE_DATABASE_URL: dsn.replace(/\/postgres$/, '/' + dbName),
    REDROCK_INTAKE_HASH_KEY: hashKey,
    ...env,
  } });
  await new Promise((resolve, reject) => {
    server.once('error', reject).listen(0, '127.0.0.1', resolve);
  });
  try {
    return await action('http://127.0.0.1:' + server.address().port);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

function post(origin, fields = {}, options = {}) {
  const { headers, body, ...rest } = options;
  return fetch(origin + '/api/inquiries', {
    method: 'POST',
    body: body ?? JSON.stringify({ ...sample, requestId: randomUUID(), ...fields }),
    headers: { 'Content-Type': 'application/json', Origin: origin, ...headers },
    ...rest,
  });
}

async function expectResponse(response, status, body) {
  assert.equal(response.status, status);
  assert.match(response.headers.get('cache-control'), /no-store/);
  assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
  if (body) assert.deepEqual(await response.json(), body);
}

test('accepts only after a synthetic inquiry is committed and visible on a new connection', async () => {
  await withServer(async (origin) => {
    const id = randomUUID();
    const response = await post(origin, { requestId: id });
    await expectResponse(response, 201);
    const receipt = await response.json();
    assert.equal(receipt.status, 'accepted');
    assert.match(receipt.reference, /^RR-[A-F0-9]{24}$/);
    const row = query(`SELECT reference, name, email, company, message FROM redrock_inquiries.inquiry WHERE request_id = '${id}'`);
    assert.equal(row, [receipt.reference, sample.name, sample.email, sample.company, sample.message].join('|'));
    assert.deepEqual(Object.keys(receipt).sort(), ['reference', 'status']);
    await expectResponse(await fetch(origin + '/api/inquiries'), 200, { enabled: true, mode: 'test' });
  });
});

test('accepts valid maximum-length text even when JSON escapes every character', async () => {
  await withServer(async (origin) => {
    const id = randomUUID();
    const body = JSON.stringify({
      ...sample,
      name: '研'.repeat(120),
      company: '研'.repeat(160),
      message: '研'.repeat(2400),
      requestId: id,
    }).replaceAll('研', '\\u7814');
    assert.ok(Buffer.byteLength(body) > 16000);
    await expectResponse(await post(origin, {}, { body }), 201);
    assert.equal(query(`SELECT char_length(message) FROM redrock_inquiries.inquiry WHERE request_id = '${id}'`), '2400');
  });
});

test('does not issue a receipt if the configured loopback database is unavailable', async () => {
  await withServer(async (origin) => {
    const response = await post(origin);
    await expectResponse(response, 503, { error: 'unavailable' });
  }, {}, 'intentionally_missing_database');
});

test('keeps intake off by default', async () => {
  await withServer(async (origin) => {
    await expectResponse(await fetch(origin + '/api/inquiries'), 200, { enabled: false, mode: 'off' });
    await expectResponse(await post(origin), 503, { error: 'unavailable' });
  }, { REDROCK_INTAKE_MODE: '' });
});

test('permits live capability only under production approval and does not permit Vercel test mode', async () => {
  const shared = {
    VERCEL: '1',
    VERCEL_ENV: 'production',
    VERCEL_TARGET_ENV: 'production',
    REDROCK_INTAKE_MODE: 'live',
    REDROCK_INTAKE_APPROVED: 'yes',
    REDROCK_INTAKE_ORIGIN: 'https://example.invalid',
    REDROCK_INTAKE_DATABASE_URL: 'postgresql://synthetic:synthetic@database.example.invalid/inquiries?sslmode=verify-full',
    REDROCK_INTAKE_HASH_KEY: hashKey,
  };
  const cases = [
    { VERCEL_ENV: 'preview', VERCEL_TARGET_ENV: 'preview' },
    { REDROCK_INTAKE_MODE: 'test', REDROCK_INTAKE_DATABASE_URL: dsn },
    { REDROCK_INTAKE_APPROVED: '' },
    { REDROCK_INTAKE_DATABASE_URL: 'postgresql://synthetic:synthetic@database.example.invalid/inquiries' },
    { VERCEL_TARGET_ENV: 'separate-review' },
    { VERCEL: '' },
    {},
  ];
  for (const [index, overrides] of cases.entries()) {
    const saved = new Map();
    for (const [key, value] of Object.entries({ ...shared, ...overrides })) {
      saved.set(key, process.env[key]);
      process.env[key] = value;
    }
    try {
      const { default: handler } = await import('../api/inquiries.js?scenario=' + index);
      const result = await handler.fetch(new Request('https://example.invalid/api/inquiries'));
      const enabled = index === cases.length - 1;
      await expectResponse(result, 200, { enabled, mode: enabled ? 'live' : 'off' });
      const differentSite = await handler.fetch(new Request('https://preview.example.invalid/api/inquiries'));
      await expectResponse(differentSite, 200, { enabled: false, mode: 'off' });
    } finally {
      for (const [key, value] of saved) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }
});

test('local runner rejects non-loopback databases and live mode', async () => {
  for (const env of [
    { REDROCK_INTAKE_DATABASE_URL: 'postgresql://no-network.example.invalid/synthetic' },
    { REDROCK_INTAKE_MODE: 'live', REDROCK_INTAKE_APPROVED: 'yes', REDROCK_INTAKE_ORIGIN: 'https://example.invalid' },
  ]) {
    await withServer(async (origin) => {
      await expectResponse(await fetch(origin + '/api/inquiries'), 200, { enabled: false, mode: 'off' });
      await expectResponse(await post(origin), 503, { error: 'unavailable' });
    }, env);
  }
});

test('rejects cross-origin, malformed and oversized submissions without writing rows', async () => {
  const before = Number(query('SELECT count(*) FROM redrock_inquiries.inquiry'));
  await withServer(async (origin) => {
    for (const options of [
      { headers: { Origin: 'https://example.invalid' } },
      { headers: { Origin: 'null' } },
      { headers: { 'Sec-Fetch-Site': 'cross-site' } },
      { headers: { 'Content-Type': 'text/plain' } },
      { headers: { 'Content-Encoding': 'gzip' } },
      { body: '{' },
      { body: '[]' },
      { body: ' '.repeat(18500) + '{}' },
    ]) {
      await expectResponse(await post(origin, {}, options), 400, { error: 'invalid_request' });
    }
    const stream = new ReadableStream({
      start(controller) {
        const blank = new TextEncoder().encode(' '.repeat(7000));
        controller.enqueue(blank);
        controller.enqueue(blank);
        controller.enqueue(blank);
        controller.close();
      },
    });
    await expectResponse(await post(origin, {}, { body: stream, duplex: 'half' }), 400, { error: 'invalid_request' });
    await expectResponse(await post(origin, { requestId: 'not-a-uuid' }), 400, { error: 'invalid_request' });
    await expectResponse(await post(origin, { additional: 1 }), 400, { error: 'invalid_request' });
  });
  assert.equal(Number(query('SELECT count(*) FROM redrock_inquiries.inquiry')), before);
});

test('returns field errors without PII and rejects submitted honeypot content', async () => {
  const before = Number(query('SELECT count(*) FROM redrock_inquiries.inquiry'));
  await withServer(async (origin) => {
    const invalid = await post(origin, { name: '', company: '', email: 'INVALID_PRIVATE_DETAIL', message: '' });
    await expectResponse(invalid, 422);
    const text = await invalid.text();
    assert.doesNotMatch(text, /INVALID_PRIVATE_DETAIL/);
    const body = JSON.parse(text);
    assert.equal(body.error, 'validation');
    assert.deepEqual(Object.keys(body.fields).sort(), ['company', 'email', 'message', 'name']);
    await expectResponse(await post(origin, { website: 'https://example.invalid' }), 400, { error: 'invalid_request' });
    await expectResponse(await post(origin, { message: 'This includes a nul \u0000 byte.' }), 422);
  });
  assert.equal(Number(query('SELECT count(*) FROM redrock_inquiries.inquiry')), before);
});

test('concurrent identical retries share one receipt and a changed payload conflicts', async () => {
  await withServer(async (origin) => {
    const id = randomUUID();
    const responses = await Promise.all(Array.from({ length: 4 }, () => post(origin, { requestId: id })));
    const receipts = [];
    for (const response of responses) {
      await expectResponse(response, 201);
      receipts.push(await response.json());
    }
    assert.equal(new Set(receipts.map((receipt) => receipt.reference)).size, 1);
    assert.equal(query(`SELECT count(*) FROM redrock_inquiries.inquiry WHERE request_id = '${id}'`), '1');
    await expectResponse(await post(origin, { requestId: id, message: 'A genuinely different synthetic message.' }),
      409, { error: 'conflict' });
  });
});

test('enforces a durable per-address limit across concurrent requests and ignores spoofed local headers', async () => {
  query('DELETE FROM redrock_inquiries.rate_window');
  await withServer(async (origin) => {
    const results = await Promise.all(Array.from({ length: 9 }, async (_, index) => {
      const response = await post(origin, { email: `synthetic${index}@example.invalid` }, {
        headers: { 'X-Vercel-Forwarded-For': `192.0.2.${index + 10}` },
      });
      if (response.status === 429) {
        const delay = Number(response.headers.get('retry-after'));
        assert.ok(delay >= 1 && delay <= 900);
        assert.deepEqual(await response.json(), { error: 'rate_limited' });
      }
      return response.status;
    }));
    assert.equal(results.filter((status) => status === 201).length, 6);
    assert.equal(results.filter((status) => status === 429).length, 3);
  });
  assert.equal(query("SELECT max(attempts) FROM redrock_inquiries.rate_window WHERE scope = 'ip'"), '6');
  assert.equal(query("SELECT count(*) FROM redrock_inquiries.rate_window WHERE subject ~ '^[a-f0-9]{64}$'"), '7');
  await withServer(async (origin) => {
    await expectResponse(await post(origin, { email: 'later@example.invalid' }), 429, { error: 'rate_limited' });
  });
});

test('limits repeat submissions to the same mailbox and prunes expired abuse records', async () => {
  query('DELETE FROM redrock_inquiries.rate_window');
  query("INSERT INTO redrock_inquiries.rate_window VALUES ('ip', repeat('0', 64), now() - interval '1 hour', 6)");
  await withServer(async (origin) => {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expectResponse(await post(origin, { email: 'shared@example.invalid' }), 201);
    }
    await expectResponse(await post(origin, { email: 'SHARED@example.invalid' }), 429, { error: 'rate_limited' });
    await expectResponse(await post(origin, { email: 'other@example.invalid' }), 201);
  });
  assert.equal(query("SELECT max(attempts) FROM redrock_inquiries.rate_window WHERE scope = 'ip'"), '5');
  assert.equal(query("SELECT count(*) FROM redrock_inquiries.rate_window WHERE expires_at < now()"), '0');
});

test('serves only public files, gives legal pages a 200 and unknown paths a true 404', async () => {
  await withServer(async (origin) => {
    const home = await fetch(origin + '/');
    assert.equal(home.status, 200);
    assert.match(home.headers.get('x-robots-tag'), /noindex/);
    assert.match(await home.text(), /Fixture landing/);
    const font = await fetch(origin + '/fixture.ttf');
    assert.equal(font.headers.get('content-type'), 'font/ttf');
    const privacy = await fetch(origin + '/privacy/');
    assert.equal(privacy.status, 200);
    assert.match(await privacy.text(), /Fixture privacy/);
    for (const path of ['/missing', '/%2e%2e%2fpackage.json', '/package.json', '/db/intake.sql']) {
      const missing = await fetch(origin + path);
      assert.equal(missing.status, 404);
      assert.match(await missing.text(), /Fixture 404/);
    }
  });
});
