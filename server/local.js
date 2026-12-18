import { readFile, realpath, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, isAbsolute, relative, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import config from '../vercel.json' with { type: 'json' };
import { createIntakeHandler } from './intake.js';

const LOOPBACK = '127.0.0.1';
const PUBLIC_DIRECTORY = fileURLToPath(new URL('../public/', import.meta.url));
const SITE_HEADERS = Object.fromEntries(config.headers[0].headers.map(({ key, value }) => [key.toLowerCase(), value]));
const TYPES = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.ico': 'image/x-icon',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ttf': 'font/ttf',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

async function publicFile(directory, requestPath) {
  try {
    const segments = decodeURIComponent(requestPath).split('/').filter(Boolean);
    if (segments.some((segment) => segment.startsWith('.') || /[\\\x00-\x1f\x7f]/.test(segment))) return null;
    const root = await realpath(directory);
    const candidate = resolve(root, ...segments);
    const direct = await stat(candidate);
    const path = await realpath(direct.isDirectory() ? resolve(candidate, 'index.html') : candidate);
    const pathFromRoot = relative(root, path);
    if (pathFromRoot.startsWith('..') || isAbsolute(pathFromRoot) ||
        pathFromRoot.split('/').some((segment) => segment.startsWith('.')) ||
        !(await stat(path)).isFile()) return null;
    return { body: await readFile(path), type: TYPES[extname(path)] ?? 'application/octet-stream' };
  } catch {
    return null;
  }
}

export function createLocalServer({ publicRoot = PUBLIC_DIRECTORY, env = process.env } = {}) {
  const intake = createIntakeHandler('loopback', env);
  const server = createServer({ requestTimeout: 15000, headersTimeout: 5000, maxHeaderSize: 8192 },
    async (request, response) => {
      response.once('finish', () => request.resume());
      const address = server.address();
      if (!address || address.address !== LOOPBACK ||
          request.socket.localAddress !== LOOPBACK || request.socket.remoteAddress !== LOOPBACK) {
        response.writeHead(403, SITE_HEADERS).end();
        return;
      }

      const origin = `http://${LOOPBACK}:${address.port}`;
      const target = request.url ?? '/';
      if (!target.startsWith('/') || target.startsWith('//')) {
        response.writeHead(400, SITE_HEADERS).end();
        return;
      }

      const path = target.split('?')[0];
      try {
        if (path === '/api/inquiries') {
          const headers = new Headers();
          for (let index = 0; index < request.rawHeaders.length; index += 2) {
            headers.append(request.rawHeaders[index], request.rawHeaders[index + 1]);
          }
          const carriesBody = !['GET', 'HEAD'].includes(request.method);
          const webRequest = new Request(origin + target, {
            method: request.method,
            headers,
            ...(carriesBody ? { body: Readable.toWeb(request), duplex: 'half' } : {}),
          });
          const result = await intake.fetch(webRequest, { origin, ip: request.socket.remoteAddress });
          response.writeHead(result.status, { ...SITE_HEADERS, ...Object.fromEntries(result.headers) });
          response.end(request.method === 'HEAD' ? undefined : Buffer.from(await result.arrayBuffer()));
          return;
        }

        if (!['GET', 'HEAD'].includes(request.method)) {
          response.writeHead(405, { ...SITE_HEADERS, Allow: 'GET, HEAD' }).end();
          return;
        }

        const file = await publicFile(publicRoot, path);
        const fallback = file ?? await publicFile(publicRoot, '/404.html');
        response.writeHead(file ? 200 : 404, {
          ...SITE_HEADERS,
          'Cache-Control': 'no-cache',
          'Content-Type': fallback?.type ?? 'text/plain; charset=utf-8',
        });
        response.end(request.method === 'HEAD' ? undefined : fallback?.body ?? 'Page not found');
      } catch {
        if (!response.headersSent) response.writeHead(400, SITE_HEADERS);
        response.end();
      }
    });
  server.once('close', () => { void intake.close(); });
  return server;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  const port = Number(process.env.PORT ?? '4173');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid server port');
  const server = createLocalServer();
  server.listen(port, LOOPBACK, () => {
    console.log(`RedRock local review listening at http://${LOOPBACK}:${port}/`);
  });
}
