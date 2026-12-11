# Maître

A host-stand app for restaurant table reservations and seating management.
Built in 90 minutes for the Stark Vibe-a-thon, 11 December 2026.

![floor](docs/floor.png)

Tap any table for its details — and a confirmation before anything destructive:

![table detail](docs/table-detail.png)

![insights](docs/insights.png)

---

## What makes it different

Every reservation system I have used says **yes**. Yours is double-booked at
20:00 and you find out at 20:00, with the guest in front of you.

Maître says **no**, and says why — *"P1 is booked at 20:45; a party of 4
runs to 20:40, plus 10 minutes to reset."* A conflict is not a low-ranked
option here, it is removed from the list entirely, and the host is shown what
was removed so they can overrule it with information the app does not have.

On top of that sits the one thing a host genuinely cannot do mid-service:
**read the whole floor at once**. Fifteen tables, three parties waiting, seven
bookings. Tap *Brief me* and the floor tells you the two or three things that
need you in the next half hour.

![brief](docs/brief.png)

The split matters: **the engine computes every fact, the model only chooses
which ones matter and phrases them.** The model is handed calculated
statements, never the raw floor, so it cannot invent a table or a time — and a
host acting on an invented number would be worse off than with no brief at all.

## The service clock

The slider in the header moves the time. A real host watches it tick; to show
a whole evening in a demo you need to reach 21:00 without waiting an hour.

It is not a toy. Every figure on screen — which tables are free, what each
party would be offered, the wait quotes, the whole Insights tab — is computed
at that time. Drag it forward and you are not fast-forwarding a recording, you
are asking the engine what the floor looks like then.

## The problem as I read it

The brief has two halves — *reservations* and *seating management* — and they
are not the same problem. Taking a booking is a form. Running a floor is not.

The job I chose to solve is the one that happens at the host stand at 19:20 on
a Friday: a party of four walks in, the host has about five seconds, and the
decision they make is which table to give them.

That decision is hard for a reason that isn't obvious until you look at it:
**a restaurant is a scarce resource being packed in two dimensions at once —
table size and time.** Both dimensions punish you.

- Get the **size** wrong and you burn capacity. Put a couple on the 8-top at
  19:00 and six seats are dead for the rest of service.
- Get the **time** wrong and you double-book. A table that is free right now
  may be reserved in 40 minutes; a party of four eats for about 80. Seat them
  and you have guaranteed either a rushed table or a furious reservation.

Nearly every "restaurant booking system" demo solves the first half and ignores
the second. I went the other way: the booking list here is deliberately plain,
and the thinking went into the floor.

## Assumptions

I had 90 minutes and no customer to ask, so I fixed these and moved on:

- **One service, one restaurant.** Friday dinner, 10 tables. No multi-venue, no
  multi-day. Seeded mid-service at 19:20 so the floor is interesting on load.
- **Turn time is a function of party size** (2→60min, 4→80, 6→100, 8+→120).
  A real deployment would learn this per restaurant from history. It's one
  function, `predictTurn`, precisely so it can be swapped for a learned model.
- **10 minutes to reset a table** between parties. Configurable constant.
- **Reservations are pre-assigned to tables.** Real systems float this; fixing
  it let me treat "is this table free later" as a straight lookup.
- **One shared floor, no login.** Every station sees the same service. Who did
  what is an audit question, and nobody is attacking a host stand.

## Scope

**In** — the host-stand loop, end to end:

- Live floor plan: who's sitting where, when each table should free up
- **Smart seating engine** that ranks every option and explains its reasoning
- Walk-in queue with honest wait estimates derived from the actual floor
- Natural-language intake via AI that routes itself: a time in the text becomes
  a **booking** (auto-assigned a table that is free *at that hour*), no time
  becomes a **walk-in**
- A scrubbable service clock, so the whole evening can be demonstrated in 20 seconds
- Booking list with late / no-show flagging
- Tap any table for a detail panel: who is sitting there, when they should
  leave, what is booked next — and a confirmation before clearing them
