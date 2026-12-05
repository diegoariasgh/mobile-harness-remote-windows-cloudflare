import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { DiagnosticLog, compactDiagnosticRecord } from "./diagnosticLog.js";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
  type Stats
} from "node:fs";
import fs from "node:fs/promises";
import { transcriptLines } from "./transcriptLines.js";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { taskNotificationSummary } from "../shared/notificationCopy.js";
import { isQueueOrder, sameQueueOrder } from "../shared/queueOrder.js";
import { resolveCodexCliPath } from "./codexCli.js";
import { CodexAppServerSession, CodexRpcError } from "./codexAppServer.js";
import { ClaudeSession } from "./claudeSession.js";
import { claudeRunCommand, claudeSessionId, clearClaudeChatCache, isClaudeChatId } from "./claudeChats.js";
import { restoreCompressedChat } from "./sessionArchive.js";
import { stripRemotePromptContext, type PromptInputSource, type RemoteSkillContext } from "./remotePromptContext.js";
import type { CodexRunJob, CodexRunSettings, CodexTranscriptStatus, UploadedPromptFile } from "./types.js";

type CodexRunnerOptions = {
  onJobChange?: (job: CodexRunJob, event: JobEvent) => void;
  getRunSettings?: () => CodexRunSettings;
  statePath?: string | null;
  remoteSkill?: RemoteSkillContext;
  getExternalActiveRuns?: (force?: boolean) => Promise<Array<{ chatId: string; startedAt: string }>>;
  onExternalJobsChange?: () => void;
  externalRunPollMs?: number;
};

type JobEvent = "queued" | "started" | "steered" | "heartbeat" | "completed" | "failed" | "stopped";

type SteeringResult = { job: CodexRunJob; hadRunningJob: boolean; steered: boolean; activeJob?: CodexRunJob };

type EnqueueOptions = {
  taskManaged?: boolean;
  clientRequestId?: string;
  chatId: string;
  projectPath: string;
  text: string;
  promptPreview: string;
  promptHash: string;
  textLength: number;
  composerText?: string;
  attachments?: UploadedPromptFile[];
  inputSource?: PromptInputSource;
  settings?: CodexRunSettings;
};

type CreateJobOptions = EnqueueOptions & {
  kind: NonNullable<CodexRunJob["kind"]>;
  status: CodexRunJob["status"];
  message: string;
  settings?: CodexRunSettings;
};

type RunLogCandidate = {
  name: string;
  stdoutPath: string;
  stat: Stats;
};

const maxRecentJobs = 160;
const maxHeartbeatLength = 1200;
const maxHeartbeatHistory = 8;
const sessionsRoot = process.env.CODEX_SESSIONS_DIR ?? path.join(os.homedir(), ".codex", "sessions");
const transcriptVerifyAttempts = Number(process.env.CODEX_TRANSCRIPT_VERIFY_ATTEMPTS ?? 5);
const transcriptVerifyDelayMs = Number(process.env.CODEX_TRANSCRIPT_VERIFY_DELAY_MS ?? 350);
const postTurnCompletedGraceMs = Number(process.env.CODEX_POST_TURN_COMPLETED_GRACE_MS ?? 15000);
const reconcileLogBytes = Number(process.env.CODEX_RECONCILE_LOG_BYTES ?? 2 * 1024 * 1024);
const stdoutLineBufferLimit = Math.max(
  64 * 1024,
  Number(process.env.CODEX_STDOUT_LINE_BUFFER_BYTES ?? 4 * 1024 * 1024) || 4 * 1024 * 1024
);
const runLogDir = path.resolve(process.cwd(), "logs", "codex-runs");
const recoveredLogJobsLimit = Number(process.env.CODEX_RECOVERED_LOG_JOBS_LIMIT ?? 20);
const defaultRunnerStatePath = path.resolve(
  process.env.CODEX_RUNNER_STATE_PATH ?? path.join(process.cwd(), ".runtime", "codex-runner-state.json")
);
const externalConflictHoldMs = Math.max(5000, Number(process.env.CODEX_EXTERNAL_CONFLICT_HOLD_MS ?? 6500) || 6500);

export function isActiveWriterConflict(message: string): boolean {
  return /thread-store conflict:[\s\S]*already has an active writer/i.test(message);
}

export function isModelCapacityError(message: string): boolean {
  return /selected model is at capacity\b/i.test(message);
}

export function isExhaustedRateLimitError(message: string): boolean {
  return /exceeded retry limit\b[\s\S]*last status:\s*429\b[\s\S]*Too Many Requests\b/i.test(message);
}

type PersistedRunnerItem = {
  job: CodexRunJob;
  text: string;
};

type PersistedRunnerState = {
  version: 1;
  pending: PersistedRunnerItem[];
};

function safeSegment(value: string): string {
  return value.replace(/[^a-z0-9_.-]/gi, "-").slice(0, 120);
}

function shouldBypassSandbox(): boolean {
  return process.env.CODEX_RUN_BYPASS_SANDBOX !== "false";
}

function shouldSkipGitRepoCheck(): boolean {
  return process.env.CODEX_RUN_SKIP_GIT_REPO_CHECK !== "false";
}

function isSimulationMode(): boolean {
  return process.env.CODEX_RUN_MODE === "simulation" || process.env.CODEX_RUN_ENABLED === "false";
}

function textFromContent(content: unknown): string {
  if (typeof content === "string") {
    return content;
  }

  if (!Array.isArray(content)) {
    return "";
  }

  return content
    .map((part) => {
      if (typeof part === "string") {
        return part;
      }

      if (part && typeof part === "object" && "text" in part && typeof part.text === "string") {
        return part.text;
      }

      return "";
    })
    .filter(Boolean)
    .join("\n")
    .trim();
}

