# Score Count

A live event scoreboard. The organiser runs the game from a laptop; a TV, monitor or projector shows the scores to the room, updating about a second after each change.

- **Operator pages** (passcode protected): set up games, score, manage teams and rounds, review history, back up.
- **Audience display** (open link, no controls): large scores with a slot-machine roll, rankings, leader highlight, round, timer and a winner screen.

It is a hosted web app (Vercel + Neon Postgres). **Both devices need internet for the whole event.** See [Known limitations](#known-limitations).

New to the app? Read the one-page [operator guide](docs/OPERATOR-GUIDE.md).

## Features

| Area | What you get |
|---|---|
| Teams | Any number from 2 to 40. Add, remove, rename, recolour, reorder and give logos, before or during a game |
| Scoring | Configurable quick buttons, custom amounts with an optional note, highest or lowest score wins, optional negative scores |
| Safety | Undo and redo (Ctrl+Z / Ctrl+Shift+Z), confirmation for large deductions, resets, removing teams and ending a game |
| Rounds | Named rounds; scores carry over and each round's points are kept separately |
| Timer | Countdown or stopwatch, shown on the display when switched on |
| Display | Layout adapts to team count and screen shape, slot-machine score roll, change chips, leader highlight, winner or draw screen with confetti |
| Connection | Operator sees connection state and how many displays are connected; both sides recover on their own after a dropout |
| History | Every game is kept: final ranking, round-by-round table and the full adjustment log; search and filter |
| Backup | One-file download of everything; restore only adds missing games and never overwrites |

## How it works

```
 Operator laptop (browser)            Vercel                      TV (browser)
┌────────────────────────┐   HTTPS   ┌──────────────────────┐   HTTPS   ┌──────────────────┐
│ /  /setup  /control    │──────────▶│ Next.js route        │◀──────────│ /display/<token> │
│ /history  /settings    │ commands  │ handlers (src/app/api)│  polls    │ read-only        │
│ passcode session       │◀──────────│ game engine           │──────────▶│ every ~0.8 s     │
└────────────────────────┘ snapshots └──────────┬───────────┘ snapshots └──────────────────┘
                                                ▼
                                      Neon Postgres (all state)
```

- **One source of truth.** All state lives in Postgres. The server holds nothing in memory, so any function instance can answer any request.
- **Commands.** The operator sends small commands (`adjust`, `undo`, `nextRound`, …). Each is applied inside one database transaction that locks the game row, so commands are applied strictly one at a time even when several server instances run at once. Each command has an id, so a retry after a dropped connection is never applied twice.
- **Sync.** Vercel has no long-lived WebSocket servers, so clients poll. The display asks "anything newer than version N?" and almost always gets an empty "no" back; it only downloads state when something changed. Expect roughly a second between a button press and the TV.
- **Score history.** Scores are an append-only log. Undo and redo add rows instead of deleting, and the log always sums to the current score.

### Code map

| Path | Purpose |
|---|---|
| `src/lib/shared/` | Types, validation schemas and ranking rules used by both server and browser |
| `src/lib/server/games.ts` | Game engine: commands, snapshots, history, display payload |
| `src/lib/server/db.ts`, `schema.ts` | Database access and migrations |
| `src/lib/server/auth.ts`, `http.ts` | Passcode session, rate limit, request guards |
| `src/lib/server/backup.ts` | Export and restore |
| `src/app/api/` | HTTP endpoints |
| `src/app/control/` | Operator control panel |
| `src/app/display/[token]/` | Audience display |
| `src/components/SlotNumber.tsx` | Slot-machine digits |
| `tests/`, `e2e/` | Engine tests and browser tests |

## Database

| Table | Holds |
|---|---|
| `games` | Name, status (`live` or `finished`), settings, version, current round, timer, result, start and end time |
| `game_teams` | Each game's own copy of its teams: name, colour, logo, order, score, final rank, removed-at marker |
| `rounds` | Round number, optional name, start and end time |
| `score_events` | Append-only log: sequence, team, round, kind (`adjust`, `undo`, `redo`), delta, note, the row it reverses, state |
| `commands` | Ids of applied commands (prevents double-applying a retry) |
| `app_settings` | Default teams and scoring, display link token |
| `login_attempts`, `display_clients` | Passcode rate limiting; which displays are connected |
| `schema_migrations` | Applied schema version |

Teams are copied into each game, so later changes to defaults or other games never alter an old game. The database itself allows only one live game. Migrations run automatically on first use after a deploy.

## Run it on your own computer

Needs Node 20.9 or newer and pnpm. Installing needs internet once.

```bash
pnpm install
```

```bash
pnpm dev
```

Open http://localhost:3000. With no `DATABASE_URL` it uses a built-in local database stored in `.data/`, and with no `OPERATOR_PASSCODE` the operator pages are open (development only).

## Put it online (Vercel + Neon)

1. **Database:** the Neon project is `score-count` (Singapore). Its default branch is production; the `test` branch is for the test suites. Copy the default branch's **pooled** connection string (the host contains `-pooler`) from the Neon console.
2. **Vercel project:** import this repository, or run `vercel` in this folder.
3. **Environment variables** (Vercel → Project → Settings → Environment Variables):
   - `DATABASE_URL` = the pooled Neon connection string
   - `OPERATOR_PASSCODE` = a long passcode of your choice
   - `SESSION_SECRET` = a long random string (recommended; signs operator sessions)
4. **Function region:** set it to Singapore (`sin1`), the same region as the database (Project → Settings → Functions).
5. **Deploy.** Tables are created automatically on the first request.

Without `OPERATOR_PASSCODE` the hosted site refuses all operator access instead of leaving it open. To change the passcode, change the variable and redeploy; everyone is signed out.

## Using it

- **Create and configure a game:** Home → New game. Name it, edit the teams, choose scoring options, Start game.
- **Connect the audience display:** the Home page shows the display link and a QR code. Open that link on the TV's computer and press `F` (or double-click) for fullscreen. The link stays the same for every game.
- **Back up:** Settings → Download backup. Keep the file somewhere safe after each event.
- **Restore:** Settings → Restore from backup, choose the file. Only games that are missing are added.

## Troubleshooting

| Problem | What to do |
|---|---|
| TV shows "Connection lost · reconnecting" | The TV's internet dropped. Scores stay on screen and it catches up on its own when the connection returns |
| Operator shows "Connection lost · N changes waiting" | Keep the page open. Queued changes are sent, once each, when the connection returns |
| TV shows "This display link is no longer valid" | The link was replaced in Settings. Open the new link from the Home page |
| "Too many wrong passcodes" | Wait 15 minutes. Already-unlocked devices keep working |
| "No operator passcode is configured" | Set `OPERATOR_PASSCODE` in Vercel and redeploy |
| "Another game is already live" | Open the live game from Home and end it first |
| First action after a long idle is slow | The database wakes from sleep; it takes a second or two once |
| Scores look small on the TV | Use fullscreen; the layout sizes itself to the window |

## Tests

```bash
pnpm test
```

```bash
pnpm test:e2e
```

- `pnpm test`: 27 engine tests (scoring, undo and redo, ranking, rounds, teams, history, timer, display payload, backup, restore of damaged files).
- `pnpm test:e2e`: 18 browser tests driving an operator window and a separate display window against a production build, including passcode lock, forced disconnects on each side, refresh, history, backup and restore.

By default both use the embedded local database. To run them against real Postgres:

```bash
pnpm test:pg
```

```bash
pnpm test:e2e:pg
```

These read `TEST_DATABASE_URL` from `.env.test.local` (not committed) and **delete every game in that database first**, so it must point at a test branch, never at production. `pnpm test:pg` also runs six concurrency tests that need real connections racing each other: parallel score changes, a duplicated command, simultaneous game creation, racing undo and redo, ending a game mid-scoring, and parallel passcode guesses.

## Known limitations

- **Not yet run on Vercel itself.** The full suite passes against the Neon test branch from a development machine, with two connection pools standing in for two server instances. The deployed site has not been exercised.
- **Internet is required on both devices** for the whole event. If the venue network is unreliable, bring a phone hotspot. During an outage the operator can keep tapping (changes queue), but the TV freezes on the last scores.
- **About one second of delay** between a score change and the TV, because of polling.
- **One live game at a time** and **one shared passcode**; there are no per-person accounts.
- **Undo covers score changes only** (including resets). Round changes, team removal and ending a game are confirmed instead and cannot be undone.
- **Timer accuracy** depends on each device's estimate of the server clock, typically within a fraction of a second.
- **Backups travel as one file through the browser.** Team logos are included, so a history with many logos can exceed the host's request size limit (about 4.5 MB on Vercel) when restoring. Games without logos are tiny.
- **Passcode guessing is limited per network address** (8 wrong tries per 15 minutes); parallel guesses are held to the same limit.
- **Signing out does not cancel other devices' sessions.** Change the passcode to sign everyone out.
- If another device ends the game, an operator panel left open elsewhere shows "No game is running" instead of the result.
- The winner confetti replays when the TV page is reloaded.
- A game left live with the TV page open keeps checking for changes (every 15 seconds once it has been quiet for two hours). End the game and close the TV page after the event.
- Not yet checked on a physical TV, a smart-TV browser, or at a distance in a real room.

## Possible next steps

- Instant push updates through a realtime service, replacing polling.
- Sound effects on the display.
- More game modes (round wins, best-of).
- A phone-sized remote for a second scorer.
- Export a single game to CSV or PDF.
- Offline fallback for the operator laptop.
