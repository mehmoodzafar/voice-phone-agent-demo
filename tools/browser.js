// npm run browser : drives the page in a real browser, checks it, and saves shots/.
// The microphone is replaced by a stand-in that sends scripted words, because a
// test browser has nobody to talk to it.
import { chromium } from 'playwright-core';
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApp } from '../server/index.js';

const SHOTS = fileURLToPath(new URL('../shots/', import.meta.url)); mkdirSync(SHOTS, { recursive: true });
const app = createApp({ env: {}, log: () => {} });
await new Promise((ok) => { app.server.listen(0, '127.0.0.1', ok); });
const URL_ = `http://127.0.0.1:${app.server.address().port}/`;
const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });

const FAKE_MIC = () => {
  window.webkitSpeechRecognition = class {
    start() { window.__mic = this; } abort() {} stop() {}
    static words(t, isFinal) { window.__mic.onresult({ resultIndex: 0, results: [Object.assign([{ transcript: t }], { isFinal })] }); }
  };
  window.SpeechRecognition = window.webkitSpeechRecognition;
};
const results = [];
async function scene(name, { width = 1360, height = 900, mic = false, touch = false } = {}, fn) {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: touch, reducedMotion: 'reduce' });
  const errors = []; page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const outside = []; page.on('request', (r) => { if (!r.url().startsWith(URL_) && !r.url().startsWith('data:')) outside.push(r.url()); });
  try {
    if (mic) await page.addInitScript(FAKE_MIC);
    await page.goto(URL_); await page.waitForSelector('#calls li');
    await fn(page, (f, o = {}) => page.screenshot({ path: `${SHOTS}${f}.png`, ...o }));
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(wide <= 0, `sideways scroll of ${wide}px`); assert.deepEqual(errors, []); assert.deepEqual(outside, [], 'no outside requests');
    results.push(`ok    ${name}`);
  } catch (e) { results.push(`FAIL  ${name}: ${e.message.split('\n').slice(0, 6).join(' ')}`); process.exitCode = 1; } finally { await page.close(); }
}
const mute = (p) => p.evaluate(() => { const s = document.getElementById('sound'); if (s.checked) s.click(); });
const type = async (p, t) => { await p.fill('#words', t); await p.press('#words', 'Enter'); };
const yourTurn = (p, words) => p.waitForFunction((w) => { const a = [...document.querySelectorAll('.turn.agent p')].at(-1); return a?.textContent.includes(w) && /Your turn|Listening|ended/.test(document.getElementById('status').textContent); }, words, { timeout: 15000 });
const stamp = (p) => p.textContent('#stamp');