function normalizeTranscriptText(text: string): string {
  return stripRemotePromptContext(text).replace(/\r\n/g, "\n").trimEnd();
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clampHeartbeat(text: string): string {
  const normalized = text.trim();
  return normalized.length > maxHeartbeatLength ? `${normalized.slice(0, maxHeartbeatLength)}...` : normalized;
}

function isHeartbeatText(text: string): boolean {
  return /^(\*\*)?heartbeat(\*\*)?\s*:/i.test(text.trim());
}

function heartbeatFromRecord(record: unknown): string | null {
  if (!record || typeof record !== "object") {
    return null;
  }

  const candidate = record as {
    type?: string;
    message?: unknown;
    payload?: {
      type?: string;
      message?: unknown;
      role?: string;
      phase?: string;
      content?: unknown;
    };
  };

  if (candidate.type === "agent_message" && typeof candidate.message === "string") {
    return clampHeartbeat(candidate.message);
  }

  if (candidate.payload?.type === "agent_message" && typeof candidate.payload.message === "string") {
    return clampHeartbeat(candidate.payload.message);
  }

  if (
    candidate.payload?.type === "message" &&
    candidate.payload.role === "assistant" &&
    candidate.payload.phase === "commentary"
  ) {
    const text = textFromContent(candidate.payload.content);
    return text ? clampHeartbeat(text) : null;
  }

  return null;
}

function isTurnCompletedRecord(record: unknown): boolean {
  if (!record || typeof record !== "object") {
    return false;
  }

  const candidate = record as {
    type?: string;
    payload?: {
      type?: string;
    };
  };

  return candidate.type === "turn.completed" || candidate.payload?.type === "turn.completed";
}

function errorMessageFromRecord(record: unknown): string | null {
  if (!record || typeof record !== "object") {
    return null;
  }

  const candidate = record as {
    type?: string;
    message?: unknown;
    error?: {
      message?: unknown;
    };
    payload?: {
      type?: string;
      message?: unknown;
      error?: {
        message?: unknown;
      };
    };
  };

  if (candidate.type === "error" && typeof candidate.message === "string") {
    return clampHeartbeat(candidate.message);
  }

  if (candidate.type === "turn.failed" && typeof candidate.error?.message === "string") {
    return clampHeartbeat(candidate.error.message);
  }

  if (candidate.payload?.type === "error" && typeof candidate.payload.message === "string") {
    return clampHeartbeat(candidate.payload.message);
  }

  if (candidate.payload?.type === "turn.failed" && typeof candidate.payload.error?.message === "string") {
    return clampHeartbeat(candidate.payload.error.message);
  }

  return null;
}

function isSpecificRunMessage(message: string | undefined): message is string {
  if (!message) {
    return false;
  }

  return !/^(queued|running|steering|simulating|simulation completed|codex cli failed)/i.test(message.trim());
}

async function readFileTail(filePath: string, maxBytes: number): Promise<string> {
  const stat = await fs.stat(filePath);
  const bytesToRead = Math.min(Math.max(1, maxBytes), stat.size);
  const buffer = Buffer.alloc(bytesToRead);
  const handle = await fs.open(filePath, "r");

  try {
    await handle.read(buffer, 0, bytesToRead, stat.size - bytesToRead);
  } finally {
    await handle.close();
  }

  return buffer.toString("utf8");
}

export class CodexRunner {
  private readonly onJobChange?: CodexRunnerOptions["onJobChange"];
  private readonly getRunSettings?: CodexRunnerOptions["getRunSettings"];
  private readonly queue: Array<{ job: CodexRunJob; text: string }> = [];
  private readonly jobs = new Map<string, CodexRunJob>();
  private readonly jobTexts = new Map<string, string>();
  private readonly runningChildren = new Map<string, ChildProcessWithoutNullStreams>();
  private readonly nativeSessions = new Map<string, CodexAppServerSession | ClaudeSession>();
  private readonly steeringRequests = new Map<string, Promise<SteeringResult>>();
  private readonly stoppedJobFinalizers = new Map<
    string,
    (code?: number | null, signal?: NodeJS.Signals | null) => void
  >();
  private readonly stopRequestedJobIds = new Set<string>();
  private readonly runningChatIds = new Set<string>();
  private readonly statePath: string | null;
  private readonly remoteSkill?: RemoteSkillContext;
  private readonly getExternalActiveRuns?: CodexRunnerOptions["getExternalActiveRuns"];
  private readonly onExternalJobsChange?: CodexRunnerOptions["onExternalJobsChange"];
  private readonly externalRunPollMs: number;
  private readonly externalRunsByChat = new Map<string, { chatId: string; startedAt: string }>();
  private readonly externalConflictHolds = new Map<string, number>();
  private externalActivityReady = false;
  private externalRefreshPromise?: Promise<void>;
  private started = false;

  readonly bypassSandbox = shouldBypassSandbox();
  readonly skipGitRepoCheck = shouldSkipGitRepoCheck();
  readonly simulationMode = isSimulationMode();

  constructor(options: CodexRunnerOptions = {}) {
    this.onJobChange = options.onJobChange;
    this.getRunSettings = options.getRunSettings;
    this.statePath = options.statePath === undefined ? defaultRunnerStatePath : options.statePath;
    this.remoteSkill = options.remoteSkill;
    this.getExternalActiveRuns = options.getExternalActiveRuns;
    this.onExternalJobsChange = options.onExternalJobsChange;
    this.externalRunPollMs = Math.max(500, options.externalRunPollMs ?? 2000);
    this.externalActivityReady = !this.getExternalActiveRuns;
    this.restorePendingState();
  }

  start() {
    if (this.started) return;
    this.started = true;
    const retryTimer = setInterval(() => this.processNext(), 1000);
    retryTimer.unref?.();
    for (const item of this.queue) this.emit(item.job, "queued");
    if (this.getExternalActiveRuns) {
      void this.refreshExternalActivity(true).catch(() => undefined);
      const timer = setInterval(() => void this.refreshExternalActivity().catch(() => undefined), this.externalRunPollMs);
      timer.unref?.();
    } else {
      this.processNext();
    }
  }

  get mode() {
    return this.simulationMode ? "simulation" : "codex-app-server";
  }

  get cliPath() {
    return resolveCodexCliPath();
  }

  get activeJobs() {
    return new Set([...this.runningChatIds, ...this.externalRunsByChat.keys()]).size;
  }

  get queuedJobs() {
    return this.queue.length;
  }

  willQueueBehindExistingJob(chatId: string) {
    return !this.externalActivityReady || this.runningChatIds.has(chatId) || this.externalRunsByChat.has(chatId)
      || this.queue.some((item) => item.job.chatId === chatId);
  }

  dispatchReservations(): CodexRunJob[] {
    return [...this.jobs.values(), ...this.externalJobs]
      .filter(job => job.status === "running" || job.status === "queued");
  }

  async steerExactTask(jobId: string, chatId: string, text: string, inputId: string): Promise<string | null> {
    const job = this.jobs.get(jobId);
    const session = this.nativeSessions.get(jobId);
    if (!job?.taskManaged || job.chatId !== chatId || job.status !== "running" || !job.nativeTurnId || !session) return null;
    return session.steer(text,inputId,"typed");
  }

  hasNativeRunningJob(chatId: string) {
    return this.jobsForChat(chatId).some((job) => job.status === "running" && this.nativeSessions.has(job.id));
  }

  get recentJobs(): CodexRunJob[] {
    return [...this.externalJobs, ...this.sortedJobs]
      .sort((left, right) => Date.parse(right.startedAt ?? right.createdAt) - Date.parse(left.startedAt ?? left.createdAt))
      .slice(0, maxRecentJobs);
  }

  get externalJobs(): CodexRunJob[] {
    return [...this.externalRunsByChat.values()]
      .filter((run) => !this.runningChatIds.has(run.chatId))
      .map((run) => ({
        id: `session-run-${run.chatId}-${run.startedAt}`,
        source: "external" as const,
        chatId: run.chatId,
        projectPath: "",
        status: "running" as const,
        kind: "prompt" as const,
        createdAt: run.startedAt,
        startedAt: run.startedAt,
        promptPreview: "Started outside this Remote",
        promptHash: "",
        textLength: 0,
        command: [],
        logPaths: { stdout: "", stderr: "", lastMessage: "" },
        message: "Running in Codex outside this Remote"
      }));
  }

  async refreshExternalActivity(force = false): Promise<void> {
    if (!this.getExternalActiveRuns) {
      this.externalActivityReady = true;
      this.processNext();
      return;
    }
    if (this.externalRefreshPromise) return this.externalRefreshPromise;

    this.externalRefreshPromise = (async () => {
      const runs = await this.getExternalActiveRuns?.(force) ?? [];
      const now = Date.now();
      const next = new Map(runs.filter(run => {
        const started = Date.parse(run.startedAt);
        if (!Number.isFinite(started)) return true;
        return ![...this.jobs.values()].some(job => {
          if (job.chatId !== run.chatId) return false;
          const terminalAt = ["completed", "failed", "stopped"].includes(job.status)
            ? job.finishedAt : job.retryFailedAt ?? job.capacityRetryFailedAt;
          const ended = Date.parse(terminalAt ?? "");
          return Number.isFinite(ended) && ended >= started;
        });
      }).map((run) => [run.chatId, run]));
      for (const [chatId, holdUntil] of this.externalConflictHolds) {
        if (next.has(chatId)) {
          this.externalConflictHolds.delete(chatId);
        } else if (holdUntil > now) {
          next.set(chatId, this.externalRunsByChat.get(chatId) ?? { chatId, startedAt: new Date().toISOString() });
        } else {
          this.externalConflictHolds.delete(chatId);
        }
      }

      const signature = (items: Iterable<{ chatId: string; startedAt: string }>) =>
        [...items].map((run) => `${run.chatId}:${run.startedAt}`).sort().join("|");
      const changed = signature(this.externalRunsByChat.values()) !== signature(next.values());
      this.externalRunsByChat.clear();
      for (const [chatId, run] of next) this.externalRunsByChat.set(chatId, run);
      this.externalActivityReady = true;
      if (changed) this.onExternalJobsChange?.();
      this.processNext();
    })().finally(() => {
      this.externalRefreshPromise = undefined;
    });
    return this.externalRefreshPromise;
  }

  jobsForChat(chatId: string): CodexRunJob[] {
    return this.sortedJobs.filter((job) => job.chatId === chatId);
  }

  jobForClientRequest(chatId: string, clientRequestId: string): CodexRunJob | undefined {
    return this.jobsForChat(chatId).find((job) => job.clientRequestId === clientRequestId);
  }

  cancelQueuedJob(jobId: string, chatId?: string): { job: CodexRunJob; text: string } | null {
    const queueIndex = this.queue.findIndex((item) => item.job.id === jobId && (!chatId || item.job.chatId === chatId));

    if (queueIndex < 0) {
      return null;
    }

    if (this.steeringRequests.has(jobId)) {
      throw new CodexRpcError("Wait for the steering acknowledgement before editing this prompt");
    }

    const [item] = this.queue.splice(queueIndex, 1);
    const text = this.jobTexts.get(item.job.id) ?? item.text;
    this.jobs.delete(item.job.id);
    this.jobTexts.delete(item.job.id);
    this.refreshQueuePositions(true);
    this.persistPendingState();

    return { job: item.job, text };
  }

  reorderQueuedJobs(chatId: string, jobIds: string[], expectedOrder: string[]): CodexRunJob[] {
    const current = this.queue.filter((item) => item.job.chatId === chatId);
    const currentIds = current.map((item) => item.job.id);
    if (
      !isQueueOrder(jobIds) || !isQueueOrder(expectedOrder) ||
      !sameQueueOrder(currentIds, expectedOrder) ||
      jobIds.length !== currentIds.length || jobIds.some((id) => !currentIds.includes(id))
    ) {
      throw new Error("The queue changed while you were reordering. The latest order has been refreshed; please try again.");
    }
    if (current.some(({ job }) => job.steeringState || this.steeringRequests.has(job.id))) {
      throw new Error("Wait for steering to finish before reordering this queue.");
    }
    if (sameQueueOrder(currentIds, jobIds)) return current.map((item) => item.job);

    const previous = [...this.queue];
    const byId = new Map(current.map((item) => [item.job.id, item]));
    let position = 0;
    // Only replace this chat's slots. Keep every job object, payload and other chat's position intact.
    for (let index = 0; index < this.queue.length; index += 1) {
      if (this.queue[index].job.chatId === chatId) this.queue[index] = byId.get(jobIds[position++])!;
    }
    this.refreshQueuePositions();
    try {
      this.persistPendingState(true);
    } catch {
      this.queue.splice(0, this.queue.length, ...previous);
      this.refreshQueuePositions();
      throw new Error("Could not save the queue order. The previous order was kept; please try again.");
    }
    const ordered = jobIds.map((id) => byId.get(id)!.job);
    // Publish only after every position and the durable journal have been updated.
    for (const job of ordered) this.emit(job, "queued", false);
    return ordered;
  }

  prioritizeQueuedJob(jobId: string, chatId?: string): CodexRunJob | null {
    const queueIndex = this.queue.findIndex((item) => item.job.id === jobId && (!chatId || item.job.chatId === chatId));

    if (queueIndex < 0) {
      return null;
    }

    const [item] = this.queue.splice(queueIndex, 1);
    this.queue.unshift(item);
    this.refreshQueuePositions(true);
    this.emit(item.job, "queued");

    return item.job;
  }

  async steerQueuedJob(jobId: string, chatId: string): Promise<SteeringResult | null> {
    const existing = this.jobs.get(jobId);
    if (!existing || existing.chatId !== chatId) return null;
    if (existing.status === "steered") return { job: existing, hadRunningJob: true, steered: true };
    const pending = this.steeringRequests.get(jobId);
    if (pending) return pending;
    const item = this.queue.find((entry) => entry.job.id === jobId);
    if (!item) return null;
    if (item.job.taskManaged) throw new CodexRpcError("Use exact task steering from the task receipt.");
    if (item.job.steeringState) throw new CodexRpcError("Steering delivery is awaiting confirmation. The saved prompt will not be sent twice.");
    const runningJob = this.jobsForChat(chatId).find((candidate) => candidate.status === "running");
    if (!runningJob) {
      this.prioritizeQueuedJob(jobId, chatId);
      this.processNext();
      return { job: item.job, hadRunningJob: false, steered: false };
    }
    const session = this.nativeSessions.get(runningJob.id);
    if (!session) throw new CodexRpcError("This worker is not connected to native steering yet. Leave the prompt queued; the current worker will not be stopped.");
    const selected = item.job.settings;
    const active = runningJob.settings;
    if (selected && active && (selected.model !== active.model || selected.reasoningEffort !== active.reasoningEffort || selected.speed !== active.speed)) {
      throw new CodexRpcError("Native steering keeps the active model, reasoning level, and speed. This prompt has different settings; leave it queued, or resubmit it with the active settings.");
    }
    item.job.steeringState = "sending";
    item.job.steeredIntoJobId = runningJob.id;
    item.job.nativeTurnId = runningJob.nativeTurnId;
    item.job.message = `Sending input to the active ${isClaudeChatId(chatId) ? "Claude run" : "Codex turn"} without stopping it`;
    this.emit(item.job, "queued");
    const operation = (async (): Promise<SteeringResult> => {
      try {
        const turnId = await session.steer(item.text, item.job.id, item.job.inputSource);
        const queueIndex = this.queue.indexOf(item);
        if (queueIndex >= 0) this.queue.splice(queueIndex, 1);
        item.job.status = "steered";
        item.job.kind = "steer";
        item.job.nativeTurnId = turnId;
        item.job.steeringState = session.hasConfirmedInput(item.job.id) ? "confirmed" : "accepted";
        item.job.queuePosition = undefined;
        item.job.message = `Steering accepted by the same active ${isClaudeChatId(chatId) ? "Claude run" : "Codex turn"}; no worker was stopped`;
        this.refreshQueuePositions(true);
        this.emit(item.job, "steered");
        return { job: item.job, hadRunningJob: true, steered: true, activeJob: runningJob };
      } catch (error) {
        const uncertain = error instanceof CodexRpcError && error.outcomeUnknown;
        item.job.steeringState = uncertain ? "uncertain" : undefined;
        if (!uncertain) {
          item.job.steeredIntoJobId = undefined;
          item.job.nativeTurnId = undefined;
        }
        item.job.message = uncertain
          ? "Steering acknowledgement was lost. Prompt saved and held to prevent duplicate delivery; check the chat before resubmitting."
          : "Steering was not accepted; prompt remains queued";
        this.emit(item.job, "queued");
        throw error;
      } finally {
        this.steeringRequests.delete(jobId);
        this.processNext();
      }
    })();
    this.steeringRequests.set(jobId, operation);
    return operation;
  }

  stopRunningJob(jobId: string, chatId?: string): CodexRunJob | null {
    const job = this.jobs.get(jobId);

    if (!job || job.status !== "running" || (chatId && job.chatId !== chatId)) {
      return null;
    }

    const child = this.runningChildren.get(job.id);
    if (!child) {
      return null;
    }

    this.stopRequestedJobIds.add(job.id);
    job.message = `Stop requested for this chat's ${isClaudeChatId(job.chatId) ? "Claude" : "Codex"} worker`;
    this.emit(job, "heartbeat");

    const finalizeStoppedJob = this.stoppedJobFinalizers.get(job.id);
    if (child.exitCode !== null || child.signalCode !== null) {
      finalizeStoppedJob?.(child.exitCode, child.signalCode);
      return job;
    }

    const session = this.nativeSessions.get(job.id);
    if (session) {
      // A real Stop is distinct from Steer. Give Codex a chance to cancel its
      // tools cleanly; process-tree termination is only a stuck-stop safeguard.
      const timer = setTimeout(() => {
        if (job.status === "running") this.terminateChild(child);
      }, 5000);
      timer.unref?.();
      child.once("exit", () => clearTimeout(timer));
      void session.interrupt().catch(() => {
        if (job.status === "running") this.terminateChild(child);
      });
    } else {
      this.terminateChild(child);
    }

    return job;
  }

  async reconcileChatJobs(chatId: string): Promise<CodexRunJob[]> {
    const runningJobs = this.jobsForChat(chatId).filter((job) => job.status === "running");

    for (const job of runningJobs) {
      if (this.nativeSessions.has(job.id)) continue;
      if (await this.stdoutHasTurnCompleted(job)) {
        await this.recoverCompletedJob(job);
      }
    }

    await this.recoverFailedLogJobsForChat(chatId);

    return this.jobsForChat(chatId);
  }

  private get sortedJobs(): CodexRunJob[] {
    return [...this.jobs.values()].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
  }

  private createJob(options: CreateJobOptions): CodexRunJob {
    const createdAt = new Date().toISOString();
    const id = `${Date.now()}-${Math.random().toString(16).slice(2)}`;
    const logBase = `${createdAt.replace(/[:.]/g, "-")}-${safeSegment(options.kind)}-${safeSegment(options.chatId)}-${safeSegment(id)}`;
    const job: CodexRunJob = {
      id,
      taskManaged: options.taskManaged,
      clientRequestId: options.clientRequestId,
      chatId: options.chatId,
      projectPath: options.projectPath,
      status: options.status,
      kind: options.kind,
      createdAt,
      promptPreview: options.promptPreview,
      promptHash: options.promptHash,
      textLength: options.textLength,
      composerText: options.composerText,
      attachments: options.attachments?.map((attachment) => ({ ...attachment })),
      command: [],
      settings: options.settings,
      inputSource: options.inputSource ?? "typed",
      logPaths: {
        stdout: path.join(runLogDir, `${logBase}.stdout.log`),
        stderr: path.join(runLogDir, `${logBase}.stderr.log`),
        lastMessage: path.join(runLogDir, `${logBase}.last-message.txt`)
      },
      message: options.message
    };

    job.command = this.commandForJob(job);
    this.jobs.set(id, job);
    this.jobTexts.set(id, options.text);

    return job;
  }

  enqueue(options: EnqueueOptions): CodexRunJob {
    const runSettings = options.settings ?? this.getRunSettings?.();
    const job = this.createJob({
      ...options,
      kind: "prompt",
      status: "queued",
      settings: runSettings ? { ...runSettings } : undefined,
      message: `Queued for ${isClaudeChatId(options.chatId) ? "Claude" : "Codex CLI"} on the target laptop`
    });

    this.queue.push({ job, text: options.text });
    this.refreshQueuePositions();
    this.emit(job, "queued");
    void this.processNext();

    return job;
  }

  private argsForJob(job: CodexRunJob): string[] {
    return ["app-server", "--listen", "stdio://"];
  }

  /** Claude chats run through the claude-agent launcher; everything else is Codex. */
  private spawnSpecForJob(job: CodexRunJob): { command: string; args: string[] } {
    if (isClaudeChatId(job.chatId)) return claudeRunCommand(job.chatId, job.projectPath);
    return { command: this.cliPath, args: this.argsForJob(job) };
  }

  private commandForJob(job: CodexRunJob): string[] {
    const spec = this.spawnSpecForJob(job);
    return [spec.command, ...spec.args];
  }

  private agentLabel(job: CodexRunJob): string {
    return isClaudeChatId(job.chatId) ? "Claude" : "Codex CLI";
  }

  private processNext(): void {
    if (!this.externalActivityReady) return;
    while (true) {
      const nextIndex = this.queue.findIndex((item, index) => !item.job.steeringState && !item.job.taskRecoveryUnknown
        && (!item.job.notBefore || Date.parse(item.job.notBefore) <= Date.now())
        && !this.queue.slice(0, index).some((earlier) => earlier.job.chatId === item.job.chatId && earlier.job.notBefore && Date.parse(earlier.job.notBefore) > Date.now())
        && !this.runningChatIds.has(item.job.chatId)
        && !this.externalRunsByChat.has(item.job.chatId));
      if (nextIndex < 0) {
        return;
      }

      const [next] = this.queue.splice(nextIndex, 1);
      next.job.queuePosition = undefined;
      next.job.notBefore = undefined;
      this.runningChatIds.add(next.job.chatId);
      next.job.status = "running";
      next.job.startedAt = new Date().toISOString();
      next.job.finishedAt = undefined;
      next.job.exitCode = undefined;
      next.job.signal = undefined;
      next.job.command = this.commandForJob(next.job);
      const agent = this.agentLabel(next.job);
      next.job.message = this.simulationMode
        ? `Simulating ${agent} run`
        : next.job.recoveredAfterRestart
          ? `Resuming ${agent} job interrupted by a service restart`
          : next.job.kind === "steer"
            ? `Steering ${agent} on target laptop`
            : `Running ${agent} on target laptop`;
      this.refreshQueuePositions(true);
      this.emit(next.job, "started");

      void this.runJob(next.job, next.text)
        .catch((error: unknown) => {
          const message = error instanceof Error ? error.message : "Codex runner failed before the worker started";
          if (isActiveWriterConflict(message)) {
            this.requeueBehindExternalWriter(next.job, next.text);
            return;
          }
          next.job.status = "failed";
          next.job.finishedAt = new Date().toISOString();
          next.job.message = message;
          this.emit(next.job, "failed");
          this.jobTexts.delete(next.job.id);
        })
        .finally(() => {
          this.runningChatIds.delete(next.job.chatId);
          this.processNext();
        });
    }
  }

  private async runJob(job: CodexRunJob, text: string): Promise<void> {
    await fs.mkdir(path.dirname(job.logPaths.stdout), { recursive: true });
    const isClaude = isClaudeChatId(job.chatId);
    const { command: cliPath, args } = this.spawnSpecForJob(job);

    if (this.simulationMode) {
      await fs.writeFile(job.logPaths.stdout, `simulation prompt for ${job.chatId}\n`, "utf8");
      await fs.writeFile(job.logPaths.stderr, "", "utf8");
      await fs.writeFile(job.logPaths.lastMessage, "Simulation mode: no Codex command was run.", "utf8");
      this.updateHeartbeat(job, "Simulation heartbeat: prompt accepted by the target laptop queue.");
      job.status = "completed";
      job.exitCode = 0;
      job.signal = null;
      job.finishedAt = new Date().toISOString();
      job.message = "Simulation completed";
      this.emit(job, "completed");
      this.jobTexts.delete(job.id);
      return;
    }

    if (!isClaude) await restoreCompressedChat(job.chatId);
    await new Promise<void>((resolve) => {
      const stdout = new DiagnosticLog(job.logPaths.stdout);
      const stderr = new DiagnosticLog(job.logPaths.stderr);
      let stdoutBuffer = "";
      const stdoutDecoder = new StringDecoder("utf8");
      let stdoutBufferTruncated = false;
      let completed = false;
      let childClosed = false;
      let completionPromise: Promise<void> | undefined;
      let postCompletionKillTimer: ReturnType<typeof setTimeout> | undefined;
      const child = spawn(cliPath, args, {
        cwd: existsSync(job.projectPath) ? job.projectPath : os.homedir(),
        windowsHide: true,
        env: this.remoteSkill && !isClaude ? { ...process.env, CODEX_REMOTE_CONNECTION_FILE: this.remoteSkill.connectionFile } : process.env,
        stdio: ["pipe", "pipe", "pipe"]
      });
      this.runningChildren.set(job.id, child);

      const clearPostCompletionKillTimer = () => {
        if (postCompletionKillTimer) {
          clearTimeout(postCompletionKillTimer);
          postCompletionKillTimer = undefined;
        }
      };

      const finishFromTurnCompleted = () => {
        completionPromise ??= completeJob("completed", 0, null, "turn.completed");

        if (postTurnCompletedGraceMs > 0 && !postCompletionKillTimer) {
          postCompletionKillTimer = setTimeout(() => {
            if (!childClosed && !child.killed) {
              child.kill();
            }
          }, postTurnCompletedGraceMs);
          postCompletionKillTimer.unref?.();
        }
      };

      const handleLine = (line: string) => {
        if (stdout.acceptingDiagnostics) stdout.write(compactDiagnosticRecord(line));
        try {
          session.handleLine(line);
        } catch (error) {
          // A notification callback or a closed reply pipe must not crash the
          // whole remote (and every other chat) from a child data event.
          stderr.write(`[remote] App-server event error: ${error instanceof Error ? error.message : String(error)}\n`);
        }
      };

      const requeueWriterConflict = (message: string) => {
        if (completed || !isActiveWriterConflict(message)) return false;
        completed = true;
        this.requeueBehindExternalWriter(job, text);
        resolve();
        return true;
      };

      const completeJob = async (
        status: "completed" | "failed" | "stopped",
        code: number | null,
        signal: NodeJS.Signals | null,
        source: "close" | "turn.completed"
      ) => {
        if (completed) {
          resolve();
          return;
        }

        if (job.status === "completed" || job.status === "failed" || job.status === "stopped") {
          completed = true;
          resolve();
          return;
        }

        completed = true;
        job.exitCode = code;
        job.signal = signal;
        job.finishedAt = new Date().toISOString();
        job.status = status;

        try {
          // A completion notification can race the RPC acknowledgement. Keep
          // the connection and queue reservations until those replies settle.
          await Promise.allSettled([...this.steeringRequests.entries()]
            .filter(([id]) => this.jobs.get(id)?.steeredIntoJobId === job.id)
            .map(([, request]) => request));
          this.holdUnconfirmedSteers(job.id);
          if (status === "stopped") {
            job.message = "Stopped from the remote for this chat";
            this.emit(job, "stopped");
            return;
          }

          if (isClaude) {
            // Claude confirms each prompt by echoing it back, and the reply came
            // from its own result record, so there is no Codex transcript to check.
            clearClaudeChatCache();
            const confirmed = session.hasConfirmedInput(job.clientRequestId ?? job.id);
            job.codexTranscript = {
              checkedAt: new Date().toISOString(),
              promptVisible: confirmed,
              responseVisible: status === "completed",
              message: status === "completed" ? "Claude replied and saved the session" : "Claude did not finish this run"
            };
          } else {
            job.codexTranscript = await this.verifyCodexTranscript(job, text);
          }

          if (status === "completed") {
            const sourceMessage = isClaude
              ? "Claude completed"
              : source === "turn.completed" ? "Codex CLI reported turn.completed" : "Codex CLI completed";
            job.message = isClaude
              ? sourceMessage
              : job.codexTranscript.responseVisible
                ? `${sourceMessage} and saved to Codex transcript`
                : `${sourceMessage}; Codex transcript visibility was not fully confirmed`;
          } else {
            job.message = isSpecificRunMessage(job.message)
              ? job.message
              : `${this.agentLabel(job)} failed with exit code ${code ?? "unknown"}`;
          }

          this.emit(job, status === "completed" ? "completed" : "failed");
        } catch (error: unknown) {
          stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
          job.status = "failed";
          job.message = error instanceof Error ? error.message : "Codex CLI transcript verification failed";
          this.emit(job, "failed");
        } finally {
          if (job.status === "completed" || job.status === "failed" || job.status === "stopped") {
            this.jobTexts.delete(job.id);
          }

          resolve();
        }
      };

      const finishStoppedJob = (code = child.exitCode, signal = child.signalCode) => {
        if (completed || !this.stopRequestedJobIds.has(job.id)) {
          return;
        }

        childClosed = true;
        clearPostCompletionKillTimer();
        completionPromise ??= completeJob("stopped", code, signal, "close");

        void completionPromise.finally(() => {
          child.stdout.removeAllListeners("data");
          child.stderr.unpipe(stderr);
          child.stdout.destroy();
          child.stderr.destroy();
          stdout.end();
          stderr.end();
        });
      };

      this.stoppedJobFinalizers.set(job.id, finishStoppedJob);

      const sessionCallbacks = {
        onTurnId: (turnId: string) => {
          job.nativeTurnId = turnId;
          this.persistPendingState();
        },
        onUserMessage: (clientId: string) => {
          this.confirmSteeredInput(job.id, clientId);
        },
        onMessage: (message: string, final: boolean) => {
          if (final) {
            writeFileSync(job.logPaths.lastMessage, message, "utf8");
            job.notificationSummary = taskNotificationSummary({ response: message, prompt: job.promptPreview });
          }
          else this.updateHeartbeat(job, message);
        },
        onComplete: (status: "completed" | "failed" | "stopped", message?: string) => {
          if (message) job.message = message;
          if (status === "failed" && message && requeueWriterConflict(message)) {
            child.stdin.end();
            if (child.exitCode === null && child.signalCode === null) child.kill();
            return;
          }
          // Retain small, root-turn-only completion records for existing log
          // reconciliation. Subagent completion notifications cannot end this job.
          if (status === "completed") {
            stdout.terminal({ type: "turn.completed", turn_id: job.nativeTurnId });
            finishFromTurnCompleted();
          } else {
            stdout.terminal({ type: status === "failed" ? "turn.failed" : "turn.stopped", error: { message: message?.slice(0, 2048) } });
            completionPromise ??= completeJob(status, status === "failed" ? 1 : null, null, "close");
          }
          // Claude may still be finishing background work; its session closes
          // input itself and the job settles when the process exits.
          if (!isClaude) void completionPromise?.finally(() => child.stdin.end());
        }
      };
      const session = isClaude
        ? new ClaudeSession({ child, sessionId: claudeSessionId(job.chatId), ...sessionCallbacks })
        : new CodexAppServerSession({
            child,
            threadId: job.chatId,
            cwd: existsSync(job.projectPath) ? job.projectPath : os.homedir(),
            settings: job.settings,
            remoteSkill: this.remoteSkill,
            inputSource: job.inputSource,
            bypassSandbox: this.bypassSandbox,
            ...sessionCallbacks
          });
      this.nativeSessions.set(job.id, session);

      child.stdout.on("data", (chunk: Buffer) => {
        stdoutBuffer += stdoutDecoder.write(chunk);

        const lines = stdoutBuffer.split(/\r?\n/);
        stdoutBuffer = lines.pop() ?? "";

        for (const line of lines) {
          handleLine(line);
        }

        if (stdoutBuffer.length > stdoutLineBufferLimit) {
          const droppedChars = stdoutBuffer.length - stdoutLineBufferLimit;
          stdoutBuffer = stdoutBuffer.slice(-stdoutLineBufferLimit);

          if (!stdoutBufferTruncated) {
            stdoutBufferTruncated = true;
            stderr.write(
              `[remote] Codex stdout line exceeded ${stdoutLineBufferLimit} chars; dropped ${droppedChars} buffered chars while continuing to write the full stdout log.\n`
            );
          }
        }
      });
      child.stderr.pipe(stderr);
      child.stdin.on("error", () => session.dispose());
      void session.start(text, job.clientRequestId ?? job.id).catch((error: unknown) => {
        const message = error instanceof Error ? error.message : "Codex app-server could not start the turn";
        job.message = message;
        if (requeueWriterConflict(message)) {
          child.stdin.end();
          if (child.exitCode === null && child.signalCode === null) child.kill();
          return;
        }
        completionPromise ??= completeJob(this.stopRequestedJobIds.has(job.id) ? "stopped" : "failed", 1, null, "close");
        void completionPromise.finally(() => {
          child.stdin.end();
          if (child.exitCode === null && child.signalCode === null) child.kill();
        });
      });

      child.on("error", (error) => {
        stderr.write(`${error.name}: ${error.message}\n`);
      });

      // A descendant can keep stdio handles open on Windows after Codex exits.
      // Finalize an explicit stop on process exit instead of waiting for close.
      child.on("exit", (code, signal) => {
        session.dispose();
        finishStoppedJob(code, signal);
        // Unexpected app-server exits are failures, not successful turns. A
        // descendant can keep stdio open forever, so do not wait for `close`.
        if (!completed) {
          job.message = `Codex connection exited before confirming turn completion (exit ${code ?? signal ?? "unknown"})`;
          completionPromise ??= completeJob("failed", code, signal, "close");
          void completionPromise.finally(() => {
            child.stdout.destroy();
            child.stderr.destroy();
          });
        }
      });

      child.on("close", (code, signal) => {
        void (async () => {
          childClosed = true;
          clearPostCompletionKillTimer();

          if (stdoutBuffer.trim()) {
            handleLine(stdoutBuffer);
          }

          completionPromise ??= completeJob(this.stopRequestedJobIds.has(job.id) ? "stopped" : "failed", code, signal, "close");
          await completionPromise;
          stdout.end();
          stderr.end();
        })().catch((error: unknown) => {
          clearPostCompletionKillTimer();
          stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
          stderr.end();
          stdout.end();
          job.exitCode = code;
          job.signal = signal;
          job.finishedAt = new Date().toISOString();
          job.status = "failed";
          job.message = error instanceof Error ? error.message : "Codex CLI transcript verification failed";
          this.emit(job, "failed");
          this.jobTexts.delete(job.id);
          resolve();
        });
      });
    }).finally(() => {
      this.nativeSessions.get(job.id)?.dispose();
      this.nativeSessions.delete(job.id);
      this.runningChildren.delete(job.id);
      this.stoppedJobFinalizers.delete(job.id);
      this.stopRequestedJobIds.delete(job.id);
    });
  }

  private requeueBehindExternalWriter(job: CodexRunJob, text: string) {
    const now = Date.now();
    this.externalConflictHolds.set(job.chatId, now + externalConflictHoldMs);
    if (!this.externalRunsByChat.has(job.chatId)) {
      this.externalRunsByChat.set(job.chatId, { chatId: job.chatId, startedAt: new Date(now).toISOString() });
    }
    job.status = "queued";
    job.startedAt = undefined;
    job.finishedAt = undefined;
    job.exitCode = undefined;
    job.signal = undefined;
    job.nativeTurnId = undefined;
    job.message = "Queued behind a Codex job started outside this Remote";
    if (!this.queue.some((item) => item.job.id === job.id)) this.queue.unshift({ job, text });
    this.refreshQueuePositions();
    this.emit(job, "queued");
    this.onExternalJobsChange?.();
    void this.refreshExternalActivity(true);
  }

  private terminateChild(child: ChildProcessWithoutNullStreams) {
    if (process.platform === "win32" && child.pid) {
      const taskkill = spawn("taskkill", ["/pid", String(child.pid), "/t", "/f"], {
        windowsHide: true,
        stdio: "ignore"
      });

      taskkill.on("error", () => {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill();
        }
      });

      taskkill.on("close", (code) => {
        if (code !== 0 && child.exitCode === null && child.signalCode === null) {
          child.kill();
        }
      });

      const killTimer = setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill();
        }
      }, 5000);
      killTimer.unref?.();
      child.once("exit", () => clearTimeout(killTimer));

      return;
    }

    child.kill("SIGTERM");

    const killTimer = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill("SIGKILL");
      }
    }, 5000);
    killTimer.unref?.();
    child.once("close", () => clearTimeout(killTimer));
  }

  private async stdoutHasTurnCompleted(job: CodexRunJob): Promise<boolean> {
    try {
      const tail = await readFileTail(job.logPaths.stdout, reconcileLogBytes);

      for (const line of tail.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) {
          continue;
        }

        try {
          if (isTurnCompletedRecord(JSON.parse(trimmed))) {
            return true;
          }
        } catch {
          continue;
        }
      }
    } catch {
      return false;
    }

    return false;
  }

  private async stdoutFailureMessage(filePath: string): Promise<string | null> {
    try {
      const tail = await readFileTail(filePath, reconcileLogBytes);
      let message: string | null = null;

      for (const line of tail.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed) {
          continue;
        }

        try {
          message = errorMessageFromRecord(JSON.parse(trimmed)) ?? message;
        } catch {
          continue;
        }
      }

      return message;
    } catch {
      return null;
    }
  }

  private async recoverFailedLogJobsForChat(chatId: string): Promise<void> {
    let entries: string[];

    try {
      entries = await fs.readdir(runLogDir);
    } catch {
      return;
    }

    const safeChatId = safeSegment(chatId);
    const marker = `-${safeChatId}-`;
    const suffix = ".stdout.log";
    const candidates = entries.filter((name) => name.includes(marker) && name.endsWith(suffix));

    const logs = (
      await Promise.all(
        candidates.map(async (name) => {
          const stdoutPath = path.join(runLogDir, name);

          try {
            return {
              name,
              stdoutPath,
              stat: await fs.stat(stdoutPath)
            };
          } catch {
            return null;
          }
        })
      )
    )
      .filter((item): item is RunLogCandidate => item !== null)
      .sort((a, b) => b.stat.mtimeMs - a.stat.mtimeMs)
      .slice(0, recoveredLogJobsLimit);

    for (const log of logs) {
      const markerIndex = log.name.indexOf(marker);
      const prefix = log.name.slice(0, markerIndex);
      const id = log.name.slice(markerIndex + marker.length, -suffix.length);

      if (!id || this.jobs.has(id)) {
        continue;
      }

      const message = await this.stdoutFailureMessage(log.stdoutPath);
      if (!message) {
        continue;
      }

      const kindMatch = prefix.match(/-(prompt|steer)$/);
      const kind = kindMatch?.[1] === "steer" ? "steer" : "prompt";
      const stderrPath = log.stdoutPath.replace(/\.stdout\.log$/i, ".stderr.log");
      const lastMessagePath = log.stdoutPath.replace(/\.stdout\.log$/i, ".last-message.txt");
      const createdAt =
        log.stat.birthtimeMs > 0 && log.stat.birthtimeMs <= log.stat.mtimeMs
          ? log.stat.birthtime.toISOString()
          : log.stat.mtime.toISOString();

      this.jobs.set(id, {
        id,
        chatId,
        projectPath: "",
        status: "failed",
        kind,
        createdAt,
        promptPreview: kind === "steer" ? "Steering prompt" : "Prompt run",
        promptHash: "",
        textLength: 0,
        command: [],
        logPaths: {
          stdout: log.stdoutPath,
          stderr: stderrPath,
          lastMessage: lastMessagePath
        },
        finishedAt: log.stat.mtime.toISOString(),
        exitCode: 1,
        signal: null,
        message
      });
    }
  }

  private async recoverCompletedJob(job: CodexRunJob): Promise<void> {
    if (job.status !== "running") {
      return;
    }

    const text = this.jobTexts.get(job.id);

    job.status = "completed";
    job.exitCode = 0;
    job.signal = null;
    job.finishedAt = new Date().toISOString();

    if (text) {
      job.codexTranscript = await this.verifyCodexTranscript(job, text);
    }

    job.message = job.codexTranscript?.responseVisible
      ? "Codex CLI completion recovered from turn.completed and saved to Codex transcript"
      : "Codex CLI completion recovered from turn.completed; transcript visibility was not fully confirmed";

    this.jobTexts.delete(job.id);
    this.runningChatIds.delete(job.chatId);
    this.emit(job, "completed");
    this.processNext();
  }

  private async findSessionPath(chatId: string): Promise<string | null> {
    async function visit(dir: string): Promise<string | null> {
      let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;

      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return null;
      }

      for (const entry of entries) {
        const entryPath = path.join(dir, entry.name);

        if (entry.isFile() && entry.name.endsWith(`${chatId}.jsonl`)) {
          return entryPath;
        }

        if (entry.isDirectory()) {
          const found = await visit(entryPath);
          if (found) {
            return found;
          }
        }
      }

      return null;
    }

    return visit(sessionsRoot);
  }

  private async readTranscriptStatus(job: CodexRunJob, text: string): Promise<CodexTranscriptStatus> {
    const sessionPath = await this.findSessionPath(job.chatId);
    const checkedAt = new Date().toISOString();

    if (!sessionPath) {
      return {
        checkedAt,
        promptVisible: false,
        responseVisible: false,
        message: "Codex session file was not found"
      };
    }

    const expectedPrompt = normalizeTranscriptText(text);
    let promptVisible = false;
    let responseVisible = false;

    try {
      for await (const line of transcriptLines(sessionPath)) {
        if (!line.includes('"type":"message"')) {
          continue;
        }

        try {
          const record = JSON.parse(line) as {
            payload?: {
              type?: string;
              role?: string;
              phase?: string;
              content?: unknown;
            };
          };

          if (record.payload?.type !== "message") {
            continue;
          }

          const contentText = normalizeTranscriptText(textFromContent(record.payload.content));

          if (record.payload.role === "user" && contentText === expectedPrompt) {
            promptVisible = true;
            responseVisible = false;
            continue;
          }

          const isFinalAssistant = record.payload.phase === "final_answer" || !record.payload.phase;
          const isDisplayableAssistant = isFinalAssistant || !isHeartbeatText(contentText);

          if (promptVisible && record.payload.role === "assistant" && contentText && isDisplayableAssistant) {
            responseVisible = true;
          }
        } catch {
          continue;
        }
      }
    } catch {
      return {
        checkedAt,
        promptVisible: false,
        responseVisible: false,
        sessionPath,
        message: "Codex session file could not be read"
      };
    }

    return {
      checkedAt,
      promptVisible,
      responseVisible,
      sessionPath,
      message:
        promptVisible && responseVisible
          ? "Prompt and response are visible in Codex"
          : promptVisible
            ? "Prompt is visible in Codex; response was not found yet"
            : "Prompt was not found in the Codex transcript"
    };
  }

  private async verifyCodexTranscript(job: CodexRunJob, text: string): Promise<CodexTranscriptStatus> {
    let status = await this.readTranscriptStatus(job, text);

    for (let attempt = 1; attempt < transcriptVerifyAttempts && !(status.promptVisible && status.responseVisible); attempt += 1) {
      await delay(transcriptVerifyDelayMs);
      status = await this.readTranscriptStatus(job, text);
    }

    return status;
  }

  private handleStdoutLine(job: CodexRunJob, line: string): "turn.completed" | null {
    const trimmed = line.trim();
    if (!trimmed) {
      return null;
    }

    try {
      const record = JSON.parse(trimmed);
      if (isTurnCompletedRecord(record)) {
        return "turn.completed";
      }

      const errorMessage = errorMessageFromRecord(record);
      if (errorMessage) {
        job.message = errorMessage;
        this.emit(job, "heartbeat");
      }

      const heartbeat = heartbeatFromRecord(record);
      if (heartbeat) {
        this.updateHeartbeat(job, heartbeat);
      }
    } catch {
      return null;
    }

    return null;
  }

  private updateHeartbeat(job: CodexRunJob, text: string) {
    job.heartbeat = text;
    job.heartbeatAt = new Date().toISOString();
    job.heartbeatHistory = [...(job.heartbeatHistory ?? []), text].slice(-maxHeartbeatHistory);
    job.message = text;
    this.emit(job, "heartbeat");
  }

  private refreshQueuePositions(emitChanges = false) {
    for (const [index, item] of this.queue.entries()) {
      const queuePosition = index + 1;

      if (item.job.queuePosition !== queuePosition) {
        item.job.queuePosition = queuePosition;

        if (emitChanges) {
          this.emit(item.job, "queued");
        }
      }
    }
  }

  private confirmSteeredInput(parentJobId: string, clientId: string) {
    const steered = this.jobs.get(clientId);
    if (steered?.steeredIntoJobId !== parentJobId) return;
    const wasHeld = steered.status === "queued" && steered.steeringState === "uncertain";
    steered.steeringState = "confirmed";
    if (wasHeld) {
      // Input notifications may arrive after the RPC timeout. Reconcile that
      // evidence without requiring a retry or ever sending the prompt again.
      const index = this.queue.findIndex((item) => item.job.id === clientId);
      if (index >= 0) this.queue.splice(index, 1);
      steered.status = "steered";
      steered.kind = "steer";
      steered.queuePosition = undefined;
      steered.message = "Steering delivery confirmed by the active Codex turn";
      this.refreshQueuePositions(true);
      this.emit(steered, "steered");
    } else {
      this.persistPendingState();
    }
  }

  private holdUnconfirmedSteers(parentJobId: string) {
    for (const candidate of this.jobs.values()) {
      if (candidate.steeredIntoJobId !== parentJobId || candidate.status !== "steered" || candidate.steeringState === "confirmed") continue;
      candidate.status = "queued";
      candidate.steeringState = "uncertain";
      candidate.message = "The turn ended before steering delivery was confirmed. Prompt saved and held; check the chat before resubmitting.";
      this.queue.push({ job: candidate, text: this.jobTexts.get(candidate.id) ?? "" });
      this.emit(candidate, "queued");
    }
    this.refreshQueuePositions(true);
  }

  private restorePendingState() {
    if (!this.statePath) return;

    try {
      const parsed = JSON.parse(readFileSync(this.statePath, "utf8")) as Partial<PersistedRunnerState>;
      if (parsed.version !== 1 || !Array.isArray(parsed.pending)) return;

      const interrupted: PersistedRunnerItem[] = [];
      const queued: PersistedRunnerItem[] = [];
      for (const entry of parsed.pending) {
        const job = entry?.job;
        if (
          !job ||
          typeof job.id !== "string" ||
          typeof job.chatId !== "string" ||
          typeof job.projectPath !== "string" ||
          typeof entry.text !== "string" ||
          (job.status !== "queued" && job.status !== "running" && job.status !== "steered")
        ) {
          continue;
        }

        const restoredJob: CodexRunJob = {
          ...job,
          logPaths: { ...job.logPaths },
          command: [...(job.command ?? [])],
          settings: job.settings ? { ...job.settings } : undefined,
          heartbeatHistory: job.heartbeatHistory ? [...job.heartbeatHistory] : undefined
        };
        let text = entry.text;
        if (restoredJob.steeredIntoJobId && restoredJob.steeringState === "confirmed") {
          restoredJob.status = "steered";
          restoredJob.kind = "steer";
          restoredJob.queuePosition = undefined;
          this.jobs.set(restoredJob.id, restoredJob);
          this.jobTexts.set(restoredJob.id, text);
          continue;
        }
        if (restoredJob.steeringState) {
          // Never replay an input whose delivery was interrupted by a reboot.
          // Keep the full text visible in the queue for explicit reconciliation.
          restoredJob.status = "queued";
          restoredJob.steeringState = "uncertain";
          restoredJob.message = "Restart interrupted steering confirmation. Prompt saved and held to prevent duplicate delivery; check the chat before resubmitting.";
        }
        if (restoredJob.taskManaged) {
          restoredJob.status = "queued";
          restoredJob.taskRecoveryUnknown = true;
          restoredJob.message = "Task delivery interrupted by restart. Held for reconciliation.";
        } else if (restoredJob.status === "running") {
          restoredJob.status = "queued";
          restoredJob.kind = "prompt";
          restoredJob.recoveredAfterRestart = true;
          restoredJob.startedAt = undefined;
          restoredJob.finishedAt = undefined;
          restoredJob.exitCode = undefined;
          restoredJob.signal = undefined;
          restoredJob.nativeTurnId = undefined;
          restoredJob.promptPreview = "resume";
          restoredJob.promptHash = "service-restart-resume";
          restoredJob.textLength = 6;
          restoredJob.inputSource = "typed";
          restoredJob.message = "Queued to resume after an interrupted service or machine restart";
          text = "resume";
        }

        const item = { job: restoredJob, text };
        (restoredJob.recoveredAfterRestart ? interrupted : queued).push(item);
        this.jobs.set(restoredJob.id, restoredJob);
        this.jobTexts.set(restoredJob.id, text);
      }

      this.queue.push(...interrupted, ...queued);
      this.refreshQueuePositions();
      // Rewrite immediately so another reboot cannot multiply recovery jobs.
      this.persistPendingState();
    } catch {
      // A missing or damaged journal must never prevent the remote from starting.
    }
  }

  private persistPendingState(requireSuccess = false) {
    if (!this.statePath) return;

    const pending = [...this.jobs.values()]
      .filter((job) => job.status === "queued" || job.status === "running" || (job.status === "steered" && (
        job.steeringState !== "confirmed" || ["queued", "running"].includes(this.jobs.get(job.steeredIntoJobId ?? "")?.status ?? "")
      )))
      .sort((left, right) => {
        if (left.status !== right.status) return left.status === "running" ? -1 : 1;
        if (left.status === "queued") return (left.queuePosition ?? Number.MAX_SAFE_INTEGER) - (right.queuePosition ?? Number.MAX_SAFE_INTEGER);
        return Date.parse(left.startedAt ?? left.createdAt) - Date.parse(right.startedAt ?? right.createdAt);
      })
      .map((job) => ({
        job: {
          ...job,
          logPaths: { ...job.logPaths },
          settings: job.settings ? { ...job.settings } : undefined,
          command: [...job.command],
          heartbeatHistory: job.heartbeatHistory ? [...job.heartbeatHistory] : undefined
        },
        text: this.jobTexts.get(job.id) ?? (job.recoveredAfterRestart ? "resume" : "")
      }));
    const state: PersistedRunnerState = { version: 1, pending };
    const tempPath = `${this.statePath}.${process.pid}.tmp`;

    try {
      mkdirSync(path.dirname(this.statePath), { recursive: true });
      writeFileSync(tempPath, `${JSON.stringify(state, null, 2)}\n`, "utf8");
      renameSync(tempPath, this.statePath);
    } catch (error) {
      try {
        rmSync(tempPath, { force: true });
      } catch {
        // Best-effort cleanup; the next state transition will retry the journal.
      }
      if (requireSuccess) throw error;
    }
  }

  private emit(job: CodexRunJob, event: JobEvent, persist = true) {
    const rateLimited = isExhaustedRateLimitError(job.message ?? "");
    const retryText = rateLimited ? this.jobTexts.get(job.id) : "resume";
    if (event === "failed" && !job.taskManaged && (rateLimited || isModelCapacityError(job.message ?? "")) &&
        retryText !== undefined &&
        ![...this.jobs.values()].some((candidate) => candidate.capacityRetryOfJobId === job.id || candidate.rateLimitRetryOfJobId === job.id)) {
      const notBefore = new Date(Date.now() + (rateLimited ? 8 : 5) * 60 * 1000).toISOString();
      const retry = this.createJob({
        chatId: job.chatId,
        projectPath: job.projectPath,
        text: retryText,
        promptPreview: rateLimited ? job.promptPreview : "resume",
        promptHash: rateLimited ? job.promptHash : "model-capacity-resume",
        textLength: retryText.length,
        composerText: rateLimited ? job.composerText : undefined,
        attachments: rateLimited ? job.attachments : undefined,
        settings: job.settings ? { ...job.settings } : undefined,
        kind: "prompt",
        status: "queued",
        inputSource: rateLimited ? job.inputSource : "typed",
        message: rateLimited
          ? `Rate limit retries exhausted; same prompt scheduled for ${notBefore}`
          : `Model at capacity; automatic resume scheduled for ${notBefore}`
      });
      retry.notBefore = notBefore;
      if (rateLimited) retry.rateLimitRetryOfJobId = job.id;
      else retry.capacityRetryOfJobId = job.id;
      retry.retryFailedAt = job.finishedAt ?? new Date().toISOString();
      if (!rateLimited) retry.capacityRetryFailedAt = retry.retryFailedAt;
      const firstChatIndex = this.queue.findIndex((item) => item.job.chatId === job.chatId);
      this.queue.splice(firstChatIndex < 0 ? this.queue.length : firstChatIndex, 0, { job: retry, text: retryText });
      this.refreshQueuePositions();
      this.emit(retry, "queued");
    }
    if (persist && event !== "heartbeat") this.persistPendingState();
    this.onJobChange?.(
      {
        ...job,
        logPaths: { ...job.logPaths },
        settings: job.settings ? { ...job.settings } : undefined,
        command: [...job.command]
      },
      event
    );
  }
}
