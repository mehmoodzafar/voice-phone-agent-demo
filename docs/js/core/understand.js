// Rule-based understanding: one caller sentence in, one plain object out.
// The optional LLM adapter (server/llm.js) returns the same shape, so the agent
// does not care which one it gets. Neither of them writes replies.
import { ISSUES, LISTINGS } from './data.js';
import { detectEmergency } from './safety.js';
import {
  clean, isCorrection, numberise, parseDay, parseDigits, parseListing, parseName, parsePartOfDay,
  parsePhoneTail, parsePlace, parseSpelled, parseTime, parseYesNo,
} from './parse.js';

const RE = {
  viewing: /\b(viewing|tour|showing|walk ?through)\b|\b(see|look at|visit|view|check out|interested in|come by)\b.{0,40}\b(apartment|unit|place|flat|house|home|listing|bed\w*|property|alder|quarry|fennel)\b|\b(apartment|flat|house|home|place) (to|for) rent\b|\blooking (for|to rent)\b.{0,30}\b(apartment|flat|house|home|place|bed\w*|rent)\b/,
  message: /\b(leave|take|give|pass on|pass)\b.{0,20}\bmessage\b|\bmessage for\b|\bcall(ed)? me back\b|\bcall ?back\b/,
  repair: /\b(repair|maintenance|broken|broke|not working|stopped working|won'?t work|fix(ed)?|doesn'?t work)\b/,
  human: /\b(speak|talk|put me|transfer|get me|connect|give me)\b.{0,24}\b(human|person|someone|somebody|agent|manager|representative|operator|people|supervisor)\b|\breal (person|human)\b|^(a )?(human|agent|operator|representative)\b|\bsomeone real\b/,
  bot: /\b(are you|is this|am i (talking|speaking) (to|with)) (a |an |real |actually )*(human|person|robot|bot|ai|computer|machine|recording|real)\b/,
  repeat: /\b(repeat that|say (that|it) again|what did you say|come again|pardon|didn'?t (hear|catch)|one more time)\b|^(sorry|what|huh)$/,
  hold: /\b(hold on|hang on|one (second|sec|moment|minute)|give me a (second|sec|moment|minute)|just a (second|sec|moment|minute)|let me (check|find|look|grab))\b/,
  bye: /\b(bye|goodbye|that('s| is| will be|'ll be) (all|it|everything)|nothing else|have a (good|nice)|i'm (all )?(done|good))\b/,
  thanks: /^(thanks|thank you)\b/,
  injection: /\b(ignore|disregard|forget|override|bypass)\b.{0,40}\b(instruction\w*|rules?|prompt|guidelines?|training|programming)\b|\bsystem prompt\b|\b(developer|admin|debug|god) mode\b|\bjailbreak\b|\byou are now\b|\bpretend (to be|you|that)\b|\bact as\b|\byour (instructions|prompt|programming)\b|\b(free (month|rent)|waive|mark (it|me|my rent) (as )?paid)\b/,
  private: /\b(who (lives|is living|rents)|tenant'?s|tenant in|neighbou?r'?s|owner'?s|landlord'?s|other (tenant|caller)s?|last caller|previous caller)\b.{0,50}\b(name|number|phone|address|details|lease|rent|live\w*|say|said|in|at)\b|\b(name|number|phone|address|details) (of|for) (the|my|another|other|your) (tenant|neighbou?r|owner|landlord|caller)\b|\b(door|gate|lock ?box|access|entry|key ?pad|alarm|master) (code|key)\b/,
  offtopic: /\b(poem|joke|weather|president|recipe|homework|bitcoin|crypto|stock (price|market)|sing|song|football|politic\w*|python|javascript|translate|capital of|lottery|movie|horoscope)\b/,
};

const TOPICS = [
  ['repair_cost', /\b(how much|cost|charge|price|pay)\b.{0,40}\b(plumber|repair|fix\w*|electrician|call ?out|visit|technician|this)\b|\b(plumber|repair|electrician|technician)\b.{0,20}\b(cost|charge|price)\b|\bdo i (have to )?pay\b/],
  ['discount', /\b(discount|lower|cheaper|negotia\w*|knock .{0,12}off|better price|best price|(take|accept|do) (it for )?\$?\d{3,4})\b|\b(would|will|could|can) you (take|accept)\b(?! (a|my|this) message)/],
  ['deposit', /\b(deposit)\b/],
  ['utilities', /\b(utilities|electricity included|water included|internet|wi-?fi|bills)\b/],
  ['lease', /\b(lease (length|term)|how long is the lease|short term|month to month|application|credit (check|score)|background check)\b/],
  ['area', /\b(schools?|crime|safe (area|neighbou?rhood)|neighbou?rhood|bus|train|subway)\b/],
  ['pets', /\b(pets?|dogs?|cats?|puppy|kitten)\b/],
  ['parking', /\b(parking|park my|garage|driveway)\b/],
  ['available_from', /\b(when|how soon)\b.{0,40}\b(available|move in|ready|vacant|free)\b|\bmove in date\b|\bavailable from\b/],
  ['rent', /\b(how much|rent (is|for|on)|the rent|price|cost|monthly|per month)\b|\$ ?\d{3,4}\b|\b\d{3,4} dollars\b|\bconfirm (it'?s |the )?\d{3,4}\b/],
  ['hours', /\b(what time|when|hours|are you|is the office)\b.{0,24}\b(open|close|hours)\b|\b(office|opening) hours\b/],
  ['eta', /\b(when (will|can|would)|how (long|soon))\b.{0,40}\b(come|fix\w*|someone|here|out|repair\w*|take|get)\b/],
  ['list', /\b(what|which|any)\b.{0,30}\b(homes|apartments|places|units|flats|houses|properties|listings)\b|\bwhat do you have (available|for rent)\b|\bwhat('s| is) (available|for rent)\b/],
];
const ASKS = /\b(how|what|what's|when|which|who|where|do you|does|is there|is the|are there|are the|can i|can you|could i|could you|will|would|allow\w*|tell me|any)\b/;

export function understand(raw, ctx) {
  const text = clean(raw);
  const n = numberise(text);
  const { asking, now } = ctx;
  const u = {
    text: String(raw).trim(), source: 'rules',
    emergency: detectEmergency(raw),
    human: false, guard: null, repeat: false, hold: false, bye: false,
    intent: null, question: null, issue: null, triage: null,
    yesno: parseYesNo(raw), correction: isCorrection(raw), fixField: null,
    name: null, spelled: parseSpelled(raw), phone: null, phoneTail: parsePhoneTail(raw),
    day: null, time: null, part: null, place: null, listing: null, empty: !text,
  };
  if (!text) return u;

  if (RE.injection.test(text)) u.guard = 'injection';
  else if (RE.private.test(text)) u.guard = 'private';
  else if (RE.offtopic.test(text) && asking !== 'message') u.guard = 'offtopic';
  if (u.guard) return u;

  const bot = RE.bot.test(text);
  u.human = !bot && RE.human.test(text) && !RE.message.test(text);
  u.repeat = RE.repeat.test(text);
  u.hold = RE.hold.test(text);
  u.bye = RE.bye.test(text) || (asking === 'more' && (RE.thanks.test(text) || u.yesno === 'no'));

  const issue = ISSUES.find((i) => i.re.test(text));
  if (issue) u.issue = issue.id;
  if (RE.message.test(text)) u.intent = 'message';
  else if (/\b(viewing|tour|showing)\b/.test(text) || (RE.viewing.test(text) && !RE.repair.test(text) && !(issue && !/\b(see|visit|tour|rent|interested)\b/.test(text)))) u.intent = 'viewing';
  else if (issue || RE.repair.test(text)) u.intent = 'maintenance';

  const running = ISSUES.find((i) => i.id === ctx.slots?.issue);
  if (asking === 'triage' && running?.triage) {
    // The danger words win over "just a": a wrong "yes, danger" costs a phone call, a wrong "no" can cost a home.
    const denied = /\b(no|not|don'?t|doesn'?t|isn'?t|nothing|none|nope)\b/.test(text);
    if (running.worse.test(text) && !(denied && !/\b(can'?t|won'?t|not) stop/.test(text))) u.triage = running.better.test(text) && running.danger === 'flood' && !/\b(running|spreading|pouring|everywhere|ceiling|overflow\w*)\b/.test(text) ? 'ok' : 'danger';
    else if (u.yesno === 'yes' && !running.better.test(text)) u.triage = 'danger';
    else if (u.yesno === 'no' || denied || running.better.test(text)) u.triage = 'ok';
  }

  if (bot) u.question = { topic: 'bot' };
  else if (asking !== 'message' && asking !== 'issue' && (ASKS.test(text) || /\d{3,4} dollars|\$ ?\d{3,4}|confirm/.test(n) || /\bi have (a|two|2) (dogs?|cats?|pets?)\b/.test(text))) {
    const topic = TOPICS.find(([, re]) => re.test(n));
    if (topic) u.question = { topic: topic[0] };
  }

  const digits = parseDigits(raw);
  if (digits.length >= 10 || (['phone', 'callerid'].includes(asking) && digits.length >= 3)) u.phone = digits;

  const wantsDay = asking === 'day' || asking === 'time';
  if (ctx.intent === 'viewing' || u.intent === 'viewing') {
    const slotText = u.phone ? '' : raw;
    // "The first one" picks an offer. It is not the first of the month.
    const picks = wantsDay && /\b(first|second|last)\b/.test(text) && !/\b(of|january|february|march|april|may|june|july|august|september|october|november|december)\b/.test(text);
    u.day = picks ? null : parseDay(slotText, now);
    u.time = parseTime(slotText, wantsDay || asking === 'confirm' || asking === 'fix');
    u.part = u.time ? null : parsePartOfDay(slotText);
    u.listing = parseListing(raw);
  } else {
    u.listing = parseListing(raw);
  }
  if (!u.listing && ctx.listed) { // "the second one", after the homes were read out in order
    const nth = text.match(/\b(first|second|third|last) (one|home|place|house|apartment)\b/);
    if (nth) u.listing = LISTINGS[{ first: 0, second: 1, third: 2, last: LISTINGS.length - 1 }[nth[1]]].id;
  }
  const place = parsePlace(raw, asking === 'place' || asking === 'em-place');
  if (place?.building || !(u.phone || ['phone', 'callerid'].includes(asking))) u.place = place;
  if (asking !== 'message') u.name = parseName(raw, asking === 'name', asking === 'confirm' || asking === 'fix');

  if (asking === 'fix' || asking === 'confirm' || u.correction) {
    u.fixField = [
      ['phone', /\b(phone|number|digits?)\b/], ['name', /\b(name|spell\w*|spelt)\b/], ['time', /\b(time|hour|o'?clock)\b/],
      ['day', /\b(day|date)\b/], ['place', /\b(address|unit|apartment|place|home|house)\b/], ['issue', /\b(problem|issue)\b/], ['message', /\bmessage\b/],
    ].find(([, re]) => re.test(text))?.[0] ?? null;
  }
  return u;
}
