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
    else if (path === "/api/chats/a/prompt") json = { ok: true, disposition: "started" };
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
  // Reopen A with a legacy cached prompt that was acknowledged before the
  // server's moving history window advanced. A terminal event refreshes A.
  const newer = new Date(Date.parse(at) + 1).toISOString();
  const older = new Date(Date.parse(at) - 600000).toISOString();
  const expiredEcho = { id: "optimistic-user-old", role: "user", kind: "user_prompt", text: "Old acknowledged prompt", createdAt: older };
  const latest = [
    { id: "new-prompt", role: "user", kind: "user_prompt", text: "Current prompt A", createdAt: at },
    { id: "new-reply", role: "assistant", kind: "assistant_final", text: "Current response A", createdAt: newer, isFinal: true },
    { id: "new-complete", role: "system", kind: "task_complete", text: "Run complete", createdAt: newer }
  ];
  a.messages = latest;
  await page.evaluate(({ chat, expiredEcho }) => {
    localStorage.setItem("chat-history-cache-v3", JSON.stringify([
      { chat: { ...chat, messages: [...chat.messages, expiredEcho] }, mode: "final", cachedAt: new Date().toISOString() }
    ]));
    const reopen = new URL(location.href);
    reopen.search = "?chat=a";
    location.href = reopen.href;
  }, { chat: a, expiredEcho });
  await page.getByText("Current response A", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Open menu" }).tap();
  await page.getByRole("button", { name: /Fixture chat b/ }).tap();
  await page.getByText("History for b", { exact: true }).waitFor();
  socket.send(JSON.stringify({ event: { detail: { job: { ...failed, status: "completed" } } } }));
  assert.equal(await page.getByRole("separator", { name: "Run complete" }).count(), 1, "B retains only its own divider");
  assert.equal(await page.getByText("Current response A", { exact: true }).count(), 0);
  await page.getByRole("button", { name: "Open menu" }).tap();
  await page.getByRole("button", { name: /Fixture chat a/ }).tap();
  await page.getByText("Current response A", { exact: true }).waitFor();
  assert.equal(await page.getByText("Old acknowledged prompt", { exact: true }).count(), 0,
    "a cached echo outside the history window must not reappear after the current reply");
  const timeline = page.locator(".chat-message-group, .run-complete-separator");
  const entries = await timeline.allTextContents();
  assert.equal(entries.length, 3);
  assert.match(entries[0], /Current prompt A/);
  assert.match(entries[1], /Current response A/);
  assert.match(entries[2], /RUN COMPLETE/i);
  const composer = page.getByRole("textbox", { name: "New prompt" });
  await composer.fill("Local prompt awaiting echo");
  await page.getByRole("button", { name: "Send prompt" }).tap();
  const localBubble = page.getByLabel("Recent chat messages").getByText("Local prompt awaiting echo", { exact: true });
  await localBubble.waitFor();
  await page.waitForFunction(() => document.querySelector(".composer-editor")?.textContent === "");
  const bubbleKey = await localBubble.evaluate(node => node.closest("[data-render-key]").dataset.renderKey);
  const echoAt = new Date(Date.now() + 1000).toISOString();
  const laterAt = new Date(Date.now() + 2000).toISOString();
  const echo = { id: "server-echo", role: "user", kind: "user_prompt", text: "Local prompt awaiting echo", createdAt: echoAt };
  const echoReply = { ...latest[1], id: "echo-reply", text: "Acknowledged run", createdAt: laterAt };
  const echoDivider = { ...latest[2], id: "echo-complete", createdAt: laterAt };
  a.messages = [...latest, echo, echoReply, echoDivider];
  socket.send(JSON.stringify({ event: { detail: { job: { ...failed, status: "completed" } } } }));
  await page.getByText("Acknowledged run", { exact: true }).waitFor();
  assert.equal(await localBubble.count(), 1);
  assert.equal(await localBubble.evaluate(node => node.closest("[data-render-key]").dataset.renderKey), bubbleKey,
    "acknowledgment keeps the original bubble identity");
  const latestAt = new Date(Date.now() + 5000).toISOString();
  a.messages = [
    { ...latest[0], id: "latest-prompt", createdAt: latestAt, text: "Newest prompt" },
    { ...latest[1], id: "latest-reply", createdAt: latestAt, text: "Newest response" },
    { ...latest[2], id: "latest-complete", createdAt: latestAt }
  ];
  socket.send(JSON.stringify({ event: { detail: { job: { ...failed, status: "completed" } } } }));
  await page.getByText("Newest response", { exact: true }).waitFor();
  const afterWindowAdvance = await timeline.allTextContents();
  assert.equal(await localBubble.count(), 1);
  assert(afterWindowAdvance.findIndex(text => text.includes("Local prompt awaiting echo")) <
    afterWindowAdvance.findIndex(text => text.includes("Newest response")),
    "an acknowledged prompt retained by quiet refresh stays in its own historical turn");
  console.log("Phone fixture passed: Work tap/drag, edge swipe, delayed history, job event and push navigation");
} finally {
  await browser.close();
}
