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
    const date = "2026-12-05T10:00:00.000Z";
    const approval = { id: "approval-1", summary: "Review a real fixture decision", reply: "yes", model: "fixture", reasoningEffort: "medium" };
    const chat = id => ({ id, title: `Chat ${id}`, projectName: "Fixture project", projectPath: "/tmp/fixture",
      createdAt: date, updatedAt: date, lastPrompt: null, lastResponse: null, messages: [] });
    const a = chat("intake"), b = { ...chat("worker"), pendingConfirmation: approval };
    const job = (id, status, promptPreview) => ({ id, chatId: b.id, clientRequestId: `request-${id}`,
      projectPath: b.projectPath, status, promptPreview, createdAt: date, textLength: promptPreview.length });
    const tracked = [
      job("running", "running", "Active fixture task"),
      job("verified", "completed", "Verified fixture task"),
      job("pending", "completed", "Pending fixture task"),
      job("mismatch", "completed", "Other attempt fixture task")
    ];
    const receipt = (id, status, brief, requestId = `request-${id}`) => ({
      id: `task-${id}`, parent: a.id, jobId: id, chatId: b.id, requestId, status, reason: status, attempt: 1,
      settings: { model: "fixture", reasoningEffort: "medium", speed: "default" }, brief
    });
    let mode = "empty";
    let posts = 0;
    const state = { access: { mode: "full" }, bridge: { mode: "simulation", tokenRequired: true },
      server: { name: "Fixture", uptimeSeconds: 1, clients: 1 }, runner: {
        mode: "simulation", activeJobs: 0, queuedJobs: 0, recentJobs: [], usage: null,
        settings: { model: "fixture", reasoningEffort: "medium", speed: "default" },
        settingsOptions: { models: [], reasoningEfforts: [], speeds: [], modelCapabilities: {} }
      } };
    await page.routeWebSocket("**/ws**", socket => socket.send(JSON.stringify({ state })));
    await page.route("**/api/**", route => {
      const request = route.request();
      const p = new URL(request.url()).pathname;
      let json = {}, status = 200;
      if (request.method() !== "GET" && /(?:confirmation|prompt|task-dispatch)(?:\/|$)/.test(p)) posts++;
      if (p === "/api/auth/verify") json = { ok: true, state };
      else if (p === "/api/state") json = state;
      else if (p === "/api/chats") json = { totalChats: 2, projects: [{ ...a, chats: [a, b] }] };
      else if (p === "/api/jobs" && mode === "stale") status = 503;
      else if (p.endsWith("/jobs")) json = { jobs: mode === "empty" || p.includes("/intake/") ? [] : tracked };
      else if (p === "/api/acknowledgments") json = { acknowledgments: mode === "empty" ? [] : [{ ...approval, cid: b.id }] };
      else if (p === "/api/chats/activity") json = { runs: [] };
      else if (p === "/api/chats/intake") json = a;
      else if (p === "/api/chats/worker") json = b;
      else if (p === "/api/task-dispatch") json = { tasks: [
        receipt("verified", "completed", { result: "Checked fixture output", verification: "Fixture evidence", artifacts: [], blocker: "" }),
        receipt("pending", "result-pending", null),
        receipt("mismatch", "completed", { result: "Different attempt result", verification: "Different attempt", artifacts: [], blocker: "" }, "wrong-request")
      ] };
      return route.fulfill({ json, status });
    });

    await page.goto(origin + "/?chat=intake");
    const trigger = page.getByRole("button", { name: /Open Work inbox/ });
    const dialog = page.getByRole("dialog", { name: "Work inbox" });
    await trigger.click();
    await dialog.getByText("Nothing waiting for your decision.", { exact: true }).waitFor();
    await dialog.getByText("No running or queued jobs.", { exact: true }).waitFor();
    mode = "ready";
    await dialog.getByRole("button", { name: "Refresh" }).click();
    const card = text => dialog.locator(".work-card").filter({ hasText: text });
    await card("Verified fixture task").getByText("Verified worker receipt").waitFor();
    await card("Pending fixture task").getByText("Worker brief pending verification.").waitFor();
    await card(approval.summary).getByText(/Chat updated/).waitFor();
    assert.equal(await card("Other attempt fixture task").getByText("Verified worker receipt").count(), 0);
    assert.deepEqual(await dialog.locator(".work-counts strong").allTextContents(), ["1", "1", "3"]);
    assert.equal(await dialog.evaluate(node => node.scrollWidth <= node.clientWidth), true, "Work must fit the viewport");
    mode = "stale";
    await dialog.getByRole("button", { name: "Refresh" }).click();
    await dialog.getByRole("status").getByText(/showing last known state/).waitFor();
    assert.deepEqual(await dialog.locator(".work-counts strong").allTextContents(), ["1", "1", "3"]);
    mode = "ready";
    await card(approval.summary).getByRole("button", { name: "Review" }).click();
    await page.getByRole("group", { name: /Worker requests confirmation/ }).waitFor();
    await page.waitForFunction(() => document.activeElement?.id === "pending-chat-confirmation");
    assert.equal(new URL(page.url()).searchParams.get("chat"), b.id);
    assert.equal(posts, 0, "Review must not send a decision or prompt");
    await trigger.click();
    await card("Active fixture task").getByRole("button", { name: "View progress" }).click();
    assert.equal(new URL(page.url()).searchParams.get("job"), "running");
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