- An **Insights** tab: where the night's capacity actually went
- **Brief me** — the live floor, read back as two or three things to do now

**Out, on purpose:**

- *Guest-facing booking page.* Everyone builds this. It's the half of the
  problem that's already solved.
- *Drag-and-drop table merging.* Nice, but it's interaction polish on top of
  logic that already exists (`combinesWith` handles the pairing).
- *Auth, SMS, multi-venue.* Plumbing. It would have cost the time that went into
  the engine and demonstrated nothing about the problem.

## Approach

**The decision that shaped everything: constraints are not preferences.**

My first instinct was to score every table and show the top result — wasted
seats as a penalty, booking conflicts as a bigger penalty. That's wrong, and
it's wrong in a way that matters. A double-booked table isn't a worse option,
it's *not an option*. If conflict is just a heavy penalty, then on a busy floor
where everything scores badly, the system will eventually recommend one.

So the engine splits the two cleanly:

- **Hard exclusion** — if the party's meal plus reset would still be running
  when the next booking arrives, the table is removed from consideration.
  No score can rescue it.
- **Soft scoring** — among what actually fits, rank by wasted seats
  (`waste × 10`), with small penalties for combining tables and a bonus for a
  requested section.

**The second decision: show the rejected options.** A host who's told "use M2"
and nothing else won't trust the app by Tuesday. So the panel lists what it
turned down and why — *"P1 is booked at 20:45 — a party of 4 runs to 20:40,
plus 10m to reset."* The host can overrule it; they know things the app doesn't.
The app's job is to make the constraint visible in five seconds, not to be
obeyed.

**Wait times are computed, not guessed.** Every host quotes "about 20 minutes."
Here the estimate comes from when current parties actually sat down plus their
predicted turn, so it names the table you're waiting on. It also tracks quoted
versus elapsed and turns red when you've overpromised — the moment a guest
walks out.

**The trade-off I accepted:** everything hangs on `predictTurn`, and a fixed
lookup table is the weakest part of this. A party that lingers over dessert
breaks the chain of estimates behind it. I chose a transparent wrong answer
over a complicated one — it's visible, it's one function, and the honest fix is
historical data I don't have.

**Why there is a server at all.** A restaurant floor is not single-player. The
host stand, the manager's tablet and the bar are all looking at the same
ten tables, and the expensive mistake is two of them seating the same table
within a few seconds of each other. So the browser is not allowed to be the
source of truth: it suggests, and the server decides. Every seating request is
re-checked server-side against the live floor, and a losing request comes back
with the reason — *"M2 was just taken by someone else"* — rather than quietly
overwriting. The same rule catches a stale tab that has been open for ten
minutes.

**With another 90 minutes** I'd make turn time adaptive (start from party size,
correct from how long tables are *actually* running tonight), and add
overbooking against a no-show rate, which is where the real money is.

## Architecture

```
app/src/engine.ts       pure functions, no React and no database —
                        rankTables, estimateWait, predictTurn, occupancy
app/src/engine.test.ts  10 tests pinning the rules above
app/src/api.ts          thin client; the server's refusal messages pass through
app/src/App.tsx         UI: floor plan, smart-seat panel, queue, bookings
app/src/seed.ts         the demo floor, a Friday service mid-flow
server/index.ts         Express API — validates, then writes
server/db.ts            SQLite schema, seeding, reads
server/floor.db         the floor (gitignored; recreated on first run)
```

**The engine imports nothing.** Not React, not the database, not Express. Both
the browser and the server import the same file, so the suggestion you see and
the rule the server enforces cannot drift apart — and the logic worth testing
is testable without starting either of them.

### API

