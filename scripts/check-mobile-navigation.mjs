import assert from "node:assert/strict";

// Run against a local Vite build with Playwright available. All API traffic is mocked.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const origin = process.env.SMOKE_ORIGIN || "http://127.0.0.1:8898";
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(5000);
  page.on("pageerror", error => console.error(error.message));
  await page.addInitScript(() => localStorage.setItem("control-token", "fixture"));
  const at = new Date().toISOString();
  const chat = id => ({
    id, title: `Fixture chat ${id}`, projectName: "Fixture project", projectPath: "/tmp/fixture",
    createdAt: at, updatedAt: at, hasResponse: true, lastPrompt: null, lastResponse: null,
    messages: [{ id: id + "-reply", role: "assistant", kind: "assistant_final", text: `History for ${id}`, createdAt: at, isFinal: true }]
  });
  const a = chat("a"), b = chat("b"), c = chat("c");
  const failed = { id: "a-job", chatId: "a", projectPath: a.projectPath, status: "failed", error: "Job event for A", createdAt: at, finishedAt: at, promptPreview: "Job A", textLength: 5 };
  const state = {
    access: { mode: "full" }, bridge: { mode: "simulation", tokenRequired: true },
    server: { name: "Fixture", uptimeSeconds: 1, clients: 1 },
    runner: { mode: "simulation", activeJobs: 0, queuedJobs: 0, recentJobs: [], settings: { model: "fixture", reasoningEffort: "medium", speed: "default" }, settingsOptions: { models: [], reasoningEfforts: [], speeds: [], modelCapabilities: {} }, usage: null }
  };
  let socket;
  await page.routeWebSocket("**/ws**", connection => {
    socket = connection;
    connection.send(JSON.stringify({ state }));
  });
  let holdA = false, releaseA;
  let holdAJobs = false, releaseAJobs;
  let holdB = false, releaseB;
  let aHistoryRequests = 0;
  const waitUntil = async predicate => {
    for (let attempt = 0; !predicate() && attempt < 40; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert(predicate(), "expected intercepted request did not arrive");
  };
  await page.route("**/api/**", async route => {
    const path = new URL(route.request().url()).pathname;
    let json = {};
    if (path === "/api/auth/verify") json = { ok: true, state };
    else if (path === "/api/state") json = state;
    else if (path === "/api/chats") json = { totalChats: 3, projects: [{ ...a, name: a.projectName, chats: [a, b, c] }] };
    else if (path.endsWith("/jobs")) {
      if (path === "/api/chats/a/jobs" && holdAJobs && !releaseAJobs) {
        await new Promise(resolve => { releaseAJobs = resolve; });
      }
      json = { jobs: [] };
    }
    else if (path === "/api/chats/activity") json = { runs: [] };
    else if (path === "/api/acknowledgments") json = { acknowledgments: [] };
    else if (path === "/api/chats/a") {
      aHistoryRequests++;
      json = a;
      if (holdA && !releaseA) {
        await new Promise(resolve => { releaseA = resolve; });
        json = { ...a, messages: [{ ...a.messages[0], text: "Superseded response for A" }] };
      }
    } else if (path === "/api/chats/b") {
      if (holdB && !releaseB) await new Promise(resolve => { releaseB = resolve; });
      json = b;
    } else if (path === "/api/chats/c") json = c;
    await route.fulfill({ json });
  });
  await page.goto(origin + "/?chat=a");
  await page.getByText("History for a", { exact: true }).waitFor();
  const work = page.getByRole("button", { name: /Open Work inbox/ });
  const dialog = page.getByRole("dialog", { name: "Work inbox" });
  await work.dispatchEvent("pointerdown", { pointerType: "touch", clientX: 320, clientY: 28 });
  await work.dispatchEvent("pointermove", { pointerType: "touch", clientX: 340, clientY: 28 });
  await work.dispatchEvent("pointerup", { pointerType: "touch" });
  await work.dispatchEvent("click", { detail: 1 });
  assert.equal(await dialog.count(), 0, "a synthesized click after dragging on Work must be ignored");
  await work.tap();
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Close" }).tap();

  holdAJobs = holdB = true;
  await page.getByRole("button", { name: "Chat actions" }).tap();
  await page.getByRole("button", { name: "Refresh this chat" }).tap();
  await waitUntil(() => releaseAJobs);
  const cdp = await page.context().newCDPSession(page);
  for (const [type, x] of [["touchStart", 8], ["touchMove", 100], ["touchEnd", null]]) {
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === null ? [] : [{ x, y: 120 }] });
  }
  await page.locator(".remote-shell.is-menu-open").waitFor();
  assert.equal(await dialog.count(), 0);
  assert.equal(await work.count(), 0, "Work cannot receive taps while the mobile drawer is open");
  await page.getByRole("button", { name: /Fixture chat b/ }).tap();
  await waitUntil(() => releaseB);
  const requestsBeforeRefreshResumes = aHistoryRequests;
  releaseAJobs();
  await page.getByRole("button", { name: "Chat actions" }).tap();
  await page.getByRole("button", { name: "Refresh this chat" }).and(page.locator(":enabled")).waitFor();
  assert.equal(aHistoryRequests, requestsBeforeRefreshResumes, "the old refresh must not start a history request or invalidate B");
  releaseB();
  await page.getByText("History for b", { exact: true }).waitFor();

  holdA = true;
  await page.getByRole("button", { name: "Open menu" }).tap();
  await page.getByRole("button", { name: /Fixture chat a/ }).tap();
  await waitUntil(() => releaseA);
  await page.getByRole("button", { name: "Open menu" }).tap();
  await page.getByRole("button", { name: /Fixture chat b/ }).tap();
  await page.getByText("History for b", { exact: true }).waitFor();
  socket.send(JSON.stringify({ event: { detail: { job: failed } } }));
  await page.evaluate(() => navigator.serviceWorker.dispatchEvent(new MessageEvent("message", {
    origin: location.origin, data: { type: "codex-open-chat", target: { id: "fixture-push", chatId: "c", jobId: "c-job", createdAt: Date.now() } }
  })));
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Close" }).tap();
  await page.getByText("History for c", { exact: true }).waitFor();
  const oldResponse = page.waitForResponse(response => new URL(response.url()).pathname === "/api/chats/a");
  releaseA();
  await oldResponse;
  assert.equal(await page.getByText("Superseded response for A").count(), 0);
  assert.equal(await page.getByText("History for a", { exact: true }).count(), 0);
  assert.equal(await page.getByText("Job event for A", { exact: true }).count(), 0);
  await page.getByRole("button", { name: "Open menu" }).tap();
  await page.getByRole("button", { name: /Fixture chat a/ }).tap();
  await page.getByText("History for a", { exact: true }).waitFor();
  assert.equal(await page.getByText("Superseded response for A").count(), 0);
  assert.equal(await page.getByText("History for b", { exact: true }).count(), 0);
  assert.equal(await page.getByText("History for c", { exact: true }).count(), 0);
  await page.goto(origin + "/?chat=c&job=c-job");
  await dialog.waitFor();
  await dialog.getByRole("button", { name: "Close" }).tap();
  await page.getByText("History for c", { exact: true }).waitFor();
  console.log("Phone fixture passed: Work tap/drag, edge swipe, delayed history, job event and push navigation");
} finally {
  await browser.close();
}
