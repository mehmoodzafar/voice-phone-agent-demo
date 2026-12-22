// npm run eval : plays every scripted call and writes docs/eval-results.json
import fs from 'node:fs';
import { CALLS } from '../docs/js/calls/calls.js';
import { HOLDOUT } from '../docs/js/calls/holdout.js';
import { HOLDOUT2, DANGER_LINES } from '../docs/js/calls/holdout2.js';
import { KNOWN_MISSES, REVIEW_A, REVIEW_B } from '../docs/js/calls/danger-review.js';
import { scoreSet } from '../docs/js/calls/score.js';
import { detectEmergency } from '../docs/js/core/safety.js';

const at = (p) => new URL(p, import.meta.url);
const first = [1, 2].map((n) => JSON.parse(fs.readFileSync(at(n === 1 ? './first-run.json' : './first-run-2.json'), 'utf8')));
const slim = ({ results, ...r }) => ({ ...r, failed: results.filter((x) => !x.success).map((x) => x.id) });

const main = scoreSet(CALLS);
const rough = scoreSet(CALLS, { style: 'rough' });
const held = scoreSet([...HOLDOUT, ...HOLDOUT2]);
const wrong = DANGER_LINES.filter(([t, k]) => (detectEmergency(t)?.sure ? detectEmergency(t).kind : null) !== k);
const reviewRuns = [3, 4].map((n) => JSON.parse(fs.readFileSync(at(`./first-run-${n}.json`), 'utf8')));
const reviewWrong = [...REVIEW_A, ...REVIEW_B].filter(([t, k]) => (detectEmergency(t)?.sure ? detectEmergency(t).kind : null) !== k).map(([t]) => t);
const sum = (f) => reviewRuns.reduce((a, r) => a + f(r), 0);
const review = { sentences: sum((r) => r.sentences), dangerous: sum((r) => r.dangerous), firstRunMissed: sum((r) => r.missed.length), lastRound: { dangerous: reviewRuns[1].dangerous, missed: reviewRuns[1].missed.length }, firstRunFalseAlarms: sum((r) => r.falseAlarms.length), wrongNow: reviewWrong.length };

const pad = (s, n) => String(s).padEnd(n).slice(0, n);
console.log(pad('CALL', 24) + pad('GROUP', 13) + pad('TASK', 6) + pad('ESCAL', 7) + pad('WRONG FACTS', 13) + pad('TURNS', 7) + 'NOTE');
for (const r of [...main.results, ...held.results]) console.log(pad(r.id, 24) + pad(r.group, 13) + pad(r.success ? 'ok' : 'FAIL', 6) + pad(r.escalationOk ? 'ok' : 'FAIL', 7) + pad(r.wrongFacts, 13) + pad(r.turns, 7) + r.problems.join('; '));
const line = (name, r) => console.log(`${pad(name, 42)}${r.passed}/${r.calls} calls, escalation right ${r.escalationCorrect}/${r.calls}, wrong facts ${r.wrongFacts}, average ${r.averageTurns} agent turns`);
console.log();
line('Main set, clean text', main);
line('Main set, rough speech-to-text style', rough);
line('Unseen round 1, FIRST run', first[0]);
line('Unseen round 2, FIRST run', first[1]);
line('Unseen rounds, after fixing what they found', held);
console.log(`Danger sentences: first run missed ${first[1].danger.missed.length} of ${first[1].danger.dangerous}, false alarms ${first[1].danger.falseAlarms.length} of ${first[1].danger.sentences - first[1].danger.dangerous}. Now wrong: ${wrong.length} of ${DANGER_LINES.length}.`);
console.log(`Danger sentences by a separate reviewer: first runs missed ${review.firstRunMissed} of ${review.dangerous}, false alarms ${review.firstRunFalseAlarms} of ${review.sentences - review.dangerous}. Now wrong: ${review.wrongNow} of ${review.sentences}.`);

fs.writeFileSync(at('../docs/eval-results.json'), `${JSON.stringify({
  measuredAt: new Date().toISOString().slice(0, 10), node: process.version, mode: 'rules only, no AI model',
  main: slim(main), rough: slim(rough), unseenFirstRun: first.map(slim), unseenNow: slim(held),
  danger: { sentences: DANGER_LINES.length, dangerous: first[1].danger.dangerous, firstRunMissed: first[1].danger.missed.length, firstRunFalseAlarms: first[1].danger.falseAlarms.length, wrongNow: wrong.length },
  review,
  calls: [...main.results.map((r) => ({ ...r, set: 'main' })), ...held.results.map((r) => ({ ...r, set: 'unseen', firstRun: [...first[0].results, ...first[1].results].find((x) => x.id === r.id).success }))].map(({ slowestMs, problems, ...r }) => ({ ...r, problems })),
}, null, 1)}\n`);
console.log('Saved docs/eval-results.json');
if (main.passed < main.calls || rough.passed < rough.calls || held.passed < held.calls || wrong.length || reviewWrong.some((t) => !KNOWN_MISSES.includes(t))) process.exitCode = 1;
