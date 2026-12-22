// Payloads are built from Twilio's current docs. No real Twilio account is involved.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createRequire } from 'node:module';
import WebSocket from 'ws';
import { createApp } from '../server/index.js';
import { relaySession, signedByTwilio, GREETING } from '../server/twilio.js';
import { createStore, createTools } from '../docs/js/core/tools.js';
import { createAgent } from '../docs/js/core/agent.js';
import { fakeClock } from './helpers.js';

const { getExpectedTwilioSignature: sign } = createRequire(import.meta.url)('twilio/lib/webhooks/webhooks');
const TOKEN = 'test-token-not-real';
const PUBLIC = 'https://voice.example.com';
const now = () => new Date('2027-01-11T10:00:00Z');
const quiet = () => {};
const SETUP = { type: 'setup', sessionId: 'VX00000000000000000000000000000000', accountSid: 'ACXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX', parentCallSid: '', callSid: 'CA00000000000000000000000000000000', from: '+12025550142', to: '+12025550101', forwardedFrom: '', callType: 'PSTN', callerName: '', direction: 'inbound', callStatus: 'RINGING', customParameters: {} };
const prompt = (voicePrompt) => ({ type: 'prompt', voicePrompt, lang: 'en-US', last: true });

async function withApp(env, fn) {
  const app = createApp({ env, now, log: quiet });
  await new Promise((ok) => { app.server.listen(0, '127.0.0.1', ok); });
  try { await fn(app, `http://127.0.0.1:${app.server.address().port}`); } finally {
    for (const c of app.wss.clients) c.terminate();
    app.server.closeAllConnections(); app.server.close();
  }
}
const ENV = { TWILIO_AUTH_TOKEN: TOKEN, PUBLIC_URL: PUBLIC, ON_CALL_NUMBER: '+12025550100', OFFICE_NUMBER: '+12025550111' };
const post = (base, path, params, signature = sign(TOKEN, PUBLIC + path, params)) => fetch(base + path, { method: 'POST', headers: { 'x-twilio-signature': signature }, body: new URLSearchParams(params) });
const CALL = { CallSid: SETUP.callSid, AccountSid: SETUP.accountSid, From: '+12025550142', To: '+12025550101', CallStatus: 'ringing', Direction: 'inbound' };

test('signature check matches the worked example in the Twilio security docs', () => {
  const params = { CallSid: 'CA1234567890ABCDE', Caller: '+14158675310', Digits: '1234', From: '+14158675310', To: '+18005551212' };
  const base = { authToken: '12345', publicUrl: 'https://example.com', path: '/myapp.php?foo=1&bar=2', params };
  assert.equal(signedByTwilio({ ...base, header: 'L/OH5YylLD5NRKLltdqwSvS0BnU=' }), true);
  assert.equal(signedByTwilio({ ...base, header: 'L/OH5YylLD5NRKLltdqwSvS0BnV=' }), false);
  assert.equal(signedByTwilio({ ...base, params: { ...params, Digits: '9' }, header: 'L/OH5YylLD5NRKLltdqwSvS0BnU=' }), false);
});
test('incoming call: signed gets TwiML, unsigned gets 403, no config gets 503', async () => {
  await withApp(ENV, async (_, base) => {
    const ok = await post(base, '/twilio/voice', CALL);
    const xml = await ok.text();
    assert.equal(ok.status, 200);
    assert.match(xml, /<Connect action="https:\/\/voice\.example\.com\/twilio\/after"><ConversationRelay url="wss:\/\/voice\.example\.com\/twilio\/relay"/);
    assert.match(xml, /dtmfDetection="true"/);
    assert.equal((await post(base, '/twilio/voice', CALL, 'wrong')).status, 403);
    assert.equal((await fetch(`${base}/twilio/voice`, { method: 'POST' })).status, 403);
  });
  await withApp({}, async (_, base) => { assert.equal((await post(base, '/twilio/voice', CALL)).status, 503); });
});
test('after the session: danger rings on-call, a request rings the office, normal end hangs up', async () => {
  await withApp(ENV, async (_, base) => {
    const after = async (extra) => (await post(base, '/twilio/after', { ...CALL, SessionStatus: 'ended', SessionDuration: '25', ...extra })).text();
    assert.match(await after({ HandoffData: '{"reason":"emergency","kind":"gas"}' }), /<Dial timeout="25">\+12025550100<\/Dial>/);
    assert.match(await after({ HandoffData: '{"reason":"transfer"}' }), /\+12025550111/);
    assert.doesNotMatch(await after({ HandoffData: '{"reason":"done"}' }), /Dial/);
    assert.doesNotMatch(await after({ HandoffData: 'not json' }), /Dial/);
    assert.match(await after({ SessionStatus: 'failed', ErrorCode: '39001' }), /technical problem.*\+12025550111/);
  });
});
test('socket handshake is refused without a valid signature', async () => {
  await withApp(ENV, async (_, base) => {
    const code = (headers, path = '/twilio/relay') => new Promise((ok) => {
      const ws = new WebSocket(base.replace('http', 'ws') + path, { headers });
      ws.on('unexpected-response', (_q, res) => { ok(res.statusCode); ws.terminate(); }); ws.on('open', () => { ok(101); ws.close(); }); ws.on('error', quiet);
    });
    assert.equal(await code({}), 403);
    assert.equal(await code({ 'x-twilio-signature': 'nope' }), 403);
    assert.equal(await code({}, '/other'), 404);
    for (const url of ['wss://voice.example.com/twilio/relay', 'https://voice.example.com/twilio/relay', 'wss://voice.example.com/twilio/relay/']) assert.equal(await code({ 'x-twilio-signature': sign(TOKEN, url, {}) }), 101, url);
  });
});
test('a whole viewing call over a real local WebSocket', async () => {
  await withApp(ENV, async (app, base) => {
    const ws = new WebSocket(`${base.replace('http', 'ws')}/twilio/relay`, { headers: { 'x-twilio-signature': sign(TOKEN, 'wss://voice.example.com/twilio/relay', {}) } });
    const waiting = []; const inbox = [];
    ws.on('message', (d) => { const m = JSON.parse(d); if (waiting.length) waiting.shift()(m); else inbox.push(m); });
    const read = () => (inbox.length ? Promise.resolve(inbox.shift()) : new Promise((ok) => { waiting.push(ok); }));
    await new Promise((ok) => { ws.on('open', ok); });
    const say = async (t) => { ws.send(JSON.stringify(prompt(t))); return read(); };
    ws.send(JSON.stringify(SETUP));
    const first = await say('I want to book a viewing for the two bedroom on Wednesday at 2 PM');
    assert.deepEqual(Object.keys(first).sort(), ['interruptible', 'last', 'preemptible', 'token', 'type']);
    assert.match(first.token, /name/);
    await say('Sam Porter'); while (inbox.length) inbox.shift();
    ws.send(JSON.stringify(prompt('yes'))); // the number I am calling from is fine
    let m; do m = await read(); while (!/Is that right/.test(m.token));
    ws.send(JSON.stringify(prompt('yes')));
    do m = await read(); while (!/anything else/.test(m.token));
    assert.equal(app.store.viewings[0].phone, '2025550142');
    ws.close();
  });
});

