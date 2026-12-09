import { Inbox, CircleAlert, Activity, CheckCircle2, ArrowUpRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { rankWorkPriority } from "./workPriority";

export type WorkInput = { id: string; cid: string; summary: string; createdAt?: string };
export type WorkChat = { id: string; title: string; projectName: string; updatedAt?: string };
export type WorkJob = {
  id: string; chatId: string; projectPath: string; status: string; promptPreview: string;
  clientRequestId?: string; notBefore?: string; finishedAt?: string; startedAt?: string; createdAt: string;
  notificationSummary?: string; activityUnverified?: boolean;
};

export function WorkTrigger(props: { pending: number; active: number; open: boolean; onOpen: () => void }) {
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const cue = [props.pending ? `${props.pending} need input` : "", props.active ? `${props.active} active` : ""].filter(Boolean).join(" · ") || "Jobs & approvals";
  return <button className={`work-trigger ${props.pending ? "work-trigger-attention" : ""}`}
    type="button" aria-haspopup="dialog" aria-expanded={props.open}
    aria-label={`Open Work inbox. ${cue}`}
    onPointerDown={(event) => {
      dragged.current = false;
      touchStart.current = event.pointerType === "touch" ? { x: event.clientX, y: event.clientY } : null;
    }}
    onPointerMove={(event) => {
      const start = touchStart.current;
      if (start && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) dragged.current = true;
    }}
    onPointerUp={() => { touchStart.current = null; }}
    onPointerCancel={() => {
      touchStart.current = null;
      dragged.current = true;
    }}
    onClick={(event) => {
      // Some mobile browsers still emit a click after a drag on the same button.
      if (event.detail === 0 || !dragged.current) props.onOpen();
    }}>
    <Inbox size={18} aria-hidden="true" />
    <span><strong>Work</strong><small>{cue}</small></span>
  </button>;
}

export type WorkTaskReceipt = {
  id: string;
  parent: string;
  dependsOn?: string[];
  chatId: string;
  requestId: string;
  jobId: string | null;
  status: string;
  reason: string;
  brief: { result: string; verification: string; blocker: string } | null;
};

export type WorkReceiptSnapshot = {
  receipts: WorkTaskReceipt[];
  freshness: "loading" | "current" | "stale";
};

function matchReceipt(job: WorkJob, receipts: WorkTaskReceipt[]) {
  if (!job.clientRequestId) return undefined;
  const matches = receipts.filter(receipt => receipt.jobId === job.id &&
    receipt.chatId === job.chatId && receipt.requestId === job.clientRequestId);
  const first = matches[0];
  // Identical repeats are harmless. Conflicting records for one attempt
  // cannot verify a result until the authoritative snapshot reconciles.
  return first && matches.every(receipt => receipt.id === first.id &&
    receipt.status === first.status && receipt.brief?.result === first.brief?.result &&
    receipt.brief?.verification === first.brief?.verification && receipt.brief?.blocker === first.brief?.blocker)
    ? first : undefined;
}

function WorkLink({ chat, job, onOpen, children }: {
  chat: string;
  job?: string;
  onOpen: () => void;
  children: React.ReactNode;
}) {
  const href = `/?chat=${encodeURIComponent(chat)}${job ? `&job=${encodeURIComponent(job)}` : ""}`;
  return <a href={href} onClick={event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    onOpen();
  }}>{children}</a>;
}

function WorkTime({ value }: { value?: string }) {
  return value && Number.isFinite(Date.parse(value))
    ? <time dateTime={value}>{new Date(value).toLocaleString()}</time>
    : <span>Time unavailable</span>;
}

