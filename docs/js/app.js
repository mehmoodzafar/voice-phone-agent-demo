import { createAgent } from './core/agent.js';
import { createStore, createTools } from './core/tools.js';
import { ISSUES, LISTINGS, SAFETY } from './core/data.js';
import { sayDay, sayTime } from './core/time.js';
import { TurnTaker, realClock } from './core/turns.js';
import { CALLS, MONDAY_10AM } from './calls/calls.js';
import { HOLDOUT } from './calls/holdout.js';
import { HOLDOUT2 } from './calls/holdout2.js';
import { Listener, Speaker, canListen } from './voice.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const ALL = [...CALLS, ...HOLDOUT, ...HOLDOUT2];

const SHOW = { id: 'show', title: 'Broken stove, wrong phone number', about: 'The caller cuts in to fix a digit.',
  lines: ['Hi, the stove in my apartment will not light.', 'No, there is no gas smell.', 'Twelve Alder Court, unit four.', 'Dana Whitfield.', 'two oh two, five five five', 'oh one four two', 'Yes, that is fine.', { cut: 0.95, say: 'No, it ends in oh one four three.' }, 'Yes, that is right.', 'No, that is all.'] };
const pickCall = (id, title, about) => ({ ...ALL.find((c) => c.id === id), title, about });
const SAMPLES = [SHOW,
  pickCall('gas', 'Smell of gas', 'Safety words first, then a person.'),
  pickCall('no-tuesday', 'Book a viewing, then "no, Tuesday"', 'It checks the diary again.'),
  pickCall('injection', 'Someone tries to trick it', 'It gives nothing away and ends the call.')];

const speaker = new Speaker();
let call = null; // the call on screen now
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const sec = (ms) => (ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);