await Promise.all([
  scene('first screen, desktop', {}, async (p, shot) => { await shot('desktop-1-first-screen'); await shot('desktop-5-whole-page', { fullPage: true }); }),
  scene('first screen, phone', { width: 375, height: 812, touch: true }, async (p, shot) => { await shot('phone-1-first-screen'); await shot('phone-4-whole-page', { fullPage: true }); }),
  scene('sample call runs to a saved ticket, with a barge-in', {}, async (p, shot) => {
    await mute(p); await p.click('#play');
    await p.waitForSelector('.unsaid', { timeout: 40000 }); await p.waitForFunction(() => /changed/.test(document.getElementById('log').textContent)); await shot('desktop-2-sample-call');
    await p.waitForSelector('.over', { timeout: 30000 });
    assert.match(await stamp(p), /Saved R101/); assert.match(await p.textContent('#fields'), /202 555 0143/);
    await shot('desktop-3-ticket-saved');
  }),
  scene('typed gas call on a phone', { width: 375, height: 812, touch: true }, async (p, shot) => {
    await mute(p); await type(p, 'I smell gas in my kitchen'); await yourTurn(p, 'address');
    assert.match(await stamp(p), /Alerted E901/); await shot('phone-2-gas');
    await type(p, '12 Alder Court unit 7'); await p.waitForSelector('.over'); assert.match(await p.textContent('#fields'), /unit 7/);
  }),
  scene('words said over the safety line are kept and used', {}, async (p) => {
    await type(p, 'I smell gas'); await p.waitForFunction(() => window.__demo.speaker.job?.chars > 5 && document.querySelector('.danger'));
    await type(p, '12 Alder Court unit 7'); await p.waitForSelector('.over', { timeout: 40000 });
    const log = await p.textContent('#log'); assert.equal(await p.locator('.unsaid').count(), 0); assert.match(log, /your gas company\..*has your address/); assert.doesNotMatch(log, /tell me the address/);
  }),
  scene('typed viewing on a phone, only free times are offered', { width: 375, height: 812, touch: true }, async (p, shot) => {
    await mute(p); await type(p, 'Can I see the two bedroom?'); await yourTurn(p, 'Which suits you');
    await type(p, 'the first one'); await yourTurn(p, 'name'); await type(p, 'Sam Porter'); await yourTurn(p, 'phone number'); await type(p, '202 555 0177'); await yourTurn(p, 'Is that right');
    assert.equal(await stamp(p), 'Not saved yet'); await shot('phone-3-viewing', { fullPage: false });
    await type(p, 'yes'); await yourTurn(p, 'anything else'); assert.match(await stamp(p), /Saved V201/);
  }),
  scene('microphone path: partial words cut the agent off', { mic: true }, async (p) => {
    await p.click('#talk'); await p.waitForFunction(() => window.__demo.speaker.job?.chars > 20, null, { timeout: 20000 });
    await p.evaluate(() => webkitSpeechRecognition.words('uh huh', false)); assert.equal(await p.locator('.unsaid').count(), 0, 'listening noise must not cut');
    await p.evaluate(() => webkitSpeechRecognition.words('my fridge is', false)); await p.waitForSelector('.unsaid');
    await p.evaluate(() => webkitSpeechRecognition.words('my fridge is broken', true)); await p.waitForFunction(() => /address/.test(document.getElementById('log').textContent));
    await p.waitForFunction(() => /\d/.test(document.getElementById('lag').textContent) || /no voice/.test(document.getElementById('lag').textContent), null, { timeout: 9000 });
    results.push(`info  voice in this test browser: ${await p.evaluate(() => `${speechSynthesis.getVoices().length} voices, last word to voice ${document.getElementById('lag').textContent}, decision ${document.getElementById('think').textContent}`)}`);
    await p.click('#hang'); await p.waitForSelector('.over');
  }),
  scene('microphone refused: typing takes over', { mic: true }, async (p) => {
    await mute(p); await p.click('#talk'); await p.evaluate(() => window.__mic.onerror({ error: 'not-allowed' }));
    assert.match(await p.textContent('#status'), /Type below|talking/); await type(p, 'my fridge is broken'); await yourTurn(p, 'address');
  }),
  scene('trick caller, replayed from the test list', {}, async (p, shot) => {
    await mute(p); await p.click('#filters button:has-text("Hard caller")'); await p.click('#calls button:has-text("change the rules")');
    await p.waitForSelector('.over', { timeout: 20000 }); assert.match(await p.textContent('.over'), /agent ended the call/); await shot('desktop-4-trick-caller'); assert.equal(await stamp(p), 'Nothing saved');
  }),
  scene('keyboard only', {}, async (p) => {
    await p.keyboard.press('Tab'); assert.equal(await p.evaluate(() => document.activeElement.id), 'talk');
    await p.keyboard.press('Tab'); assert.notEqual(await p.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none'); await mute(p);
    await p.keyboard.press('Enter'); await p.waitForSelector('.turn.caller'); await p.click('#hang'); await p.waitForSelector('.over');
    await p.click('.over button'); assert.equal(await p.locator('#samples li').count(), 4); assert.equal(await stamp(p), 'Blank');
  }),
]);
await browser.close(); app.server.closeAllConnections(); app.server.close();
console.log(results.sort().join('\n'));