export function WorkSheet(props: {
  jobs: WorkJob[];
  dispatch?: (onReceipts: (snapshot: WorkReceiptSnapshot) => void) => React.ReactNode;
  inputs: WorkInput[];
  chats: Map<string, WorkChat>;
  recents: string[];
  focusJob: string | null;
  priorityParentChatId?: string;
  freshness: string;
  onClose: () => void;
  onOpen: (chat: string, job?: string) => void;
  onReview: (input: WorkInput) => void;
  onRefresh: () => void;
  label: (jobId: string) => string;
  pushStatus: (job: WorkJob) => string;
}) {
  const [snapshot, setSnapshot] = useState<WorkReceiptSnapshot>({ receipts: [], freshness: "loading" });
  const dialog = useRef<HTMLDialogElement>(null);
  const target = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  const focused = props.jobs.some(job => job.id === props.focusJob);
  useEffect(() => {
    if (focused && target.current) target.current.scrollIntoView({ block: "nearest" });
  }, [focused, props.focusJob]);

  const tracked = props.jobs.map(job => {
    const receipt = props.dispatch ? matchReceipt(job, snapshot.receipts) : undefined;
    const brief = job.status === "completed" ? receipt?.brief : null;
    const confirmed = Boolean(brief && receipt?.status === "completed");
    const awaiting = job.status === "completed" && !brief &&
      (receipt?.status === "result-pending" || job.clientRequestId?.startsWith("dispatch:") === true);
    return { job, receipt, brief, confirmed, awaiting };
  });
  const priority = rankWorkPriority(
    props.chats, props.inputs, tracked, props.dispatch ? snapshot.receipts : [], props.priorityParentChatId,
  );
  const priorityCount = priority.reduce((count, lane) => count + lane.rows.length, 0);
  const blocked = tracked.filter(({ job, receipt }) =>
    receipt?.status === "needs-input" &&
    (job.id === props.focusJob || Boolean(receipt.brief) || !props.inputs.some(input => input.cid === job.chatId)));
  const active = tracked.filter(({ job, receipt }) =>
    ["running", "queued"].includes(job.status) && receipt?.status !== "needs-input");
  const recent = tracked.filter(({ job, receipt }) =>
    ["completed", "failed", "stopped"].includes(job.status) && receipt?.status !== "needs-input");
  const visibleRecent = recent.slice(0, Math.max(12, recent.findIndex(({ job }) => job.id === props.focusJob) + 1));
  const counts = [
    { label: "Needs your input", count: props.inputs.length + blocked.length, tone: "needs", anchor: "work-needs" },
    { label: "In progress", count: active.length, tone: "active", anchor: "work-active" },
    { label: "Recent results", count: visibleRecent.length, tone: "recent", anchor: "work-results" },
  ];
  const name = (id: string) => props.chats.get(id)?.title ?? "Chat " + id.slice(0, 8);
  const metadata = (id: string, time?: string, projectPath?: string, timestampLabel = "") => (
    <div className="work-meta">
      {props.chats.get(id)?.projectName ?? projectPath?.split(/[\\/]/).filter(Boolean).at(-1) ?? "Project unavailable"}
      {" · "}{name(id)}{" · "}{timestampLabel}<WorkTime value={time} />
    </div>
  );

  const jobRows = (items: typeof tracked, empty: string, tone: string) => items.length ? (
    <ul className="work-cards">{items.map(({ job, receipt, brief, confirmed, awaiting }) => {
      const needsInput = tone === "needs";
      const action = confirmed ? "Open result" : awaiting ? "Check status" :
        needsInput ? "Open worker" : job.status === "running" ? "View progress" :
        job.status === "queued" ? "Check status" : "Open chat";
      const label = props.label(job.id);
      const Icon = needsInput ? CircleAlert : tone === "active" ? Activity : CheckCircle2;
      return <li key={job.id} ref={job.id === props.focusJob ? target : undefined}
        className={`work-card work-tone-${tone}${job.id === props.focusJob ? " work-selected" : ""}`}>
        <div className="work-symbol"><Icon size={18} aria-hidden="true" /></div>
        <div className="work-card-copy">
          <div className="work-title"><strong>{job.promptPreview || name(job.chatId)}</strong>
            <span className="work-pill">{needsInput ? "Needs input" : label}</span>
          </div>
          {metadata(job.chatId, job.finishedAt ?? job.startedAt ?? job.createdAt, job.projectPath)}
          {brief ? <div className="work-brief">
            <strong>{confirmed ? "Verified worker receipt" : "Matched worker brief"}</strong>
            <p>{brief.result}</p>
            <p>Worker verification: {brief.verification}</p>
            {brief.blocker && <p>Blocker: {brief.blocker}</p>}
          </div> : awaiting ? <p>Worker brief pending verification.</p> :
            needsInput ? <p>{receipt?.reason}</p> :
            job.notificationSummary ? <p>{job.notificationSummary}</p> : null}
          {needsInput && <p>Runner status: {label}</p>}
          {(receipt || awaiting) && <p className="work-meta">{props.pushStatus(job)}</p>}
          <details><summary>{receipt ? "Task and job receipt" : "Job receipt"}</summary>
            {receipt && <div>Task <code>{receipt.id}</code></div>}
            <div>Chat <code>{job.chatId}</code></div>
            <div>Job <code>{job.id}</code></div>
            <WorkLink chat={job.chatId} job={job.id} onOpen={() => props.onOpen(job.chatId, job.id)}>Exact job link</WorkLink>
            {job.clientRequestId && <div>Request <code>{job.clientRequestId}</code></div>}
          </details>
        </div>
        <button type="button" className="work-primary" onClick={() => props.onOpen(job.chatId, job.id)}>
          {action}<ArrowUpRight size={14} aria-hidden="true" />
        </button>
      </li>;
    })}</ul>
  ) : empty ? <p className="work-empty">{empty}</p> : null;

  const today = new Date();
  const day = today.toDateString();
  const completedToday = recent.filter(({ job, confirmed }) =>
    confirmed && job.finishedAt && new Date(job.finishedAt).toDateString() === day);
  const awaitingBrief = recent.filter(({ awaiting }) => awaiting);
  const briefGroups = [
    { label: "Decisions needed", rows: props.inputs.map(input => ({
      key: input.id, title: input.summary, chat: input.cid, job: undefined, open: () => props.onReview(input),
    })) },
    ...[
      { label: "Verified completions today", items: completedToday },
      { label: "Blockers", items: [...blocked, ...recent.filter(({ brief, receipt }) =>
        receipt?.status === "failed" && Boolean(brief?.blocker))] },
      { label: "Awaiting worker brief", items: awaitingBrief },
    ].map(({ label, items }) => ({
      label,
      rows: items.map(({ job, brief }) => ({
        key: job.id, title: (label === "Blockers" ? brief?.blocker : brief?.result) || job.promptPreview || name(job.chatId),
        chat: job.chatId, job: job.id, open: () => props.onOpen(job.chatId, job.id),
      })),
    })),
  ];

  return <dialog ref={dialog} className="work-sheet" aria-labelledby="work-heading"
    onCancel={event => {event.preventDefault(); props.onClose();}}>
    <header>
      <div><h2 id="work-heading"><Inbox aria-hidden="true" /> Work inbox</h2>
        <p>Review decisions, follow jobs, and open results in the conversation where they happened.</p></div>
      <button type="button" onClick={props.onClose}>Close</button>
    </header>
    <div className="work-sync"><span role="status">{props.freshness}</span>
      <button type="button" onClick={props.onRefresh}>Refresh</button></div>
    <nav className="work-counts" aria-label="Work sections">{counts.map(item =>
      <a key={item.anchor} className={`work-tone-${item.tone}`} href={`#${item.anchor}`}
        onClick={event => {
          event.preventDefault();
          const heading = dialog.current?.querySelector<HTMLElement>(`#${item.anchor}`);
          heading?.focus({ preventScroll: true });
          heading?.scrollIntoView({ block: "start" });
        }}><strong>{item.count}</strong><span>{item.label}</span></a>)}</nav>
    {props.dispatch && snapshot.freshness !== "current" && <p role="status">
      {snapshot.freshness === "loading" ? "Checking worker receipts…" : "Worker receipts may be stale · showing last known state"}
    </p>}
    <details className="work-daily work-priority">
      <summary>Priority queue <span>{priorityCount} items</span></summary>
      <p>Visible Work only. Within each lane, tracked dependencies come first, then oldest known receipt. Deadline and confidence are unknown.</p>
      {priority.map(({ lane, title, rows }) => <section key={lane}>
        <h4>{title} <span>{rows.length}</span></h4>
        {!rows.length ? <p>{lane === "routine" ? "No routine schedule receipts are available." : "No visible items."}</p> :
          <ul>{rows.map(row => <li key={row.key}>
            <WorkLink chat={row.chat.id} job={row.jobId} onOpen={() => row.input
              ? props.onReview(row.input) : props.onOpen(row.chat.id, row.jobId)}>{row.title}</WorkLink>
            <span>{row.chat.projectName} · {row.chat.title}</span>
            <span>Urgency: Unknown · Importance: {row.dependencyCount
              ? `${row.dependencyCount} dependent ${row.dependencyCount === 1 ? "task" : "tasks"}`
              : "Unknown"}</span>
            <span>Why ranked: {row.reason} {row.since && Number.isFinite(Date.parse(row.since))
              ? <>Receipt time: <WorkTime value={row.since} />.</> : "Receipt time unavailable."}</span>
          </li>)}</ul>}
      </section>)}
    </details>
    <section className="work-daily" aria-labelledby="work-daily-heading">
      <h3 id="work-daily-heading">Daily Brief</h3>
      <p>{today.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })} · From visible jobs and receipts</p>
      {briefGroups.every(group => !group.rows.length) ? <p>
        {props.dispatch && snapshot.freshness !== "current" ? "The latest brief is unavailable." : "No decisions, blockers, verified completions, or outstanding briefs in the available history."}
      </p> : briefGroups.filter(group => group.rows.length).map(group => <div key={group.label}>
        <h4>{group.label} <span>{group.rows.length}</span></h4>
        <ul>{group.rows.slice(0, 3).map(row => <li key={row.key}>
          <WorkLink chat={row.chat} job={row.job} onOpen={row.open}>{row.title}</WorkLink>
          <span>{props.chats.get(row.chat)?.projectName ?? "Project unavailable"} · {name(row.chat)}</span>
        </li>)}</ul>
        {group.rows.length > 3 && <p>Showing 3 of {group.rows.length}. See the Work sections below.</p>}
      </div>)}
    </section>
    {props.focusJob && !focused && <p>This job is outside the available history or still loading. Its chat is selected.</p>}
    <section><h3 id="work-needs" tabIndex={-1}>Needs your input</h3>
      {props.inputs.length > 0 && <ul className="work-cards">{props.inputs.map(item =>
        <li key={item.id} className="work-card work-tone-needs">
          <div className="work-symbol"><CircleAlert size={18} aria-hidden="true" /></div>
          <div className="work-card-copy">
            <div className="work-title"><strong>{item.summary}</strong><span className="work-pill">Your decision</span></div>
            {item.createdAt
              ? metadata(item.cid, item.createdAt)
              : metadata(item.cid, props.chats.get(item.cid)?.updatedAt, undefined,
                  props.chats.get(item.cid)?.updatedAt ? "Chat updated " : "")}
          </div>
          <button type="button" className="work-primary" onClick={() => props.onReview(item)}>Review<ArrowUpRight size={14} aria-hidden="true" /></button>
        </li>)}</ul>}
      {jobRows(blocked, props.inputs.length ? "" : "Nothing waiting for your decision.", "needs")}
    </section>
    <section><h3 id="work-active" tabIndex={-1}>In progress</h3>
      {jobRows(active, "No running or queued jobs.", "active")}
    </section>
    <section><h3 id="work-results" tabIndex={-1}>Recent results</h3>
      <p>Runner completion and verified worker receipts are shown separately.</p>
      {jobRows(visibleRecent, "No finished or interrupted jobs in the available history.", "recent")}
    </section>
    {props.dispatch?.(setSnapshot)}
    {props.recents.length > 0 && <section><h3>Recent chats</h3><ul>{props.recents.map(id =>
      <li key={id}><button type="button" onClick={() => props.onOpen(id)}>
        <strong>{name(id)}</strong><span>{props.chats.get(id)?.projectName}</span>
      </button></li>
    )}</ul></section>}
  </dialog>;
}