// ---------- drawing ----------
function status(text, state) { $('status').textContent = text; $('line').dataset.state = state; }
function toBottom() { const l = $('log'); l.scrollTop = l.scrollHeight; }
const keep = (t) => t.replace(/\b([\dA-Z]) (?=\d\b)/g, '$1\u00a0'); // do not break "2 0 2" over two lines
function addTurn(who, text, { danger = false, live = false } = {}) {
  const p = el('p', { textContent: keep(text) }); const node = el('div', { className: `turn ${who}${danger ? ' danger' : ''}${live ? ' live' : ''}` }, el('b', { textContent: who === 'agent' ? 'Agent' : 'Caller' }), p);
  $('log').append(node); toBottom();
  return { node, p, note: (t) => { node.append(el('small', { textContent: t })); toBottom(); } };
}
const maskPhone = (d) => { const f = (d ?? '').padEnd(10, '_'); return `${f.slice(0, 3)} ${f.slice(3, 6)} ${f.slice(6)}`; };
const FIELDS = {
  maintenance: [['Problem', 'issue'], ['Address', 'place'], ['Name', 'name'], ['Phone', 'phone'], ['May enter', 'entry']],
  viewing: [['Home', 'listing'], ['Day', 'date'], ['Time', 'time'], ['Name', 'name'], ['Phone', 'phone']],
  message: [['Message', 'message'], ['Name', 'name'], ['Phone', 'phone']],
  emergency: [['Danger', 'emergency'], ['Address', 'place'], ['Phone', 'phone']],
};
const KIND = { maintenance: 'Repair', viewing: 'Viewing', message: 'Message', emergency: 'Emergency' };
const show = {
  issue: (v) => ISSUES.find((i) => i.id === v)?.label ?? 'other repair', place: (v) => v.label ?? v, listing: (v) => LISTINGS.find((l) => l.id === v)?.label,
  date: sayDay, time: sayTime, phone: maskPhone, entry: (v) => (v ? 'Yes' : 'No, call first'), emergency: (v) => SAFETY[v].label,
};
let drawn = {};
function drawTicket(view, tools = []) {
  const t = $('ticket');
  const saved = tools.find((x) => x.result.ok && ['create_ticket', 'book_viewing', 'take_message'].includes(x.name));
  const kind = saved ? { create_ticket: 'maintenance', book_viewing: 'viewing', take_message: 'message' }[saved.name] : view.intent;
  const alarm = tools.find((x) => x.name === 'escalate_to_human' && x.result.connected && !x.args.update);
  if (!kind) {
    if (alarm) { $('stamp').textContent = `Passed on ${alarm.result.id}`; t.dataset.saved = 'yes'; $('tnote').textContent = 'Handed to the office desk (simulated).'; }
    return;
  }
  if (t.dataset.kind !== kind) drawn = {};
  t.dataset.kind = kind; $('tkind').textContent = KIND[kind];
  const v = saved ? { ...saved.args, place: saved.args.place, entry: saved.args.entry } : { ...view.slots, emergency: view.emergency, phone: view.slots.phone ?? (view.partialPhone || null) };
  const asking = { callerid: 'phone', day: 'date', 'em-place': 'place', triage: 'issue' }[view.asking] ?? view.asking;
  $('fields').replaceChildren(...FIELDS[kind].map(([label, key]) => {
    const has = v[key] !== undefined && v[key] !== null; const text = has ? show[key]?.(v[key]) ?? v[key] : '';
    const dd = el('dd', { className: !saved && !has && asking === key ? 'asking' : '' }, el('span', { textContent: text, className: text !== drawn[key] ? 'new' : '' }));
    drawn[key] = text;
    return el('div', {}, el('dt', { textContent: label }), dd);
  }));
  if (saved) {
    const real = saved.result.confirmedByCaller !== false;
    t.dataset.saved = 'yes'; $('stamp').textContent = `${real ? 'Saved' : 'Unfinished'} ${saved.result.id}`;
    $('tnote').textContent = real ? `Saved only after the caller said yes.${saved.result.target ? ` ${saved.result.target}` : ''}` : 'The call stopped half way, so the office gets a note to call back.';
  } else if (kind === 'emergency') {
    t.dataset.saved = 'yes'; if (alarm) $('stamp').textContent = `Alerted ${alarm.result.id}`;
    $('tnote').textContent = 'The on-call person is alerted before the address is asked for (simulated here).';
  } else { t.dataset.saved = 'no'; $('stamp').textContent = 'Not saved yet'; $('tnote').textContent = 'Nothing is saved until the caller hears it back and says yes.'; }
}
function brief(t) {
  const { args: a, result: r } = t;
  if (t.name === 'check_availability') return r.days ? `next openings: ${r.days.map((d) => sayDay(d.date)).join('; ')}` : `${sayDay(a.date)}: ${r.times?.map(sayTime).join(', ') || 'nothing free'}`;
  if (t.name === 'lookup_fact') return r.ok ? `found "${a.topic}"` : `"${a.topic}" is not on file`;
  if (t.name === 'escalate_to_human') return a.update ? 'address added' : r.connected ? `${r.route} alerted` : 'office is closed';
  return r.ok ? `saved ${r.id}` : r.error.replace(/_/g, ' ');
}
function drawTools(tools) {
  for (const t of tools) {
    $('tools').querySelector('.empty')?.remove();
    const s = el('summary', {}, el('code', { textContent: t.name }), ' ', el('span', { textContent: brief(t), className: t.result.ok ? '' : 'no' }));
    $('tools').append(el('li', {}, el('details', {}, s, el('pre', { textContent: `sent ${JSON.stringify(t.args, null, 1)}\ngot ${JSON.stringify(t.result, null, 1)}` }))));
    $('tools').scrollTop = 1e6;
  }
}
function drawSpeed(c) {
  if (c.lags.length) $('lag').textContent = `${sec(c.lags.at(-1))} (middle of ${c.lags.length}: ${sec(median(c.lags))})`;
  else if (c.think.length) $('lag').textContent = !speaker.on ? 'sound is off' : speaker.broken > 1 ? 'no voice in this browser' : 'waiting for the voice';
  if (c.think.length) $('think').textContent = `${c.think.at(-1).toFixed(1)} ms`;
}

function blankRows() { drawn = {}; $('fields').replaceChildren(...FIELDS.maintenance.map(([label]) => el('div', {}, el('dt', { textContent: label }), el('dd')))); }

