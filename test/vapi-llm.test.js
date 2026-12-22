// Vapi payloads follow docs.vapi.ai. The LLM is a stub: no key, no network.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createApp } from '../server/index.js';
import { vapiAllowed, vapiTools } from '../server/vapi.js';
import { createLlm, merge, SCHEMA } from '../server/llm.js';
import { understand } from '../docs/js/core/understand.js';

const now = () => new Date('2027-01-11T10:00:00Z');
const toolCall = (name, args, id = 'toolu_01DTPAzUm5Gk3zxrpJ969oMF') => ({ message: { timestamp: 1678901234567, type: 'tool-calls', toolCallList: [{ id, type: 'function', function: { name, arguments: args } }], toolWithToolCallList: [], artifact: { messages: [] }, call: { id: 'call-uuid', orgId: 'org-uuid', type: 'webCall' } } });
const BOOK = { listing: 'alder-3', date: '2027-01-13', time: '14:00', name: 'Sam Porter', phone: '2025550177', confirmed: true };

async function withApp(env, fn) {
  const app = createApp({ env, now, log: () => {} });
  await new Promise((ok) => { app.server.listen(0, '127.0.0.1', ok); });
  const base = `http://127.0.0.1:${app.server.address().port}`;
  const send = (body, headers = {}) => fetch(`${base}/vapi/webhook`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  try { await fn(send, app, base); } finally { app.server.closeAllConnections(); app.server.close(); }
}
test('secret check: bearer, legacy header, wrong, missing, not configured', async () => {
  const m = toolCall('lookup_fact', { topic: 'rent', listing: 'alder-3' });
  await withApp({ VAPI_SECRET: 's3cret-test' }, async (send) => {
    assert.equal((await send(m, { authorization: 'Bearer s3cret-test' })).status, 200);
    assert.equal((await send(m, { 'x-vapi-secret': 's3cret-test' })).status, 200);
    for (const h of [{}, { authorization: 'Bearer nope' }, { 'x-vapi-secret': '' }]) assert.equal((await send(m, h)).status, 401);
  });
  await withApp({}, async (send) => assert.equal((await send(m)).status, 503));
});
test('HMAC check: good, changed body, old timestamp, and the plain secret no longer works', () => {
  const t = 1795127474240; const body = Buffer.from('{"message":{}}');
  const sig = crypto.createHmac('sha256', 'k').update(`${t}.{"message":{}}`).digest('hex');
  const check = (h, b = body, nowMs = t + 1000) => vapiAllowed(h, b, { hmacSecret: 'k', secret: 's', nowMs });
  const h = { 'x-timestamp': String(t), 'x-signature': sig };
  assert.equal(check(h), true);
  assert.equal(check(h, Buffer.from('{"message":{"a":1}}')), false);
  assert.equal(check(h, body, t + 999999), false);
  assert.equal(check({ authorization: 'Bearer s' }), false);
});
test('tool calls: documented shape, one-line strings, HTTP 200 on failure, no double booking on retry', async () => {
  await withApp({ VAPI_SECRET: 'x' }, async (send, app) => {
    const h = { authorization: 'Bearer x' };
    const ask = async (b) => { const r = await send(b, h); assert.equal(r.status, 200); return (await r.json()).results[0]; };
    const a = await ask(toolCall('book_viewing', BOOK));
    assert.equal(a.toolCallId, 'toolu_01DTPAzUm5Gk3zxrpJ969oMF');
    assert.equal(typeof a.result, 'string'); assert.doesNotMatch(a.result, /\n/); assert.equal('error' in a, false);
    assert.deepEqual(await ask(toolCall('book_viewing', BOOK)), a);
    assert.equal(app.store.viewings.length, 1);
    assert.match((await ask(toolCall('book_viewing', BOOK, 'other'))).error, /slot_not_free/);
    assert.match((await ask(toolCall('book_viewing', JSON.stringify({ ...BOOK, confirmed: false }), 'third'))).error, /not_confirmed/);
    assert.match((await ask(toolCall('delete_everything', {}, 'fourth'))).error, /unknown_tool/);
    assert.match((await ask(toolCall('lookup_fact', '{bad', 'fifth'))).error, /arguments_not_json/);
    assert.deepEqual(await (await send({ message: { type: 'end-of-call-report', call: { id: 'x' } } }, h)).json(), {});
    assert.ok((await (await send({ message: { type: 'assistant-request' } }, h)).json()).error);
    assert.equal((await send('{nope', h)).status, 400);
    for (const odd of ['null', '{"message":{"type":"tool-calls","toolCallList":"abc"}}', '{"message":{"type":"tool-calls","toolCallList":[null]}}']) assert.equal((await send(odd, h)).status, 200, odd);
    const twoTimes = toolCall('lookup_fact', { topic: 'hours' }, undefined); delete twoTimes.message.toolCallList[0].id;
    twoTimes.message.toolCallList.push({ function: { name: 'lookup_fact', arguments: { topic: 'eta' } } });
    const [one, two] = (await (await send(twoTimes, h)).json()).results;
    assert.notEqual(one.result, two.result, 'calls without an id must not share an answer');
  });
});
test('Vapi tool definitions point at our endpoint and require confirmation for every write', () => {
  const defs = vapiTools({ publicUrl: 'https://x.example', credentialId: 'c1' });
  assert.equal(defs.length, 6);
  for (const d of defs) { assert.equal(d.server.url, 'https://x.example/vapi/webhook'); assert.equal(d.server.credentialId, 'c1'); }
  for (const n of ['book_viewing', 'create_ticket', 'take_message']) assert.ok(defs.find((d) => d.function.name === n).function.parameters.required.includes('confirmed'));
});
test('static site is served, folders outside it are not', async () => {
  await withApp({}, async (_, app, base) => {
    assert.equal((await fetch(`${base}/`)).status, 200);
    for (const p of ['/..%2fpackage.json', '/%2e%2e/server/index.js', '/nope']) assert.equal((await fetch(base + p)).status, 404, p);
  });
});

const EMPTY = { emergency: 'none', wants_human: false, guard: 'none', intent: 'none', issue: 'none', answer: 'none', question: 'none', name: '', phone: '', date: '', time: '', place: '' };
const ctx = { asking: 'open', intent: null, slots: {}, now: now(), question: 'How can I help?' };
test('LLM adapter: request shape from the docs, and a label the rules missed', async () => {
  let sent;
  const llm = createLlm({ apiKey: 'test', fetchFn: async (url, o) => { sent = { url, ...o, body: JSON.parse(o.body) }; return Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify({ ...EMPTY, intent: 'maintenance', issue: 'appliance' }) }] }); } });
  const u = await llm('the ice box quit on me', ctx);
  assert.equal(u.intent, 'maintenance'); assert.equal(u.issue, 'appliance');
  assert.equal(sent.headers.authorization, 'Bearer test'); assert.equal(sent.headers['anthropic-version'], '2026-10-21');
  assert.deepEqual(sent.body.output_config.format.schema, SCHEMA); assert.deepEqual(sent.body.thinking, { type: 'disabled' });
});
test('LLM values that the caller never said are dropped', () => {
  const raw = 'hello there'; const u = merge(understand(raw, ctx), { ...EMPTY, name: 'John Smith', phone: '2025559999', place: '12 Alder Court unit 9', date: '2020-01-01' }, raw, ctx);
  assert.equal(u.name, null); assert.equal(u.phone, null); assert.equal(u.place, null); assert.equal(u.day, null);
});
test('LLM slow, broken or down: the rules answer; danger never waits for it', async () => {
  const slow = createLlm({ apiKey: 't', timeoutMs: 30, fetchFn: (_, o) => new Promise((ok, no) => { o.signal.addEventListener('abort', () => no(o.signal.reason)); setTimeout(ok, 2000).unref(); }) });
  const u = await slow('my tap is leaking', ctx);
  assert.equal(u.issue, 'leak'); assert.match(u.source, /timeout/);
  for (const r of [new Response('x', { status: 529 }), Response.json({ stop_reason: 'refusal', content: [] }), new Response('not json')]) assert.equal((await createLlm({ apiKey: 't', fetchFn: async () => r })('my tap is leaking', ctx)).issue, 'leak');
  const never = createLlm({ apiKey: 't', fetchFn: () => { throw new Error('must not be called'); } });
  assert.equal((await never('I smell gas', ctx)).emergency.kind, 'gas');
});
test('LLM is off unless switched on, even if a key exists', () => {
  assert.equal(createApp({ env: { ANTHROPIC_API_KEY: 'k' }, now }).llm, false);
  assert.equal(createApp({ env: { ANTHROPIC_API_KEY: 'k', AGENT_LLM: 'on' }, now }).llm, true);
});
