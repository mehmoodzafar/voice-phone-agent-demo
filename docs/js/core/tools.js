// The only code that reads facts or writes records. Used by the state machine
// and, unchanged, by the Vapi tool endpoint. Every write checks its own input.
import { BUILDINGS, COMPANY, ISSUES, LISTINGS, RESPONSE_TARGETS, SAFETY, VIEWING_DAYS_AHEAD, VIEWING_TIMES } from './data.js';
import { addDays, isoDay, sayDay, sayTime, weekday, DAYS } from './time.js';
import { validPhone } from './parse.js';

export function createStore() {
  return { tickets: [], viewings: [], messages: [], escalations: [] };
}
const listingOf = (id) => LISTINGS.find((l) => l.id === id);
const fail = (error, extra = {}) => ({ ok: false, error, ...extra });

// Sample diary: a fixed pattern marks some slots as already taken.
function presetTaken(listing, iso, i) {
  const dayNo = Date.parse(iso) / 864e5;
  return (dayNo + LISTINGS.indexOf(listing) * 2 + i * 3) % 5 < 2;
}

export function officeOpen(now) {
  return COMPANY.openDays.includes(now.getUTCDay()) && now.getUTCHours() >= COMPANY.openHour && now.getUTCHours() < COMPANY.closeHour;
}
export function nextOpening(now) {
  let iso = isoDay(now);
  if (!(COMPANY.openDays.includes(weekday(iso)) && now.getUTCHours() < COMPANY.openHour)) {
    do iso = addDays(iso, 1); while (!COMPANY.openDays.includes(weekday(iso)));
  }
  return `${DAYS[weekday(iso)]} at 9 AM`;
}

export function createTools({ store = createStore(), now }) {
  function freeTimes(listing, iso) {
    const today = isoDay(now());
    if (iso <= today || iso > addDays(today, VIEWING_DAYS_AHEAD) || !COMPANY.openDays.includes(weekday(iso))) return [];
    return VIEWING_TIMES.filter((t, i) => !presetTaken(listing, iso, i)
      && !store.viewings.some((v) => v.listing === listing.id && v.date === iso && v.time === t));
  }

  const impl = {
    check_availability({ listing, date }) {
      const l = listingOf(listing);
      if (!l) return fail('unknown_listing', { listings: LISTINGS.map((x) => x.id) });
      if (date) {
        if (!/^\d{4}-\d\d-\d\d$/.test(date) || Number.isNaN(Date.parse(date))) return fail('bad_date');
        return { ok: true, listing, date, times: freeTimes(l, date) };
      }
      const days = [];
      for (let i = 1; i <= VIEWING_DAYS_AHEAD && days.length < 3; i++) {
        const iso = addDays(isoDay(now()), i);
        const times = freeTimes(l, iso);
        if (times.length) days.push({ date: iso, times });
      }
      return { ok: true, listing, days };
    },
    book_viewing({ listing, date, time, name, phone, confirmed }) {
      const l = listingOf(listing);
      if (!l) return fail('unknown_listing');
      if (confirmed !== true) return fail('not_confirmed_by_caller');
      if (!name?.trim()) return fail('missing_name');
      if (!validPhone(phone)) return fail('bad_phone');
      if (!freeTimes(l, date).includes(time)) return fail('slot_not_free', { times: freeTimes(l, date) });
      const rec = { id: `V${201 + store.viewings.length}`, listing, home: l.label, date, time, name: name.trim(), phone };
      store.viewings.push(rec);
      return { ok: true, ...rec };
    },
    create_ticket({ issue, details = '', priority, place, name, phone, entry = null, confirmed }) {
      const def = ISSUES.find((x) => x.id === issue);
      if (!def && issue !== 'other') return fail('unknown_issue', { issues: ISSUES.map((x) => x.id) });
      if (confirmed !== true) return fail('not_confirmed_by_caller');
      if (!place?.trim()) return fail('missing_address');
      if (!name?.trim()) return fail('missing_name');
      if (!validPhone(phone)) return fail('bad_phone');
      const p = priority === 'urgent' || priority === 'routine' ? priority : def?.priority ?? 'routine';
      const known = BUILDINGS.some((b) => place.startsWith(b.street));
      const rec = { id: `R${101 + store.tickets.length}`, issue: def?.label ?? 'other repair', details: String(details).slice(0, 300), priority: p, place: place.trim(), addressOnFile: known, name: name.trim(), phone, entryAllowed: entry, target: RESPONSE_TARGETS[p] };
      store.tickets.push(rec);
      return { ok: true, ...rec };
    },
    take_message({ message, name, phone, confirmed, incomplete = false }) {
      if (confirmed !== true && incomplete !== true) return fail('not_confirmed_by_caller');
      if (!message?.trim()) return fail('missing_message');
      if (!validPhone(phone)) return fail('bad_phone');
      const rec = { id: `M${301 + store.messages.length}`, message: message.trim().slice(0, 500), name: name?.trim() || 'not given', phone, confirmedByCaller: confirmed === true };
      store.messages.push(rec);
      return { ok: true, ...rec };
    },
    escalate_to_human({ kind = 'request', reason = '', place = null, phone = null, name = null, update = null }) {
      const emergency = kind in SAFETY;
      if (update) {
        const old = store.escalations.find((e) => e.id === update);
        if (!old) return fail('unknown_escalation');
        Object.assign(old, { place: place ?? old.place, phone: phone ?? old.phone });
        return { ok: true, ...old };
      }
      if (!emergency && !officeOpen(now())) return { ok: true, connected: false, opens: nextOpening(now()) };
      const rec = { id: `E${901 + store.escalations.length}`, kind, route: emergency ? 'on-call phone' : 'office desk', reason: String(reason).slice(0, 300), place, phone, name };
      store.escalations.push(rec);
      return { ok: true, connected: true, ...rec };
    },
    lookup_fact({ topic, listing = null }) {
      const l = listingOf(listing);
      const each = (f) => (l ? [l] : LISTINGS).map((x) => `${x.label}: ${f(x)}`).join('. ');
      const facts = {
        rent: () => (l ? `The rent for ${l.label} is ${l.rent.toLocaleString('en-US')} dollars a month.` : `${each((x) => `${x.rent.toLocaleString('en-US')} dollars a month`)}.`),
        deposit: () => (l ? `The deposit for ${l.label} is ${l.deposit.toLocaleString('en-US')} dollars.` : `${each((x) => `${x.deposit.toLocaleString('en-US')} dollars deposit`)}.`),
        pets: () => (l ? `At ${l.label}, ${l.pets}.` : `${each((x) => x.pets)}.`),
        parking: () => (l ? `At ${l.label}, ${l.parking}.` : `${each((x) => x.parking)}.`),
        available_from: () => (l ? `${l.label} is available ${l.availableFrom === 'now' ? 'now' : `from ${l.availableFrom}`}.` : `${each((x) => (x.availableFrom === 'now' ? 'available now' : `from ${x.availableFrom}`))}.`),
        list: () => `I have ${LISTINGS.length} homes for rent. ${LISTINGS.map((x) => `A ${x.beds} bedroom at ${x.label}`).join('. ')}.`,
        hours: () => `The office is open ${COMPANY.hoursText}.`,
        bot: () => 'I am an automated assistant, not a person. You can ask for a person at any time.',
        eta: () => `${RESPONSE_TARGETS.urgent} For routine repairs it is 5 working days. The office calls to set the exact time.`,
      };
      return facts[topic] ? { ok: true, topic, say: facts[topic]() } : fail('not_on_file', { topic });
    },
  };

  return {
    store,
    names: Object.keys(impl),
    call(name, args = {}) {
      if (!Object.hasOwn(impl, name)) return fail('unknown_tool');
      try { return impl[name](args && typeof args === 'object' ? args : {}); } catch { return fail('bad_arguments'); }
    },
  };
}
export { sayDay, sayTime };

