// Turns messy speech-to-text into values. Pure functions, no state.
import { BUILDINGS, LISTINGS } from './data.js';
import { DAYS, MONTHS, addDays, isoDay, weekday } from './time.js';

const ONES = { zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19 };
const TENS = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORDINALS = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11, twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19, twentieth: 20, thirtieth: 30 };

export function clean(raw) {
  return String(raw).slice(0, 600).toLowerCase().replace(/[’`]/g, "'").replace(/[“”"]/g, ' ')
    .replace(/\b(\w)\.(\w)\.?(?=\s|$)/g, '$1$2') // p.m. -> pm
    .replace(/[^a-z0-9':/#$.\- ]+/g, ' ').replace(/\.(?=\s|$)/g, ' ')
    .replace(/\b(um+|uh+(?! huh)|erm*|hmm+|mm+(?! hmm))\b/g, ' ').replace(/\s+/g, ' ').trim();
}

// "twelve alder court unit three" -> "12 alder court unit 3"
export function numberise(text) {
  return text.replace(/-/g, ' ')
    .replace(/\b(twenty|thirty) (first|second|third|fourth|fifth|sixth|seventh|eighth|ninth)\b/g, (_, t, o) => TENS[t] + ORDINALS[o])
    .replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety) (one|two|three|four|five|six|seven|eight|nine)\b/g, (_, t, o) => TENS[t] + ONES[o])
    .replace(/[a-z]+/g, (w) => (w in ONES ? ONES[w] : w in TENS ? TENS[w] : w in ORDINALS && w !== 'second' ? ORDINALS[w] : w));
}

export function parseDigits(raw) {
  const words = clean(raw).replace(/[-./()]/g, ' ').replace(/\+/g, '').split(' ');
  const runs = [''];
  let repeat = 1;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    let out = null;
    if (/^\d+$/.test(w)) out = w;
    else if (w === 'oh' || w === 'o' || w === 'zero') out = '0';
    else if (w === 'double') { repeat = 2; continue; }
    else if (w === 'triple') { repeat = 3; continue; }
    else if (w === 'hundred' && /[1-9]$/.test(runs.at(-1))) out = '00';
    else if (w in TENS) {
      const next = ONES[words[i + 1]];
      if (next >= 1 && next <= 9) { out = String(TENS[w] + next); i++; } else out = String(TENS[w]);
    } else if (w in ONES) out = String(ONES[w]);
    if (out !== null) { runs[runs.length - 1] += out.repeat(out.length === 1 ? repeat : 1); repeat = 1; continue; }
    repeat = 1;
    if (!['and', 'then', 'area', 'code', 'dash', 'so', 'plus', 'okay', 'ok'].includes(w)) runs.push('');
  }
  let best = runs.reduce((a, b) => (b.length > a.length || (b.length >= 10 && b.length === a.length) ? b : a), '') // "0142, no wait, 0143": the last full number wins;
  if (best.length === 11 && best[0] === '1') best = best.slice(1);
  return best;
}
export const validPhone = (d) => /^[2-9]\d{2}[2-9]\d{6}$/.test(d || '');
export const sayPhone = (d) => [d.slice(0, 3), d.slice(3, 6), d.slice(6)].map((g) => [...g].join(' ')).join(', ');

export function parsePhoneTail(raw) {
  if (!/\b(ends? (in|with)|ending (in|with)|last (four|4|two|2|three|3)|finish\w* (in|with))\b/.test(clean(raw))) return null;
  const after = clean(raw).split(/\b(?:ends? (?:in|with)|ending (?:in|with)|last (?:four|4|two|2|three|3)(?: digits| numbers)?(?: are| is)?|finish\w* (?:in|with))\b/).pop();
  const d = parseDigits(after);
  return d.length >= 2 && d.length <= 4 ? d : null;
}

export function parseDay(raw, now) {
  const t = numberise(clean(raw));
  const today = isoDay(now);
  if (/\bday after tomorrow\b/.test(t)) return addDays(today, 2);
  if (/\btomorrow\b/.test(t)) return addDays(today, 1);
  if (/\b(today|this (morning|afternoon|evening))\b/.test(t)) return today;
  // "not Monday, Tuesday": drop the negated day, then take the last one named.
  const kept = t.replace(/\bnot (on )?(sun|mon|tues|wednes|thurs|fri|satur)day\b/g, ' ');
  const names = [...kept.matchAll(/\b(sunday|monday|tuesday|wednesday|thursday|friday|saturday)('s|s)?\b/g)];
  if (names.length) {
    const want = DAYS.findIndex((d) => d.toLowerCase() === names.at(-1)[1]);
    return addDays(today, ((want - weekday(today) + 7) % 7) || 7);
  }
  const month = MONTHS.map((m) => m.toLowerCase()).join('|');
  let m = kept.match(new RegExp(`\\b(${month}) (?:the )?(\\d{1,2})(?:st|nd|rd|th)?\\b`)) || null;
  let mon; let day;
  if (m) { mon = MONTHS.findIndex((x) => x.toLowerCase() === m[1]); day = +m[2]; } else if ((m = kept.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)? (?:of )?(${month})\\b`)))) {
    mon = MONTHS.findIndex((x) => x.toLowerCase() === m[2]); day = +m[1];
  } else if ((m = kept.match(/\b(?:the )(\d{1,2})(?:st|nd|rd|th)?\b(?! ?(am|pm|bed|one))/) || kept.match(/\b(\d{1,2})(?:st|nd|rd|th)\b/))) {
    day = +m[1]; mon = now.getUTCMonth() + (day < now.getUTCDate() ? 1 : 0);
  } else return null;
  if (day < 1 || day > 31) return null;
  let d = new Date(Date.UTC(now.getUTCFullYear(), mon, day));
  if (d.getUTCDate() !== day) return null; // February 30
  if (isoDay(d) < today) d = new Date(Date.UTC(now.getUTCFullYear() + 1, mon, day));
  return isoDay(d);
}

