import test from 'node:test';
import assert from 'node:assert/strict';
import { TurnTaker, isEcho, speakMs } from '../docs/js/core/turns.js';
import { fakeClock } from './helpers.js';

const setup = () => {
  const clock = fakeClock(); const log = [];
  const tt = new TurnTaker({ clock, silenceMs: 7000, onSilence: () => log.push('silence'), stopSpeech: () => log.push('stopped') });
  return { clock, log, tt };
};
const LINE = 'A viewing at 12 Alder Court, on Thursday at 2 PM. Is that right?';

test('barge-in stops the voice and reports what the caller had heard', () => {
  const { clock, log, tt } = setup();
  tt.agentStarts(LINE); clock.tick(speakMs(LINE) / 2);
  const r = tt.callerPartial('no Tuesday');
  assert.equal(r.action, 'barge-in');
  assert.deepEqual(log, ['stopped']);
  assert.ok(r.heard.length > 10 && r.heard.length < LINE.length);
  assert.equal(tt.callerFinal('no Tuesday please').action, 'accept');
});
test('exact progress from the voice engine beats the estimate', () => {
  const { tt } = setup();
  tt.agentStarts(LINE); tt.agentProgress(9);
  assert.equal(tt.callerPartial('wait stop').heard, 'A viewing');
});
test('listening noises and the agent echo do not stop the voice', () => {
  const { log, tt } = setup();
  tt.agentStarts(LINE);
  assert.equal(tt.callerPartial('uh huh').why, 'backchannel');
  assert.equal(tt.callerPartial('twelve').why, 'too-short');
  assert.equal(tt.callerPartial('on thursday at 2 pm').why, 'echo');
  assert.deepEqual(log, []);
});
test('one urgent word is enough to interrupt', () => {
  const { log, tt } = setup();
  tt.agentStarts(LINE);
  assert.equal(tt.callerPartial('stop').action, 'barge-in');
  assert.deepEqual(log, ['stopped']);
});
test('a safety line cannot be interrupted, but the words are kept', () => {
  const { log, tt } = setup();
  tt.agentStarts('Please leave the building now.', { interruptible: false });
  assert.equal(tt.callerPartial('but my cat is inside').why, 'protected');
  assert.equal(tt.callerFinal('but my cat is inside').action, 'hold');
  assert.deepEqual(log, []);
  assert.equal(tt.agentEnds(), 'but my cat is inside');
});
test('a quick yes in the last second counts, an early one does not', () => {
  const { clock, tt } = setup();
  tt.agentStarts(LINE); tt.callerFinal('yes'); clock.tick(5000);
  assert.equal(tt.agentEnds(), null);
  tt.agentStarts(LINE); clock.tick(4000); tt.callerFinal('yes'); clock.tick(500);
  assert.equal(tt.agentEnds(), 'yes');
});
test('silence clock starts when the agent stops and resets when the caller talks', () => {
  const { clock, log, tt } = setup();
  tt.agentStarts(LINE); clock.tick(20000);
  assert.deepEqual(log, []);
  tt.agentEnds(); clock.tick(6000); tt.callerPartial('well I'); clock.tick(6000);
  assert.deepEqual(log, []);
  clock.tick(1500);
  assert.deepEqual(log, ['silence']);
  tt.agentStarts(LINE); tt.agentEnds(); tt.close(); clock.tick(60000);
  assert.deepEqual(log, ['silence']);
});
test('a caller repeating our words with a new number is not echo', () => {
  assert.equal(isEcho('the phone number is 2025550143', 'The phone number is 2 0 2, 5 5 5, 0 1 4 2.'), false);
  assert.equal(isEcho('12 alder court unit', 'For example, 12 Alder Court, unit 4.'), true);
});