| | |
|---|---|
| `GET /api/state` | the whole floor |
| `POST /api/seat` | seat a waiting party — **re-validated, can refuse with 409** |
| `POST /api/clear` | party left, free the table |
| `POST /api/waitlist` | add a walk-in |
| `POST /api/reservations` | book ahead; server picks a table free *at that hour* |
| `POST /api/parse` | plain English → structured booking, via OpenRouter |
| `POST /api/brief` | engine computes the facts, model phrases the urgent ones |
| `POST /api/reset` | restore the demo floor |

**On the API key:** the browser never sees it. `/api/parse` runs inside the Vite
dev server, reads `.env` on the Node side, and returns parsed JSON. Putting an
LLM key in client-side code is the standard hackathon mistake and it ships the
key to anyone who opens devtools.

## Run it

```bash
./start.sh
```

That is the whole thing. It checks your Node version, installs anything missing,
warns you if there is no API key, frees the ports if a previous run is still
holding them, waits for the API to answer before starting the web app, and shuts
both down together on Ctrl+C.

```bash
./start.sh --fresh    # also wipe the database for a clean demo floor
./stop.sh             # if something is left running
```

Open http://localhost:5173. The database builds and seeds itself on first run.

For the AI intake box, add a key at the repo root:

```bash
cp .env.example .env     # then paste your OpenRouter key
```

Everything else works without a key.

## Insights

A floor plan tells you about *now*. The Insights tab answers the question the
owner asks on Monday: where did the night's capacity actually go?

- **Seats held versus guests eating, by hour.** The chart this whole app exists
  for. Both series are seats, so they share one axis; the gap between them is
  revenue sitting at an occupied table with nobody in the chair.
- **Guests arriving by hour**, split into already-seated and still-to-come.
- **How hard each table works** — share of service committed, worst last. On
  the seeded service five tables are at zero. Those tables earned nothing, and
  that is invisible on a floor plan.

Every number is derived from the same floor state the host is looking at. There
is no separate analytics store, so the dashboard cannot disagree with the room.

**On the chart colours:** they were *checked with a validator* rather than
eyeballed — lightness band, chroma floor, contrast against the surface, and
colour-blind separation. Two picks failed before one passed. The brand green
itself (`#174D3A`) fails the chroma floor as a chart mark — it reads as grey —
so marks use a stepped `#0b8457` while the darker green stays for text and
chrome. The pair that ships passes all six checks.

## Tests

```bash
cd app && npm test        # 10 engine tests
cd server && ./smoke.sh   # 18 live API checks (server must be running)
```

The engine tests are ten, each pinning a decision rather than an
implementation detail — that a clash *excludes* a table instead of ranking it
lower, that the reset buffer counts as well as the meal, that two tables are
only pushed together when no single table fits, and that a wait estimate comes
from when the current party actually leaves.

The smoke script hits a running API with real requests, and most of them are
deliberately *bad* ones: zero guests, five hundred guests, a clock reading
99999, a booking id that no longer exists, the same party seated twice. Each
must come back with the right status and a message a host could read, because
an API that only works on correct input is an API that has not been tested.

| layer | guards |
|---|---|
| `asParty` / `asMinutes` / `asTableIds` | reject malformed input at the edge |
| engine re-check in `POST /api/seat` | reject a seating that breaks the floor's rules |
| central error handler | every failure leaves as JSON, never an HTML error page |

## Usability

The host stand is a touchscreen in a narrow corridor, used by someone holding
menus and talking to a guest. That shaped the interface more than any style
choice:

- **Finger-sized targets.** Tables are big enough to hit without looking.
- **Nothing scrolls.** The whole floor, the queue and the bookings fit one
  screen. A host should never hunt for a table that scrolled off.
- **Choosing dims the noise.** Tap a party and every table that cannot take
  them fades, so the handful that can are the only bright things on screen.
- **Seats are dots, not numbers.** Capacity and how full a table is read at a
  glance, without parsing "4/6".
- **A legend.** Colour-coded floors are useless if you have to be told what
  amber means. Four reserved states, four colours: available, occupied, needs
  clearing, reserved soon.
