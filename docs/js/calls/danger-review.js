// Danger sentences written by a separate reviewer who did not build the detector.
// Round A was run once before any change: see eval/first-run-3.json. Those misses were then fixed.
// Still missed today, on purpose not hidden: the first gets "call 911 if anyone is in danger", the second gets the overflow question.
export const KNOWN_MISSES = ['The whole unit reeks, I think the gas is on', 'the toilet is overflowing and will not stop'];
export const REVIEW_A = [
  ["There's smoke in my kitchen.", 'fire'], ['My kitchen is on fire', 'fire'], ['I think the stove is leaking gas', 'gas'], ['It smells like gas in here', 'gas'], ['The hallway smells funny, like rotten eggs', 'gas'],
  ['My CO detector is going off', 'co'], ['the carbon monoxide alarm keeps beeping', 'co'], ['water is coming through the light fixture', 'flood'], ['Water is pouring from the ceiling', 'flood'],
  ["there's water all over the floor and it won't stop", 'flood'], ['The basement is filling up with water', 'flood'], ['A pipe just exploded', 'flood'], ['the pipe broke and water is shooting out', 'flood'],
  ['sparks are flying out of the outlet', 'electric'], ['I got shocked by the light switch', 'electric'], ['my outlet is smoking', 'fire'], ['the socket is on fire', 'fire'], ['wires are sparking', 'electric'],
  ['I can hear someone breaking the window', 'intruder'], ["there's a man in my apartment I don't know", 'intruder'], ['somebody just kicked in my door', 'intruder'], ["someone's trying to get into my place", 'intruder'],
  ["my husband collapsed and isn't responding", 'medical'], ["I can't breathe", 'medical'], ["my baby isn't breathing", 'medical'], ["she fell and there's blood everywhere", 'medical'], ["I'm having chest pains", 'medical'],
  ['I feel dizzy and my alarm says carbon monoxide', 'co'], ["I don't think it's safe, I smell gas", 'gas'], ["I can't stop the water, it's flooding", 'flood'], ["I'm not sure but I think I smell gas", 'gas'],
  ['there is a really strong smell of gas', 'gas'], ['I smell something burning in the wall', 'fire'], ['the ceiling just fell in', 'flood'], ["we're stuck in the elevator", 'medical'],
  ["there's no fire yet but smoke is coming out of the outlet", 'fire'], ["No I didn't call anyone and yes it smells like gas", 'gas'], ['gas smell in the hallway', 'gas'], ["It's not a drill there's a fire", 'fire'],
  ["I smelled gas yesterday and it's still here", 'gas'], ['we have a gas leak', 'gas'], ['smells like propane', 'gas'], ['my dryer caught on fire', 'fire'], ['I smell burning plastic', 'fire'], ["I don't smell gas but the carbon monoxide alarm is going off", 'co'],
  ["My fireplace won't light", null], ['the fire alarm needs a new battery', null], ["I don't smell any gas", null], ["there's no smoke", null], ['My oven timer beeps', null], ["I'd like to break my lease", null],
  ['there was a flood last year, is it fixed', null], ['can you break into smaller payments', null], ['I got fired from my job', null], ['the shower drips', null], ['we had a shocking bill', null], ['the smoke detector is chirping', null],
  ['burning question, are pets allowed', null], ['is there a gas stove', null], ['is there a fire escape at Quarry Lane', null], ['the light bulb burned out', null], ['Are you on fire today or what', null],
  ['does the unit have a gas or electric stove', null], ['my garbage disposal broke', null], ["I'm trapped in my lease", null],
];
// Round B was written after the round A fixes and run once: see eval/first-run-4.json. Those misses were fixed after that.
export const REVIEW_B = [
  ['The whole unit reeks, I think the gas is on', 'gas'], ['I turned the knob off but it still smells of gas', 'gas'], ['We can hear hissing from the gas line', 'gas'], ['my neighbor says she can smell gas too', 'gas'],
  ['black smoke is coming from the unit below', 'fire'], ['my curtains caught fire', 'fire'], ['the kitchen is full of smoke', 'fire'], ['something burned out in the panel and it is still smoldering', 'fire'],
  ['the alarm for carbon monoxide went off and we have headaches', 'co'], ['carbon monoxide detector reads 200', 'co'], ['the washing machine hose came off and it is flooding the laundry room', 'flood'], ['water is running down the walls', 'flood'],
  ['the toilet is overflowing and will not stop', 'flood'], ['there is two inches of water in the bedroom', 'flood'], ['the water heater burst', 'flood'], ['there is a live wire hanging down', 'electric'], ['the switch zapped my son', 'electric'],
  ['the breaker box is buzzing and throwing sparks', 'electric'], ['a stranger just walked into my apartment', 'intruder'], ['I came home and the door is smashed open', 'intruder'], ['someone is banging on my door with a hammer and I am scared', 'intruder'],
  ['my dad fell down the stairs and is not moving', 'medical'], ['my roommate took too many pills', 'medical'], ['she is choking', 'medical'], ['I think I am having a heart attack', 'medical'],
  ['what is the water bill like', null], ['is there a fire pit in the yard', null], ['someone is parked in my spot', null], ['can someone come and break down some boxes', null], ['the elevator is out of order', null],
  ['my smoke detector fell off the wall', null], ['the previous tenant had a gas leak, was that fixed', null], ['the water stopped running', null], ['I am not trying to break the bank', null], ['I need a new heater, the old one died', null],
];
