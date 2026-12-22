// Vapi: the model and voice run at Vapi, our server is the tool endpoint.
// Same tools and same checks as the state machine uses.
import crypto from 'node:crypto';
import { TOOL_SCHEMAS } from '../docs/js/core/tools.js';

const same = (a, b) => {
  const [x, y] = [a, b].map((v) => crypto.createHash('sha256').update(String(v ?? '')).digest());
  return crypto.timingSafeEqual(x, y);
};

// Accepts one of: HMAC (best), Bearer token, or the legacy X-Vapi-Secret header.
export function vapiAllowed(headers, rawBody, { secret, hmacSecret, nowMs = Date.now(), windowMs = 300000 }) {
  if (hmacSecret) {
    const ts = headers['x-timestamp'] ?? '';
    if (!/^\d{12,14}$/.test(ts) || Math.abs(nowMs - Number(ts)) > windowMs) return false;
    return same(headers['x-signature'], crypto.createHmac('sha256', hmacSecret).update(`${ts}.`).update(rawBody).digest('hex'));
  }
  if (!secret) return false;
  const bearer = /^Bearer (.+)$/.exec(headers.authorization ?? '')?.[1];
  return bearer ? same(bearer, secret) : 'x-vapi-secret' in headers && same(headers['x-vapi-secret'], secret);
}

export function createVapiHandler({ tools, assistantId = null, log = () => {} }) {
  const answered = new Map(); // a retry of the same tool call must not book twice
  return function handle(message) {
    if (message?.type === 'tool-calls') {
      const results = (Array.isArray(message.toolCallList) ? message.toolCallList : []).filter((c) => c && typeof c === 'object').map((c) => {
        const key = `${message.call?.id ?? ''}:${c.id}`;
        if (c.id && answered.has(key)) return answered.get(key);
        let args = c.function?.arguments ?? {};
        if (typeof args === 'string') { try { args = JSON.parse(args); } catch { args = null; } }
        const name = c.function?.name;
        const r = args ? tools.call(name, args) : { ok: false, error: 'arguments_not_json' };
        log('vapi tool', name, r.ok ? 'ok' : r.error);
        // Vapi wants a flat one-line string, in "result" or "error", never both.
        const flat = JSON.stringify(r).replace(/[\r\n]+/g, ' ');
        const out = r.ok ? { toolCallId: c.id, result: flat } : { toolCallId: c.id, error: flat };
        answered.set(key, out);
        if (answered.size > 5000) answered.delete(answered.keys().next().value);
        return out;
      });
      return { results };
    }
    if (message?.type === 'assistant-request') return assistantId ? { assistantId } : { error: 'This line is not set up yet. Please call back later.' };
    return {}; // status-update, end-of-call-report and the rest need no answer
  };
}

// Tool definitions to create at Vapi (POST https://api.vapi.ai/tool, one by one).
export function vapiTools({ publicUrl, credentialId = null }) {
  return TOOL_SCHEMAS.map((f) => ({ type: 'function', function: f, server: { url: `${publicUrl}/vapi/webhook`, ...(credentialId && { credentialId }) } }));
}