export function parseTime(raw, expected = false) {
  const t = numberise(clean(raw)).replace(/\b(\d{1,2}) (am|pm)\b/g, '$1$2');
  const fix = (h, m, half) => {
    if (h > 23 || m > 59) return null;
    if (half === 'pm' && h < 12) h += 12;
    else if (half === 'am' && h === 12) h = 0;
    else if (!half && h >= 1 && h <= 6) h += 12; // nobody books a viewing at 3 in the night
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
  };
  const late = /\b(afternoon|evening|tonight)\b/.test(t) ? 'pm' : null;
  const found = [];
  const add = (m, v) => { if (v && !/\bnot (at )?$/.test(t.slice(0, m.index))) found.push([m.index, v]); };
  for (const m of t.matchAll(/\bhalf past (\d{1,2})\b/g)) add(m, fix(+m[1], 30, late));
  for (const m of t.matchAll(/\bquarter past (\d{1,2})\b/g)) add(m, fix(+m[1], 15, late));
  for (const m of t.matchAll(/\bquarter (?:to|of) (\d{1,2})\b/g)) add(m, fix(+m[1] - 1 || 12, 45, late));
  if (!found.length) {
    for (const m of t.matchAll(/\b(\d{1,2})(?::(\d{2})| (00|15|30|45))? ?(am|pm|o'?clock)\b/g)) add(m, fix(+m[1], +(m[2] || m[3] || 0), /^o/.test(m[4]) ? late : m[4]));
    for (const m of t.matchAll(/\b(\d{1,2}):(\d{2})\b(?! ?(am|pm))/g)) add(m, fix(+m[1], +m[2], late));
    for (const m of t.matchAll(/\b(?:at|around|about|by|say|for|make it) (\d{1,2})(?: (15|30|45))?\b(?! ?(am|pm|bed|o'?clock|:|alder|quarry|fennel|juniper|\d))/g)) add(m, fix(+m[1], +(m[2] || 0), late));
    for (const m of t.matchAll(/\b(noon|midday)\b/g)) add(m, '12:00');
    if (!found.length && expected) {
      const m = t.match(/^(?:the |how about |let's do |maybe |yes |yeah |ok |okay |no )*(\d{1,2})(?: (15|30|45))?(?: one| please| works| is (good|fine)| then|$)/);
      if (m) add(m, fix(+m[1], +(m[2] || 0), late));
    }
  }
  return found.sort((a, b) => a[0] - b[0]).at(-1)?.[1] ?? null;
}
export function parsePartOfDay(raw) {
  const m = clean(raw).match(/\b(morning|afternoon|evening)\b/);
  return m ? m[1] : null;
}

export function parseYesNo(raw) {
  const t = clean(raw);
  if (/^(no|nope)[ ,]+(that('s| is)|it('s| is)|you('re| are)|yes|problem|worries).{0,12}\b(right|correct|fine|good|perfect|problem|worries)\b|^no (problem|worries)\b/.test(t)) return 'yes';
  if (/^(well )?(no|nope|nah|not (quite|right|really|exactly|yet)|wrong|incorrect|negative|(i'd |i would )?(rather|prefer) (you didn'?t|not)|please don'?t|don'?t)\b/.test(t) || /\b(that('s| is)(n't| not)|not) (right|correct)\b|\b(that's|is|that is) wrong\b/.test(t)) return 'no';
  if (/^(oh |and |okay |ok |well )*(yes|yeah|yep|yup|yah|sure|correct|right|exactly|perfect|absolutely|of course|certainly|please do|go ahead|that('s| is| was)?( is)?( all)? (right|correct|fine|good|perfect|great|works?|it)|sounds (good|right|great)|it is|i do|i can|we do|there is|you can|fine|great|ok|okay|good|uh huh|mm hmm|it does|spot on|you got it|all good|cheers|lovely|that('?ll| will) (do|work))\b/.test(t)) return 'yes';
  if (/\b(yes|yeah|yep|correct)$/.test(t)) return 'yes';
  return null;
}
export const isCorrection = (raw) => /^(no|nope|wait|sorry|actually|oh|hang on|not)\b|\b(actually|i mean(t)?|sorry|instead|rather|make (it|that)|change (it|that|the|my)|correction|i said|should be|it's not|scratch that)\b/.test(clean(raw));

const NOT_A_NAME = new Set(('a an the my our your his her its this that these those there here it is was are be been am not no yes yeah yep nope ok okay sure right correct hi hello hey um just calling call about from in on at for with to and or but so because if when where why what who how i we you he she they me us them have has had having got get do does did can could would should will may might want wants wanted need needs like looking trying area code cell mobile landline locked out stuck having having living tenant renter owner landlord new still very really pretty kind sort good fine great bad sorry thanks thank please wait hold one two three four five six seven eight nine ten zero unit apartment number phone name leaking broken blocked water gas heat door window toilet sink kitchen bathroom bedroom viewing visit tomorrow today monday tuesday wednesday thursday friday saturday sunday morning afternoon evening speak speaking talk human person someone agent manager interested reporting ringing maintenance repair emergency freezing cold hot again back all everything nothing something first last already busy driving outside inside home work same think know tell ask say said give free moving currently urgent concerned worried afraid happy able unable supposed going gonna ready done never always maybe spelled spelt misspelled wrong incorrect different missing also only after before next course').split(' '));
const cap = (w) => w.replace(/(^|[-'])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/'S$/, "'s").replace(/^Mc([a-z])/, (_, c) => `Mc${c.toUpperCase()}`);

export function parseSpelled(raw) {
  const t = clean(raw).replace(/\b([a-z]) (as in|for|like) [a-z]+/g, '$1').replace(/\bdouble ([a-z])\b/g, '$1 $1').replace(/-/g, ' ');
  const m = t.match(/(?:^| )((?:[a-z] ){2,}[a-z])(?= |$)/);
  return m ? cap(m[1].replace(/ /g, '')) : null;
}

// Words that are common AND first names. Only trusted when a name was asked for.
const ALSO_NAMES = new Set(['will', 'may', 'hope', 'sunday', 'grant', 'free']);

export function parseName(raw, expected = false, late = false) {
  const t = clean(raw);
  const spelled = parseSpelled(raw);
  let rest = null;
  const cue = t.match(/\b(?:my name is|my name's|name is|name's|the name is|first name is|last name is|this is|it's|it is|i'm|i am|call me|under)\s+(.+)$/);
  if (cue) rest = cue[1];
  else if (expected) rest = t.replace(/^((yes|yeah|sure|ok|okay|oh|hi|hello|no|sorry|well|so|of course|and)\s+)+/, '');
  if (rest === null) return spelled && expected ? spelled : null;
  const words = [];
  const all = rest.split(' ');
  for (const [i, w] of all.entries()) {
    const okName = expected && i === 0 && ALSO_NAMES.has(w) && all[1] && !NOT_A_NAME.has(all[1]);
    if (!/^[a-z][a-z'-]*$/.test(w) || (NOT_A_NAME.has(w) && !okName) || w.length === 1) break;
    words.push(w);
    if (words.length === (expected && all.length === 4 ? 4 : 3)) break;
  }
  if (!words.length) return spelled && (expected || cue) ? spelled : null;
  // Outside a direct question, "my name is" is trusted. "It's ..." and "I'm ..." often
  // start something else ("it's leaking"), so they need more evidence.
  if (!expected) {
    const weak = /^(it's|it is|under)/.test(cue[0]);
    const iAm = /^(i'm|i am|this is)/.test(cue[0]);
    const tail = rest.split(' ').slice(words.length)[0];
    if (weak && !spelled && !(late && words.length > 1)) return null;
    if (iAm && !/^this/.test(cue[0]) && words.length < 2 && !spelled && !['calling', 'from'].includes(tail)) return null;
    if (iAm && tail && !['calling', 'from', 'and', 'in', 'at', 'here', 'i', 'my', 'the', 'on', 'with'].includes(tail)) return null;
  }
  if (words.length === 1 && /(ing|ed)$/.test(words[0]) && words[0].length > 5) return null;
  let name = words.map(cap);
  if (spelled) name = mergeSpelled(name, spelled);
  return name.join(' ');
}
export function mergeSpelled(parts, spelled) {
  const near = parts.map((p) => distance(p.toLowerCase(), spelled.toLowerCase()));
  const i = near.indexOf(Math.min(...near));
  if (near[i] <= Math.max(2, spelled.length / 2)) return parts.map((p, j) => (j === i ? spelled : p));
  return parts.length === 1 ? [...parts, spelled] : [...parts.slice(0, -1), spelled];
}

export function distance(a, b) {
  let row = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}

// Finds one of our addresses, forgiving a misheard street name ("older court").
export function parsePlace(raw, expected = false) {
  const t = numberise(clean(raw));
  const words = t.split(' ');
  let hit = null;
  for (const b of BUILDINGS) {
    const i = words.findIndex((w, k) => {
      if (w.replace(/'s$/, '') === b.key) return true;
      const kindNext = [b.kind, b.id === 'juniper' ? 'house' : b.kind, b.kind === 'street' ? 'st' : b.kind].includes(words[k + 1]);
      return w.length > 3 && distance(w, b.key) <= (kindNext ? 2 : expected ? 1 : 0);
    });
    if (i >= 0) { hit = { b, i }; break; }
  }
  const named = t.match(/\b(?:(?:unit|apartment|apt|flat|suite)(?: number)?(?: is)?|number|#) ?#?(\d{1,3}|[b-f])\b(?!( \d+){2})/);
  if (!hit) {
    const other = t.match(/\b(\d{1,5}) ((?:[a-z]+ ){1,2}(?:street|st|road|rd|lane|ln|court|ct|avenue|ave|drive|dr|place|way|boulevard))\b/);
    if (other) return { known: false, building: null, unit: named?.[1] ?? null, label: `${other[1]} ${other[2].split(' ').map(cap).join(' ')}${named ? `, unit ${named[1].toUpperCase()}` : ''}` };
    if (named) return { unitOnly: named[1].toUpperCase() };
    const bare = expected && t.match(/^(?:it's |it is |in |i'm in )*(\d{1,3})$/);
    return bare ? { unitOnly: bare[1] } : null;
  }
  const { b, i } = hit;
  const streetNo = b.street.split(' ')[0];
  let unit = named?.[1] ?? null;
  if (!unit) {
    const after = words.slice(i + 1).filter((w) => w !== b.kind && w !== 'house' && w !== 'st');
    if (/^\d{1,3}$/.test(after[0] || '') && !/^(am|pm|o'?clock|bed\w*)$/.test(after[1] || '')) unit = after[0];
    else if (/^\d{1,3}$/.test(words[i - 1] || '') && words[i - 1] !== streetNo && !['at', 'around'].includes(words[i - 2])) unit = words[i - 1];
    else if (t.match(/\b(?:i'm|i am|we're|live|living) (?:in |at )?(\d{1,3})\b/) && RegExp.$1 !== streetNo) unit = RegExp.$1;
    else if (words[i - 1] === 'at' && /^\d{1,3}$/.test(words[i - 2] || '')) unit = words[i - 2];
  }
  if (b.units === 0) unit = null;
  const valid = unit === null || (/^\d+$/.test(unit) && +unit >= 1 && +unit <= b.units);
  return placeOf(b, valid ? unit : null, valid ? null : unit);
}
export function placeOf(b, unit, badUnit = null) {
  return { known: true, building: b.id, unit, badUnit, needsUnit: b.units > 0 && !unit, label: b.street + (unit ? `, unit ${unit}` : '') };
}

export function parseListing(raw) {
  const t = numberise(clean(raw));
  const place = parsePlace(raw);
  if (place?.building) {
    const l = LISTINGS.find((x) => x.building === place.building && (!place.unit || x.label.endsWith(`unit ${place.unit}`)));
    return l ? l.id : { notListed: place.label };
  }
  const beds = t.match(/\b(\d)[ -]?(bed\w*|br)\b/);
  if (beds) return LISTINGS.find((l) => l.beds === +beds[1])?.id ?? { notListed: `a ${beds[1]} bedroom home` };
  if (/\bhouse\b/.test(t)) return 'fennel';
  return null;
}