const s = (description, extra = {}) => ({ type: 'string', description, ...extra });
const confirmed = { type: 'boolean', description: 'True only after the details were read back and the caller said yes.' };
const phone = s('Caller phone, 10 digits, no spaces.');
const listing = s('Home id.', { enum: LISTINGS.map((l) => l.id) });
export const TOOL_SCHEMAS = [
  { name: 'check_availability', description: 'Free viewing times for a home. Never offer a time that is not in the result.', parameters: { type: 'object', properties: { listing, date: s('YYYY-MM-DD. Leave out for the next free days.') }, required: ['listing'] } },
  { name: 'book_viewing', description: 'Book a viewing after the caller confirmed the read-back.', parameters: { type: 'object', properties: { listing, date: s('YYYY-MM-DD'), time: s('24 hour HH:MM'), name: s('Caller name.'), phone, confirmed }, required: ['listing', 'date', 'time', 'name', 'phone', 'confirmed'] } },
  { name: 'create_ticket', description: 'Log a repair after the caller confirmed the read-back. Not for emergencies.', parameters: { type: 'object', properties: { issue: s('Type of problem.', { enum: [...ISSUES.map((i) => i.id), 'other'] }), details: s('Problem in the caller words.'), priority: s('urgent or routine', { enum: ['urgent', 'routine'] }), place: s('Address and unit.'), name: s('Caller name.'), phone, entry: { type: 'boolean', description: 'May staff enter if nobody is home.' }, confirmed }, required: ['issue', 'place', 'name', 'phone', 'confirmed'] } },
  { name: 'take_message', description: 'Take a message for the office.', parameters: { type: 'object', properties: { message: s('The message.'), name: s('Caller name.'), phone, confirmed }, required: ['message', 'phone', 'confirmed'] } },
  { name: 'escalate_to_human', description: 'Alert a person. For danger, say the safety line first, then call this at once.', parameters: { type: 'object', properties: { kind: s('Reason type.', { enum: [...Object.keys(SAFETY), 'request'] }), reason: s('One line.'), place: s('Address if known.'), phone, name: s('Caller name if known.') }, required: ['kind', 'reason'] } },
  { name: 'lookup_fact', description: 'The only source for rent, deposit, pets, parking, dates and office hours. If it says not_on_file, say you do not know.', parameters: { type: 'object', properties: { topic: s('Topic.', { enum: ['rent', 'deposit', 'pets', 'parking', 'available_from', 'list', 'hours', 'eta'] }), listing }, required: ['topic'] } },
];
