import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WebSocketServer } from 'ws';
import { createStore, createTools } from '../docs/js/core/tools.js';
import { wallNow } from '../docs/js/core/time.js';
import { realClock } from '../docs/js/core/turns.js';
import { afterCall, answerCall, relaySession, signedByTwilio } from './twilio.js';
import { createVapiHandler, vapiAllowed } from './vapi.js';
import { createLlm } from './llm.js';

const SITE = fileURLToPath(new URL('../docs/', import.meta.url));
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.txt': 'text/plain' };

export function createApp({ env = process.env, now, clock = realClock, relay = {}, log = console.log, fetchFn } = {}) {
  const publicUrl = (env.PUBLIC_URL ?? '').replace(/\/+$/, '');
  const authToken = env.TWILIO_AUTH_TOKEN;
  const twilioReady = Boolean(authToken && publicUrl);
  const vapiKeys = { secret: env.VAPI_SECRET, hmacSecret: env.VAPI_HMAC_SECRET };
  const clockNow = now ?? (() => wallNow(env.OFFICE_TIME_ZONE ?? 'America/New_York'));
  const store = createStore(); // memory only: a real client gets a database or their own software here
  const tools = createTools({ store, now: clockNow });
  const vapi = createVapiHandler({ tools, assistantId: env.VAPI_ASSISTANT_ID, log });
  const understand = env.AGENT_LLM === 'on' && env.ANTHROPIC_API_KEY
    ? createLlm({ apiKey: env.ANTHROPIC_API_KEY, model: env.AGENT_LLM_MODEL || undefined, ...(fetchFn && { fetchFn }) }) : null;

  const reply = (res, code, type, body) => { res.writeHead(code, { 'content-type': type, 'x-content-type-options': 'nosniff', 'cache-control': 'no-cache' }); res.end(body); };
  const readBody = (req) => new Promise((ok, no) => {
    const chunks = []; let size = 0;
    req.on('data', (c) => { size += c.length; if (size > 2e6) { no(Object.assign(new Error('too large'), { code: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => ok(Buffer.concat(chunks))); req.on('error', no);
  });

  async function route(req, res) {
    const url = new URL(req.url, 'http://local');
    if (req.method === 'POST' && (url.pathname === '/twilio/voice' || url.pathname === '/twilio/after')) {
      if (!twilioReady) return reply(res, 503, 'text/plain', 'Set TWILIO_AUTH_TOKEN and PUBLIC_URL first.');
      const params = Object.fromEntries(new URLSearchParams((await readBody(req)).toString()));
      if (!signedByTwilio({ authToken, header: req.headers['x-twilio-signature'], publicUrl, path: req.url, params })) return reply(res, 403, 'text/plain', 'Bad signature');
      const xml = url.pathname === '/twilio/voice' ? answerCall({ publicUrl }) : afterCall(params, { onCallNumber: env.ON_CALL_NUMBER, officeNumber: env.OFFICE_NUMBER });
      return reply(res, 200, 'text/xml', xml);
    }
    if (req.method === 'POST' && url.pathname === '/vapi/webhook') {
      if (!vapiKeys.secret && !vapiKeys.hmacSecret) return reply(res, 503, 'text/plain', 'Set VAPI_SECRET or VAPI_HMAC_SECRET first.');
      const raw = await readBody(req);
      if (!vapiAllowed(req.headers, raw, vapiKeys)) return reply(res, 401, 'text/plain', 'Not allowed');
      let body; try { body = JSON.parse(raw); } catch { return reply(res, 400, 'text/plain', 'Bad JSON'); }
      return reply(res, 200, 'application/json', JSON.stringify(vapi(body?.message)));
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return reply(res, 405, 'text/plain', 'Not allowed');
    let rel; try { rel = decodeURIComponent(url.pathname); } catch { return reply(res, 400, 'text/plain', 'Bad path'); }
    const file = path.resolve(SITE, `.${rel.endsWith('/') ? `${rel}index.html` : rel}`);
    if (!file.startsWith(SITE)) return reply(res, 404, 'text/plain', 'Not found');
    try { return reply(res, 200, TYPES[path.extname(file)] ?? 'application/octet-stream', await fs.readFile(file)); } catch { return reply(res, 404, 'text/plain', 'Not found'); }
  }

  const server = http.createServer((req, res) => {
    route(req, res).catch((e) => { if (!res.headersSent && !res.destroyed) reply(res, e.code === 413 ? 413 : 500, 'text/plain', 'Error'); log('request failed', e.message); });
  });
  const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });
  server.on('upgrade', (req, socket, head) => {
    const refuse = (line) => { socket.write(`HTTP/1.1 ${line}\r\nConnection: close\r\n\r\n`); socket.destroy(); };
    socket.on('error', () => {});
    if (req.url.split('?')[0] !== '/twilio/relay') return refuse('404 Not Found');
    if (!twilioReady) return refuse('503 Service Unavailable');
    if (!signedByTwilio({ authToken, header: req.headers['x-twilio-signature'], publicUrl, path: req.url, socket: true })) return refuse('403 Forbidden');
    return wss.handleUpgrade(req, socket, head, (ws) => relaySession(ws, { tools, now: clockNow, clock, understand, log, ...relay }));
  });
  return { server, store, tools, wss, llm: Boolean(understand) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT ?? 4101);
  const app = createApp();
  app.server.listen(port, '127.0.0.1', () => console.log(`Demo: http://127.0.0.1:${port}  |  AI model: ${app.llm ? 'on' : 'off (rules only)'}`));
}
