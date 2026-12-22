// Browser speech in and out. Everything here can be missing: the page still works by typing.
import { speakMs } from './core/turns.js';

const synth = window.speechSynthesis;
const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
export const canListen = Boolean(Recognition);

function voices() {
  const en = (synth?.getVoices() ?? []).filter((v) => /^en([-_]|$)/i.test(v.lang));
  const agent = en.find((v) => /natural|google us/i.test(v.name)) ?? en.find((v) => /us/i.test(v.lang)) ?? en[0];
  const caller = en.find((v) => v !== agent && v.name !== agent?.name && /en[-_](gb|au|us)/i.test(v.lang)) ?? agent;
  return { agent, caller };
}
synth?.getVoices(); // some browsers load the list only after the first ask

export class Speaker {
  constructor() { this.on = true; this.broken = 0; this.job = null; }

  // Speaks sentence by sentence. Resolves { cut, chars }: chars = how much was really said.
  say(text, { who = 'agent', onStart = () => {}, onProgress = () => {}, stopAt = Infinity } = {}) {
    this.stop();
    const sentences = text.match(/[^.!?]+[.!?]*\s*/g) ?? [text];
    return new Promise((resolve) => {
      const job = { done: false, chars: 0, timer: null };
      this.job = job;
      const end = (cut) => { if (job.done) return; job.done = true; clearTimeout(job.timer); clearInterval(job.poll); if (cut) synth?.cancel(); if (this.job === job) this.job = null; resolve({ cut, chars: job.chars }); };
      job.stop = () => end(true);
      const progress = (n) => { if (job.done) return; job.chars = n; onProgress(n); if (n >= stopAt) end(true); };
      let i = 0; let base = 0; let started = false;
      const begin = (withVoice) => { if (!started && !job.done) { started = true; onStart(withVoice); } };
      const next = () => {
        if (job.done) return undefined;
        clearTimeout(job.timer); clearInterval(job.poll);
        if (i >= sentences.length) { job.chars = text.length; return end(false); }
        const part = sentences[i++]; const from = base; base += part.length;
        const silent = () => { // no voice: show the words at a readable pace
          begin(false);
          const ms = this.on ? speakMs(part) * 0.6 : Math.min(1500, 260 + part.length * 14); const t0 = performance.now();
          job.poll = setInterval(() => { const f = Math.min(1, (performance.now() - t0) / ms); progress(from + Math.floor(part.length * f)); if (f === 1) next(); }, 60);
        };
        if (!this.on || !synth || this.broken > 1) return silent();
        const u = new SpeechSynthesisUtterance(part.trim());
        const v = voices()[who]; if (v) { u.voice = v; u.lang = v.lang; } else u.lang = 'en-US';
        u.pitch = who === 'caller' ? 0.85 : 1; u.rate = 1.05;
        let live = false;
        u.onstart = () => {
          live = true; this.broken = 0; clearTimeout(job.timer); begin(true);
          const t0 = performance.now(); let exact = false;
          u.onboundary = (e) => { exact = true; progress(from + e.charIndex); };
          job.poll = setInterval(() => { if (!exact) progress(from + Math.min(part.length - 1, Math.floor(part.length * (performance.now() - t0) / speakMs(part)))); }, 120);
          job.timer = setTimeout(next, speakMs(part) * 2 + 4000); // some engines never report the end
        };
        u.onend = () => { if (live) next(); };
        u.onerror = () => { if (!job.done && !live) { this.broken++; silent(); } else if (live) next(); };
        synth.speak(u);
        job.timer = setTimeout(() => { if (!live) { this.broken++; u.onstart = u.onend = u.onerror = null; synth.cancel(); silent(); } }, 1800);
        return undefined;
      };
      next();
    });
  }

  stop() { this.job?.stop(); }
}

export class Listener {
  constructor({ onPartial, onFinal, onProblem }) { Object.assign(this, { onPartial, onFinal, onProblem }); this.want = false; this.quickEnds = 0; }

  start() {
    this.want = true;
    const r = new Recognition(); this.r = r; const t0 = performance.now();
    r.lang = 'en-US'; r.continuous = true; r.interimResults = true;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) this.onFinal(t); else this.onPartial(t);
      }
    };
    r.onerror = (e) => {
      if (['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported', 'network'].includes(e.error)) { this.want = false; this.onProblem(e.error); }
    };
    // Browsers stop listening by themselves after a pause. Start again while the call is open.
    r.onend = () => {
      if (!this.want) return;
      this.quickEnds = performance.now() - t0 < 700 ? this.quickEnds + 1 : 0;
      if (this.quickEnds > 4) { this.want = false; this.onProblem('stopped'); } else setTimeout(() => { if (this.want) this.start(); }, 150);
    };
    try { r.start(); } catch { this.want = false; this.onProblem('stopped'); }
  }

  stop() { this.want = false; try { this.r?.abort(); } catch { /* already stopped */ } }
}
