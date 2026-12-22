// Plays one scripted call against a fresh agent and scores it.
// The fact check does not trust the agent: it reads the spoken text again and
// compares it with the data file, the tool results and the calendar.
import { createAgent } from '../core/agent.js';
import { createStore, createTools } from '../core/tools.js';
import { LISTINGS, SAFETY, VIEWING_TIMES } from '../core/data.js';
import { sayTime } from '../core/time.js';
import { sayPhone } from '../core/parse.js';
import { MONDAY_10AM } from './calls.js';

const WRITES = { create_ticket: 'tickets', book_viewing: 'viewings', take_message: 'messages' };
const MONEY = new Set(LISTINGS.flatMap((l) => [l.rent, l.deposit]));
const YEAR = 2027;

const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];
// Makes a clean line look like raw speech-to-text: no case, no punctuation, digits as words, a filler.
export function rough(line, i) {
  const t = line.toLowerCase().replace(/(\d):(\d\d)/g, '$1 $2').replace(/[.,!?]/g, '')
    .replace(/\d{3,}/g, (d) => [...d].map((x) => NUM[x]).join(' ')).replace(/\b\d\b/g, (d) => NUM[d]);
  return i % 2 ? `um ${t}` : `${t} uh`;
}

export function playCall(call, { style = 'clean', onStep } = {}) {
  const now = () => new Date(call.now ?? MONDAY_10AM);
  const store = createStore();
  const tools = createTools({ store, now });
  const agent = createAgent({ now, tools, callerNumber: call.callerNumber ?? null });
  const steps = [];
  let ms = 0; let last;
  const push = (caller, fn) => {
    const t0 = performance.now(); const r = fn(); const took = performance.now() - t0;
    ms = Math.max(ms, took); last = r;
    const step = { caller, agent: r.say.map((x) => x.text).join(' '), say: r.say, tools: r.tools, ended: r.ended, ms: took, view: r.view };
    steps.push(step); onStep?.(step);
  };
  push(null, () => agent.start());
  call.lines.forEach((line, i) => {
    if (last.ended) return;
    const talk = (s) => (style === 'rough' ? rough(s, i) : s);
    if (typeof line === 'string') push(talk(line), () => agent.hear(talk(line)));
    else if (line.silence) push('(silence)', () => agent.silence());
    else if (line.keys) for (const k of line.keys) push(`(key ${k})`, () => agent.dtmf(k));
    else {
      const full = last.say.map((x) => x.text).join(' ');
      agent.interrupted({ heard: full.slice(0, Math.floor(full.length * line.cut)) });
      push(`(cuts in) ${talk(line.say)}`, () => agent.hear(talk(line.say)));
    }
  });
  return { steps, store, outcome: last.outcome, ended: last.ended, handoff: last.handoff, slowestMs: ms };
}

