import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";


test.describe.configure({ mode: "serial" });

let operatorCtx: BrowserContext;
let displayCtx: BrowserContext;
let phoneCtx: BrowserContext;
let op: Page;
let tv: Page;
let phone: Page;
let displayUrl: string;
let remoteUrl: string;

const card = (name: string) => op.locator(`[data-testid="team-card"][data-team="${name}"]`);
const opScore = (name: string) => card(name).getByTestId("team-score");
const tvScore = (name: string) => tv.locator(`[data-testid="display-team"][data-team="${name}"] .slot`);

/** Sends an operator command straight to the API, for setting up larger scenes quickly. */
async function command(command: Record<string, unknown>) {
  const live = await (await operatorCtx.request.get("/api/games/live")).json();
  const res = await operatorCtx.request.post(`/api/games/${live.live.game.id}/commands`, {
    data: { commandId: crypto.randomUUID(), command },
  });
  expect(res.ok(), JSON.stringify(command)).toBe(true);
  return res.json();
}

/** Every team tile is at rest: fully inside the screen, with no leftover entrance transform. */
async function expectTilesAtRest(count: number) {
  await expect(tv.getByTestId("display-team")).toHaveCount(count);
  await expect(tv.locator("[data-entering]")).toHaveCount(0, { timeout: 20_000 });
  const report = await tv.evaluate(() => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    return [...document.querySelectorAll('[data-testid="display-team"]')].map((el) => {
      const r = el.getBoundingClientRect();
      const wrapper = el.parentElement!;
      return {
        team: (el as HTMLElement).dataset.team,
        top: r.top,
        inside: r.left >= 0 && r.top >= 0 && r.right <= vw + 1 && r.bottom <= vh + 1 && r.width > 40 && r.height > 40,
        transform: getComputedStyle(wrapper).transform,
        opacity: getComputedStyle(wrapper).opacity,
      };
    });
  });
  for (const tile of report) {
    expect(tile, tile.team).toMatchObject({ inside: true, transform: "none", opacity: "1" });
  }
  // The layout is still fitted to the screen (several rows once there are many teams), not collapsed into one strip.
  if (count >= 6) expect(new Set(report.map((t) => Math.round(t.top))).size, "rows").toBeGreaterThan(1);
}

test.beforeAll(async ({ browser }) => {
  operatorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  displayCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  op = await operatorCtx.newPage();
  tv = await displayCtx.newPage();
  phone = await phoneCtx.newPage();
});

test.afterAll(async () => {
  await operatorCtx.close();
  await displayCtx.close();
  await phoneCtx.close();
});

test("the operator pages open without a password; screens and phones still need their links", async ({ request }) => {
  await op.goto("/");
  await expect(op.getByRole("heading", { name: "Ready when you are" })).toBeVisible();
  // The login and password endpoints are gone.
  expect((await request.get("/login")).status()).toBe(404);
  expect((await request.post("/api/auth/login", { data: { passcode: "x" } })).status()).toBe(404);
  // The big screen and phone remote still need their own unguessable links.
  expect((await request.get("/api/display/not-the-token")).status()).toBe(404);
  expect((await request.get("/api/remote/not-the-token")).status()).toBe(404);
});

test("a cross-site request is refused", async () => {
  const res = await operatorCtx.request.post("/api/games", { data: {}, headers: { Origin: "https://evil.example" } });
  expect(res.status()).toBe(403);
});

test("create a scoreboard with custom teams", async () => {
  displayUrl = (await op.getByTestId("display-url").innerText()).trim();
  expect(displayUrl).toMatch(/\/display\/[\w-]{10,}$/);

  await op.getByRole("link", { name: "New scoreboard" }).first().click();
  await expect(op.getByRole("heading", { name: "New scoreboard" })).toBeVisible();
  await op.getByLabel("Scoreboard name").fill("Friday Quiz");

  const names = op.getByLabel("Team name");
  await expect(names).toHaveCount(4);
  await op.getByRole("button", { name: "Remove Team 4" }).click();
  await expect(names).toHaveCount(3);
  await names.nth(0).fill("Red Rockets");
  await op.getByLabel("Entrance effect for Red Rockets").selectOption("smash");
  // Each effect can be previewed by ear before starting.
  await op.getByRole("button", { name: "Hear the entrance sound for Red Rockets" }).click();
  await op.getByRole("button", { name: "Add team" }).click();
  await names.nth(3).fill("Late Llamas");
  await op.getByRole("button", { name: "Remove Team 3" }).click();
  await expect(names).toHaveCount(3);

  await op.getByRole("button", { name: "Start scoreboard" }).click();
  await expect(op).toHaveURL(/\/control/);
  await expect(op.getByTestId("team-card")).toHaveCount(3);
  await expect(card("Red Rockets")).toBeVisible();
  await expect(card("Late Llamas")).toBeVisible();
  // Rounds are gone from the control panel.
  await expect(op.getByText(/Round \d/)).toHaveCount(0);
});

