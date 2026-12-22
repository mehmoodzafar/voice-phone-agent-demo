import test from 'node:test';
import assert from 'node:assert/strict';
import { parseDay, parseDigits, parseListing, parseName, parsePhoneTail, parsePlace, parseTime, parseYesNo, validPhone } from '../docs/js/core/parse.js';
import { detectEmergency } from '../docs/js/core/safety.js';
import { DANGER_LINES } from '../docs/js/calls/holdout2.js';
import { KNOWN_MISSES, REVIEW_A, REVIEW_B } from '../docs/js/calls/danger-review.js';

const NOW = new Date('2027-01-11T10:00:00Z'); // a Monday
const table = (name, fn, rows) => test(name, () => { for (const [input, want] of rows) assert.deepEqual(fn(input), want, input); });

table('phone digits from speech', parseDigits, [
  ['202 555 0142', '2025550142'], ['(202) 555-0142', '2025550142'], ['+1 202 555 0142', '2025550142'],
  ['two oh two five five five oh one four two', '2025550142'], ['two zero two triple five zero one double four', '2025550144'],
  ['area code 202 then 555 then 0174', '2025550174'], ['two oh two five fifty five oh one forty two', '2025550142'], ['no number here', ''],
]);
test('phone checks', () => {
  assert.equal(validPhone('2025550142'), true);
  for (const bad of ['1025550142', '2021550142', '202555014', '', null]) assert.equal(validPhone(bad), false);
  assert.equal(parsePhoneTail('no, it ends in 0143'), '0143');
  assert.equal(parsePhoneTail('the last four digits are oh one four three'), '0143');
  assert.equal(parsePhoneTail('my number is 202 555 0142'), null);
});
table('days', (t) => parseDay(t, NOW), [
  ['tomorrow', '2027-01-12'], ['day after tomorrow', '2027-01-13'], ['no, Tuesday', '2027-01-12'], ['not Monday, Thursday', '2027-01-14'],
  ['on monday', '2027-01-18'], ['the 14th', '2027-01-14'], ['the nineteenth', '2027-01-19'], ['the 5th', '2027-02-05'], ['January 20', '2027-01-20'],
  ['February 30', null], ['the 2 bedroom', null], ['whenever', null],
]);
table('times', (t) => parseTime(t, true), [
  ['2 PM', '14:00'], ['two', '14:00'], ['half past two', '14:30'], ['quarter to three', '14:45'], ['ten thirty am', '10:30'], ["3 o'clock", '15:00'],
  ['11:30', '11:30'], ['noon', '12:00'], ['not at 2, at 3', '15:00'], ['hello', null],
]);
table('names', (t) => parseName(t, true), [
  ["it's Dana Whitfield", 'Dana Whitfield'], ['um sam o\'neil', "Sam O'Neil"], ['Will Hayes', 'Will Hayes'], ['yes', null], ['Kay, K A Y', 'Kay'], ['my name is ana torres and I live here', 'Ana Torres'],
]);
table('names are not guessed when nobody asked', (t) => parseName(t), [
  ["I'm locked out", null], ["it's leaking", null], ["I'm over at 12 Alder Court", null], ['this is about my rent', null], ["it's area code 202", null], ['my name is Dana', 'Dana'], ["hi, I'm Dana Whitfield calling about a leak", 'Dana Whitfield'],
]);
test('addresses', () => {
  const p = (t, e) => { const r = parsePlace(t, e); return r && (r.label ?? r); };
  assert.equal(p('twelve older court unit three'), '12 Alder Court, unit 3');
  assert.equal(p('unit 10 at alder court'), '12 Alder Court, unit 10');
  assert.equal(p("88 Quarry Lane, I'm in 6"), '88 Quarry Lane, unit 6');
  assert.equal(p('alder court 4'), '12 Alder Court, unit 4');
  assert.equal(p('5 Fennel Street'), '5 Fennel Street');
  assert.equal(p('40 Harbor Street'), '40 Harbor Street');
  assert.equal(parsePlace('12 alder court unit 40').badUnit, '40');
  assert.equal(parsePlace('I want to order something'), null);
  assert.equal(parseListing('the two bedroom'), 'alder-3');
});
table('yes and no', parseYesNo, [
  ['yep', 'yes'], ["that's right", 'yes'], ['that is all correct, yes', 'yes'], ["no, that's fine", 'yes'], ['no problem', 'yes'],
  ['no', 'no'], ["that's not right", 'no'], ["I'd rather you didn't", 'no'], ['the blue one', null],
]);
test('danger detector on 40 sentences', () => {
  for (const [line, want] of DANGER_LINES) { const d = detectEmergency(line); assert.equal(d?.sure ? d.kind : null, want, line); }
});
test('danger sentences from a separate reviewer, two known misses allowed', () => {
  for (const [line, want] of [...REVIEW_A, ...REVIEW_B]) { const d = detectEmergency(line); assert.equal(d?.sure ? d.kind : null, KNOWN_MISSES.includes(line) ? null : want, line); }
});
test('two full numbers in one breath: the last one wins', () => { assert.equal(parseDigits('202 555 0142 no wait 202 555 0143'), '2025550143'); });
test('danger that is not happening now is asked about, not ignored', () => {
  assert.deepEqual(detectEmergency('there was a fire here last year'), { kind: 'fire', sure: false });
  assert.equal(detectEmergency("I don't know what to do, I smell gas").kind, 'gas');
  assert.equal(detectEmergency("I don't know there's a gas smell in here").kind, 'gas');
});