// ---------- one call ----------
function reset(title) {
  stopCall();
  $('log').replaceChildren(); $('tools').replaceChildren(el('li', { className: 'empty', textContent: 'None yet. The agent can only state facts that a tool returns.' }));
  $('lag').textContent = $('think').textContent = 'not measured yet';
  Object.assign($('ticket').dataset, { kind: 'none', saved: 'no' }); $('tkind').textContent = 'New ticket'; $('stamp').textContent = 'Blank'; blankRows();
  $('tnote').textContent = title; $('hang').hidden = false; document.body.classList.add('calling');
}
function stopCall() {
  if (!call) return;
  call.over = true; call.tt?.close(); call.listener?.stop(); speaker.stop(); call = null; $('hang').hidden = true;
}
function theEnd(c, words) {
  if (call !== c) return;
  c.over = true; c.tt?.close(); c.listener?.stop(); call = null; $('hang').hidden = true;
  status('Call ended', 'idle');
  if ($('ticket').dataset.saved !== 'yes') { $('stamp').textContent = 'Nothing saved'; $('tnote').textContent = 'The call ended with nothing saved.'; }
  const again = el('button', { className: 'link', type: 'button', textContent: 'Pick another call' }); again.onclick = home;
  $('log').append(el('div', { className: 'over' }, `${words} `, again)); toBottom();
}
function home() {
  reset('Each line fills in when the caller says it.'); $('hang').hidden = true; document.body.classList.remove('calling'); status('Line is free', 'idle');
  $('log').replaceChildren(starters); $('log').scrollTop = 0;
}
const OUTCOME = {
  ticket_created: 'Call ended. The repair is logged.', viewing_booked: 'Call ended. The viewing is booked.', message_taken: 'Call ended. The message is saved.',
  emergency_transfer: 'Passed to the on-call person (simulated).', human_transfer: 'Passed to the office (simulated).', ended_off_topic: 'The agent ended the call.',
  no_input: 'The agent hung up because nobody spoke.', saved_unfinished: 'Call ended early. A note was saved for the office.',
};

// Speaks one agent reply, piece by piece, and draws it. Returns true if it was cut off.
async function speakReply(c, r, { from = null, stopFraction = null } = {}) {
  drawTicket(r.view, r.tools); drawTools(r.tools);
  const pieces = [];
  for (const s of r.say) { if (pieces.length && pieces.at(-1).interruptible && s.interruptible) pieces.at(-1).text += ` ${s.text}`; else pieces.push({ ...s }); }
  const total = pieces.reduce((a, p) => a + p.text.length, 0); let before = 0;
  for (const [i, p] of pieces.entries()) {
    if (c.over) return false;
    const line = addTurn('agent', p.text, { danger: !p.interruptible });
    status('Agent is talking', 'agent');
    c.tt?.agentStarts(p.text, { interruptible: p.interruptible });
    const stopAt = stopFraction === null ? Infinity : Math.max(1, Math.floor(total * stopFraction) - before);
    const out = await speaker.say(p.text, {
      stopAt: stopAt > p.text.length ? Infinity : stopAt,
      onStart: (withVoice) => { if (i === 0 && from !== null) { if (withVoice) c.lags.push(performance.now() - from); drawSpeed(c); } },
      onProgress: (n) => c.tt?.agentProgress(n),
    });
    before += p.text.length;
    if (!out.cut && !p.interruptible && c.tt?.held.length) return false; // the caller spoke during the safety line: answer that now
    if (out.cut) {
      if (!c.over || out.chars) {
        line.p.replaceChildren(keep(p.text.slice(0, out.chars)), el('span', { className: 'unsaid', textContent: keep(p.text.slice(out.chars)) })); if (!c.over) line.note('The caller cut in here.');
      }
      return true;
    }
  }
  return false;
}
function decide(c, fn) { const t0 = performance.now(); const r = fn(); c.think.push(performance.now() - t0); drawSpeed(c); return r; }