test("the Connect popup offers the big screen and a hidden-by-default phone remote", async () => {
  await op.getByRole("button", { name: "Connect" }).click();
  // The home page stays mounted in the background, so look inside the popup only.
  const dlg = op.getByRole("dialog");
  await expect(dlg.getByRole("heading", { name: "Connect screens and remotes" })).toBeVisible();
  await expect(dlg.getByTestId("display-url")).toHaveText(displayUrl);
  await expect(dlg.getByAltText("QR code for the audience display")).toBeVisible();

  // The remote link can change scores, so it is not shown until asked for.
  await expect(dlg.getByTestId("remote-url")).toHaveText("Hidden until you show it");
  await expect(dlg.getByAltText("QR code for the phone remote control")).toHaveCount(0);
  await dlg.getByRole("button", { name: "Show QR code" }).click();
  await expect(dlg.getByAltText("QR code for the phone remote control")).toBeVisible();
  remoteUrl = (await dlg.getByTestId("remote-url").innerText()).trim();
  expect(remoteUrl).toMatch(/\/remote\/[\w-]{10,}$/);
  expect(remoteUrl.split("/").pop()).not.toBe(displayUrl.split("/").pop());

  // "Open display window" pops the display out in its own window.
  const [popup] = await Promise.all([op.waitForEvent("popup"), dlg.getByRole("button", { name: "Open display window" }).click()]);
  await expect(popup.getByTestId("display-team")).toHaveCount(3);
  await popup.close();
  await dlg.getByRole("button", { name: "Close" }).click();
});

test("the audience display shows the scoreboard and has no controls", async () => {
  await tv.goto(displayUrl);
  await expect(tv.getByTestId("display-team")).toHaveCount(3);
  await expect(tv.getByRole("heading", { name: "Friday Quiz" })).toBeVisible();
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "0");
  // Loading the page is not an entrance: nothing animates in.
  await expect(tv.locator("[data-entering]")).toHaveCount(0);
  await expect(tv.getByText(/Round \d/)).toHaveCount(0);
  // Before anyone has scored, nobody is "1st": places only appear once scores differ.
  await expect(tv.locator(".sc-rank")).toHaveCount(0);
  await expect(card("Red Rockets")).toContainText("No points yet");
  // Browsers usually need one click before a page may play sound, so the screen
  // offers it. (The test browser sometimes allows sound straight away.)
  await tv.getByTestId("enable-sound").click({ timeout: 3000 }).catch(() => {});
  await expect(tv.getByTestId("enable-sound")).toHaveCount(0);
  // After that, only the fullscreen toggle is interactive.
  await expect(tv.getByRole("button")).toHaveCount(1);
  await expect(tv.getByRole("link")).toHaveCount(0);
  await expect(op.getByTestId("connection-status")).toContainText(/\d display/, { timeout: 20_000 });
});

test("quick, custom and rapid score changes reach the display", async () => {
  await op.getByRole("button", { name: "Add 5 to Red Rockets" }).click();
  await expect(opScore("Red Rockets")).toHaveText("5");
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "5");
  // First points: a score-up sound, and the new leader gets a fanfare.
  await expect(tv.getByTestId("display")).toHaveAttribute("data-sound", /^leader:5#/);
  await expect(card("Team 2")).toContainText("2nd");

  await op.getByLabel("Custom amount for Team 2").fill("37");
  await op.getByLabel("Note for this adjustment").fill("bonus points");
  await op.getByRole("button", { name: "Add custom amount to Team 2" }).click();
  await expect(tvScore("Team 2")).toHaveAttribute("data-value", "37");
  await expect(op.getByTestId("activity")).toContainText("bonus points");

  await op.getByRole("button", { name: "Deduct 1 from Red Rockets" }).click();
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "4");
  await expect(tv.getByTestId("display")).toHaveAttribute("data-sound", /^down:-1#/);

  const plusOne = op.getByRole("button", { name: "Add 1 to Late Llamas" });
  for (let i = 0; i < 15; i++) await plusOne.click({ delay: 5 });
  await expect(opScore("Late Llamas")).toHaveText("15");
  await expect(tvScore("Late Llamas")).toHaveAttribute("data-value", "15");
  await expect(tv.locator('[data-testid="display-team"][data-leader="true"]')).toHaveAttribute("data-team", "Team 2");
});