- **Destructive actions ask first.** Clearing a table wipes a party off the
  floor. The panel names the table and the party before it will do it — on a
  touchscreen in a busy corridor, the wrong tap is a matter of time.
- **It looks like a restaurant product, not an admin template.** Deep forest
  green, warm cream and soft terracotta on off-white, over a faint parquet
  grid, with rounded cards and restrained shadows.

## Try this in the demo

1. Press **Brief me** → the floor reads itself back as the two or three things
   that need the host now.
2. Click **Thomas · 4** in the queue → suggests **W3**, an exact fit, and lists
   why **M2** and **P1** were rejected: both are booked, and a party of four
   would still be sitting there.
3. Click **Gupta · 6** → *nothing* is available without breaking a booking.
   The refusal is the feature.
4. Click **P2** (Khan's six) → **Party has left** → confirm. Click **Gupta**
   again: he fits now. Freeing a table re-reads the whole queue.
5. **+ take a booking** → a name, 4 people, 20:30 → the engine holds a table
   that is free *at 20:30*, not one free now.
6. Type `Kapoor, 4 people, 9pm, anniversary` in the queue box → becomes a 21:00
   booking. Type `a couple just walked in` → no time, so it joins the queue
   instead. Same box, same model, different outcome.
7. Drag the **service clock** to 20:30 → tables go overdue, bookings turn red,
   waiting parties turn ready. Nothing is replayed; it is all recomputed.
8. **Insights** → the bottom chart names the tables that earned nothing.
9. **Open a second browser window side by side.** Seat a party in one; it
   appears in the other within a couple of seconds. Try to seat the *same*
   party in both and the slower window is refused, by name.
10. Hit **reset** in the header to put the service back to 19:20.

## AI: how it was used, and where it is not

The full write-up, together with every prompt I typed, is in
**[PROMPTS.md](PROMPTS.md)**. In short:

**Built with** Claude Code on Claude Opus 5, with four MCP servers wired up
before the event — Playwright (drove the real UI and took every screenshot),
Context7 (live Recharts and Tailwind v4 docs), chrome-devtools, shadcn — plus
the dataviz skill's palette validator.

**Inside the product**, AI does exactly two things, both narrow on purpose:

1. **Intake.** `Sharma, 4, 8pm, birthday` becomes a structured booking. A time
   in the text makes it a reservation; no time makes it a walk-in.
2. **The shift brief.** *Brief me* reads the floor back as the two or three
   things that need the host now.

The engine computes every fact; the model only picks which ones matter and
phrases them. It is handed calculated statements, never the raw floor, so it
cannot invent a table or a time.

**Where AI is deliberately not used:** no seating decision is made by a model.
Which table, which are excluded and why, how long a wait is, every number on
the Insights tab — ordinary code in `engine.ts`, unit tested. A host needs the
same answer twice for the same floor, and needs to see the reason.

### What AI got wrong, and what caught it

- Its first chart palette **failed** the accessibility validator twice. The
  numbers settled it, not taste.
- The API happily sat a party of 6 at a 4-seat table — the guard checked
  *blocked* options but not whether the table was an option at all. A curl
  smoke test caught it.
- A blocking message contradicted itself: "needs it until 20:40" while
  rejecting a 20:45 booking, hiding the 10-minute reset. Playwright caught it.
- The UI left a 2-seat table lit and tappable for a party of 4, which the
  server would then refuse. Caught driving the real browser.
- The brief returned nothing at all at first: the model spent its whole token
  budget on internal reasoning. Reasoning is off for that call now.

The pattern throughout: **the model proposes, a check decides** — 28 automated
tests, a palette validator, and a real browser.

What I delegated: scaffolding, layout, the repetitive React. What I decided:
that hard constraints must be exclusions rather than penalties, that rejected
options have to be visible, and what to cut.

Secrets are redacted automatically by `export_prompts.py` — a key pasted into
chat would otherwise have ended up in this repo.
