import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

const PASSCODE = "test-passcode-1234";

test.describe.configure({ mode: "serial" });

let operatorCtx: BrowserContext;
let displayCtx: BrowserContext;
let op: Page;
let tv: Page;
let displayUrl: string;

const card = (name: string) => op.locator(`[data-testid="team-card"][data-team="${name}"]`);
const opScore = (name: string) => card(name).getByTestId("team-score");
const tvScore = (name: string) => tv.locator(`[data-testid="display-team"][data-team="${name}"] .slot`);

test.beforeAll(async ({ browser }) => {
  operatorCtx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  displayCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
  op = await operatorCtx.newPage();
  tv = await displayCtx.newPage();
});

test.afterAll(async () => {
  await operatorCtx.close();
  await displayCtx.close();
});

test("operator pages and APIs are locked without the passcode", async ({ request }) => {
  await op.goto("/");
  await expect(op).toHaveURL(/\/login/);

  for (const path of ["/api/home", "/api/games", "/api/games/live", "/api/settings", "/api/backup"]) {
    expect((await request.get(path)).status(), path).toBe(401);
  }
  const create = await request.post("/api/games", { data: {} });
  expect(create.status()).toBe(401);
  const restore = await request.post("/api/backup/restore", { data: {} });
  expect(restore.status()).toBe(401);
  const cmd = await request.post("/api/games/00000000-0000-4000-8000-000000000000/commands", { data: {} });
  expect(cmd.status()).toBe(401);
  expect((await request.get("/api/display/not-the-token")).status()).toBe(404);

  await op.getByLabel("Passcode").fill("wrong");
  await op.getByRole("button", { name: "Unlock" }).click();
  await expect(op.getByText("Wrong passcode.")).toBeVisible();

  await op.getByLabel("Passcode").fill(PASSCODE);
  await op.getByRole("button", { name: "Unlock" }).click();
  await expect(op.getByRole("heading", { name: "Ready when you are" })).toBeVisible();
});

test("a cross-site request is refused even with a valid session", async () => {
  const res = await operatorCtx.request.post("/api/games", {
    data: {},
    headers: { Origin: "https://evil.example" },
  });
  expect(res.status()).toBe(403);
});

test("create a game with custom teams", async () => {
  displayUrl = (await op.getByTestId("display-url").innerText()).trim();
  expect(displayUrl).toMatch(/\/display\/[\w-]{10,}$/);

  await op.getByRole("link", { name: "New game" }).click();
  await expect(op.getByRole("heading", { name: "New game" })).toBeVisible();
  await op.getByLabel("Game name").fill("Friday Quiz");

  const names = op.getByLabel("Team name");
  await expect(names).toHaveCount(4);
  await op.getByRole("button", { name: "Remove Team 4" }).click();
  await expect(names).toHaveCount(3);
  await names.nth(0).fill("Red Rockets");
  await op.getByRole("button", { name: "Add team" }).click();
  await names.nth(3).fill("Late Llamas");
  await op.getByRole("button", { name: "Remove Team 3" }).click();
  await expect(names).toHaveCount(3);

  await op.getByRole("button", { name: "Start game" }).click();
  await expect(op).toHaveURL(/\/control/);
  await expect(op.getByTestId("team-card")).toHaveCount(3);
  await expect(card("Red Rockets")).toBeVisible();
  await expect(card("Late Llamas")).toBeVisible();
});

test("the audience display shows the game and has no controls", async () => {
  await tv.goto(displayUrl);
  await expect(tv.getByTestId("display-team")).toHaveCount(3);
  await expect(tv.getByRole("heading", { name: "Friday Quiz" })).toBeVisible();
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "0");
  // Only the fullscreen toggle is interactive.
  await expect(tv.getByRole("button")).toHaveCount(1);
  await expect(tv.getByRole("link")).toHaveCount(0);
  // The display context has no operator session.
  expect((await displayCtx.request.get("/api/home")).status()).toBe(401);
  await expect(op.getByTestId("connection-status")).toContainText("1 display", { timeout: 20_000 });
});

test("quick, custom and rapid score changes reach the display", async () => {
  await op.getByRole("button", { name: "Add 5 to Red Rockets" }).click();
  await expect(opScore("Red Rockets")).toHaveText("5");
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "5");

  await op.getByLabel("Custom amount for Team 2").fill("37");
  await op.getByLabel("Note for this adjustment").fill("bonus round");
  await op.getByRole("button", { name: "Add custom amount to Team 2" }).click();
  await expect(tvScore("Team 2")).toHaveAttribute("data-value", "37");
  await expect(op.getByTestId("activity")).toContainText("bonus round");

  await op.getByRole("button", { name: "Deduct 1 from Red Rockets" }).click();
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "4");

  const plusOne = op.getByRole("button", { name: "Add 1 to Late Llamas" });
  for (let i = 0; i < 15; i++) await plusOne.click({ delay: 5 });
  await expect(opScore("Late Llamas")).toHaveText("15");
  await expect(tvScore("Late Llamas")).toHaveAttribute("data-value", "15");
  // Team 2 leads on 37.
  await expect(tv.locator('[data-testid="display-team"][data-leader="true"]')).toHaveAttribute("data-team", "Team 2");
});