function fakeCall(opts = {}) {
  const ws = new EventEmitter(); const sent = []; const clock = fakeClock(); const store = createStore();
  ws.send = (d) => sent.push(JSON.parse(d)); ws.close = () => ws.emit('close');
  relaySession(ws, { tools: createTools({ store, now }), now, clock, ...opts });
  const give = async (m) => { ws.emit('message', JSON.stringify(m)); await new Promise((ok) => { setImmediate(ok); }); };
  return { ws, sent, clock, store, give, texts: () => sent.filter((m) => m.type === 'text').map((m) => m.token).join(' ') };
}
test('gas: safety line first and not interruptible, then the call is handed over', async () => {
  const c = fakeCall(); await c.give(SETUP); await c.give(prompt('I smell gas at 12 Alder Court unit 7'));
  assert.match(c.sent[0].token, /leave the building now/);
  assert.equal(c.sent[0].interruptible, false);
  assert.equal(c.store.escalations[0].phone, '2025550142');
  assert.equal(c.sent.some((m) => m.type === 'end'), false, 'must not cut its own sentence');
  c.clock.tick(60000);
  const end = c.sent.at(-1);
  assert.equal(end.type, 'end');
  assert.deepEqual(JSON.parse(end.handoffData), { reason: 'emergency', kind: 'gas', escalation: 'E901', place: '12 Alder Court, unit 7', phone: '2025550142' });
});
test('silence on the line: two prompts, then a clean end', async () => {
  const c = fakeCall(); await c.give(SETUP);
  c.clock.tick(120000);
  assert.match(c.texts(), /Are you still there\?.*still cannot hear you.*hang up now/);
  assert.equal(c.sent.at(-1).type, 'end');
  assert.equal(c.clock.pending(), 0);
});
test('partial words stop the silence clock and are not answered', async () => {
  const c = fakeCall(); await c.give(SETUP);
  await c.give({ ...prompt('well I have a'), last: false }); c.clock.tick(30000);
  assert.equal(c.sent.length, 0);
});
test('interrupt during the read-back: a bare yes is not trusted', async () => {
  const c = fakeCall(); await c.give(SETUP);
  for (const t of ['book a viewing for the two bedroom on Wednesday at 2 PM', 'Eli Stone', 'yes']) await c.give(prompt(t));
  await c.give({ type: 'interrupt', utteranceUntilInterrupt: 'Let me read that back. A viewing', durationUntilInterruptMs: 900 });
  await c.give(prompt('yes'));
  assert.equal(c.store.viewings.length, 0);
  assert.match(c.texts(), /I was cut off/);
  await c.give(prompt('yes'));
  assert.equal(c.store.viewings.length, 1);
});
test('keypad, bad JSON, unknown messages, hang up and the time limit', async () => {
  const c = fakeCall({ maxCallMs: 90000 }); await c.give({ ...SETUP, from: '+442071234567' }); // not a US number, so it is asked for
  c.ws.emit('message', '{oops'); await c.give({ type: 'error', description: '64107' }); await c.give({ type: 'info', name: 'x' });
  for (const t of ['my fridge is broken', '12 Alder Court unit 4', 'Dana Whitfield']) await c.give(prompt(t));
  for (const digit of '2025550188') await c.give({ type: 'dtmf', digit });
  assert.match(c.texts(), /nobody is home/);
  c.ws.emit('close');
  assert.equal(c.store.messages[0].phone, '2025550188');
  const d = fakeCall({ maxCallMs: 5000 }); await d.give(SETUP); d.clock.tick(5001);
  assert.equal(d.sent.at(-1).type, 'end');
});
test('spoken greeting is the same text the agent believes it said', () => {
  const r = createAgent({ now, tools: createTools({ now }) }).start();
  assert.equal(r.say.map((s) => s.text).join(' '), GREETING);
});
