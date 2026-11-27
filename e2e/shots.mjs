// Visual check helper: seeds games through the API and captures screenshots.
import { chromium } from "@playwright/test";

const base = "http://127.0.0.1:4711";
const out = process.argv[2];
const COLORS = ["#ef4444", "#3b82f6", "#22c55e", "#eab308", "#a855f7", "#f97316", "#06b6d4", "#ec4899", "#84cc16", "#14b8a6", "#6366f1", "#f43f5e"];
const NAMES = ["Red Rockets", "Blue Bears", "Green Giants", "Golden Eagles", "Purple Rain", "Orange Crush", "Cyan Cyclones", "Pink Panthers", "Lime Lizards", "Teal Titans", "Indigo Owls", "Rose Rhinos", "Team Thirteen", "Team Fourteen", "Team Fifteen", "Team Sixteen"];
const settings = { winRule: "highest", allowNegative: true, quickValues: [1, 5, 10, -1, -5], confirmDeductionAt: 50, showLeader: true, showRanks: true, animations: true, showTimer: true };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const api = ctx.request;
for (let i = 0; i < 60; i++) {
  try { if ((await api.get(base + "/login")).ok()) break; } catch {}
  await new Promise((r) => setTimeout(r, 500));
}
await api.post(base + "/api/auth/login", { data: { passcode: "shots" } });
const { displayToken } = await (await api.get(base + "/api/home")).json();
const cmd = (id, command) => api.post(`${base}/api/games/${id}/commands`, { data: { commandId: crypto.randomUUID(), command } });

const tvCtx = await browser.newContext({ viewport: { width: 1920, height: 1080 } });
const tv = await tvCtx.newPage();
const op = await ctx.newPage();

for (const n of [2, 3, 4, 5, 6, 8, 12, 16]) {
  const res = await api.post(base + "/api/games", {
    data: { name: `Championship Night`, teams: Array.from({ length: n }, (_, i) => ({ name: NAMES[i], color: COLORS[i % 12] })), settings },
  });
  const snap = await res.json();
  const id = snap.game.id;
  for (let i = 0; i < n; i++) await cmd(id, { type: "adjust", teamId: snap.teams[i].id, delta: [185, 240, 95, 1320, 60, 7, 455, 210, 33, 150, 88, 300, 12, 77, 140, 5][i] });
  await cmd(id, { type: "nextRound", name: "Lightning round" });
  await cmd(id, { type: "timerSet", mode: "countdown", durationMs: 90000 });
  await tv.setViewportSize({ width: 1920, height: 1080 });
  await tv.goto(`${base}/display/${displayToken}`);
  await tv.waitForSelector('[data-testid="display-team"]');
  await tv.waitForTimeout(600);
  await tv.screenshot({ path: `${out}/display-${String(n).padStart(2, "0")}-1080p.png` });
  if ([2, 5, 8].includes(n)) {
    await tv.setViewportSize({ width: 1280, height: 720 });
    await tv.waitForTimeout(300);
    await tv.screenshot({ path: `${out}/display-${String(n).padStart(2, "0")}-720p.png` });
    await tv.setViewportSize({ width: 1024, height: 768 });
    await tv.waitForTimeout(300);
    await tv.screenshot({ path: `${out}/display-${String(n).padStart(2, "0")}-4x3.png` });
    await tv.setViewportSize({ width: 1920, height: 1080 });
  }
  if (n === 5) {
    await op.goto(base + "/control");
    await op.waitForSelector('[data-testid="team-card"]');
    await op.waitForTimeout(400);
    await op.screenshot({ path: `${out}/operator-control.png` });
    // Catch a score mid-roll, with its change chip.
    await tv.waitForTimeout(1200);
    await cmd(id, { type: "adjust", teamId: snap.teams[0].id, delta: 25 });
    await tv.waitForFunction(() => document.querySelector('[data-team="Red Rockets"] .slot')?.getAttribute("data-value") === "210");
    await tv.waitForTimeout(260);
    await tv.screenshot({ path: `${out}/display-05-rolling.png` });
    await tv.waitForTimeout(1500);
    await tv.screenshot({ path: `${out}/display-05-settled.png` });
  }
  await cmd(id, { type: "endGame" });
  if (n === 5 || n === 16) {
    await tv.waitForSelector('[data-testid="display-results"]', { timeout: 15000 });
    await tv.waitForTimeout(1800);
    await tv.screenshot({ path: `${out}/display-results-${n}.png` });
  }
}
await op.goto(base + "/");
await op.waitForSelector('[data-testid="display-url"]');
await op.waitForTimeout(500);
await op.screenshot({ path: `${out}/operator-home.png`, fullPage: true });
await op.goto(base + "/setup");
await op.waitForSelector('text=Scoring and display');
await op.screenshot({ path: `${out}/operator-setup.png`, fullPage: true });
await op.goto(base + "/history");
await op.waitForSelector('[data-testid="history-list"] li');
await op.screenshot({ path: `${out}/operator-history.png` });
await browser.close();
console.log("done");