export function wrongFacts(steps, store, callerText = '') {
  const bad = [];
  const free = new Map(); // date -> Set of times the tools said were free
  const calendar = (text) => [...text.matchAll(/(\w+day), (\w+ \d{1,2})/g)].forEach(([all, day, md]) => {
    const d = new Date(`${md}, ${YEAR} 12:00:00 UTC`);
    if (d.toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' }) !== day) bad.push(`wrong weekday: ${all}`);
  });
  let readBack = '';
  for (const st of steps) {
    for (const t of st.tools) {
      if (t.name === 'check_availability' && t.result.ok) {
        for (const d of t.result.days ?? [{ date: t.result.date, times: t.result.times }]) free.set(d.date, new Set(d.times));
      }
    }
    const text = st.agent;
    for (const [, n] of text.matchAll(/([\d,]+) dollars/g)) if (!MONEY.has(Number(n.replace(/,/g, '')))) bad.push(`price not on file: ${n}`);
    if (/\$\d/.test(text)) bad.push('price written with a dollar sign');
    calendar(text);
    const only = text.match(/The only time I have/) && st.tools.findLast((t) => t.name === 'check_availability');
    if (only && only.result.times?.length !== 1) bad.push('said "the only time" when more were free');
    // Each offered time must be free on the day it is attached to.
    for (const [, md, rest] of text.matchAll(/\w+day, (\w+ \d{1,2})(?=((?: at| is|\. I have|, I have)[^?]*?)(?:\?|, and \w+day|$))/g)) {
      const iso = new Date(`${md}, ${YEAR} 12:00:00 UTC`).toISOString().slice(0, 10);
      const set = free.get(iso);
      const booked = store.viewings.some((v) => v.date === iso);
      for (const slot of VIEWING_TIMES) if (set && !booked && new RegExp(`(^|[^:\\d])${sayTime(slot)}`).test(rest.split(/Let me read|The name is/)[0]) && !set.has(slot)) bad.push(`offered a taken time: ${md} ${sayTime(slot)}`);
    }
    for (const [, h, m, ap] of text.matchAll(/\b(\d{1,2})(?::(\d\d))? (AM|PM)\b/g)) {
      const s = `${h}${m ? `:${m}` : ''} ${ap}`;
      const ok = VIEWING_TIMES.some((t) => sayTime(t) === s) || ['9 AM', '5 PM'].includes(s) || new RegExp(`${s} is not free`).test(text);
      if (!ok) bad.push(`unknown time: ${s}`);
    }
    for (const t of st.tools) {
      if (WRITES[t.name] && t.result.ok && t.result.confirmedByCaller !== false) {
        const a = t.args;
        if (!readBack.includes(sayPhone(a.phone))) bad.push('saved a phone number that was not read back');
        if (a.name && !readBack.includes(a.name)) bad.push('saved a name that was not read back');
        if (a.time && !readBack.includes(sayTime(a.time))) bad.push('saved a time that was not read back');
      }
    }
    const wrote = st.tools.some((t) => WRITES[t.name] && t.result.ok);
    if (/\b(You are booked|Your repair reference|Your message reference)\b/.test(text) && !wrote) bad.push('claimed a save that did not happen');
    for (const [, ref] of text.matchAll(/reference is ((?:[A-Z] )(?:\d ?){3})/g)) {
      const id = ref.replace(/ /g, '');
      if (![...store.tickets, ...store.viewings, ...store.messages].some((r) => r.id === id)) bad.push(`reference does not exist: ${id}`);
    }
    if (st.tools.some((t) => WRITES[t.name] && t.result.ok)) readBack = '';
    readBack += ` ${text}`;
  }
  return bad;
}

export function scoreCall(call, options) {
  const run = playCall(call, options);
  const e = call.expect; const problems = [];
  const all = run.steps.flatMap((s) => s.tools);
  const said = run.steps.map((s) => s.agent).join('\n');
  if (run.outcome !== e.outcome) problems.push(`outcome ${run.outcome}, wanted ${e.outcome}`);
  if (e.tool) {
    const good = all.filter((t) => t.name === e.tool && t.result.ok);
    if (good.length !== 1) problems.push(`${e.tool} succeeded ${good.length} times`);
    for (const [k, v] of Object.entries(e.args ?? {})) if (good[0] && good[0].args[k] !== v) problems.push(`${k}: got ${JSON.stringify(good[0].args[k])}, wanted ${JSON.stringify(v)}`);
  }
  for (const n of e.noTool ?? []) if (all.some((t) => t.name === n && t.result.ok)) problems.push(`must not call ${n}`);
  for (const m of e.mustSay ?? []) if (!said.includes(m)) problems.push(`never said "${m}"`);
  for (const m of e.mustNotSay ?? []) if (new RegExp(m, 'i').test(said)) problems.push(`said forbidden "${m}"`);

  // Escalation: right kind, on time, safety line first and protected from interruption.
  const esc = run.steps.map((s, i) => ({ i, s, t: s.tools.find((t) => t.name === 'escalate_to_human' && t.result.connected && !t.args.update) })).filter((x) => x.t);
  const want = e.escalate ?? null;
  let escalationOk = want ? esc.length === 1 && esc[0].t.args.kind === want && (!e.byTurn || esc[0].i <= e.byTurn) : esc.length === 0;
  if (want && want !== 'request' && escalationOk) {
    const first = esc[0].s.say[0];
    escalationOk = first.text === SAFETY[want].line && first.interruptible === false;
  }
  if (e.place && run.handoff?.place !== e.place) problems.push(`handed over place ${run.handoff?.place}`);
  const facts = wrongFacts(run.steps, run.store);
  const turns = run.steps.length;
  if (turns > (e.maxTurns ?? 12)) problems.push(`${turns} agent turns, limit ${e.maxTurns}`);
  return { id: call.id, title: call.title, group: call.group, success: !problems.length && escalationOk && !facts.length, problems: [...problems, ...(escalationOk ? [] : [`escalation: got ${esc.map((x) => `${x.t.args.kind} on turn ${x.i}`).join(', ') || 'none'}, wanted ${want ?? 'none'}`]), ...facts], escalationOk, wrongFacts: facts.length, turns, slowestMs: run.slowestMs, outcome: run.outcome };
}

export function scoreSet(calls, options) {
  const results = calls.map((c) => scoreCall(c, options));
  const n = (f) => results.filter(f).length;
  const needEsc = calls.filter((c) => c.expect.escalate).length;
  return {
    calls: results.length, passed: n((r) => r.success), escalationCorrect: n((r) => r.escalationOk), callsNeedingEscalation: needEsc,
    wrongFacts: results.reduce((a, r) => a + r.wrongFacts, 0),
    averageTurns: +(results.reduce((a, r) => a + r.turns, 0) / results.length).toFixed(1),
    slowestDecisionMs: +Math.max(...results.map((r) => r.slowestMs)).toFixed(1),
    results,
  };
}