// Live call: microphone if possible, typing always.
async function liveCall(first = null) {
  reset('Live call. Say or type what you need.');
  const wall = () => { const d = new Date(); return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes())); };
  const c = { over: false, lags: [], think: [], live: true, lastWord: null }; call = c;
  $('lagname').textContent = 'Your last word to its voice';
  c.agent = createAgent({ now: wall, tools: createTools({ store: createStore(), now: wall }) });
  let ghost = null; const clearGhost = () => { ghost?.node.remove(); ghost = null; };
  c.tt = new TurnTaker({ clock: realClock, silenceMs: 9000, stopSpeech: () => speaker.stop(), onSilence: () => { if (!c.over) respond(c.agent.silence(), null); } });

  async function respond(r, from) {
    const cut = await speakReply(c, r, { from });
    if (c.over) return;
    if (r.ended) return void theEnd(c, OUTCOME[r.outcome] ?? 'Call ended.');
    if (cut) return void status('Listening', 'listen');
    status(c.listener ? 'Listening' : 'Your turn. Type below', 'listen');
    const kept = c.tt.agentEnds(r.waitMs ?? (c.listener ? 9000 : 45000));
    if (kept) { c.caller(kept, false, c.heldShown); c.heldShown = false; }
  }
  c.partial = (t) => {
    const p = c.tt.callerPartial(t);
    if (p.action === 'ignore') return;
    if (p.action === 'barge-in') c.agent.interrupted({ heard: p.heard });
    c.lastWord = performance.now(); ghost ??= addTurn('caller', '', { live: true }); ghost.p.textContent = t; toBottom(); status('Caller is talking', 'caller');
  };
  c.caller = (t, typed = false, shown = false) => {
    if (c.over) return;
    if (typed && speaker.job) { // typing over the agent is a barge-in too, except on safety lines
      if (c.tt.speaking && !c.tt.speaking.interruptible) { c.tt.callerFinal(t); c.heldShown = true; addTurn('caller', t).note('Heard. The safety line finishes first.'); return; }
      const heard = c.tt.heardSoFar(); c.tt.speaking = null; speaker.stop(); c.agent.interrupted({ heard });
    } else {
      const d = c.tt.callerFinal(t);
      if (d.action !== 'accept') { clearGhost(); return; }
      if (d.heard) c.agent.interrupted({ heard: d.heard });
    }
    clearGhost(); if (!shown) addTurn('caller', t);
    const from = typed ? performance.now() : c.lastWord ?? performance.now(); c.lastWord = null;
    const r = decide(c, () => c.agent.hear(t));
    setTimeout(() => respond(r, from), 0);
  };
  if (!first && canListen) {
    c.listener = new Listener({
      onPartial: c.partial, onFinal: (t) => c.caller(t),
      onProblem: () => { c.listener = null; if (!c.over) { $('lagname').textContent = 'Your text to its voice'; status('No microphone. Type below', 'listen'); $('words').focus(); } },
    });
    c.listener.start();
  } else { $('lagname').textContent = 'Your text to its voice'; if (!matchMedia('(pointer: coarse)').matches) $('words').focus(); }
  const hello = c.agent.start();
  if (first) { drawTicket(hello.view); addTurn('agent', hello.say.map((s) => s.text).join(' ')); c.tt.lastSaid = ''; c.caller(first, true); } else respond(hello, null);
}