test("undo and redo", async () => {
  await op.getByRole("button", { name: "Undo" }).click();
  await expect(opScore("Late Llamas")).toHaveText("14");
  await expect(tvScore("Late Llamas")).toHaveAttribute("data-value", "14");
  await op.getByRole("button", { name: "Redo" }).click();
  await expect(tvScore("Late Llamas")).toHaveAttribute("data-value", "15");
  await expect(op.getByRole("button", { name: "Redo" })).toBeDisabled();
});

test("large deductions ask for confirmation", async () => {
  await op.getByLabel("Custom amount for Team 2").fill("60");
  await op.getByRole("button", { name: "Deduct custom amount from Team 2" }).click();
  await expect(op.getByRole("heading", { name: "Confirm deduction" })).toBeVisible();
  await op.getByRole("button", { name: "Cancel" }).click();
  await expect(opScore("Team 2")).toHaveText("37");

  await op.getByLabel("Custom amount for Team 2").fill("60");
  await op.getByRole("button", { name: "Deduct custom amount from Team 2" }).click();
  await op.getByRole("button", { name: "Deduct 60" }).click();
  await expect(opScore("Team 2")).toHaveText("-23");
  await expect(tvScore("Team 2")).toHaveAttribute("data-value", "-23");
  await op.getByRole("button", { name: "Undo" }).click();
  await expect(tvScore("Team 2")).toHaveAttribute("data-value", "37");
});

test("the display recovers after losing its connection", async () => {
  await displayCtx.setOffline(true);
  await expect(tv.getByTestId("display")).toHaveAttribute("data-connection", "lost", { timeout: 15_000 });
  await expect(tv.getByRole("status")).toContainText("reconnecting");
  // Last known scores stay on screen.
  await expect(tvScore("Team 2")).toHaveAttribute("data-value", "37");

  // The operator keeps scoring meanwhile.
  await op.getByRole("button", { name: "Add 10 to Red Rockets" }).click();
  await op.getByRole("button", { name: "Add 10 to Red Rockets" }).click();
  await expect(opScore("Red Rockets")).toHaveText("24");
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "4");

  await displayCtx.setOffline(false);
  await expect(tv.getByTestId("display")).toHaveAttribute("data-connection", "ok", { timeout: 15_000 });
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "24");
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

test("rounds, team changes and settings while live", async () => {
  await op.getByRole("button", { name: "Round options" }).click();
  await op.getByPlaceholder("Name of the next round (optional)").fill("Music");
  await op.getByRole("button", { name: "Start round 2" }).click();
  await expect(tv.getByTestId("display-round")).toHaveText(/Round 2 · Music/i);
  await op.getByRole("button", { name: "Add 5 to Team 2" }).click();
  await expect(tvScore("Team 2")).toHaveAttribute("data-value", "42");

  await op.getByRole("button", { name: "Manage teams" }).click();
  await op.getByRole("button", { name: "Add team" }).click();
  await op.getByLabel("Team name").nth(3).fill("Green Giants");
  await op.getByLabel("Team name").nth(1).fill("Blue Bears");
  await op.getByRole("button", { name: "Save teams" }).click();
  await expect(op.getByTestId("team-card")).toHaveCount(4);
  await expect(tv.getByTestId("display-team")).toHaveCount(4);
  await expect(tvScore("Blue Bears")).toHaveAttribute("data-value", "42");
  await expect(tvScore("Green Giants")).toHaveAttribute("data-value", "0");

  await op.getByRole("button", { name: "Manage teams" }).click();
  await op.getByRole("button", { name: "Remove Green Giants" }).click();
  await op.getByRole("button", { name: "Save and remove 1" }).click();
  await expect(tv.getByTestId("display-team")).toHaveCount(3);

  await op.getByRole("button", { name: "Game settings" }).click();
  await op.getByRole("switch", { name: /Highlight the leader/ }).uncheck({ force: true });
  await op.getByRole("button", { name: "Save settings" }).click();
  await expect(tv.locator('[data-testid="display-team"][data-leader="true"]')).toHaveCount(0);
});

test("state survives a browser refresh on both devices", async () => {
  await op.reload();
  await expect(opScore("Blue Bears")).toHaveText("42");
  await expect(op.getByRole("button", { name: "Undo" })).toBeEnabled();
  await tv.reload();
  await expect(tvScore("Red Rockets")).toHaveAttribute("data-value", "26");
});

