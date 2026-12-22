// Every fact the agent may state lives here. If it is not in this file (or came
// from a tool result), the agent must not say it. All of it is invented.

export const COMPANY = {
  name: 'Tallow Street Rentals',
  agent: 'Robin',
  openDays: [1, 2, 3, 4, 5], // Monday to Friday
  openHour: 9,
  closeHour: 17,
  hoursText: 'Monday to Friday, 9 AM to 5 PM',
};

export const BUILDINGS = [
  { id: 'alder', street: '12 Alder Court', key: 'alder', kind: 'court', units: 12 },
  { id: 'quarry', street: '88 Quarry Lane', key: 'quarry', kind: 'lane', units: 6 },
  { id: 'fennel', street: '5 Fennel Street', key: 'fennel', kind: 'street', units: 0 },
  { id: 'juniper', street: '31 Juniper Road', key: 'juniper', kind: 'road', units: 20 },
];

export const LISTINGS = [
  {
    id: 'alder-3', building: 'alder', label: '12 Alder Court, unit 3', beds: 2,
    rent: 1450, deposit: 1450, availableFrom: 'February 1',
    pets: 'cats are allowed, dogs are not', parking: 'one parking space is included',
  },
  {
    id: 'quarry-2', building: 'quarry', label: '88 Quarry Lane, unit 2', beds: 1,
    rent: 1120, deposit: 1120, availableFrom: 'now',
    pets: 'pets are not allowed', parking: 'there is street parking only',
  },
  {
    id: 'fennel', building: 'fennel', label: '5 Fennel Street', beds: 3,
    rent: 2100, deposit: 2100, availableFrom: 'February 15',
    pets: 'one dog or two cats are allowed', parking: 'there is a driveway for two cars',
  },
];

export const VIEWING_TIMES = ['10:00', '11:30', '14:00', '15:30'];
export const VIEWING_DAYS_AHEAD = 21;

export const RESPONSE_TARGETS = {
  urgent: 'The target for urgent repairs is a visit within 24 hours.',
  routine: 'The target for routine repairs is a visit within 5 working days.',
};

// issue: what the caller has. triage: one question that separates a nuisance from a danger.
export const ISSUES = [
  { id: 'leak', label: 'water leak', priority: 'routine', danger: 'flood',
    re: /\b(leak\w*|drip\w*|water (is |keeps )?(coming|running)|puddle|wet (ceiling|floor|wall))\b/,
    triage: 'Is water running or spreading right now, or is it a slow drip?',
    worse: /\b(running|run|spreading|pouring|gushing|everywhere|fast|faster|soak\w*|lots|a lot|can(no|')?t stop|won'?t stop|not stopping|ceiling|bad)\b/,
    better: /\b(slow|drip\w*|drop\w*|small|little|bit|minor|just a|bucket|now and then|stopped)\b/ },
  { id: 'toilet', label: 'blocked toilet or drain', priority: 'urgent', danger: 'flood',
    re: /\b(toilet|drain|sewer|backed up|back up|clog\w*|block(ed|age))\b/,
    triage: 'Is it overflowing right now?', worse: /\b(overflow\w*|spilling|everywhere|coming out|running over)\b/, better: /\b(just|only|slow|blocked|clogged)\b/ },
  { id: 'gas-appliance', label: 'stove or boiler fault', priority: 'urgent', danger: 'gas',
    re: /\b(stove|oven|boiler|furnace|burner|pilot( light)?|cooker|gas (stove|heater|fire))\b/,
    triage: 'Do you smell any gas right now?', worse: /\b(smell\w*|gas|rotten|a bit|a little|slight\w*|maybe|think so|faint)\b/, better: /\b(nothing|none|no smell)\b/ },
  { id: 'power', label: 'electrical fault', priority: 'urgent', danger: 'electric',
    re: /\b(outlet|socket|breaker|fuse|power|electric\w*|light(s)? (is|are|went|keep\w*|won'?t|will not|do not|don'?t|not|flicker\w*)|flicker\w*)\b/,
    triage: 'Do you see sparks or smoke, or smell burning?', worse: /\b(spark\w*|smok\w*|burn\w*|hot|scorch\w*|black|melt\w*)\b/, better: /\b(nothing|none|just)\b/ },
  { id: 'hot-water', label: 'no hot water', priority: 'urgent',
    re: /\b(no hot water|hot water|water heater|cold shower)\b/ },
  { id: 'heat', label: 'no heating', priority: 'urgent',
    re: /\b(no heat|heat(ing|er)?|radiator|freezing in here)\b/ },
  { id: 'lock', label: 'lock or key problem', priority: 'urgent',
    re: /\b(lock(ed)? (myself |us |me |ourselves )?out|lock|lost my key(s)?|key(s)? (is |are )?(stuck|broke\w*)|door won'?t (lock|close|open))\b/ },
  { id: 'alarm', label: 'alarm chirping', priority: 'urgent',
    re: /\b(smoke|fire|carbon monoxide|co) (alarm|detector)\b/ },
  { id: 'cooling', label: 'air conditioning fault', priority: 'routine', re: /\b(air con\w*|a\/?c|ac unit)\b/ },
  { id: 'appliance', label: 'appliance fault', priority: 'routine',
    re: /\b(fridge|refrigerator|freezer|dish ?washer|washer|washing machine|dryer|microwave|garbage disposal|disposal)\b/ },
  { id: 'pests', label: 'pest problem', priority: 'routine', re: /\b(mice|mouse|rats?|roach\w*|cockroach\w*|ants|bed ?bugs|wasps?|pests?)\b/ },
  { id: 'mould', label: 'mold or damp', priority: 'routine', re: /\b(mou?ld\w*|damp|mildew)\b/ },
  { id: 'window-door', label: 'window or door repair', priority: 'routine', re: /\b(window|door|blind(s)?|hinge|cabinet|handle)\b/ },
  { id: 'fixture', label: 'plumbing fixture fault', priority: 'routine', re: /\b(tap|faucet|sink|shower|bath(tub)?|pipe)\b/ },
];

// Safety wording is based on public guidance (links in README). A real client
// must approve these lines before any live use.
export const SAFETY = {
  gas: {
    label: 'gas smell',
    line: 'This could be dangerous. Please leave the building now. Do not touch any switches or flames. Once you are outside, call 911 or your gas company.',
  },
  fire: { label: 'fire or smoke', line: 'Get everyone out now, and call 911 from outside. Do not go back in.' },
  co: { label: 'carbon monoxide alarm', line: 'Get everyone outside into fresh air now, then call 911. Do not go back in.' },
  flood: { label: 'active flooding', line: 'If you can reach it safely, turn off the main water valve. Stay away from any water near outlets or lights.' },
  electric: { label: 'electrical danger', line: 'Do not touch it. If you can reach the breaker safely, switch it off. If you see smoke or flames, get out and call 911.' },
  intruder: { label: 'break-in', line: 'If you are in danger, call 911 now, and stay somewhere safe.' },
  medical: { label: 'medical emergency', line: 'Please hang up and call 911 now. They can help faster than I can.' },
};
