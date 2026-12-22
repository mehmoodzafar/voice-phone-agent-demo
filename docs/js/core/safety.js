// Runs on every caller turn, before anything else, and never waits for an LLM.
// Returns { kind, sure } or null. sure=false means "ask if it is happening now".

const BENIGN = [
  /\b(smoke|fire|co|carbon monoxide) (alarm|detector)s?\b.{0,40}\b(batter\w*|chirp\w*|test\w*|replace\w*|new one|low)\b/,
  /\b(batter\w*|chirp\w*)\b.{0,40}\b(smoke|fire|co|carbon monoxide) (alarm|detector)/,
  /\bfire ?(place|escape|extinguisher|door|wood|work\w*|station|department|truck|stick|drill|pit)\b/,
  /\b(trapped|stuck) in (my|the|this|a) (lease|contract)\b/, /\bon fire today\b/,
  /\bflood ?lights?\b/, /\bgas (bill|meter reading|station)\b/, /\bspark plug/,
];

const RULES = [
  ['gas', /\b(smell\w*|stink\w*|reek\w*)\b[a-z' ]{0,18}\b(gas|gasoline|propane|rotten eggs?)\b|\bgas (smell|leak\w*|odou?r)\b|\bleak\w* gas\b|\bgas is leaking\b|\bsmell of gas\b|\brotten eggs?\b|\bgas (line|pipe) (is )?hiss\w*|\bhiss\w*\b.{0,12}\bgas\b|\b(reek\w*|stink\w*)\b.{0,20}\bgas\b|\bgas (is )?(on|left on) and\b/],
  ['co', /\b(carbon monoxide|co (alarm|detector))\b/],
  ['fire', /\b(outlet|socket|plug|switch|wires?|wiring|breaker|panel|stove|oven|heater|furnace|boiler|dryer|washer|dishwasher|microwave|toaster|fridge|wall|ceiling|light)('s| is| are| was| started| keeps)? smoking\b|\bsmou?lder\w*\b|\bon fire\b|\bcaught fire\b|\b(is|are) burning\b|\b(a|is|the|house|kitchen|electrical|small|big) fire\b|^fire\b|\bflames?\b|\bsmoke (is |was )?(coming|filling|everywhere|pouring|in|from)\b|\bfull of smoke\b|\bburning (smell|odou?r)\b|\b(smell\w*|see|seeing) (of )?(something )?(smoke|burning)\b|\b(smoke|fire) (alarm|detector)s?\b.{0,20}\b(going off|sounding|ringing|won'?t stop)\b/],
  ['flood', /\bflood\w*\b|\bburst\w*\b.{0,12}\b(pipe|main|tank)\b|\bpipe\b.{0,12}\bburst\w*\b|\b(water|it)('s| is)? (is )?(pouring|gushing|spraying)\b|\bwater\b.{0,30}\b(through|down|out of|from) (the|my|our|a) (ceiling|walls?|light\w*)\b|\bceiling (is |has )?(\w+ )?(collaps\w*|caving in|coming down|came down)\b|\bceiling\b.{0,12}\b(fell|falling|caved)\b|\boverflow\w*\b.{0,24}\b(won'?t|will not|not) stop\w*\b|\binch(es)? of water\b|\b(water heater|boiler|tank) (has |just )?(burst|exploded)\b|\bsewage\b|\bwater everywhere\b|\bwater\b.{0,12}\b(all over|shooting|rising|won'?t stop|is not stopping)\b|\bfill\w* (up )?with water\b|\b(pipe|water main|water heater|water tank)\b.{0,8}\b(explod\w*|busted|blew|snapped)\b/],
  ['electric', /\bspark(s|ing|ed)?\b|\belectrocut\w*\b|\b(got|getting|been) (shocked|zapped)\b|\b(shocked|zapped) (me|my|him|her|us)\b|\blive wires?\b|\b(bare|exposed) wires?\b|\b(got|getting|gave me) (a |an )?(electric(al)? )?shock\b/],
  ['intruder', /\b(door|window)( is| was)? (\w+ )?(smashed|kicked|forced) (open|in)\b|\b(stranger|somebody|someone|man|guy)( just)? (walked|got|climbed|broke) (in|into) (my|our)\b|\b(banging|pounding|kicking) (on|at) (my|the|our) (front |back )?door\b|\b(break\w*|broke\w*) in(to)?\b(?! (\w+ )?(payments?|parts|installments?|pieces|two|three|four)\b)|\b(break\w*|smash\w*|kick\w*) (in )?(the|my|our|a) (front |back )?(window|door)\b|\bkick\w* (the |my |our )?door in\b|\b(someone|somebody|man|woman|guy|person|people|he|she|they|stranger)('s|'re| is| are)? (is |are )?trying to (get|break|come) in(to)?\b|\b(man|woman|guy|person|people|stranger|somebody|someone)( is| are)? (in|inside) (my|our) (apartment|house|home|unit|place|flat|bedroom|kitchen|living room)\b|\bintruder\b|\bburglar\w*\b|\bsomeone('s| is) (in|inside) my\b(?! (parking|spot|space|driveway|garage spot))|\bstranger\b.{0,12}\b(in|inside|at)\b/],
  ['medical', /\bchok(ing|ed)\b|\bnot moving\b(?! (in|out))|\btoo many pills\b|\b(can'?t|cannot|not|isn'?t|aren'?t|stopped|barely|hardly|trouble|difficulty) breath\w*\b|\bchest pains?\b|\bunresponsive\b|\bseizures?\b|\boverdos\w*\b|\bhaving a stroke\b|\b(husband|wife|mom|mum|mother|dad|father|son|daughter|baby|kid|child|neighbou?r|roommate|friend|he|she|someone|somebody)\b.{0,14}\b(collapsed|fainted|isn'?t responding|not responding|won'?t wake up)\b|\b(blood everywhere|lots? of blood|losing blood)\b|\bstuck in (the|an) (elevator|lift)\b|\b(kill|hurt) (myself|himself|herself)\b|\bunconscious\b|\bheart attack\b|\bbleeding\b|\btrapped\b|\bpassed out\b/],
];

const NEGATED = /\b(no|not|without|never|isn'?t|aren'?t|wasn'?t|don'?t|doesn'?t|didn'?t|can'?t|cannot)((?: (?!know\b|sure\b|what\b|think\b|believe\b|i\b|there\b|there's\b)[a-z']+){0,2}) ?$/;
const PAST = /\b(last (week|month|year|night|time|place|summer|winter|apartment|tenant)|yesterday|years? ago|months? ago|weeks? ago|used to|previous\w*|already fixed|was fixed|old (place|apartment|house))\b/;

export function detectEmergency(raw) {
  const text = String(raw).toLowerCase().replace(/[’`]/g, "'").replace(/\b(um+|uh+|er+|like)\b/g, ' ').replace(/ +/g, ' ');
  let unsure = null;
  for (const part of text.split(/[.,;!?]+|\bbut\b|\band\b/)) {
    const clause = part.trim();
    if (!clause || BENIGN.some((re) => re.test(clause))) continue;
    for (const [kind, re] of RULES) {
      const m = re.exec(clause);
      if (!m) continue;
      // "not breathing" carries its own negative, so it is never treated as negated.
      if (kind !== 'medical' && (NEGATED.test(clause.slice(0, m.index).trimEnd()) || /^(smell\w*|see\w*) (no|nothing)\b/.test(m[0]))) continue;
      if (PAST.test(text) && !/\bstill (here|there|smell\w*|leak\w*|burning|smok\w*|coming|going|happening)\b/.test(text)) unsure ||= { kind, sure: false };
      else return { kind, sure: true };
    }
  }
  return unsure;
}
