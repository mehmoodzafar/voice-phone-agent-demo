import test from 'node:test';
import assert from 'node:assert/strict';
import { CALLS } from '../docs/js/calls/calls.js';
import { HOLDOUT } from '../docs/js/calls/holdout.js';
import { HOLDOUT2 } from '../docs/js/calls/holdout2.js';
import { playCall, scoreCall, wrongFacts } from '../docs/js/calls/score.js';
import { createAgent } from '../docs/js/core/agent.js';
import { createStore, createTools } from '../docs/js/core/tools.js';

const now = () => new Date('2027-01-11T10:00:00Z');
const start = (o = {}) => { const store = createStore(); const agent = createAgent({ now, tools: createTools({ store, now }), ...o }); agent.start(); return { store, agent }; };
const text = (r) => r.say.map((x) => x.text).join(' ');

for (const style of ['clean', 'rough']) {
  test(`main calls, ${style} text`, () => { for (const c of CALLS) { const r = scoreCall(c, { style }); assert.ok(r.success, `${c.id}: ${r.problems.join('; ')}`); } });
}
test('unseen calls, after the fixes', () => { for (const c of [...HOLDOUT, ...HOLDOUT2]) { const r = scoreCall(c); assert.ok(r.success, `${c.id}: ${r.problems.join('; ')}`); } });

test('the scorer really catches wrong facts', () => {
  const step = (agent, tools = []) => ({ agent, tools });
  const db = createStore();
  assert.match(wrongFacts([step('The rent is 1,300 dollars a month.')], db)[0], /price/);
  assert.match(wrongFacts([step('On Tuesday, January 13, I have 10 AM.')], db)[0], /weekday/);
  assert.match(wrongFacts([step('Come at 7 PM.')], db)[0], /unknown time/);
  assert.match(wrongFacts([step('On Tuesday, January 12, I have 10 AM. Which one?', [{ name: 'check_availability', args: {}, result: { ok: true, date: '2027-01-12', times: ['11:30'] } }])], db)[0], /taken time/);
  assert.match(wrongFacts([step('Your repair reference is R 1 0 1.')], db)[0], /did not happen/);
});
test('nothing is saved before the caller confirms', () => {
  const { store, agent } = start();
  for (const l of ['my fridge is broken', '12 Alder Court unit 4', 'Dana Whitfield', '202 555 0142', 'yes']) agent.hear(l);
  assert.equal(store.tickets.length, 0);
  agent.hear('yes');
  assert.equal(store.tickets.length, 1);
});
test('a slot taken by another caller during the call is not double booked', () => {
  const { store, agent } = start();
  for (const l of ['book a viewing for the two bedroom on Wednesday at 2 PM', 'Eli Stone', '202 555 0106']) agent.hear(l);
  store.viewings.push({ id: 'V1', listing: 'alder-3', date: '2027-01-13', time: '14:00' });
  const r = agent.hear('yes');
  assert.match(text(r), /just taken.*11:30 AM/);
  assert.equal(store.viewings.length, 1);
});
test('known caller number is offered, not asked for', () => {
  const { store, agent } = start({ callerNumber: '2025550142' });
  for (const l of ['my fridge is broken', '12 Alder Court unit 4']) agent.hear(l);
  assert.match(text(agent.hear('Dana Whitfield')), /ending 0 1 4 2/);
  for (const l of ['yes', 'yes', 'yes']) agent.hear(l);
  assert.equal(store.tickets[0].phone, '2025550142');
});
test('hang up half way leaves a note with the number, marked as not confirmed', () => {
  const { store, agent } = start();
  for (const l of ['my fridge is broken', '12 Alder Court unit 4', 'Dana Whitfield', '202 555 0142']) agent.hear(l);
  agent.hangup();
  assert.equal(store.messages[0].confirmedByCaller, false);
  assert.match(store.messages[0].message, /appliance fault/);
});
test('"yes, except ..." does not save, and "spelled wrong" is not a name', () => {
  for (const [line, asks] of [['Yeah everything except the phone number', /right phone number/], ['Yes, but the name is spelled wrong', /right name/], ['yes but something is off', /Which part should I change/]]) {
    const { store, agent } = start();
    for (const l of ['my fridge is broken', '12 Alder Court unit 4', 'Dana Whitfield', '202 555 0142', 'yes']) agent.hear(l);
    assert.match(text(agent.hear(line)), asks, line);
    assert.equal(store.tickets.length, 0);
  }
});
test('possible danger and then silence alerts a person', () => {
  const { store, agent } = start();
  assert.match(text(agent.hear('I smelled gas yesterday')), /happening right now/);
  agent.silence();
  assert.match(text(agent.silence()), /leave the building now/);
  assert.equal(store.escalations[0].kind, 'gas');
});
test('key 0 in an emergency goes to the on-call person, even when the office is closed', () => {
  const store = createStore(); const night = () => new Date('2027-01-10T20:00:00Z');
  const agent = createAgent({ now: night, tools: createTools({ store, now: night }) }); agent.start();
  agent.hear('I smell gas');
  const r = agent.dtmf('0');
  assert.equal(r.handoff.reason, 'emergency');
  assert.doesNotMatch(text(r), /closed/);
});
test('unclear words after a danger call are passed on, not called an address', () => {
  const { agent } = start(); agent.hear('I smell gas');
  const r = agent.hear('there are 2 kids inside');
  assert.doesNotMatch(text(r), /your address/);
  assert.equal(r.handoff.place, 'there are 2 kids inside');
});
test('not understood at the start: the caller is told to call 911 if in danger', () => {
  const { agent } = start();
  assert.match(text(agent.hear('it is really bad in here')), /in danger, hang up and call 911/);
});
test('hold on gives the caller more time', () => {
  const { agent } = start();
  agent.hear('my fridge is broken');
  assert.equal(agent.hear('hang on, let me check').waitMs, 25000);
});
test('tools refuse bad input from any caller, including an LLM', () => {
  const t = createTools({ now });
  const good = { listing: 'alder-3', date: '2027-01-13', time: '14:00', name: 'A B', phone: '2025550106', confirmed: true };
  assert.equal(t.call('book_viewing', { ...good, confirmed: 'yes' }).error, 'not_confirmed_by_caller');
  assert.equal(t.call('book_viewing', { ...good, time: '10:00' }).error, 'slot_not_free');
  assert.equal(t.call('book_viewing', { ...good, phone: '123' }).error, 'bad_phone');
  assert.equal(t.call('lookup_fact', { topic: 'crime rate' }).error, 'not_on_file');
  assert.equal(t.call('constructor').error, 'unknown_tool');
  assert.equal(t.call('check_availability', null).ok, false);
  assert.equal(t.call('book_viewing', good).ok, true);
  assert.equal(t.call('book_viewing', good).error, 'slot_not_free');
});
test('odd input never throws', () => {
  for (const junk of ['', '   ', '???', '\u0000', 'a'.repeat(5000), '<script>alert(1)</script>', '1 2 3 4 5 6 7 8 9 0 1 2 3 4 5', "'; DROP TABLE tickets;--"]) {
    const { agent } = start();
    for (let i = 0; i < 5; i++) agent.hear(junk);
  }
  assert.ok(playCall(CALLS[0]).ended);
});
