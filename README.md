# Phone agent for a property office

A voice agent that answers a property management line. It logs repairs, spots danger, books viewings, takes messages and passes callers to a person.

**This is a self-made practice project with invented data. It is not client work.** The company, homes, prices and bookings do not exist.

**[Open the live demo](https://mehmoodzafar.github.io/voice-phone-agent-demo/)**

## See it

- Static page: everything in `docs/` runs from any static host. On GitHub Pages, choose "Deploy from a branch" and the `/docs` folder. It must be opened over http or https, not by double click, because it uses JavaScript modules.
- On this PC: `npm install`, then `npm start`, then open http://127.0.0.1:4101
- Press **Play a sample call**, press **Talk to the agent** (Chrome or Edge, microphone), or type as the caller.

## What it does

- Repairs: finds the problem, asks one safety question if it could be dangerous, takes address, name, phone and permission to enter.
- Danger (gas, fire, carbon monoxide, flooding, sparks, break-in, medical): says the safety line first, that line cannot be interrupted, alerts a person, then asks for the address.
- Viewings: offers only free times from the diary tool. It checks again when saving, so a slot is not booked twice.
- Reads everything back. Nothing is saved until the caller says yes. A "yes" said before the caller heard the details does not count.
- Handles "no, Tuesday", "it ends in 0143", spelled names, numbers given in pieces, keypad digits, silence, and a dropped call.
- Prices, pets and dates come from one data file. If a fact is not there, it says so.
- Refuses trick instructions, access codes and other people's details.

**No AI model is called by default.** Rules decide every reply. An optional adapter (`AGENT_LLM=on` plus `ANTHROPIC_API_KEY`) lets a Claude model label what the caller meant. It still cannot write replies, and values the caller did not say are dropped.

## Architecture

```
docs/js/core/understand.js  one sentence -> intent, name, phone, day (parse.js, safety.js do the reading)
docs/js/core/agent.js       the call: a state machine, text in, text out
docs/js/core/tools.js       diary, tickets, messages, escalation. Every write checks its own input
docs/js/core/turns.js       who is speaking: barge-in, echo, silence clock
docs/js/voice.js, app.js    browser microphone, browser voice, the page
server/twilio.js            TwiML and the ConversationRelay socket -> agent.js
server/vapi.js              Vapi webhook -> tools.js (Vapi's own model leads that call)
server/llm.js               optional Claude labels for understand.js
eval/run.js                 plays the scripted calls and scores them
```

## Tests

| Command | What it does | Last result here (22 Dec 2026, Node 24.13) |
|---|---|---|
| `npm test` | 56 unit and server tests, about 2 seconds | 56 passed |
| `npm run eval` | 63 scripted calls and 140 danger sentences, saves `docs/eval-results.json` | all calls pass, 2 of 140 sentences still wrong, see below |
| `npm run browser` | 10 page checks in installed Chrome, saves `shots/`, about 40 seconds | 10 passed |

The main 37 calls were used while building, so passing them proves little. So 26 new calls were written later, in two rounds, and each round was run once before any change. **First try: 18 of 26 tasks done, 22 of 26 right about calling a person, 0 wrong facts.** One of the misses was a real flood ("water coming through my ceiling"). On 40 single sentences, the danger check first missed 2 of 24 dangerous ones and raised 1 false alarm. The causes were fixed and all pass now. First runs are kept in `eval/first-run.json` and `eval/first-run-2.json`. 

**The danger check is the weak part.** In a later review round, 100 harder sentences were added by an AI reviewer that did not build the detector. The first runs missed **32 of 70** dangerous ones, for example "my baby isn't breathing" and "she is choking", and raised 3 false alarms. In the last round alone it missed 14 of 25. Most of those phrasings are fixed now and 2 are kept as known misses, but new ones will still be missed. First runs are in `eval/first-run-3.json` and `eval/first-run-4.json`. A real line needs a model or a human as a second check, not only word rules. As a net, when the agent does not understand the opening sentence it tells the caller to hang up and call 911 if anyone is in danger.

A "wrong fact" is a price, offered time, date, weekday or reference that does not match the data. A misheard name counts as a failed task.

## NOT tested, NOT real

- **Never connected to a real phone number, a Twilio account or a Vapi account.** Requests were built from the docs.
- No real person's voice was tested. Browser tests replace the microphone with scripted words. So speech recognition quality, accents, noise and real echo are unknown.
- The Claude adapter was tested only with a stand-in, never with a real key. Its accuracy, speed and cost are not measured.
- "On-call person alerted" writes a record in memory. On the Twilio path the real alert would be the call to `ON_CALL_NUMBER`.
- Tickets and bookings live in memory and vanish on restart. No calendar, CRM or property software is connected.
- On Vapi, their model decides what to say. Our safety line and call flow do not run there, only the checked tools.
- The page shows voice delay measured in your browser. Phone line delay was never measured.
- Checked in Chrome only. Speech recognition is missing in some browsers, and then the page falls back to typing.
- The safety wording follows public guidance but nobody qualified has approved it. A client must approve it. US numbers and 911 only, English only.
- Not a security audit. No rate limit per caller. Calls stop after 10 minutes.

## Phone server settings

| Variable | Use |
|---|---|
| `PUBLIC_URL` | Your public https address. Twilio signs this address, so it must match |
| `TWILIO_AUTH_TOKEN` | Checks `X-Twilio-Signature` on webhooks and on the socket. Without it these routes answer 503 |
| `ON_CALL_NUMBER`, `OFFICE_NUMBER` | Who gets rung for danger, and for "I want a person" |
| `VAPI_HMAC_SECRET` or `VAPI_SECRET` | HMAC check, or Bearer / `X-Vapi-Secret` check |
| `VAPI_ASSISTANT_ID` | Optional answer to Vapi's `assistant-request` |
| `OFFICE_TIME_ZONE` | Default `America/New_York` |
| `AGENT_LLM=on`, `ANTHROPIC_API_KEY`, `AGENT_LLM_MODEL` | Optional labels, default `claude-haiku-5-5` |

Twilio: point the number's voice webhook (POST) at `PUBLIC_URL/twilio/voice`. Vapi: create the tools printed by `npm run vapi-tools`, server URL `PUBLIC_URL/vapi/webhook`. The server listens on 127.0.0.1 only, so a tunnel or proxy is needed.

Two things to check on the first real Twilio call, because the docs do not say: which address form the socket handshake is signed with (the code accepts `wss://` and `https://`, with or without a final slash), and whether `end` cuts speech that is still playing (the code waits for the estimated length of the sentence).

## Docs used (read 22 Dec 2026)

- Twilio ConversationRelay TwiML: https://www.twilio.com/docs/voice/twiml/connect/conversationrelay
- Twilio socket messages: https://www.twilio.com/docs/voice/conversationrelay/websocket-messages
- Twilio onboarding (handshake signature): https://www.twilio.com/docs/voice/conversationrelay/onboarding
- Twilio best practices (silence timer, spoken text): https://www.twilio.com/docs/voice/conversationrelay/best-practices
- Twilio request signatures: https://www.twilio.com/docs/usage/security
- Vapi custom tools: https://docs.vapi.ai/tools/custom-tools
- Vapi server events: https://docs.vapi.ai/server-url/events
- Vapi server authentication: https://docs.vapi.ai/server-url/server-authentication
- Vapi HMAC details: https://docs.vapi.ai/server-url/end-of-call-report
- Browser speech: https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition and https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesis
- Claude structured outputs: https://platform.claude.com/docs/en/build-with-claude/structured-outputs/raw-json-schema
- Claude models, API version, thinking off: https://platform.claude.com/docs/en/models/overview, https://platform.claude.com/docs/en/api/versioning, https://platform.claude.com/docs/en/build-with-claude/thinking/turn-off
- Gas and carbon monoxide advice: https://portal.ct.gov/pura/gas-pipeline-safety/what-to-do-if--you-smell-natural-gas and https://www.cpsc.gov/Safety-Education/Safety-Education-Centers/Carbon-Monoxide-Information-Center/Carbon-Monoxide-Questions-and-Answers

Packages: `twilio` 6.4.1 (official validator and TwiML), `ws` 8.23.4. For tests and the font: `playwright-core`, `@fontsource-variable/archivo` (Open Font License, copy in `docs/fonts/`).