test("undo, redo and confirmation for large deductions", async () => {
  await op.getByRole("button", { name: "Undo" }).click();
  await expect(tvScore("Late Llamas")).toHaveAttribute("data-value", "14");
  await op.getByRole("button", { name: "Redo" }).click();
  await expect(tvScore("Late Llamas")).toHaveAttribute("data-value", "15");
  await expect(op.getByRole("button", { name: "Redo" })).toBeDisabled();

  await op.getByLabel("Custom amount for Team 2").fill("60");
  await op.getByRole("button", { name: "Deduct custom amount from Team 2" }).click();
  await expect(op.getByRole("heading", { name: "Confirm deduction" })).toBeVisible();
  await op.getByRole("button", { name: "Cancel" }).click();
  await expect(opScore("Team 2")).toHaveText("37");
});

test("a phone joins as a remote control with the link alone", async () => {
  await phone.goto(remoteUrl);
  await expect(phone.getByTestId("team-card")).toHaveCount(3);
  await expect(phone.getByTestId("connection-status")).toContainText("Remote control");

  await phone.getByRole("button", { name: "Add 10 to Red Rockets" }).click();
  await expect(phone.locator('[data-team="Red Rockets"]').getByTestId("team-score")).toHaveText("14");
  await expect(opScore("Red Rockets")).toHaveText("14", { timeout: 15_000 });
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "14");

  await phone.getByRole("button", { name: "Undo" }).click();
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "4");
  await phone.getByRole("button", { name: "Redo" }).click();
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "14");

  // The remote has no way to the operator pages, and its link allows scoring only.
  await expect(phone.getByRole("link")).toHaveCount(0);
  const api = remoteUrl.replace("/remote/", "/api/remote/");
  const live = await (await phoneCtx.request.get(api)).json();
  const gameId = live.live.game.id;
  // The remote sees scores, not the operator's activity log or notes.
  expect(live.live.recent).toEqual([]);
  expect(JSON.stringify(live)).not.toContain("bonus points");
  for (const forbidden of [
    { type: "endGame" },
    { type: "resetScores" },
    { type: "removeTeam", teamId: live.live.teams[0].id },
    { type: "renameGame", name: "Hacked" },
    { type: "updateSettings", settings: { allowNegative: false } },
    { type: "setDisplayView", view: "leaderboard" },
  ]) {
    const res = await phoneCtx.request.post(`${api}/commands`, { data: { gameId, commandId: crypto.randomUUID(), command: forbidden } });
    expect(res.status(), forbidden.type).toBe(403);
  }
  // The display link is not a remote link.
  expect((await phoneCtx.request.get(displayUrl.replace("/display/", "/api/remote/"))).status()).toBe(404);
});

test("the display recovers after losing its connection", async () => {
  await displayCtx.setOffline(true);
  await expect(tv.getByTestId("display")).toHaveAttribute("data-connection", "lost", { timeout: 15_000 });
  await expect(tv.getByRole("status")).toContainText("reconnecting");
  await expect(tvScore("Team 2")).toHaveAttribute("data-value", "37");

  await op.getByRole("button", { name: "Add 10 to Red Rockets" }).click();
  await expect(opScore("Red Rockets")).toHaveText("24");
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "14");

  await displayCtx.setOffline(false);
  await expect(tv.getByTestId("display")).toHaveAttribute("data-connection", "ok", { timeout: 15_000 });
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "24");
  // Catching up is not an entrance either.
  await expect(tv.locator("[data-entering]")).toHaveCount(0);
});