test("ending the game shows the winner and saves it to history", async () => {
  await op.getByRole("button", { name: "End game" }).click();
  await op.getByRole("button", { name: "End game and save" }).click();
  await expect(op.getByRole("heading", { name: "Blue Bears" })).toBeVisible();
  await expect(tv.getByTestId("display-results")).toContainText("Winner");
  await expect(tv.getByTestId("display-results")).toContainText("Blue Bears");

  await op.getByRole("link", { name: "View full results" }).click();
  await expect(op.getByTestId("final-ranking").locator("li").first()).toContainText("Blue Bears");
  await expect(op.getByTestId("final-ranking").locator("li").first()).toContainText("42");
  await expect(op.getByText("Round by round")).toBeVisible();
  await expect(op.getByRole("cell", { name: /Music/ })).toBeVisible();
  await expect(op.getByTestId("event-log")).toContainText("bonus round");
  await expect(op.getByTestId("event-log")).toContainText("Undo");
  await expect(op.getByText(/Removed during the game: Green Giants/)).toBeVisible();
});

test("a second game does not disturb the first one in history", async () => {
  // Navigate inside the app (no reload), as an operator would.
  await op.getByRole("link", { name: "Home" }).click();
  await op.getByRole("link", { name: "New game" }).click();
  await op.getByLabel("Game name").fill("Saturday Final");
  await op.getByRole("button", { name: "Start game" }).click();
  await expect(op.getByTestId("team-card")).toHaveCount(4);
  await expect(tv.getByTestId("display-team")).toHaveCount(4, { timeout: 15_000 });
  await op.getByRole("button", { name: "Add 10 to Team 1" }).click();
  await op.getByRole("button", { name: "Add 10 to Team 3" }).click();
  await expect(tvScore("Team 3")).toHaveAttribute("data-value", "10");
  await op.getByRole("button", { name: "End game" }).click();
  await op.getByRole("button", { name: "End game and save" }).click();
  await expect(tv.getByTestId("display-results")).toContainText("draw", { ignoreCase: true });

  // The setup page was kept in the background; it must be usable again.
  await op.getByRole("link", { name: "New game" }).click();
  await expect(op.getByRole("button", { name: "Start game" })).toBeEnabled();

  await op.goto("/history");
  const rows = op.getByTestId("history-list").locator("li a");
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(0)).toContainText("Saturday Final");
  await expect(rows.nth(0)).toContainText("Draw");
  await expect(rows.nth(1)).toContainText("Friday Quiz");
  await expect(rows.nth(1)).toContainText("Blue Bears");

  await op.getByLabel("Search games").fill("rockets");
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Friday Quiz");
  await op.getByLabel("Search games").fill("");
  await op.getByRole("button", { name: "Drawn" }).click();
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText("Saturday Final");
});

test("backup downloads every game and restore never duplicates", async () => {
  await op.goto("/settings");
  const [download] = await Promise.all([op.waitForEvent("download"), op.getByRole("link", { name: "Download backup" }).click()]);
  const path = await download.path();
  const backup = JSON.parse(await readFile(path, "utf8"));
  expect(backup.format).toBe("score-count-backup");
  expect(backup.games.map((g: { name: string }) => g.name).sort()).toEqual(["Friday Quiz", "Saturday Final"]);
  expect(backup.games.find((g: { name: string }) => g.name === "Friday Quiz").events.length).toBeGreaterThan(20);

  await op.getByTestId("restore-input").setInputFiles(path);
  await expect(op.getByRole("status")).toContainText("Restored 0 games. 2 already here");

  await op.getByTestId("restore-input").setInputFiles({ name: "x.json", mimeType: "application/json", buffer: Buffer.from("{\"a\":1}") });
  await expect(op.getByRole("status")).toContainText("not a valid Score Count backup");
});

test("replacing the display link cuts off the old one", async () => {
  await op.getByRole("button", { name: "Create a new link" }).click();
  await op.getByRole("button", { name: "Create new link" }).click();
  await expect(op.getByTestId("display-url")).not.toHaveText(displayUrl);
  await expect(tv.getByText("This display link is no longer valid")).toBeVisible({ timeout: 20_000 });
  const fresh = (await op.getByTestId("display-url").innerText()).trim();
  await tv.goto(fresh);
  await expect(tv.getByTestId("display-results")).toBeVisible();
});

test("locking signs the operator out", async () => {
  await op.getByRole("button", { name: "Lock" }).click();
  await expect(op).toHaveURL(/\/login/);
  expect((await operatorCtx.request.get("/api/home")).status()).toBe(401);
});

test("signing in never redirects to another site", async ({ baseURL }) => {
  await op.goto("/login?next=/%5Cevil.example");
  await op.getByLabel("Passcode").fill(PASSCODE);
  await op.getByRole("button", { name: "Unlock" }).click();
  await expect(op.getByRole("link", { name: "New game" })).toBeVisible();
  expect(op.url()).toBe(`${baseURL}/`);
});

test("the display endpoint exposes scores but not the adjustment log", async () => {
  const fresh = (await op.getByTestId("display-url").innerText()).trim();
  const res = await displayCtx.request.get(fresh.replace("/display/", "/api/display/"));
  const body = await res.json();
  expect(body.payload.teams.length).toBeGreaterThan(0);
  expect(body.payload.recent).toEqual([]);
  expect(JSON.stringify(body)).not.toContain("bonus round");
});
