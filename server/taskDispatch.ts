import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import path from "node:path";
import type { CodexRunJob, CodexRunSettings } from "./types.js";

export type TaskSpec = {
  id: string;
  chatId: string;
  projectRoot: string;
  prompt: string;
  dependsOn: string[];
  settings: CodexRunSettings;
};
type Status = "waiting" | "dispatching" | "queued" | "running" | "result-pending" | "needs-input" | "completed" | "failed" | "canceled" | "unknown";
type Brief = { outcome: "completed" | "needs-input" | "failed"; result: string; verification: string; artifacts: string[]; blocker: string };
export type Task = TaskSpec & {
  parent: string; batch: string; requestId: string; jobId: string | null;
  attempt: number; status: Status; reason: string; brief: Brief | null;
};
type Hooks = {
  load: () => { count: number; jobs: Pick<CodexRunJob, "chatId" | "projectPath">[]; budgetAvailable: boolean };
  busy: (chat: string) => boolean;
  ready?: (task: Task) => boolean;
  find: (task: Task) => CodexRunJob | undefined;
  dispatch: (task: Task) => CodexRunJob;
  brief: (task: Task, job: CodexRunJob) => Brief | null;
  needsInput: (task: Task) => boolean;
  cancel: (task: Task) => boolean;
};

const terminal: Status[] = ["completed", "failed", "canceled"];
const countsAsActive: Status[] = ["dispatching", "queued", "running", "unknown", "needs-input"];
const normalize = (root: string) => process.platform === "win32" ? path.resolve(root).toLowerCase() : path.resolve(root);
const within = (a: string, b: string) => {
  const relative = path.relative(normalize(a), normalize(b));
  return relative === "" || (!path.isAbsolute(relative) && relative !== ".." && !relative.startsWith(".." + path.sep));
};
const overlap = (a: string, b: string) => within(a,b) || within(b,a);
const unusable = (task: Task, job: CodexRunJob) => job.chatId !== task.chatId || job.clientRequestId !== task.requestId ||
  (task.jobId !== null && task.jobId !== job.id);
export const taskIdValid = (id: unknown): id is string =>
  typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);

export function readTaskBrief(text: string, task: Task): Brief | null {
  const final = text.trim().replace(/\n[ \t]*<!--\s*codex-notification:[^\n]*-->[ \t]*$/i, "").trimEnd();
  const tag = final.split(/\r?\n/).at(-1)?.match(/^REMOTE_TASK_RESULT (\{.*\})$/);
  if (!tag) return null;
  try {
    const row = JSON.parse(tag[1]);
    if (row.taskId !== task.id || row.requestId !== task.requestId ||
        !["completed","needs-input","failed"].includes(row.outcome) ||
        typeof row.result !== "string" || !row.result.trim() || row.result.length > 700 ||
        typeof row.verification !== "string" || !row.verification.trim() || row.verification.length > 500 ||
        typeof row.blocker !== "string" || row.blocker.length > 500 ||
        (row.outcome === "needs-input" && !row.blocker.trim()) ||
        !Array.isArray(row.artifacts) || row.artifacts.length > 4) return null;
    const artifacts = row.artifacts.filter((f: unknown) =>
      typeof f === "string" && f.length <= 240 && /^[\p{L}\p{N} _./()-]+$/u.test(f) &&
      !path.isAbsolute(f) && f.split("/").every(segment => segment && segment !== "." && segment !== ".."));
    if (artifacts.length !== row.artifacts.length) return null;
    return { outcome:row.outcome, result:row.result, verification:row.verification, artifacts, blocker:row.blocker };
  } catch { return null; }
}

