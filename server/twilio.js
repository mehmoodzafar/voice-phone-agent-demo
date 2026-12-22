// Twilio Voice: TwiML webhooks plus the ConversationRelay WebSocket.
// Twilio does speech-to-text, text-to-speech and barge-in. We do the talking logic.
import twilio from 'twilio';
import { createAgent } from '../docs/js/core/agent.js';
import { BUILDINGS, COMPANY } from '../docs/js/core/data.js';
import { validPhone } from '../docs/js/core/parse.js';
import { speakMs } from '../docs/js/core/turns.js';

export const GREETING = `${COMPANY.name}, this is ${COMPANY.agent}, an automated assistant. Is this about a repair, a viewing, or something else?`;

// Twilio signs the public URL, not the local one behind a tunnel or proxy.
export function signedByTwilio({ authToken, header, publicUrl, path, params = {}, socket = false }) {
  if (!authToken || !header) return false;
  const base = publicUrl.replace(/\/+$/, '') + path;
  if (!socket) return twilio.validateRequest(authToken, header, base, params);
  // The docs say the handshake is signed with "the request URL" but not which
  // scheme, and they suggest retrying with a trailing slash. Accept those forms only.
  return [base, base.replace(/^http/, 'ws')].flatMap((u) => [u, `${u}/`]).some((u) => twilio.validateRequest(authToken, header, u, {}));
}

export function answerCall({ publicUrl }) {
  const r = new twilio.twiml.VoiceResponse();
  r.connect({ action: `${publicUrl}/twilio/after` }).conversationRelay({
    url: `${publicUrl.replace(/^http/, 'ws')}/twilio/relay`,
    welcomeGreeting: GREETING, welcomeGreetingInterruptible: 'any',
    language: 'en-US', interruptible: 'any', ignoreBackchannel: 'true', dtmfDetection: 'true',
    hints: [...BUILDINGS.map((b) => b.street.replace(/^\d+ /, '')), 'viewing', 'repair'].join(','),
  });
  return r.toString();
}

// Runs when the socket session ends. HandoffData is what we sent with "end".
export function afterCall(params, { onCallNumber, officeNumber }) {
  const r = new twilio.twiml.VoiceResponse();
  let data = {};
  try { data = JSON.parse(params.HandoffData || '{}'); } catch { /* treat as no data */ }
  const failed = params.SessionStatus === 'failed';
  if (failed) r.say('Sorry, we had a technical problem.');
  if (failed || data.reason === 'transfer' || data.reason === 'emergency') {
    const number = data.reason === 'emergency' ? onCallNumber : officeNumber;
    if (number) r.dial({ timeout: 25 }, number);
    r.say(data.reason === 'emergency' ? 'Nobody picked up. If you are in danger, hang up and call 911.' : 'Nobody picked up. Please call again later.');
  }
  r.hangup();
  return r.toString();
}

const usPhone = (e164) => { const d = String(e164 ?? '').replace(/^\+1/, ''); return validPhone(d) ? d : null; };

// One phone call = one relay session. `ws` only needs send, close and on.
export function relaySession(ws, { tools, now, clock, understand = null, silenceMs = 7000, maxCallMs = 600000, log = () => {} }) {
  let agent = null; let timer = null; let done = false; let queue = Promise.resolve();
  const send = (m) => { if (!done) ws.send(JSON.stringify(m)); };
  const disarm = () => { clock.clear(timer); timer = null; };
  const life = clock.set(() => { if (agent) finish({ reason: 'transfer', kind: 'time_limit' }, 0); else ws.close(); }, maxCallMs);

  function finish(handoff, afterMs) {
    disarm(); clock.clear(life);
    // "end" returns the call to Twilio. The docs do not say if it cuts speech that
    // is still playing, so wait until the last sentence should be over.
    clock.set(() => { send({ type: 'end', handoffData: JSON.stringify(handoff ?? { reason: 'done' }) }); done = true; }, afterMs);
  }
  function speak(r) {
    for (const s of r.say) send({ type: 'text', token: s.text, last: true, interruptible: s.interruptible, preemptible: false });
    const ms = r.say.reduce((a, s) => a + speakMs(s.text), 0);
    for (const t of r.tools) log('tool', t.name, t.result.ok ? 'ok' : t.result.error);
    if (r.ended) finish(r.handoff, ms);
    else listen(ms + (r.waitMs ?? silenceMs));
  }
  // Twilio sends nothing while the caller is silent, so the silence clock is ours.
  function listen(ms) { disarm(); timer = clock.set(() => { if (!done && agent) speak(agent.silence()); }, ms); }

  async function onMessage(raw) {
    let m; try { m = JSON.parse(raw); } catch { return log('bad json'); }
    if (m.type === 'setup') {
      if (agent) return undefined;
      agent = createAgent({ now, tools, callerNumber: usPhone(m.from) });
      agent.start(); // Twilio already speaks this line as welcomeGreeting
      return listen(speakMs(GREETING) + silenceMs);
    }
    if (!agent || agent.state.ended) return undefined;
    if (m.type === 'prompt') {
      disarm();
      if (m.last === false) return undefined; // partial words: the caller is still talking
      if (!understand) return speak(agent.hear(m.voicePrompt ?? ''));
      return speak(agent.act(await understand(m.voicePrompt ?? '', agent.context())));
    }
    if (m.type === 'interrupt') return agent.interrupted({ heard: m.utteranceUntilInterrupt ?? '' });
    if (m.type === 'dtmf') { const r = agent.dtmf(String(m.digit)); return r.say.length || r.ended ? speak(r) : listen(silenceMs); }
    if (m.type === 'error') log('twilio error', m.description);
    return undefined;
  }
  ws.on('message', (d) => { queue = queue.then(() => onMessage(String(d))).catch((e) => log('error', e.message)); });
  ws.on('close', () => { disarm(); clock.clear(life); if (agent && !agent.state.ended) agent.hangup(); done = true; });
}
