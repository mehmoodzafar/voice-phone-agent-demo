// Who is speaking right now? This file owns barge-in, echo and the silence clock.
// It knows nothing about browsers or Twilio, so it can be tested with a fake clock.
import { clean } from './parse.js';

// Small noises people make while listening. They must not stop the agent.
const BACKCHANNEL = /^(uh huh|mm+( hmm+)?|mhm|yeah|yep|ok|okay|right|sure|i see|got it|alright)$/;
const STOP_WORDS = /^(no|stop|wait|sorry|hello|help|hang on|hold on|actually|fire|gas)\b/;

export const speakMs = (text) => Math.max(600, clean(text).split(' ').length * 380);

// Is this transcript just the agent's own voice coming back through the microphone?
export function isEcho(heard, speaking) {
  const h = clean(heard).split(' ').filter(Boolean);
  if (!h.length) return false;
  const s = ` ${clean(speaking).replace(/[-:]/g, ' ')} `;
  if (s.includes(` ${h.join(' ')} `)) return true;
  const known = new Set(s.trim().split(' '));
  if (h.some((w) => /\d/.test(w) && !known.has(w))) return false; // a new number is never an echo
  return h.length >= 3 && h.filter((w) => known.has(w)).length / h.length >= 0.75;
}

export class TurnTaker {
  constructor({ clock, silenceMs = 7000, onSilence, stopSpeech }) {
    Object.assign(this, { clock, silenceMs, onSilence, stopSpeech });
    this.timer = null; this.speaking = null; this.held = []; this.lastSaid = ''; this.endedAt = -1e9; this.short = null;
  }

  agentStarts(text, { interruptible = true } = {}) {
    this.disarm();
    this.speaking = { text, interruptible, at: this.clock.now(), chars: 0 };
    this.lastSaid = text;
  }

  agentProgress(chars) { if (this.speaking) this.speaking.chars = chars; }

  // What the caller had heard when they cut in: exact if the voice engine reports
  // progress, otherwise estimated from the time spent talking.
  heardSoFar() {
    const s = this.speaking;
    if (!s) return '';
    const chars = s.chars || Math.floor(s.text.length * Math.min(1, (this.clock.now() - s.at) / speakMs(s.text)));
    return s.text.slice(0, chars);
  }

  // Returns text the caller said that still needs an answer.
  agentEnds(waitMs = this.silenceMs) {
    const now = this.clock.now();
    // A quick "yes" in the last second of our sentence is an answer, not a noise.
    if (this.short && now - this.short.at < 1200) this.held.push(this.short.text);
    this.short = null; this.speaking = null; this.endedAt = now;
    this.arm(waitMs);
    return this.held.splice(0).join(' ') || null;
  }

  // Interim words while the caller is still talking.
  callerPartial(text) {
    if (!clean(text)) return { action: 'ignore', why: 'empty' };
    if (!this.speaking) { this.arm(this.silenceMs); return { action: 'listen' }; }
    const t = clean(text);
    if (isEcho(t, this.speaking.text)) return { action: 'ignore', why: 'echo' };
    if (BACKCHANNEL.test(t)) return { action: 'ignore', why: 'backchannel' };
    if (!this.speaking.interruptible) return { action: 'ignore', why: 'protected' };
    if (t.split(' ').length < 2 && !STOP_WORDS.test(t)) return { action: 'ignore', why: 'too-short' };
    const heard = this.heardSoFar();
    this.speaking = null; this.short = null;
    this.stopSpeech();
    return { action: 'barge-in', heard };
  }

  // A finished sentence from the caller.
  callerFinal(text) {
    if (!clean(text)) return { action: 'ignore', why: 'empty' };
    if (this.speaking && !this.speaking.interruptible) {
      if (isEcho(text, this.speaking.text)) return { action: 'ignore', why: 'echo' };
      this.held.push(text);
      return { action: 'hold' };
    }
    if (this.speaking) {
      const p = this.callerPartial(text);
      if (p.action !== 'barge-in') {
        if (p.why === 'backchannel' || p.why === 'too-short') this.short = { text, at: this.clock.now() };
        return p;
      }
      this.disarm();
      return { action: 'accept', heard: p.heard };
    }
    // The tail of our own voice can arrive just after we stop.
    if (this.clock.now() - this.endedAt < 1500 && clean(text).split(' ').length >= 4 && isEcho(text, this.lastSaid)) return { action: 'ignore', why: 'echo' };
    this.disarm();
    return { action: 'accept' };
  }

  arm(ms) { this.disarm(); this.timer = this.clock.set(() => { this.timer = null; this.onSilence(); }, ms); }

  disarm() { if (this.timer !== null) this.clock.clear(this.timer); this.timer = null; }

  close() { this.disarm(); this.speaking = null; this.held = []; }
}
export const realClock = { now: () => Date.now(), set: (f, ms) => setTimeout(f, ms), clear: (t) => clearTimeout(t) };
