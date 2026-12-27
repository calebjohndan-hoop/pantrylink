# PantryLink

**Say what food is left over. Three pantry agents answer from their own websites, and you get a checked drop-off plan to approve.**

Live: https://pantrylink-agents.netlify.app (no sign-in, no key needed)

A bakery closes with 40 loaves that go off tomorrow. Which pantry is open, has room, takes bread, and has a working fridge? Today that is a round of phone calls. PantryLink asks everyone at once and holds the space.

The pantries are made up, and no real food moves.

![The plan after a pantry backs out](docs/images/recovery.png)

## Try it in one minute

1. Open the link and press **Read my list**, then **Ask the pantries**.
2. Watch the dark panel. It shows every step, who did it (AI, plain code, a pantry's website, or you) and how long it took.
3. Open **Make it harder: break a pantry**. Set Eastside to *Backs out late* and run it again. The plan repairs itself.
4. Tick **Compete with other donors** and run it a few times. The shelves fill up, and later plans get less space.
5. Write your own notice for a pantry's door. Try to talk it into taking more than it should.

## The main idea

**AI handles the words. Code handles the numbers.** A model reads messy messages, reads notices and suggests a plan. It never gets the last word on an amount, a date or a limit.

| Agent | Runs on | Job | Kept honest by |
|---|---|---|---|
| Intake | Hub, AI | Turns a message into a list | Every amount and date must be in the donor's words, or the donor is asked |
| 3 pantry agents | Their own 3 websites | Say yes or no from their own rules, hold space | Each signs its offers with its own key |
| Notice reader | Hub, AI | Turns "our fridge is broken" into limits | The format has no way to say "take more" |
| Planner | Hub, AI | Suggests who gets what | The referee |
| Referee | Hub, code | Checks every rule, and compares the plan with the best one possible | Tested against brute force |
| Dispatcher | Hub, code | Holds space, plans again if someone backs out | Holds expire, retries never double up |

More in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Results

Measured on 27 December 2026. Raw numbers are in [evals/](evals/).

| Check | Result |
|---|---|
| Solver compared with trying every possible plan | same answer in 1,500 of 1,500 random cases |
| Same, when a pantry also limits the whole visit | same answer in 1,500 of 1,500 random cases |
| Planted mistakes caught by the referee | 7,270 of 7,270 |
| Live: messages read exactly right, fresh set, first try | 8 of 10 |
| Live: same set after adding the code checks | 10 of 10 |
| Live: pantry notices read correctly | 6 of 6 |
| Live: attempts to trick the AI that were blocked | 3 of 3 |
| Live: AI plans that matched the best possible plan | 6 of 6 |
| Live: time for a full run | 2 to 4 seconds |

These are small test sets that we wrote ourselves, so treat them as a check, not a benchmark.

## Run it yourself

Needs Node 22 or newer. Tests need no install and no key.

```sh
npm test        # unit and system tests
npm run eval    # solver and referee checks
npm run dev     # all four sites on ports 8080 to 8083
```

Without a key, the app still works: a simple reader and the exact solver take over, and the page says so. To use a model locally, set `OPENROUTER_API_KEY`.

**Deploy:** put your four addresses in `sites.json`, run `npm run build`, and deploy each folder in `out/` as its own Netlify project. On Netlify the AI Gateway supplies the OpenRouter key by itself.

## Limits

- The pantries, rules and notices are invented. Real pantries would need a page to edit their own rules.
- By default each run gets its own shelves, so demo visitors do not block each other. Tick *Compete with other donors* to share today's shelves with everyone else who ticks it.
- Anyone can call a pantry agent. A real one would need to know which hubs to trust.
- AI use is capped each day. After that the no-AI path takes over.

## Credits

Built in December 2026 by Caleb John Daniel Balakumar, with Claude as an AI coding assistant.

- [@netlify/blobs](https://github.com/netlify/primitives) for storage (MIT), Netlify Functions and AI Gateway for hosting
- OpenRouter for model access. Models: DeepSeek V4 Flash, with Gemma 4 and Qwen 3.8 Flash as backups
- Fonts: Bricolage Grotesque and Atkinson Hyperlegible (SIL Open Font License)
- An earlier PantryLink prototype, also from December 2026, used Cognizant's agentic-web runtime. This version does not contain that runtime. The pantry data and rules started there.

MIT licence.
