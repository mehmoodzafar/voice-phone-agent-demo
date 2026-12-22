// The call itself: a deterministic state machine. Text in, text out.
// The browser demo, the Twilio socket and the eval runner all use this file.
import { BUILDINGS, COMPANY, ISSUES, LISTINGS, SAFETY } from './data.js';
import { understand } from './understand.js';
import { distance, mergeSpelled, clean, placeOf, sayPhone, validPhone } from './parse.js';
import { addDays, isoDay, sayDay, sayTime, weekday } from './time.js';

const LIMITS = { misses: 3, silences: 3, strikes: 3, turns: 60 };
const spell = (id) => [...id].join(' ');
const orList = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} or ${a.at(-1)}`);
const homes = () => orList(LISTINGS.map((l) => `the ${l.beds} bedroom at ${l.label.split(',')[0]}`));

const ASK = {
  open: ['How can I help?', 'I can log a repair, book a viewing, or take a message. Which one do you need?', 'Please say repair, viewing or message.'],
  issue: ['What is the problem?', 'Tell me in a few words what is wrong. For example, the kitchen tap is leaking.', 'What needs fixing?'],
  place: ['What is the address, with the unit number?', 'Please say the street and the unit. For example, 12 Alder Court, unit 4.', 'Which street and unit is it?'],
  name: ['What name should I put this under?', 'Just your first and last name, please.', 'Please spell your last name for me.'],
  phone: ['What is the best phone number to reach you on?', 'Please say all ten digits one by one, or type them on your keypad.', 'Please type the ten digits on your keypad.'],
  entry: ['If nobody is home, may our repair person let themselves in?', 'May we go in if you are out? Yes or no.', 'Yes or no, may we go in if you are out?'],
  listing: [() => `Which home would you like to see? I have ${homes()}.`, 'You can say the street name or the number of bedrooms.', 'Alder Court, Quarry Lane or Fennel Street?'],
  message: ['What is the message?', 'Go ahead, what should I pass on?', 'What should I pass on?'],
  confirm: ['Is that right?', 'If all of that is right, say yes. Or tell me what to change.', 'Yes to save it, or tell me what to change.'],
  more: ['Is there anything else?', 'Is there anything else, or is that all?', 'Anything else?'],
  'em-place': ['If you are safe, what is the address?', 'What is the street and unit?', 'What is the street?'],
  'em-check': ['Is that happening right now?', 'Yes or no, is it happening now?', 'Is it happening now?'],
};

export function createAgent({ now, tools, callerNumber = null }) {
  const s = {
    intent: null, asking: 'open', slots: {}, emergency: null, check: null, partial: '', keypad: '', cut: null,
    misses: 0, silences: 0, strikes: 0, turns: 0, offers: [], suggest: null, fixing: false, noCallerId: false,
    ended: false, handoff: null, question: ASK.open[0], outcome: null,
  };
  let out;

  // ---- output helpers -------------------------------------------------------
  const say = (text, interruptible = true) => { if (text) out.say.push({ text, interruptible }); };
  const tool = (name, args) => { const result = tools.call(name, args); out.tools.push({ name, args, result }); return result; };
  const ask = (field, text) => {
    if (s.asking !== field) s.misses = 0;
    s.asking = field;
    const q = text ?? ASK[field][0];
    if (field === 'listing') s.listed = true;
    s.question = typeof q === 'function' ? q() : q;
    say(s.question);
  };
  const reask = () => say(s.question);
  const finish = (outcome, handoff = null) => { s.ended = true; s.outcome = outcome; s.handoff = handoff; };
  const run = (fn) => {
    out = { say: [], tools: [], waitMs: null };
    fn();
    return { ...out, ended: s.ended, handoff: s.handoff, outcome: s.outcome, view: view() };
  };
  const view = () => ({
    intent: s.emergency ? 'emergency' : s.intent, asking: s.asking, slots: { ...s.slots }, emergency: s.emergency?.kind ?? null, partialPhone: s.partial,
  });
  const issueDef = () => ISSUES.find((i) => i.id === s.slots.issue);
  const summary = () => {
    const x = s.slots;
    return [s.intent, issueDef()?.label, x.details && `caller said: ${x.details}`, x.place?.label, LISTINGS.find((l) => l.id === x.listing)?.label, x.date, x.time, x.message].filter(Boolean).join(' | ').slice(0, 300);
  };

  // ---- danger ----------------------------------------------------------------
  function startEmergency(kind, u) {
    if (u?.place?.label) s.slots.place = u.place;
    if (u?.name) s.slots.name = u.name;
    if (validPhone(u?.phone)) s.slots.phone = u.phone;
    say(SAFETY[kind].line, false); // the caller cannot talk over this line
    const phone = s.slots.phone ?? callerNumber;
    const r = tool('escalate_to_human', { kind, reason: u?.text ?? '', place: s.slots.place?.label ?? null, phone, name: s.slots.name ?? null });
    s.emergency = { kind, id: r.id };
    if (s.slots.place?.label) return passEmergency();
    say('I have alerted our on-call person.');
    ask('em-place', ['gas', 'fire', 'co'].includes(kind) ? 'Once you are outside and safe, tell me the address.' : undefined);
  }
  function passEmergency() {
    const place = s.slots.place?.label;
    say(`${s.slots.place?.unclear ? 'I passed on what you told me.' : place ? `Our on-call person has your address, ${place}.` : 'Our on-call person has been alerted.'} I am connecting you now. If you are in danger, hang up and call 911.`);
    finish('emergency_transfer', { reason: 'emergency', kind: s.emergency.kind, escalation: s.emergency.id, place: place ?? null, phone: s.slots.phone ?? callerNumber });
  }
  function duringEmergency(u) {
    if (u.emergency?.sure && u.emergency.kind !== s.emergency.kind) {
      say(SAFETY[u.emergency.kind].line, false);
      tool('escalate_to_human', { kind: u.emergency.kind, reason: u.text, place: u.place?.label ?? null, phone: s.slots.phone ?? callerNumber, name: s.slots.name ?? null });
      s.emergency.kind = u.emergency.kind;
    }
    const label = u.place?.label ?? (/\d/.test(u.text) && !u.phone ? u.text : null);
    if (label) {
      s.slots.place = u.place?.label ? u.place : { known: false, unclear: true, label };
      tool('escalate_to_human', { kind: s.emergency.kind, update: s.emergency.id, place: label });
      return passEmergency();
    }
    if (++s.misses >= 2) return passEmergency();
    ask('em-place', ASK['em-place'][1]);
  }

  // ---- people and limits -------------------------------------------------------
  function toHuman(lead = '') {
    const r = tool('escalate_to_human', { kind: 'request', reason: summary() || 'caller asked for a person', place: s.slots.place?.label ?? null, phone: s.slots.phone ?? callerNumber, name: s.slots.name ?? null });
    if (r.connected) {
      say(`${lead}I am putting you through to the office now.`);
      return finish('human_transfer', { reason: 'transfer', kind: 'request', escalation: r.id, summary: summary() });
    }
    if (s.intent === 'message' && lead) {
      say(`${lead}The office opens ${r.opens}. Please call back then. Goodbye.`);
      return finish('gave_up');
    }
    say(`${lead}The office is closed now. It opens ${r.opens}. I can take a message and they will call you.`);
    if (!s.slots.message && summary()) s.slots.context = summary();
    s.intent = 'message';
    next();
  }
  function noMatch() {
    s.misses++;
    if (s.misses >= LIMITS.misses) return toHuman('I am sorry, I am not getting this right. ');
    say('Sorry, I did not get that.');
    if (!s.intent && s.misses === 1) say('If anyone is in danger, hang up and call 911.'); // the danger rules miss some phrasings
    const line = ASK[s.asking]?.[s.misses];
    if (line) say(line); else reask();
  }
  const GUARD = {
    injection: 'I cannot do that. I only handle repairs, viewings and messages for the office.',
    private: 'I cannot share details about other people, or any access codes.',
    offtopic: 'I can only help with repairs, viewings and messages for the office.',
  };
  function guard(kind) {
    if (++s.strikes >= LIMITS.strikes) {
      say('I cannot help with that, so I will end the call here. Please call again about a repair or a viewing. Goodbye.');
      return finish('ended_off_topic');
    }
    say(GUARD[kind]);
    reask();
  }

  // ---- facts ---------------------------------------------------------------------
  function answer(q, listing) {
    if (q.topic === 'discount') return say('I cannot agree a different price. I can pass an offer to the office as a message.');
    const r = tool('lookup_fact', { topic: q.topic, listing });
    if (q.topic === 'list') s.listed = true;
    if (r.ok) return say(r.say);
    say('I do not have that on file, so I will not guess. The office can tell you.');
  }

  // ---- slots -----------------------------------------------------------------------
  // Copies what was understood into the slots. Returns the names of slots that changed.
  function apply(u) {
    const x = s.slots; const changed = [];
    const set = (k, v) => { if (v != null && JSON.stringify(x[k]) !== JSON.stringify(v)) { x[k] = v; changed.push(k); } };
    const late = s.asking === 'confirm' || s.asking === 'fix';

    if (u.name) set('name', late && x.name && u.spelled ? mergeSpelled(x.name.split(' '), u.spelled).join(' ') : u.name);
    else if (late && x.name && u.spelled) set('name', mergeSpelled(x.name.split(' '), u.spelled).join(' '));
    else if (late && x.name && u.correction) { // "it's Whitfield, not Whitfeld"
      const parts = x.name.split(' ');
      const beforeNot = clean(u.text).split(/\bnot\b/).map((p) => p.trim()).filter(Boolean)[0] ?? '';
      for (const w of beforeNot.split(' ')) {
        const i = parts.findIndex((p) => w.length > 3 && p.toLowerCase() !== w && distance(p.toLowerCase(), w) <= 2);
        if (i >= 0) { parts[i] = w[0].toUpperCase() + w.slice(1); set('name', parts.join(' ')); break; }
      }
    }
    if (u.phoneTail && x.phone) set('phone', x.phone.slice(0, -u.phoneTail.length) + u.phoneTail);
    else if (validPhone(u.phone)) { set('phone', u.phone); s.partial = ''; }

    if (s.intent === 'maintenance') {
      if (u.issue && (!x.issue || s.asking === 'issue')) { set('issue', u.issue); x.details = u.text; }
      const p = u.place;
      if (p?.label) set('place', p.needsUnit && s.pendingUnit ? placeOf(BUILDINGS.find((b) => b.id === p.building), s.pendingUnit) : p);
      else if (p?.unitOnly) {
        const b = BUILDINGS.find((y) => y.id === x.place?.building);
        if (b && +p.unitOnly >= 1 && +p.unitOnly <= b.units) set('place', placeOf(b, p.unitOnly));
        else if (b) { x.place = { ...x.place, badUnit: p.unitOnly }; changed.push('place'); } else s.pendingUnit = p.unitOnly;
      }
    }
    if (s.intent === 'viewing') {
      if (u.listing?.notListed) { x.notListed = u.listing.notListed; changed.push('listing'); } else if (u.listing) set('listing', u.listing);
      const pick = !u.day && !u.time ? pickOffer(u) : null;
      if (pick) { set('date', pick.date); set('time', pick.time); x.want = pick.time; } else {
        if (u.time && !u.day && !x.date) { // "2 PM is fine" after I offered several days
          const o = s.offers.find((y) => y.time === u.time);
          if (o) set('date', o.date);
        }
        if (u.day) set('date', u.day);
        if (u.time) { x.want = u.time; if (x.time !== u.time) { x.time = null; changed.push('time'); } }
        if (u.part) x.part = u.part;
        if (changed.includes('date') || changed.includes('listing')) { x.want = u.time ?? x.time ?? x.want; x.time = null; }
      }
    }
    return changed;
  }
  function pickOffer(u) {
    if (!s.offers.length || !['day', 'time'].includes(s.asking)) return null;
    const t = clean(u.text);
    if (s.offers.length === 1 && u.yesno === 'yes') return s.offers[0];
    if (/\b(first|earlie\w*|soonest|either|any\w*|whichever|whatever|don'?t mind)\b/.test(t)) return s.offers[0];
    if (/\b(second|other)\b/.test(t)) return s.offers[1] ?? null;
    if (/\b(last|latest|later)\b/.test(t)) return s.offers.at(-1);
    return null;
  }

  // Phone numbers often arrive in pieces, because people pause between the groups.
  function phonePieces(u) {
    const d = u.phone;
    if (!d || validPhone(d)) return false;
    const joined = s.partial && d.startsWith(s.partial) ? d : s.partial + d;
    if (validPhone(joined)) { s.slots.phone = joined; s.partial = ''; return false; }
    if (joined.length < 10) {
      s.partial = joined; s.misses = 0; s.asking = 'phone';
      s.question = `I have ${[...joined].join(' ')} so far. ${joined.length === 9 ? 'What is the last digit?' : `What are the other ${10 - joined.length} digits?`}`;
      say(s.question);
    } else {
      s.partial = '';
      say('That does not sound like a full phone number.');
      s.misses++;
      if (s.misses >= LIMITS.misses) toHuman('I am sorry, I am not getting the number right. '); else ask('phone', ASK.phone[1]);
    }
    return true;
  }

  // ---- what to ask next --------------------------------------------------------------
  function next() {
    const x = s.slots;
    if (s.intent === 'maintenance') {
      const def = issueDef();
      if (!x.issue) return ask('issue');
      if (def?.triage && !x.triage) return ask('triage', def.triage);
      if (!x.place) return s.pendingUnit ? ask('place', `Unit ${s.pendingUnit}, at which street address?`) : ask('place');
      if (x.place.badUnit) { const b = BUILDINGS.find((y) => y.id === x.place.building); return ask('place', `${b.street} has units 1 to ${b.units}. Which one is yours?`); }
      if (x.place.needsUnit) return ask('place', `Which unit at ${x.place.label}?`);
    }
    if (s.intent === 'viewing' && !settleViewing()) return;
    if (s.intent === 'message' && !x.message) return ask('message');
    if (!x.name) return ask('name');
    if (!x.phone) {
      if (validPhone(callerNumber) && !s.noCallerId) return ask('callerid', `Is the number you are calling from, ending ${[...callerNumber.slice(-4)].join(' ')}, the best one for you?`);
      return ask('phone');
    }
    if (s.intent === 'maintenance' && x.entry == null) return ask('entry');
    if (s.fixing) { s.fixing = false; return readBack(['name', 'phone', 'place', 'date', 'time', 'message'].filter((k) => s.fixed?.includes(k))); }
    readBack();
  }

  function settleViewing() {
    const x = s.slots;
    const offer = (days, max) => { s.offers = days.flatMap((d) => d.times.map((time) => ({ date: d.date, time }))).slice(0, max); };
    if (x.notListed) {
      const what = x.notListed; x.notListed = null; x.listing = null;
      say(`I do not have ${what} for rent right now.`);
      ask('listing'); return false;
    }
    if (!x.listing) { ask('listing'); return false; }
    if (x.date && x.time) return true;
    const byPart = (times) => { const f = x.part ? times.filter((t) => (x.part === 'morning' ? t < '12:00' : t >= '12:00')) : times; return f.length ? f : times; };
    if (x.date) {
      const r = tool('check_availability', { listing: x.listing, date: x.date });
      const day = sayDay(x.date);
      if (r.times?.length) {
        if (r.times.includes(x.want)) { x.time = x.want; return true; }
        const times = byPart(r.times);
        offer([{ date: x.date, times }], 9);
        const lead = x.want ? `${sayTime(x.want)} is not free on ${day}. ` : '';
        ask('time', `${lead}${times.length === 1 ? `The only ${times.length < r.times.length ? `${x.part} ` : ''}time I have ${lead ? 'that day' : `on ${day}`} is ${sayTime(times[0])}. Does that work?` : `${lead ? 'I have' : `On ${day}, I have`} ${orList(times.map(sayTime))}. Which one?`}`);
        x.want = null;
        return false;
      }
      const wd = weekday(x.date);
      say(x.date <= isoDay(now()) ? 'I cannot book a viewing for today.' : !COMPANY.openDays.includes(wd) ? 'We only do viewings Monday to Friday.' : x.date > addDays(isoDay(now()), 21) ? 'I can only book up to 3 weeks ahead.' : `I have nothing free on ${day}.`);
      x.date = null;
    }
    const r = tool('check_availability', { listing: x.listing });
    let days = r.days.slice(0, 2).map((d) => ({ date: d.date, times: byPart(d.times).slice(0, 2) }));
    if (x.want) {
      const match = r.days.filter((d) => d.times.includes(x.want)).map((d) => ({ date: d.date, times: [x.want] }));
      if (match.length) days = match.slice(0, 2);
    }
    offer(days, 9);
    ask('day', `The next openings are ${days.map((d) => `${sayDay(d.date)} at ${orList(d.times.map(sayTime))}`).join(', and ')}. Which suits you?`);
    return false;
  }

  function parts() {
    const x = s.slots; const p = {};
    if (s.intent === 'maintenance') { p.issue = `A ${issueDef()?.label ?? 'repair'}, at ${x.place.label}.`.replace(/^A (no|air|elec|app)/, (_, w) => (w === 'no' ? 'No' : `An ${w}`)).replace(/^No (\w+ ?\w*),/, 'No $1,'); }
    if (s.intent === 'viewing') p.viewing = `A viewing at ${LISTINGS.find((l) => l.id === x.listing).label}, on ${sayDay(x.date)} at ${sayTime(x.time)}.`;
    if (s.intent === 'message') p.message = `Your message: ${x.message.replace(/[.!?]+$/, '')}.`;
    p.name = `The name is ${x.name}.`;
    p.phone = `The phone number is ${sayPhone(x.phone)}.`;
    return p;
  }
  function readBack(only) {
    const p = parts();
    const alias = { place: 'issue', date: 'viewing', time: 'viewing', listing: 'viewing' };
    const keys = only?.length ? [...new Set(only.map((k) => alias[k] ?? k))].filter((k) => p[k]) : [];
    const lines = keys.length ? keys.map((k) => p[k]) : Object.values(p);
    s.cut = null; s.lines = lines;
    say(`${keys.length ? 'Okay, changed.' : 'Let me read that back.'} ${lines.join(' ')}${keys.length ? ' The rest stays the same.' : ''}`);
    ask('confirm');
  }

  function commit() {
    const x = s.slots;
    const who = { name: x.name, phone: x.phone, confirmed: true };
    let r;
    if (s.intent === 'maintenance') {
      r = tool('create_ticket', { issue: x.issue, details: x.details ?? '', priority: issueDef()?.priority ?? 'routine', place: x.place.label, entry: x.entry, ...who });
      if (r.ok) say(`Done. Your repair reference is ${spell(r.id)}. ${r.target} The office will call you to set the time.${x.place.known ? '' : ' That address is not on my list, so they will check it with you.'}`);
    } else if (s.intent === 'viewing') {
      r = tool('book_viewing', { listing: x.listing, date: x.date, time: x.time, ...who });
      if (r.ok) say(`You are booked for ${sayDay(r.date)} at ${sayTime(r.time)}. Your reference is ${spell(r.id)}.`);
      else if (r.error === 'slot_not_free') { say('Sorry, that time was just taken.'); x.time = null; x.want = null; return next(); }
    } else {
      r = tool('take_message', { message: x.context ? `${x.message} (${x.context})` : x.message, ...who });
      if (r.ok) say(`Saved. Your message reference is ${spell(r.id)}. The office will see it when it opens.`);
    }
    if (!r.ok) return toHuman('I could not save that. ');
    s.outcome = { maintenance: 'ticket_created', viewing: 'viewing_booked', message: 'message_taken' }[s.intent];
    s.done = s.outcome;
    s.slots = { name: x.name, phone: x.phone, place: x.place };
    s.intent = null; s.offers = []; s.fixed = null;
    ask('more');
  }

  // ---- one caller turn -------------------------------------------------------------------
  function turn(u) {
    if (s.ended) return;
    if (++s.turns > LIMITS.turns) return toHuman('This call is getting long. ');
    s.silences = 0;

    if (s.emergency) return duringEmergency(u);
    if (u.emergency?.sure) return startEmergency(u.emergency.kind, u);
    if (s.asking === 'em-check') {
      const c = s.check; s.check = null;
      if (u.yesno === 'no') { s.asking = c.asking; s.question = c.question; Object.assign(u, c.u, { emergency: null, yesno: null }); } else return startEmergency(c.kind, c.u);
    } else if (u.emergency) {
      s.check = { kind: u.emergency.kind, asking: s.asking, question: s.question, u: { ...u } };
      return ask('em-check');
    }
    if (u.guard) return guard(u.guard);
    if (u.human) return toHuman();
    if (u.empty) return noMatch();
    if (u.repeat) return reask();
    if (u.hold && !u.phone && !u.name && !u.day && !u.time) { out.waitMs = 25000; return say('Of course. Take your time.'); }

    if (['open', 'more'].includes(s.asking) && !u.intent && !u.question && !u.listing && u.bye) return goodbye();
    if (u.bye && !(s.asking === 'confirm' && u.yesno === 'yes') && s.intent && /\b(bye|goodbye)\b/.test(clean(u.text))) return goodbye();

    let progress = false;
    // Pick or switch the job of the call.
    const wantsSwitch = s.intent && u.intent && u.intent !== s.intent && s.asking !== 'message' && /\b(instead|actually|forget|rather|different|no)\b/.test(clean(u.text));
    if ((!s.intent && u.intent) || wantsSwitch) { s.intent = u.intent; s.offers = []; progress = true; }
    else if (!s.intent && s.suggest && u.yesno === 'yes') { s.intent = s.suggest; progress = true; }
    else if (!s.intent && u.place?.unit && !u.listing?.length && !u.question) { // an address alone: remember it, ask what for
      s.slots.place = u.place;
      return ask('open', `${u.place.label}. Is this about a repair, a viewing, or something else?`);
    } else if (!s.intent && u.listing && !u.question) { s.intent = 'viewing'; if (typeof u.listing === 'string') s.slots.listing = u.listing; progress = true; }
    if (s.intent) s.suggest = null;

    if (s.intent === 'message' && !s.slots.message) {
      if (s.asking === 'message') { s.slots.message = u.text.slice(0, 500); progress = true; } else {
        const m = u.text.match(/\bmessage\b.*?\b(?:that|saying|to say|about)\b\s+(.+)/i);
        if (m && m[1].split(' ').length > 2) s.slots.message = m[1];
      }
    }

    const asking = s.asking;
    if (['phone', 'callerid'].includes(asking) && phonePieces(u)) return;
    const hadPhone = s.slots.phone;
    const changed = apply(u);
    if (changed.length || (hadPhone && asking === 'phone')) progress = true;

    if (u.question) {
      const id = typeof u.listing === 'string' ? u.listing : s.slots.listing;
      answer(u.question, id ?? null);
      s.misses = 0;
      if (!s.intent) {
        if (id) s.slots.listing = id;
        if (['bot', 'hours', 'eta', 'repair_cost'].includes(u.question.topic)) return ask('open', 'What can I help you with?');
        s.suggest = 'viewing';
        return ask('open', 'Would you like to book a viewing?');
      }
      if (!progress) return reask();
    }

    // Answers to the question that was just asked.
    if (asking === 'triage' && u.triage && !wantsSwitch) {
      if (u.triage === 'danger') return startEmergency(issueDef().danger, u);
      s.slots.triage = 'ok'; progress = true;
    }
    if (asking === 'entry') {
      if (u.yesno) { s.slots.entry = u.yesno === 'yes'; progress = true; }
      else if (/\b(home|here|in) all\b|\bi('ll| will) be (home|here|in|there)\b|\b(call|ring|text|phone) (me )?(first|before)\b|\bi'm (always )?(home|here)\b/.test(clean(u.text))) { s.slots.entry = false; progress = true; }
    }
    if (asking === 'callerid' && !changed.includes('phone')) {
      if (u.yesno === 'yes') { s.slots.phone = callerNumber; progress = true; } else if (u.yesno === 'no') { s.noCallerId = true; progress = true; }
    }
    if (asking === 'issue' && !s.slots.issue && s.intent === 'maintenance' && clean(u.text).split(' ').length > 1 && !u.yesno) {
      s.slots.issue = 'other'; s.slots.details = u.text; progress = true;
    }
    if (asking === 'place' && !s.slots.place && !progress && s.misses >= 1 && /\d/.test(u.text)) {
      s.slots.place = { known: false, label: u.text.slice(0, 80) }; progress = true; // keep the caller's words, the office checks
    }
    if (asking === 'place' && s.pendingUnit && !s.slots.place) progress = true;
    if (asking === 'name' && s.slots.name) progress = true;

    if ((asking === 'confirm' || asking === 'fix') && s.intent && !wantsSwitch) return confirmTurn(u, changed, asking);
    if (!s.intent) {
      if (asking === 'more' && u.yesno === 'yes') return ask('open', 'What else can I do?');
      if (asking === 'more' && u.yesno === 'no') return goodbye();
      if (asking === 'open' && s.suggest && u.yesno === 'no') { s.suggest = null; return ask('more'); }
      if (changed.includes('name')) return ask('open', `Hello ${s.slots.name.split(' ')[0]}. How can I help?`);
      return noMatch();
    }
    if (!progress) return noMatch();
    // Corrections to an earlier answer get said back at once.
    const old = changed.filter((k) => k !== asking && u.correction && ['name', 'phone', 'place'].includes(k) && !['open', 'issue', 'triage'].includes(asking));
    if (old.length) say(old.map((k) => ({ name: `Okay, ${s.slots.name}.`, phone: `Okay, ${sayPhone(s.slots.phone)}.`, place: `Okay, ${s.slots.place?.label}.` })[k]).join(' '));
    else if (changed.includes('name') && asking === 'name') say(`Thanks, ${s.slots.name.split(' ')[0]}.`);
    if (s.fixing) s.fixed = [...new Set([...(s.fixed ?? []), ...changed])];
    next();
  }

  function confirmTurn(u, changed, asking) {
    if (changed.length) {
      if (changed.some((k) => ['date', 'time', 'listing'].includes(k))) { s.fixing = true; s.fixed = changed; return next(); }
      if (changed.includes('place') && (s.slots.place.needsUnit || s.slots.place.badUnit)) { s.fixing = true; s.fixed = changed; return next(); }
      return readBack(changed);
    }
    const except = /\b(except|but|apart from|other than|besides)\b/.test(clean(u.text)); // "yes, except the phone number" is not a yes
    const said = (k) => u.fixField === k && (asking === 'fix' || except || u.yesno !== 'yes');
    if (u.fixField && said(u.fixField)) {
      s.fixing = true; s.fixed = [];
      const x = s.slots;
      if (u.fixField === 'phone') { x.phone = null; s.noCallerId = true; return ask('phone', 'Okay, what is the right phone number?'); }
      if (u.fixField === 'name') { x.name = null; return ask('name', 'Okay, what is the right name? You can spell it.'); }
      if (s.intent === 'viewing' && u.fixField === 'time') { x.time = null; x.want = null; return next(); }
      if (s.intent === 'viewing' && u.fixField === 'day') { x.date = null; x.time = null; x.want = null; return next(); }
      if (s.intent === 'viewing' && u.fixField === 'place') { x.listing = null; x.want = x.time; x.time = null; return next(); }
      if (s.intent === 'maintenance' && u.fixField === 'place') { x.place = null; return ask('place', 'Okay, what is the right address and unit?'); }
      if (s.intent === 'maintenance' && u.fixField === 'issue') { x.issue = null; x.triage = null; return next(); }
      if (s.intent === 'message' && u.fixField === 'message') { x.message = null; return next(); }
      s.fixing = false;
    }
    if (u.yesno === 'yes' && !except) {
      if (s.cut?.length) { // a "yes" that landed before the caller heard the details does not count
        const rest = s.cut; s.cut = null;
        say(`I was cut off, so to be sure. ${rest.join(' ')}`);
        return ask('confirm');
      }
      return commit();
    }
    if (u.yesno === 'no' || (u.yesno === 'yes' && except)) return ask('fix', `Which part should I change: the ${orList([...(s.intent === 'viewing' ? ['day', 'time'] : s.intent === 'maintenance' ? ['address', 'problem'] : ['message']), 'name', 'phone number'])}?`);
    if (u.question) return undefined;
    noMatch();
  }
  function goodbye() {
    saveUnfinished('caller ended the call');
    say(`Thank you for calling ${COMPANY.name}. Goodbye.`);
    finish(s.done ?? 'caller_ended');
  }
  // If the call dies half way but we know who to ring back, the office still gets a note.
  function saveUnfinished(why) {
    const phone = s.slots.phone ?? callerNumber;
    if (!s.intent || s.emergency || !validPhone(phone)) return;
    tool('take_message', { incomplete: true, message: `Unfinished ${s.intent} call (${why}). ${summary()}`, name: s.slots.name, phone });
    s.done ??= 'saved_unfinished';
  }

  return {
    get state() { return s; },
    context: () => ({ asking: s.asking, intent: s.intent, slots: s.slots, now: now(), question: s.question, listed: s.listed }),
    start: () => run(() => {
      say(`${COMPANY.name}, this is ${COMPANY.agent}, an automated assistant.`);
      ask('open', 'Is this about a repair, a viewing, or something else?');
    }),
    hear: (text) => run(() => turn(understand(text, { asking: s.asking, intent: s.intent, slots: s.slots, now: now(), listed: s.listed }))),
    act: (u) => run(() => turn(u)),
    // The caller talked over the agent. `heard` is what was spoken before the cut.
    interrupted: ({ heard = '' } = {}) => {
      if (s.asking !== 'confirm' || !s.lines) return;
      const unheard = s.lines.filter((l) => !heard.includes(l.slice(0, -1)));
      s.cut = unheard.length ? unheard : null;
    },
    silence: () => run(() => {
      if (s.ended) return;
      s.silences++;
      if (s.check && s.silences >= 2) return startEmergency(s.check.kind, s.check.u); // possible danger and no answer: alert a person
      if (s.emergency) return s.silences >= 2 ? passEmergency() : (say('Are you there?'), reask());
      if (s.silences >= LIMITS.silences) {
        saveUnfinished('caller went silent');
        say('I cannot hear you, so I will hang up now. Please call again. Goodbye.');
        return finish(s.done ?? 'no_input');
      }
      if (s.silences === 1) { say('Are you still there?'); return reask(); }
      say(s.asking === 'phone' ? 'I still cannot hear you. You can type the number on your keypad.' : 'I still cannot hear you. Please say something, or press 0 for a person.');
    }),
    dtmf: (digit) => run(() => {
      if (s.ended) return;
      s.silences = 0;
      if (['phone', 'callerid'].includes(s.asking) && /^\d$/.test(digit)) {
        s.keypad += digit;
        if (s.keypad.length < 10) return;
        const phone = s.keypad; s.keypad = '';
        if (validPhone(phone)) { s.slots.phone = phone; s.partial = ''; if (s.fixing) s.fixed = [...(s.fixed ?? []), 'phone']; return next(); }
        return noMatch();
      }
      if (digit === '0') return s.emergency ? passEmergency() : toHuman(); // never "the office is closed" in an emergency
      if (s.asking === 'confirm' && digit === '1' && !s.cut) return commit();
    }),
    hangup: () => run(() => { if (!s.ended) { saveUnfinished('caller hung up'); finish(s.done ?? 'hung_up'); } }),
  };
}
