import { Inbox, CircleAlert, Activity, CheckCircle2 } from "lucide-react";
import { useEffect, useRef } from "react";

export type WorkInput = { id: string; cid: string; summary: string };
export type WorkChat = { id: string; title: string; projectName: string };
export type WorkJob = {
  id: string; chatId: string; projectPath: string; status: string; promptPreview: string;
  clientRequestId?: string; finishedAt?: string; startedAt?: string; createdAt: string;
  notificationSummary?: string; activityUnverified?: boolean;
};

export function WorkTrigger(props: { pending: number; active: number; open: boolean; onOpen: () => void }) {
  const touchStart = useRef<{ x: number; y: number } | null>(null);
  const dragged = useRef(false);
  const cue = props.pending ? `${props.pending} need input` :
    props.active ? `${props.active} active or queued` : "Jobs & approvals";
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
    <span><strong>Work inbox</strong><small>{cue}</small></span>
  </button>;
}

export function WorkSheet(props: {
  jobs: WorkJob[];
  dispatch?: React.ReactNode;
  inputs: WorkInput[];
  chats: Map<string, WorkChat>;
  recents: string[];
  focusJob: string | null;
  freshness: string;
  onClose: () => void;
  onOpen: (chat: string, job?: string) => void;
  onRefresh: () => void;
  label: (jobId: string) => string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const target = useRef<HTMLLIElement>(null);
  useEffect(() => {
    const node = dialog.current;
    node?.showModal();
    return () => node?.close();
  }, []);
  const focused = props.jobs.some(job => job.id === props.focusJob);
  useEffect(() => {
    if (focused && target.current) target.current.scrollIntoView({block:"nearest"});
  }, [focused, props.focusJob]);
  const active = props.jobs.filter(job => ["running", "queued"].includes(job.status));
  const recent = props.jobs.filter(job => ["completed", "failed", "stopped"].includes(job.status));
  const name = (id: string) => props.chats.get(id)?.title ?? "Chat " + id.slice(0, 8);
  const rows = (items: WorkJob[], empty: string) => items.length ? (
    <ul>{items.map(job => (
      <li key={job.id} ref={job.id === props.focusJob ? target : undefined}
        className={job.id === props.focusJob ? "work-selected" : undefined}>
        <button type="button" onClick={() => props.onOpen(job.chatId, job.id)}>
          <strong>{props.label(job.id)} · {name(job.chatId)}</strong>
          <span>{props.chats.get(job.chatId)?.projectName ?? job.projectPath.split(/[\\/]/).filter(Boolean).at(-1)}</span>
          <span>{job.notificationSummary || job.promptPreview || "Open chat"}</span>
          <time dateTime={job.finishedAt ?? job.startedAt ?? job.createdAt}>
            {new Date(job.finishedAt ?? job.startedAt ?? job.createdAt).toLocaleString()}
          </time>
        </button>
        <details><summary>Job receipt</summary>
          <div>Chat <code>{job.chatId}</code></div>
          <div>Job <code>{job.id}</code></div>
          <a href={`/?chat=${encodeURIComponent(job.chatId)}&job=${encodeURIComponent(job.id)}`}>Exact job link</a>
          {job.clientRequestId && <div>Request <code>{job.clientRequestId}</code></div>}
        </details>
      </li>
    ))}</ul>
  ) : <p>{empty}</p>;
  return <dialog ref={dialog} className="work-sheet" aria-labelledby="work-heading"
    onCancel={event => {event.preventDefault(); props.onClose();}}>
    <header><h2 id="work-heading"><Inbox aria-hidden="true" /> Work inbox</h2><button type="button" onClick={props.onClose}>Close</button></header>
    <p>See what needs a decision, follow running jobs, and open finished work.</p>
    <p className="work-sync" role="status">{props.freshness} <button type="button" onClick={props.onRefresh}>Refresh</button></p>
    {props.focusJob && !focused && <p>This job is outside the available history or still loading. Its chat is selected.</p>}
    <section><h3><CircleAlert aria-hidden="true" /> Needs input <span>{props.inputs.length}</span></h3>
      {props.inputs.length ? <ul>{props.inputs.map(item => <li key={item.id}>
        <button type="button" onClick={() => props.onOpen(item.cid)}>
          <strong>{name(item.cid)}</strong><span>{item.summary}</span>
        </button>
      </li>)}</ul> : <p>Nothing waiting for your decision here. Confirmations appear here when a chat needs your input.</p>}
    </section>
    <section><h3><Activity aria-hidden="true" /> In progress <span>{active.length}</span></h3>{rows(active,"No running or queued jobs. Send a prompt in a chat to start tracking it.")}</section>
    <section><h3><CheckCircle2 aria-hidden="true" /> Recent results</h3>{rows(recent.slice(0, Math.max(12, recent.findIndex(job => job.id === props.focusJob) + 1)), "Finished and interrupted jobs appear here with a link back to the chat.")}</section>
    {props.dispatch}
    {props.recents.length > 0 && <section><h3>Recent chats</h3><ul>{props.recents.map(id =>
      <li key={id}><button type="button" onClick={() => props.onOpen(id)}>
        <strong>{name(id)}</strong><span>{props.chats.get(id)?.projectName}</span>
      </button></li>
    )}</ul></section>}
  </dialog>;
}