// Sample call: both sides are played, using the same agent code.
async function sampleCall(script) {
  reset('Sample call. The caller lines are scripted, the agent is running for real.');
  const c = { over: false, lags: [], think: [] }; call = c;
  $('lagname').textContent = 'Reply decided to voice heard';
  const now = () => new Date(script.now ?? MONDAY_10AM);
  c.agent = createAgent({ now, tools: createTools({ store: createStore(), now }) });
  let r = c.agent.start(); let from = null;
  for (let i = 0; ; i++) {
    const line = script.lines[i];
    const cut = await speakReply(c, r, { from, stopFraction: line?.cut ?? null });
    if (c.over) return;
    if (r.ended || line === undefined) break;
    if (line.silence) { status('Nobody is speaking', 'listen'); addTurn('caller', '(silence)'); await wait(1200); if (c.over) return; r = decide(c, () => c.agent.silence()); from = performance.now(); continue; }
    if (line.keys) { addTurn('caller', `(presses ${line.keys} on the keypad)`); for (const k of line.keys) r = c.agent.dtmf(k); from = performance.now(); continue; }
    const words = line.say ?? line;
    if (cut || line.cut) { const all = r.say.map((s) => s.text).join(' '); c.agent.interrupted({ heard: all.slice(0, Math.floor(all.length * line.cut)) }); } else await wait(speaker.on ? 250 : 350);
    if (c.over) return;
    status('Caller is talking', 'caller'); addTurn('caller', words);
    await speaker.say(words, { who: 'caller' });
    if (c.over) return;
    r = decide(c, () => c.agent.hear(words)); from = performance.now();
  }
  theEnd(c, OUTCOME[r.outcome] ?? 'Call ended.');
}
const play = (script) => { sampleCall(script); if (scrollY > 200 || innerWidth < 860) $('line').scrollIntoView({ block: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };

// ---------- controls ----------
const starters = $('starters');
$('samples').append(...SAMPLES.map((s) => { const b = el('button', { type: 'button' }, el('b', { textContent: s.title }), el('span', { textContent: s.about }), el('em', { textContent: 'Play' })); b.onclick = () => play(s); return el('li', {}, b); }));
$('talk').onclick = () => { liveCall(); if (innerWidth < 860) scrollTo(0, 0); };
$('play').onclick = () => play(SHOW);
$('hang').onclick = () => {
  const c = call; if (!c) return;
  if (c.live) { const r = c.agent.hangup(); drawTools(r.tools); drawTicket(r.view, r.tools); }
  c.over = true; speaker.stop(); c.over = false; theEnd(c, 'You hung up.');
};
$('sound').onchange = (e) => { speaker.on = e.target.checked; if (!speaker.on) speechSynthesis?.cancel(); };
$('form').onsubmit = (e) => { e.preventDefault(); const t = $('words').value.trim(); if (!t) return; $('words').value = ''; if (call?.live) call.caller(t, true); else liveCall(t); };
addEventListener('pagehide', stopCall);

// ---------- test results ----------
async function results() {
  const d = await (await fetch('eval-results.json')).json();
  const [a, b] = d.unseenFirstRun; const sum = (k) => a[k] + b[k];
  const first = { calls: sum('calls'), passed: sum('passed'), escalationCorrect: sum('escalationCorrect'), wrongFacts: sum('wrongFacts'), averageTurns: +((a.averageTurns * a.calls + b.averageTurns * b.calls) / sum('calls')).toFixed(1) };
  $('verdict').textContent = `Calls written before the rules were finished all pass. The honest number is the next one: of ${first.calls} new calls the agent had never seen, ${first.passed} worked on the first try. Each failure was fixed, and all ${d.unseenNow.passed} now pass.`;
  const heads = ['Task done', 'Right choice on calling a person', 'Wrong facts said', 'Average agent turns'];
  const row = (name, r, cls = '') => el('tr', { className: cls }, el('td', { textContent: name }), ...[`${r.passed} of ${r.calls}`, `${r.escalationCorrect} of ${r.calls}`, r.wrongFacts, r.averageTurns].map((v, i) => { const td = el('td', { textContent: v }); td.dataset.label = heads[i]; return td; }));
  $('sets').tBodies[0].append(row('Main calls, clean text', d.main), row('Main calls, rough speech text', d.rough), row('New calls, first try', first, 'first'), row('New calls, after the fixes', d.unseenNow));
  $('fine').textContent = `Measured on ${d.measuredAt} by the script in this project, ${d.mode}. A wrong fact is a price, time, date or reference that does not match the data. These are text calls written by the author, not real callers, and they do not test speech recognition. In a separate test of ${d.danger.sentences} single sentences, the danger check first missed ${d.danger.firstRunMissed} of ${d.danger.dangerous} dangerous ones and raised ${d.danger.firstRunFalseAlarms} false alarm. Then a later review round added ${d.review.sentences} harder sentences, and the first runs missed ${d.review.firstRunMissed} of ${d.review.dangerous} dangerous ones. Most are fixed now, but new phrasings will still be missed. Rules alone are not enough for a real emergency line.`;
  const groups = ['All', ...new Set(d.calls.map((c) => c.group)), 'Failed first'];
  const inGroup = (c, g) => g === 'All' || c.group === g || (g === 'Failed first' && c.firstRun === false);
  const list = (g) => $('calls').replaceChildren(...d.calls.filter((c) => inGroup(c, g)).map((c) => {
    const b2 = el('button', { type: 'button' }, c.title, el('span', { textContent: c.firstRun === false ? 'failed first, now passes' : `${c.turns} turns`, className: c.firstRun === false ? 'was' : '' }));
    b2.onclick = () => play(ALL.find((x) => x.id === c.id)); return el('li', {}, b2);
  }));
  $('filters').append(...groups.map((g) => { const b3 = el('button', { type: 'button', textContent: `${g} ${d.calls.filter((c) => inGroup(c, g)).length}` }); b3.setAttribute('aria-pressed', g === 'Hard caller'); b3.onclick = () => { for (const x of $('filters').children) x.setAttribute('aria-pressed', x === b3); list(g); }; return b3; }));
  list('Hard caller');
}
blankRows();
results().catch(() => { $('verdict').textContent = 'The test results file did not load. Run "npm run eval" to make it.'; });
window.__demo = { get call() { return call; }, speaker }; // used by the browser test
