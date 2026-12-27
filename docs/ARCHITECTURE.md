# Architecture

```mermaid
flowchart LR
  D[Donor] -->|message| I[Intake agent - AI]
  I --> C[Checker - code]
  C -->|asks for what is missing| D
  C --> X[Dispatcher - code]
  X <-->|signed offers| E[Eastside agent - own website]
  X <-->|signed offers| M[St. Mary's agent - own website]
  X <-->|signed offers| R[Riverside agent - own website]
  X --> N[Notice reader - AI]
  N --> P[Planner - AI]
  P --> V[Referee - code]
  V -->|sent back with reasons| P
  V --> H[Hold space at each pantry]
  H -->|someone backs out| S[Plan again - code]
  S --> H
  H --> A[Donor says yes or no]
  A --> F[Confirm or release]
```

## One run, step by step

A run moves through fixed phases: `listed`, `offered`, `held`, then `confirmed`, `cancelled` or `lapsed`. The state is saved after each one, and a phase cannot be skipped.

1. **Read.** The intake agent returns JSON. Code checks its shape, then checks each amount and date against the donor's own words. "3 dozen" becomes 36. Anything the donor did not say is left blank and highlighted.
2. **Ask.** The dispatcher calls all three pantries at once. Each has a 7 second limit and one retry. If one is down, the run carries on.
3. **Sign.** Each pantry signs every offer with an Ed25519 key it made itself. The hub throws away any offer that was changed or belongs to another run. The pantry checks its own signature again before it holds anything.
4. **Read the door.** The notice reader turns notices into four limits: closed, nothing chilled, foods to stop, most per drop. Code applies them with a minimum, so the worst a wrong or hostile notice can do is send less.
5. **Plan.** The planner sees only usable offers. The referee checks every rule and compares the total with an exact solver. A plan that breaks a rule, or saves less than it could, goes back once with the reason. If that fails too, the solver's plan is used.
6. **Hold.** Each pantry holds the space for 15 minutes. If one refuses, what was already held stays held, and the rest is planned again around it.
7. **Decide.** Nothing is final until the donor presses yes.

## State

Netlify Blobs, one store per site. Every change to a shelf is compare-and-swap: read with an etag, write only if it has not moved, otherwise read again. A test runs three holds at once for a shelf with room for one, and exactly one wins. Hold ids come from the offer and the round, so a repeated request returns the same hold.

## When things go wrong

| Problem | What happens |
|---|---|
| Model is slow, busy or sends bad JSON | One repair try with the reason, then the next model, then plain code |
| Daily AI allowance is used up | Plain code takes over, and the page says so |
| Pantry site is down | One retry, then the run continues without it |
| Pantry backs out while holding | Plan again with what is left |
| Offer was changed on the way | Signature fails and the offer is dropped |
| Message or notice tries to give the AI orders | It is treated as data. Amounts still need to match, and limits still only go down |
| The donor says yes after the 15 minutes | Nothing is called confirmed. The run is marked `lapsed` and the donor can ask again |
| Two donors want the same space | In shared mode they use one shelf record, and compare-and-swap lets only one take each space |
| Same button pressed twice | The phase check refuses the second one |

## Speed and cost

- Model reasoning is switched off for these small jobs. In our tests the notice step went from 13.8 seconds to under one second.
- Replies are saved by question, so the sample messages are free after the first time.
- The first 18,000 tokens of live testing cost 0.39 Netlify credits, under one US cent.

## Why three separate websites

A pantry should not have to hand its rules to someone else's app. Here a pantry runs a small service next to its own page and stays in charge of its rules, its key and its shelf space. Adding a pantry means adding one address to `sites.json`, and the hub never needs its rules.

The protocol is small: `GET /.well-known/agent-card.json`, then `POST /agent/offers`, `/agent/hold`, `/agent/confirm` and `/agent/release`.

## Growing it

- **More pantries:** they are asked in parallel. The solver tries every set of stops, which is fine for about 12 pantries. Past that, pick the nearest ones first.
- **Trust:** pin each pantry's public key when it joins, and have hubs sign their requests too.
- **Real use:** give each pantry a page to edit its rules, and make shared shelves the default.
