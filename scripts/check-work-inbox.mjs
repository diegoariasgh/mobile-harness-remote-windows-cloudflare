import assert from "node:assert/strict";

// Stub the existing Remote API against a built local client.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const origin = process.env.SMOKE_ORIGIN || "http://127.0.0.1:8898";
assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
const browser = await chromium.launch();

try {
  for (const width of [390, 1280]) {
    const page = await browser.newPage({ viewport: { width, height: 800 }, isMobile: width < 500, hasTouch: width < 500 });
    page.setDefaultTimeout(6000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem("control-token", "fixture"));
    const date = new Date().toISOString();
    const approval = { id: "approval-1", summary: "Review a real fixture decision", reply: "yes", model: "fixture", reasoningEffort: "medium" };
    const chat = id => ({ id, title: `Chat ${id}`, projectName: "Fixture project", projectPath: "/tmp/fixture",
      createdAt: date, updatedAt: date, lastPrompt: null, lastResponse: null, messages: [] });
    const a = chat("intake"), b = { ...chat("worker"), projectName: "Delivery project", pendingConfirmation: approval };
    const job = (id, status, promptPreview) => ({ id, chatId: b.id, clientRequestId: `request-${id}`,
      projectPath: b.projectPath, status, promptPreview, createdAt: date, finishedAt: status === "completed" ? date : undefined, textLength: promptPreview.length });
    const tracked = [
      job("running", "running", "Active fixture task"),
      job("verified", "completed", "Verified fixture task"),
      job("pending", "completed", "Pending fixture task"),
      job("blocked", "completed", "Blocked fixture task"),
      job("mismatch", "completed", "Other attempt fixture task")
    ];
    const receipt = (id, status, brief, requestId = `request-${id}`) => ({
      id: `task-${id}`, parent: a.id, jobId: id, chatId: b.id, requestId, status, reason: status, attempt: 1,
      settings: { model: "fixture", reasoningEffort: "medium", speed: "default" }, brief
    });
    let mode = "empty";
    let posts = 0;
    let releaseOlder;
    let delayReceipt = false;
    const verifiedBrief = { result: "Checked fixture output", verification: "Fixture evidence", artifacts: [], blocker: "" };
    const exactReceipt = receipt("verified", "completed", verifiedBrief);
    const state = { access: { mode: "full" }, bridge: { mode: "simulation", tokenRequired: true },
      server: { name: "Fixture", uptimeSeconds: 1, clients: 1 }, runner: {
        mode: "simulation", activeJobs: 0, queuedJobs: 0, recentJobs: [], usage: null,
        settings: { model: "fixture", reasoningEffort: "medium", speed: "default" },
        settingsOptions: { models: [], reasoningEfforts: [], speeds: [], modelCapabilities: {} }
      } };
    let bridge;
    await page.routeWebSocket("**/ws**", socket => {
      bridge = socket;
      socket.send(JSON.stringify({ state }));
    });
    await page.route("**/api/**", async route => {
      const request = route.request();
      const p = new URL(request.url()).pathname;
      let json = {}, status = 200;
      if (request.method() !== "GET" && /(?:confirmation|prompt|task-dispatch)(?:\/|$)/.test(p)) posts++;
      if (p === "/api/auth/verify") json = { ok: true, state };
      else if (p === "/api/state") json = state;
      else if (p === "/api/chats") json = { totalChats: 2, projects: [{ ...a, chats: [a, b] }] };
      else if (p === "/api/jobs" && mode === "stale") status = 503;
      else if (p.endsWith("/jobs")) json = { jobs: mode === "empty" || p.includes("/intake/") ? [] : tracked };
      else if (p === "/api/acknowledgments") json = { acknowledgments: mode === "empty" ? [] : [{ ...approval, cid: b.id }, { ...approval, id: "intake-decision", cid: a.id, summary: "Review intake decision" }] };
      else if (p === "/api/chats/activity") json = { runs: [] };
      else if (p === "/api/chats/intake") json = a;
      else if (p === "/api/chats/worker") json = b;
      else if (p === "/api/task-dispatch") {
        if (mode === "stale") status = 503;
        if (delayReceipt && !releaseOlder) {
          await new Promise(resolve => { releaseOlder = resolve; });
          json = { tasks: [receipt("verified", "result-pending", null)] };
        } else json = { tasks: [
          exactReceipt, exactReceipt,
          receipt("pending", "result-pending", null),
          receipt("blocked", "needs-input", { ...verifiedBrief, result: "Blocked output", blocker: "Missing input from fixture owner" }),
          receipt("mismatch", "completed", verifiedBrief, "wrong-request")
        ] };
      }
      return route.fulfill({ json, status });
    });

    await page.goto(origin + "/?chat=intake");
    const trigger = page.getByRole("button", { name: /Open Work inbox/ });
    const dialog = page.getByRole("dialog", { name: "Work inbox" });
    await trigger.click();
    await dialog.getByText("Nothing waiting for your decision.", { exact: true }).waitFor();
    await dialog.getByText("No running or queued jobs.", { exact: true }).waitFor();
    const brief = dialog.getByRole("region", { name: "Daily Brief" });
    await brief.getByText(/No decisions, blockers/).waitFor();
    mode = "ready";
    await dialog.getByRole("button", { name: "Refresh" }).click();
    const card = text => dialog.locator(".work-card").filter({ hasText: text });
    await card("Verified fixture task").getByText("Verified worker receipt").waitFor();
    await card("Pending fixture task").getByText("Worker brief pending verification.").waitFor();
    assert(bridge);
    bridge.send(JSON.stringify({ event: { type: "status", createdAt: date,
      detail: { action: "push-job-notification", chatId: b.id, jobId: "verified", result: { sent: 1 } } } }));
    await card("Verified fixture task").getByText(/device delivery unconfirmed/).waitFor();
    await card(approval.summary).getByText(/Chat updated/).waitFor();
    assert.equal(await card("Other attempt fixture task").getByText("Verified worker receipt").count(), 0);
    assert.deepEqual(await dialog.locator(".work-counts strong").allTextContents(), ["3", "1", "3"]);
    assert.equal(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth), true, "Work must fit the viewport");
    await brief.getByRole("link", { name: "Checked fixture output" }).waitFor();
    assert.equal(await brief.getByRole("link", { name: "Checked fixture output" }).count(), 1);
    await brief.getByRole("link", { name: "Pending fixture task" }).waitFor();
    await brief.getByRole("link", { name: "Missing input from fixture owner" }).waitFor();
    await card("Blocked fixture task").getByText("Runner status: Completed").waitFor();
    await brief.getByText(/Delivery project · Chat worker/).first().waitFor();
    await brief.getByText(/Fixture project · Chat intake/).waitFor();
    if (width === 390 && process.env.WORK_BRIEF_SCREENSHOT) await page.screenshot({ path: process.env.WORK_BRIEF_SCREENSHOT });

    delayReceipt = true;
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    for (let attempt = 0; !releaseOlder && attempt < 30; attempt++) await new Promise(r => setTimeout(r, 50));
    assert(releaseOlder, "the older receipt response must be held");
    const freshReceipt = page.waitForResponse(response => new URL(response.url()).pathname === "/api/task-dispatch");
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await freshReceipt;
    const oldReceipt = page.waitForResponse(response => new URL(response.url()).pathname === "/api/task-dispatch");
    releaseOlder();
    await oldReceipt;
    await card("Verified fixture task").getByText("Verified worker receipt").waitFor();
    mode = "stale";
    await dialog.getByRole("button", { name: "Refresh" }).click();
    await page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await dialog.getByText(/Worker receipts may be stale/).waitFor();
    await dialog.getByText(/(?:Offline|Could not refresh) · showing last known state/).waitFor();
    assert.deepEqual(await dialog.locator(".work-counts strong").allTextContents(), ["3", "1", "3"]);
    mode = "ready";
    await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await dialog.getByText(/Worker receipts may be stale/).waitFor({ state: "hidden" });
    await card(approval.summary).getByRole("button", { name: "Review" }).click();
    await page.getByRole("group", { name: /Worker requests confirmation/ }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "pending-chat-confirmation");
    assert.equal(new URL(page.url()).searchParams.get("chat"), b.id);
    assert.equal(posts, 0, "Review must not send a decision or prompt");
    await trigger.click();
    await card("Active fixture task").getByRole("button", { name: "View progress" }).click();
    assert.equal(new URL(page.url()).searchParams.get("job"), "running");
    await dialog.waitFor({ state: "hidden" });
    await trigger.click();
    await card("Pending fixture task").locator("summary").click();
    await card("Pending fixture task").getByRole("link", { name: "Exact job link" }).click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(new URL(page.url()).searchParams.get("chat"), b.id);
    assert.equal(new URL(page.url()).searchParams.get("job"), "pending");
    await page.goBack();
    assert.equal(new URL(page.url()).searchParams.get("job"), "running");
    await dialog.waitFor({ state: "hidden" });
    await page.goForward();
    assert.equal(new URL(page.url()).searchParams.get("job"), "pending");
    await dialog.waitFor({ state: "hidden" });
    await page.goto(origin + "/?chat=worker&job=verified");
    await dialog.locator(".work-selected").getByText("Verified fixture task").waitFor();
    await card("Verified fixture task").getByRole("button", { name: "Open result" }).click();
    assert.equal(new URL(page.url()).searchParams.get("chat"), b.id);
    assert.equal(new URL(page.url()).searchParams.get("job"), "verified");
    assert.equal(posts, 0);
    assert.deepEqual(errors, []);
    console.log(`Work inbox fixture passed at ${width}px`);
    await page.close();
  }
} finally {
  await browser.close();
}