test("the operator queues changes while offline and applies each once", async () => {
  await operatorCtx.setOffline(true);
  await op.getByRole("button", { name: "Add 1 to Red Rockets" }).click();
  await op.getByRole("button", { name: "Add 1 to Red Rockets" }).click();
  await expect(opScore("Red Rockets")).toHaveText("26");
  await expect(op.getByTestId("connection-status")).toContainText("Connection lost", { timeout: 20_000 });
  await operatorCtx.setOffline(false);
  await expect(op.getByTestId("connection-status")).toContainText("Connected", { timeout: 20_000 });
  await expect(opScore("Red Rockets")).toHaveText("26");
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "26");
});

test("the leaderboard button shows everyone from first to last on the big screen", async () => {
  await op.getByRole("button", { name: "Leaderboard" }).click();
  await expect(op.getByRole("button", { name: "Showing leaderboard" })).toHaveAttribute("aria-pressed", "true");
  await expect(tv.getByTestId("display-leaderboard")).toBeVisible();
  // The reveal has its own sound, and the rows land from last place up to first.
  await expect(tv.getByTestId("display")).toHaveAttribute("data-sound", /^leaderboard#/);
  const rows = tv.getByTestId("leaderboard-row");
  await expect(rows).toHaveCount(3);
  // Team 2 has 37, Red Rockets 26, Late Llamas 15.
  await expect(rows.nth(0)).toHaveAttribute("data-team", "Team 2");
  await expect(rows.nth(1)).toHaveAttribute("data-team", "Red Rockets");
  await expect(rows.nth(2)).toHaveAttribute("data-team", "Late Llamas");

  // Scoring while the leaderboard is up reorders it.
  await op.getByRole("button", { name: "Add 10 to Late Llamas" }).click();
  await op.getByRole("button", { name: "Add 10 to Late Llamas" }).click();
  await expect(rows.nth(1)).toHaveAttribute("data-team", "Late Llamas");
  await expect(rows.nth(1).locator(".slot")).toHaveAttribute("data-value", "35");
  // Overtaking someone is heard, and the climbing row flashes.
  await expect(tv.getByTestId("display")).toHaveAttribute("data-sound", /^overtake:/);
  await expect(rows.nth(1)).toHaveAttribute("data-climbed", "");

  await op.getByRole("button", { name: "Showing leaderboard" }).click();
  await expect(tv.getByTestId("display-leaderboard")).toHaveCount(0);
  await expect(tv.getByTestId("display")).toHaveAttribute("data-sound", /^board#/);
  await expect(tv.getByTestId("display-team")).toHaveCount(3);
});

test("a team added live makes an entrance and lands in its slot", async () => {
  await op.getByRole("button", { name: "Manage teams" }).click();
  await op.getByRole("button", { name: "Add team" }).click();
  await op.getByLabel("Team name").nth(3).fill("Green Giants");
  await op.getByLabel("Entrance effect for Green Giants").selectOption("hero-landing");
  await op.getByLabel("Team name").nth(1).fill("Blue Bears");
  await op.getByRole("button", { name: "Save teams" }).click();
  await expect(op.getByTestId("team-card")).toHaveCount(4);

  // Only the new team animates in, with its own sound; the others stay put.
  await expect(tv.locator('[data-entering="hero-landing"]')).toHaveCount(1);
  await expect(tv.getByTestId("display")).toHaveAttribute("data-sound", /^entrance:1#/);
  await expect(tv.locator("[data-entering]")).toHaveCount(1);
  await expectTilesAtRest(4);
  await expect(tvScore("Blue Bears")).toHaveAttribute("data-value", "37");
  await expect(tvScore("Green Giants")).toHaveAttribute("data-value", "0");
});

test("replaying entrances brings every team in and all effects end cleanly", async () => {
  test.setTimeout(150_000);
  // Grow to eight teams and give each a different effect.
  const effects = ["hero-landing", "fly-in", "smash", "rocket", "teleport", "tornado", "dash", "punch"];
  let snap = await command({ type: "addTeam", team: { name: "Team E", color: "#a855f7" } });
  for (const name of ["Team F", "Team G", "Team H"]) snap = await command({ type: "addTeam", team: { name, color: "#06b6d4" } });
  await expectTilesAtRest(8);
  for (let i = 0; i < 8; i++) await command({ type: "updateTeam", teamId: snap.teams[i].id, entrance: effects[i] });
  await tv.waitForTimeout(1500);

  await op.getByRole("button", { name: "Replay team entrances" }).click();
  await expect(tv.locator("[data-entering]")).toHaveCount(8);
  for (const effect of effects) await expect(tv.locator(`[data-entering="${effect}"]`)).toHaveCount(1);
  // Every one of the eight effects has a sound, and all of them played.
  await expect(tv.getByTestId("display")).toHaveAttribute("data-sound", /^entrance:8#/);
  await expectTilesAtRest(8);

  // Twelve to thirteen teams switches the board to ranked order; the newcomer still lands inside.
  for (const name of ["Team I", "Team J", "Team K", "Team L"]) await command({ type: "addTeam", team: { name, color: "#f97316" } });
  await expectTilesAtRest(12);
  await command({ type: "addTeam", team: { name: "Team M", color: "#ec4899", entrance: "smash" } });
  await expect(tv.locator("[data-entering]")).toHaveCount(1);
  await expectTilesAtRest(13);

  // Back to four for the rest of the run.
  const live = await (await operatorCtx.request.get("/api/games/live")).json();
  for (const t of live.live.teams.slice(4)) await command({ type: "removeTeam", teamId: t.id });
  await expectTilesAtRest(4);
});

test("entrances stay off when animations are switched off", async () => {
  await op.getByRole("button", { name: "Scoreboard settings" }).click();
  await op.getByRole("switch", { name: /Animations/ }).uncheck({ force: true });
  await op.getByRole("switch", { name: /Highlight the leader/ }).uncheck({ force: true });
  await op.getByRole("button", { name: "Save settings" }).click();
  await expect(tv.locator('[data-testid="display-team"][data-leader="true"]')).toHaveCount(0);
  await op.getByRole("button", { name: "Replay team entrances" }).click();
  await tv.waitForTimeout(2500);
  await expect(tv.locator("[data-entering]")).toHaveCount(0);

  await op.getByRole("button", { name: "Scoreboard settings" }).click();
  await op.getByRole("switch", { name: /Animations/ }).check({ force: true });
  await op.getByRole("button", { name: "Save settings" }).click();
  // Removing a team with points is confirmed in the dialog.
  await op.getByRole("button", { name: "Manage teams" }).click();
  await op.getByRole("button", { name: "Remove Green Giants" }).click();
  await op.getByRole("button", { name: "Save and remove 1" }).click();
  await expect(tv.getByTestId("display-team")).toHaveCount(3);
});

test("state survives a browser refresh on every device", async () => {
  await op.reload();
  await expect(opScore("Blue Bears")).toHaveText("37");
  await expect(op.getByRole("button", { name: "Undo" })).toBeEnabled();
  await tv.reload();
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "26");
  await expect(tv.locator("[data-entering]")).toHaveCount(0);
  await phone.reload();
  await expect(phone.locator('[data-team="Red Rockets"]').getByTestId("team-score")).toHaveText("26");
});

test("finishing shows the winner and saves it to history", async () => {
  await op.getByRole("button", { name: "Finish" }).click();
  await op.getByRole("button", { name: "Finish and save" }).click();

  // Nothing is given away yet: the host reveals the places one by one, last place first.
  const next = op.getByRole("button", { name: "Next" });
  const shownOnLaptop = op.getByTestId("reveal-row");
  const shownOnTv = tv.getByTestId("countdown-row");
  const total = (await (await operatorCtx.request.get("/api/games/live")).json()).lastFinished.teams.length;
  expect(total).toBeGreaterThan(2);
  await expect(next).toBeVisible();
  await expect(shownOnLaptop).toHaveCount(0);
  await expect(op.getByTestId("last-result-winner")).toHaveCount(0);
  await expect(op.getByTestId("last-result")).not.toContainText("Blue Bears");
  await expect(tv.getByTestId("display-countdown")).toBeVisible();
  await expect(tv.getByTestId("countdown-hidden")).toHaveCount(total);
  await expect(tv.getByTestId("display-countdown")).not.toContainText("Blue Bears");

  // Each press shows one more team, with its place and score, and keeps the earlier ones.
  const seen: string[] = [];
  for (let step = 1; step < total; step++) {
    await next.click();
    await expect(shownOnLaptop).toHaveCount(step);
    await expect(shownOnTv).toHaveCount(step);
    const newest = shownOnLaptop.first();
    const name = await newest.getAttribute("data-team");
    expect(name).not.toBe("Blue Bears");
    expect(seen).not.toContain(name);
    await expect(newest).toContainText(/\d(st|nd|rd|th)/);
    for (const earlier of seen) await expect(tv.locator(`[data-testid="countdown-row"][data-team="${earlier}"]`)).toBeVisible();
    await expect(tv.locator(`[data-testid="countdown-row"][data-team="${name}"]`)).toBeVisible();
    await expect(tv.getByTestId("display")).toHaveAttribute("data-sound", new RegExp(`^place:${step}#`));
    seen.push(name!);
  }
  // A reload in the middle keeps the reveal where it was, on both screens.
  await op.reload();
  await expect(shownOnLaptop).toHaveCount(total - 1);
  await tv.reload();
  await expect(shownOnTv).toHaveCount(total - 1);
  await expect(tv.getByTestId("countdown-hidden")).toHaveCount(1);
  await tv.getByTestId("enable-sound").click({ timeout: 3000 }).catch(() => {});

  // The last press is the winner: Next goes away and the full result is back.
  await next.click();
  await expect(op.getByTestId("last-result-winner")).toHaveText("Blue Bears");
  await expect(next).toHaveCount(0);
  await expect(op.getByRole("button", { name: "Reveal all" })).toHaveCount(0);
  // The big screen builds up with a drum roll before showing the winner.
  await expect(tv.getByTestId("winner-tease")).toBeVisible();
  await expect(tv.getByTestId("winner-tease")).toHaveCount(0, { timeout: 5000 });
  await expect(tv.getByTestId("display-results")).toContainText("Winner");
  await expect(tv.getByTestId("display-results")).toContainText("Blue Bears");
  await expect(tv.getByTestId("display")).toHaveAttribute("data-sound", /^winner#/);
  await expect(phone.getByText("Nothing to score yet")).toBeVisible({ timeout: 15_000 });

  // The result stays on the laptop after a reload, and on Home.
  await op.reload();
  await expect(op.getByTestId("last-result-winner")).toHaveText("Blue Bears");
  // A reload of the big screen shows the result without replaying the celebration.
  await tv.reload();
  await expect(tv.getByTestId("display-results")).toContainText("Blue Bears");
  await expect(tv.getByTestId("winner-tease")).toHaveCount(0);
  // After a reload the browser may already allow sound, in which case there is no button.
  await tv.getByTestId("enable-sound").click({ timeout: 3000 }).catch(() => {});
  await expect(tv.getByTestId("enable-sound")).toHaveCount(0);
  // "Show winner on big screen" replays the whole reveal, sound included.
  await op.getByRole("button", { name: "Show winner on big screen" }).click();
  await expect(op.getByText("Playing the winner reveal on the big screen.")).toBeVisible();
  await expect(tv.getByTestId("winner-tease")).toBeVisible({ timeout: 15_000 });
  await expect(tv.getByTestId("display")).toHaveAttribute("data-sound", /^winner#/);
  await op.goto("/");
  await expect(op.getByTestId("last-result-winner")).toHaveText("Blue Bears");
  await op.goto("/control");

  await op.getByRole("link", { name: "Full results" }).click();
  await expect(op.getByTestId("final-ranking").locator("li").first()).toContainText("Blue Bears");
  await expect(op.getByTestId("final-ranking").locator("li").first()).toContainText("37");
  await expect(op.getByText("Round by round")).toHaveCount(0);
  await expect(op.getByTestId("event-log")).toContainText("bonus points");
  await expect(op.getByTestId("event-log")).toContainText("Undo");
  await expect(op.getByText(/Removed along the way: .*Green Giants/)).toBeVisible();
});

test("a new scoreboard brings every team onto the screen and leaves history untouched", async () => {
  await op.getByRole("link", { name: "Home" }).click();
  await op.getByRole("link", { name: "New scoreboard" }).first().click();
  await op.getByLabel("Scoreboard name").fill("Saturday Final");
  await op.getByRole("button", { name: "Start scoreboard" }).click();
  await expect(op.getByTestId("team-card")).toHaveCount(4);

  // The TV was showing the last winner; the new scoreboard's teams all make an entrance.
  await expect(tv.locator("[data-entering]")).toHaveCount(4, { timeout: 15_000 });
  await expectTilesAtRest(4);
  await expect(phone.getByTestId("team-card")).toHaveCount(4, { timeout: 15_000 });

  await op.getByRole("button", { name: "Add 10 to Team 1" }).click();
  await op.getByRole("button", { name: "Add 10 to Team 3" }).click();
  await expect(tvScore("Team 3")).toHaveAttribute("data-value", "10");
  await op.getByRole("button", { name: "Finish" }).click();
  await op.getByRole("button", { name: "Finish and save" }).click();
  // Two teams share first place and two share third. "Reveal all" skips the countdown.
  await op.getByRole("button", { name: "Next" }).click();
  await expect(op.getByTestId("reveal-row")).toHaveCount(1);
  await expect(op.getByTestId("reveal-row").first()).toContainText("3rd");
  await op.getByRole("button", { name: "Reveal all" }).click();
  // (The home page kept in the background still holds the previous result.)
  await expect(op.getByTestId("last-result-winner").filter({ visible: true })).toHaveText("Team 1 & Team 3");
  await expect(tv.getByTestId("display-results")).toContainText("draw", { ignoreCase: true });

  // The setup page was kept in the background; it must be usable again.
  await op.getByRole("link", { name: "New scoreboard" }).first().click();
  await expect(op.getByRole("button", { name: "Start scoreboard" })).toBeEnabled();

  await op.goto("/history");
  const rows = op.getByTestId("history-list").locator("li a");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Saturday Final");
  await expect(rows.nth(0)).toContainText("Draw");
  await expect(rows.nth(1)).toContainText("Friday Quiz");
  await expect(rows.nth(1)).toContainText("Blue Bears");

  await op.getByLabel("Search history").fill("rockets");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Friday Quiz");
  await op.getByLabel("Search history").fill("");
  await op.getByRole("button", { name: "Drawn" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Saturday Final");
});

test("backup downloads everything and restore never duplicates", async () => {
  await op.goto("/settings");
  const [download] = await Promise.all([op.waitForEvent("download"), op.getByRole("link", { name: "Download backup" }).click()]);
  const path = await download.path();
  const backup = JSON.parse(await readFile(path, "utf8"));
  expect(backup.format).toBe("score-count-backup");
  expect(backup.games.map((g: { name: string }) => g.name).sort()).toEqual(["Friday Quiz", "Saturday Final"]);
  expect(backup.games.find((g: { name: string }) => g.name === "Friday Quiz").events.length).toBeGreaterThan(20);
  // Passwords and sessions are not part of a backup.
  expect(JSON.stringify(backup)).not.toMatch(/password|session/i);

  await op.getByTestId("restore-input").setInputFiles(path);
  await expect(op.getByText("Restored 0 scoreboards. 2 already here")).toBeVisible();

  await op.getByTestId("restore-input").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from('{"a":1}') });
  await expect(op.getByText("not a valid Score Count backup")).toBeVisible();
});

test("replacing a link cuts off whoever was using the old one", async () => {
  await op.getByRole("button", { name: "New big-screen link" }).click();
  await op.getByRole("button", { name: "Create new link" }).click();
  await expect(op.getByTestId("display-url")).not.toHaveText(displayUrl);
  await expect(tv.getByText("This display link is no longer valid")).toBeVisible({ timeout: 20_000 });
  const freshDisplay = (await op.getByTestId("display-url").innerText()).trim();
  await tv.goto(freshDisplay);
  await expect(tv.getByTestId("display-results")).toBeVisible();

  await op.getByRole("button", { name: "New remote link" }).click();
  await op.getByRole("button", { name: "Create new link" }).click();
  await expect(phone.getByText("This remote link no longer works")).toBeVisible({ timeout: 20_000 });
  expect((await phoneCtx.request.get(remoteUrl.replace("/remote/", "/api/remote/"))).status()).toBe(404);
});

test("the display endpoint exposes scores but not the adjustment log", async () => {
  const fresh = (await op.getByTestId("display-url").innerText()).trim();
  const res = await displayCtx.request.get(fresh.replace("/display/", "/api/display/"));
  const body = await res.json();
  expect(body.payload.teams.length).toBeGreaterThan(0);
  expect(body.payload.recent).toEqual([]);
  expect(JSON.stringify(body)).not.toContain("bonus points");
});
