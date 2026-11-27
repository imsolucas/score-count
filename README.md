# Score Count

A live scoreboard for events. The organiser keeps score from a laptop; a TV, monitor or projector shows it to the room, updating about half a second after each change. Helpers can join from their phones as remote controls.

- **Operator pages** (open, no sign-in): set up a scoreboard, score, manage teams, review history, back up. Keep the site address to yourself; anyone who has it can open these pages.
- **Big screen** (open link, no controls): large scores with a slot-machine roll, team entrance effects, rankings, a leaderboard view, timer and a winner screen.
- **Phone remote** (link or QR code): add and deduct points, undo. Nothing else.

It is a hosted web app (Vercel + Neon Postgres). **Every device needs internet for the whole event.** See [Known limitations](#known-limitations).

New to the app? Read the one-page [operator guide](docs/OPERATOR-GUIDE.md).

## Features

| Area | What you get |
|---|---|
| Teams | Any number from 2 to 40. Add, remove, rename, recolour, reorder and give logos, before or while it runs |
| Scoring | Configurable quick buttons, custom amounts with an optional note, highest or lowest score wins, optional negative scores |
| Safety | Undo and redo (Ctrl+Z / Ctrl+Shift+Z), confirmation for large deductions, resets, removing teams and finishing |
| Connect | One button shows QR codes and links for the big screen and the phone remote, and can pop the display out in its own window |
| Phone remote | Anyone with the remote link can add, deduct and undo; they cannot reach teams, settings, history or backups |
| Leaderboard | One button switches the big screen to a ranked list from first to last, and back |
| Entrances | Teams arrive on the big screen with an effect: hero landing, fly down, giant smash, rocket launch, teleport, tornado, speed dash or power punch. Chosen per team, or left to surprise |
| Sound | Made in the browser, no audio files: reel ticks and a chime when points go up, a bonk or sad trombone when they go down, a fanfare for a new leader and for the winner, and a sound for each entrance effect (falling whistle and crash, whoosh, leap and slam, rocket roar, sci-fi shimmer, wind, zip and skid, punch). Preview each one with the speaker button next to the entrance drop-down. Plays on the big screen after one click there; switch it off per scoreboard |
| Timer | Countdown or stopwatch, shown on the big screen when switched on |
| Display | Layout adapts to team count and screen shape, slot-machine score roll, change chips, leader highlight, winner or draw screen with confetti |
| Connection | Operator sees connection state and how many screens are connected; every device recovers on its own after a dropout |
| History | Every scoreboard is kept: final ranking and the full log of score changes; search and filter |
| Backup | One-file download of everything; restore only adds what is missing and never overwrites |

## How it works

```
 Operator laptop (browser)            Vercel                      TV (browser)
┌────────────────────────┐   HTTPS   ┌──────────────────────┐   HTTPS   ┌──────────────────┐
│ /  /setup  /control    │──────────▶│ Next.js route        │◀──────────│ /display/<token> │
│ /history  /settings    │ commands  │ handlers (src/app/api)│  polls    │ read-only        │
│ no sign-in             │◀──────────│ scoreboard engine     │──────────▶│ every ~0.8 s     │
└────────────────────────┘ snapshots └──────────┬───────────┘ snapshots └──────────────────┘
                                                ▼
                                      Neon Postgres (all state)
```

- **One source of truth.** All state lives in Postgres. The server holds nothing in memory, so any function instance can answer any request.
- **Phone remotes** use `/remote/<token>` and the same command path, limited on the server to `adjust`, `undo` and `redo`.
- **Commands.** The operator sends small commands (`adjust`, `undo`, `setDisplayView`, …). Each is applied inside one database transaction that locks the game row, so commands are applied strictly one at a time even when several server instances run at once. Each command has an id, so a retry after a dropped connection is never applied twice.
- **Sync.** Vercel has no long-lived WebSocket servers, so clients poll. The display asks "anything newer than version N?" and almost always gets an empty "no" back; it only downloads state when something changed. Measured on the live site: about half a second between a button press and the TV.
- **No sign-in.** The operator pages are open to anyone with the site address. The big screen and phone remote need their own unguessable links, and the phone link can only change scores.
- **Score history.** Scores are an append-only log. Undo and redo add rows instead of deleting, and the log always sums to the current score.

### Code map

| Path | Purpose |
|---|---|
| `src/lib/shared/` | Types, validation schemas and ranking rules used by both server and browser |
| `src/lib/server/games.ts` | Game engine: commands, snapshots, history, display payload |
| `src/lib/server/db.ts`, `schema.ts` | Database access and migrations |
| `src/lib/server/http.ts` | Request guards and JSON responses |
| `src/app/remote/[token]/` | Phone remote control |
| `src/lib/server/backup.ts` | Export and restore |
| `src/app/api/` | HTTP endpoints |
| `src/app/control/` | Operator control panel |
| `src/app/display/[token]/` | Audience display |
| `src/components/SlotNumber.tsx` | Slot-machine digits |
| `tests/`, `e2e/` | Engine tests and browser tests |

## Database

| Table | Holds |
|---|---|
| `games` | One row per scoreboard: name, status (`live` or `finished`), settings, version, timer, result, what the big screen shows, start and end time |
| `game_teams` | Each scoreboard's own copy of its teams: name, colour, logo, entrance effect, order, score, final rank, removed-at marker |
| `rounds` | Kept from an earlier version; no longer shown or changed |
| `score_events` | Append-only log: sequence, team, kind (`adjust`, `undo`, `redo`), delta, note, the row it reverses, state |
| `commands` | Ids of applied commands (prevents double-applying a retry) |
| `app_settings` | Default teams and scoring, big-screen and remote link tokens |
| `display_clients` | Which screens are connected |
| `login_attempts` | Unused, kept from an earlier version |
| `schema_migrations` | Applied schema version |

Teams are copied into each scoreboard, so later changes to defaults never alter an old one. The database itself allows only one live scoreboard. Migrations run automatically on first use after a deploy.

## Run it on your own computer

Needs Node 20.9 or newer and pnpm. Installing needs internet once.

```bash
pnpm install
```

```bash
pnpm dev
```

Open http://localhost:3000. With no `DATABASE_URL` it uses a built-in local database stored in `.data/`, and the operator pages are open (there is no sign-in).

## Put it online (Vercel + Neon)

1. **Database:** the Neon project is `score-count` (Singapore). Its default branch is production; the `test` branch is for the test suites. Copy the default branch's **pooled** connection string (the host contains `-pooler`) from the Neon console.
2. **Vercel project:** import this repository, or run `vercel` in this folder.
3. **Environment variable** (Vercel → Project → Settings → Environment Variables): `DATABASE_URL` = the pooled Neon connection string.
4. **Function region:** set it to Singapore (`sin1`), the same region as the database (Project → Settings → Functions).
5. **Deploy.** Tables are created automatically on the first request.

## Using it

- **Start a scoreboard:** Home → New scoreboard. Name it, edit the teams, pick entrance effects, choose scoring options, Start scoreboard.
- **Connect the big screen:** press **Connect** on the control panel (or look on the Home page). Scan the QR code with the TV's device, open the link there, or press **Open display window** and drag that window onto the TV. Press `F` (or double-click) for fullscreen. The link stays the same for every scoreboard.
- **Add a phone remote:** in **Connect**, press **Show QR code** under Phone remote and let your helper scan it. It is hidden by default because anyone who scans it can change scores.
- **Show the leaderboard:** press **Leaderboard** on the control panel; press it again to go back to the team cards.
- **Replay team entrances:** press the sparkle icon on the control panel.
- **Back up:** Settings → Download backup. Keep the file somewhere safe after each event.
- **Restore:** Settings → Restore from backup, choose the file. Only what is missing is added.

## Troubleshooting

| Problem | What to do |
|---|---|
| TV shows "Connection lost · reconnecting" | The TV's internet dropped. Scores stay on screen and it catches up on its own when the connection returns |
| Operator shows "Connection lost · N changes waiting" | Keep the page open. Queued changes are sent, once each, when the connection returns |
| TV shows "This display link is no longer valid" | The link was replaced in Settings. Open the new link from Connect |
| Phone shows "This remote link no longer works" | The remote link was replaced in Settings. Scan the new QR code from Connect |
| "Open display window" does nothing | The browser blocked the pop-up. Allow pop-ups for the site, or copy the link instead |
| "Another scoreboard is already live" | Open it from Home and finish it first |
| First action after a long idle is slow | The database wakes from sleep; it takes a second or two once |
| Scores look small on the TV | Use fullscreen; the layout sizes itself to the window |

## Tests

```bash
pnpm test
```

```bash
pnpm test:e2e
```

- `pnpm test`: 32 tests of the scoreboard engine (scoring, undo and redo, ranking, teams, display controls, remote link, history, timer, backup and restore).
- `pnpm test:e2e`: 20 browser tests driving an operator window, a big-screen window and a phone against a production build: Connect popup, phone remote and its limits, forced disconnects, leaderboard, every entrance effect, refresh, history, backup and link replacement.

By default both use the embedded local database. To run them against real Postgres:

```bash
pnpm test:pg
```

```bash
pnpm test:e2e:pg
```

These read `TEST_DATABASE_URL` from `.env.test.local` (not committed) and **delete every game in that database first**, so it must point at a test branch, never at production. `pnpm test:pg` also runs five concurrency tests that need real connections racing each other: parallel score changes, a duplicated command, simultaneous creation, racing undo and redo, and finishing mid-scoring.

## Known limitations

- **Internet is required on every device** for the whole event. If the venue network is unreliable, bring a phone hotspot. During an outage the operator can keep tapping (changes queue), but the TV freezes on the last scores.
- **About half a second of delay** between a score change and the TV, because of polling.
- **No sign-in.** Anyone who has the site address can open the operator pages and change scores, finish a scoreboard or restore a backup. Only share the big-screen and phone links, never the site address itself.
- **One live scoreboard at a time.**
- **The phone remote link is a key.** Anyone who has it can change scores (and see the recent score changes) until the link is replaced in Settings. There is no per-phone approval or list of connected phones.
- **Undo covers score changes only** (including resets). Removing a team and finishing are confirmed instead and cannot be undone.
- **Entrance effects need a reasonably capable device.** They are plain CSS animations and were checked in Chromium only; on a slow smart-TV browser, switch Animations off in the scoreboard settings.
- **Timer accuracy** depends on each device's estimate of the server clock, typically within a fraction of a second.
- **Backups travel as one file through the browser.** Team logos are included, so a history with many logos can exceed the host's request size limit (about 4.5 MB on Vercel) when restoring. Without logos they are tiny. 
- If another device finishes the scoreboard, an operator panel or phone remote left open elsewhere shows "nothing running" instead of the result.
- The winner confetti replays when the TV page is reloaded.
- A scoreboard left live with the TV page open keeps checking for changes (every 15 seconds once it has been quiet for two hours). Finish it and close the TV page after the event.
- **Sound needs one click on the big screen** each time its page is opened or reloaded (a browser rule). Places stay hidden until scores differ, so nobody shows as "1st" before anyone has scored.
- Not yet checked on a physical TV, a smart-TV browser, or at a distance in a real room.

## Possible next steps

- Instant push updates through a realtime service, replacing polling.
- Sound effects on the display.
- Per-phone approval for remotes, and a list of who is connected.
- Rounds or other formats, if a competition needs them again.
- Export a single game to CSV or PDF.
- Offline fallback for the operator laptop.