export class TaskDispatch {
  private db: DatabaseSync;
  private lastRoot = "";
  constructor(file: string, private hooks: Hooks, private capacity = 2) {
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=3000;
      CREATE TABLE IF NOT EXISTS batches (id TEXT PRIMARY KEY, digest TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, batch TEXT NOT NULL, state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS attempts (id TEXT PRIMARY KEY, task TEXT NOT NULL, state TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS steering (id TEXT PRIMARY KEY, task TEXT NOT NULL, attempt TEXT NOT NULL, hash TEXT NOT NULL, status TEXT NOT NULL);`);
  }
  close() { this.db.close(); }
  list(): Task[] {
    return this.db.prepare("SELECT state FROM tasks ORDER BY rowid").all().map(row => JSON.parse(String(row.state)));
  }
  get(id: string): Task | undefined {
    const row = this.db.prepare("SELECT state FROM tasks WHERE id=?").get(id);
    return row && JSON.parse(String(row.state));
  }
  private save(task: Task, status: Status, reason: string) {
    if (task.status === status && task.reason === reason) return;
    task.status = status;
    task.reason = reason;
    this.db.prepare("UPDATE tasks SET state=? WHERE id=?").run(JSON.stringify(task), task.id);
  }
  recorded(batch: string, digest: string): Task[] | null {
    const known = this.db.prepare("SELECT digest FROM batches WHERE id=?").get(batch);
    if (!known) return null;
    if (known.digest !== digest) throw Error("Batch ID already belongs to a different reviewed request.");
    return this.list().filter(task => task.batch === batch);
  }
  accept(batch: string, parent: string, specs: TaskSpec[], reviewDigest?: string): Task[] {
    const digest = reviewDigest ?? createHash("sha256").update(JSON.stringify([parent,specs])).digest("hex");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const known = this.db.prepare("SELECT digest FROM batches WHERE id=?").get(batch);
      if (known && known.digest !== digest) throw Error("Batch ID already belongs to a different reviewed request.");
      if (!known) {
        const all = this.list();
        if (all.length + specs.length > 500 || all.filter(task => !terminal.includes(task.status)).length + specs.length > 10)
          throw Error("Task inbox limit reached. Finish or cancel pending work before submitting more.");
        const add = this.db.prepare("INSERT INTO tasks VALUES (?,?,?)");
        this.db.prepare("INSERT INTO batches VALUES (?,?)").run(batch,digest);
        for (const spec of specs) add.run(spec.id, batch, JSON.stringify({
          ...spec, batch, parent, requestId:`dispatch:${spec.id}:1`, attempt:1,
          jobId:null, brief:null, status:"waiting", reason:"Waiting for admission"
        } satisfies Task));
      }
      this.db.exec("COMMIT");
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
    return this.list().filter(task => task.batch === batch);
  }
  tick() {
    const all = this.list();
    for (const task of all) {
      if (terminal.includes(task.status) || task.status === "waiting") continue;
      const job = this.hooks.find(task);
      if (!job || job.taskRecoveryUnknown || unusable(task, job)) {
        this.save(task,"unknown","Dispatch or job receipt is unconfirmed. No automatic replay.");
        continue;
      }
      task.jobId = job.id;
      if (job.status === "queued" || job.status === "running") {
        const needsInput = this.hooks.needsInput(task);
        this.save(task,needsInput ? "needs-input" : job.status,needsInput ? "Open worker for the pending decision" : job.status);
      } else if (job.status === "stopped") this.save(task,"canceled","Worker stopped");
      else if (job.status === "failed") this.save(task,"failed","Worker failed");
      else if (job.status === "completed") {
        if (task.brief) continue;
        task.brief = this.hooks.brief(task,job);
        this.save(task, task.brief?.outcome ?? "result-pending", task.brief ? "Worker brief matched to this job" : "Job finished; no matching verified brief");
      } else this.save(task,"unknown","Independent task was steered; reconcile in its worker");
    }
    // Count earlier admissions immediately. Locks cover nested project roots as well.
    const waiting = all.filter(t => t.status === "waiting");
    const next = [...waiting.filter(t=>t.projectRoot!==this.lastRoot), ...waiting.filter(t=>t.projectRoot===this.lastRoot)];
    for (const task of next) {
      if (task.dependsOn.some(id => !all.some(t => t.id===id && t.status==="completed"))) {
        this.save(task,"waiting","Waiting for verified dependency result");
        continue;
      }
      if (this.hooks.ready && !this.hooks.ready(task)) {
        this.save(task,"waiting","Reviewed destination is unavailable or changed");
        continue;
      }
      const load = this.hooks.load();
      const active = all.filter(t => countsAsActive.includes(t.status));
      if (!load.budgetAvailable || Math.max(load.count, active.filter(t=>t.status!=="unknown").length) + active.filter(t=>t.status==="unknown").length >= this.capacity) {
        this.save(task,"waiting",load.budgetAvailable ? "Waiting for a worker slot" : "Provider budget gate");
        continue;
      }
      if (this.hooks.busy(task.chatId) || active.some(t=>t.chatId===task.chatId || overlap(t.projectRoot,task.projectRoot)) ||
          load.jobs.some(job=>job.chatId===task.chatId || overlap(job.projectPath,task.projectRoot))) {
        this.save(task,"waiting","Worker chat or project workspace is busy");
        continue;
      }
      // This synchronous durable transition happens before handing the prompt to the runner.
      this.save(task,"dispatching","Reserving worker");
      this.lastRoot=task.projectRoot;
      try {
        const job=this.hooks.dispatch(task);
        if (unusable(task,job)) throw Error("Unexpected receipt");
        task.jobId=job.id;
        this.save(task,job.status==="running" ? "running" : "queued","Worker receipt recorded");
      } catch {
        this.save(task,"unknown","Dispatch outcome unknown. No automatic replay.");
      }
    }
  }
  conflicts(project: string) {
    return this.list().some(task => countsAsActive.includes(task.status) && overlap(task.projectRoot,project));
  }
  async steer(task: Task, inputId: string, text: string, send: () => Promise<string | null>) {
    const hash=createHash("sha256").update(text).digest("hex");
    const saved=this.db.prepare("SELECT * FROM steering WHERE id=?").get(inputId);
    if (saved) {
      if (saved.task!==task.id || saved.attempt!==task.requestId || saved.hash!==hash) throw Error("Steering ID already used.");
      return {status:String(saved.status)};
    }
    this.db.prepare("INSERT INTO steering VALUES (?,?,?,?,?)").run(inputId,task.id,task.requestId,hash,"unknown");
    const sent=await send();
    const status=sent ? "accepted" : "not-sent";
    this.db.prepare("UPDATE steering SET status=? WHERE id=?").run(status,inputId);
    return {status};
  }
  action(id: string, expectedRequestId: string, action: "cancel" | "retry" | "close"): Task {
    const task=this.get(id);
    if (!task || task.requestId!==expectedRequestId) throw Error("Task or attempt changed.");
    if (action==="close") {
      const job=this.hooks.find(task);
      if (!["needs-input","result-pending"].includes(task.status) || !job ||
          unusable(task,job) || job.status!=="completed")
        throw Error("Close is available only for a finished worker with an unresolved result.");
      this.save(task,"canceled","Closed without a verified completed result; dependents remain held");
    } else if (action==="cancel") {
      if (task.status==="waiting") this.save(task,"canceled","Canceled before dispatch");
      else if (["queued","running","needs-input"].includes(task.status) && task.jobId && this.hooks.cancel(task)) {
        this.save(task,task.status==="queued" ? "canceled" : task.status,"Stop/removal requested for exact worker job");
      } else throw Error("This attempt cannot be canceled safely.");
    } else {
      const job=this.hooks.find(task);
      if (task.status!=="failed" || task.attempt>=3 || !job || unusable(task,job) || job.status!=="failed")
        throw Error("Retry requires a verified failed attempt. Unknown delivery is never replayed.");
      this.db.prepare("INSERT INTO attempts VALUES (?,?,?)").run(task.requestId,task.id,JSON.stringify(task));
      task.requestId=`dispatch:${task.id}:${++task.attempt}:${randomUUID()}`;
      task.jobId=null;
      task.brief=null;
      this.save(task,"waiting","Explicit retry waiting for admission");
    }
    return task;
  }
}
