import { installTaskRoutes } from "./taskRoutes.js";
import "dotenv/config";
import cors from "cors";
import express from "express";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import fs from "node:fs";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { WebSocketServer, type WebSocket } from "ws";
import { appendAuditEvent, getAuditLogPath, readAuditEvents, summarizePrompt } from "./auditLog.js";
import {
  hasScopedAccessTokens,
  resolveScopedAccessToken,
  scopedLocalPathAllowed,
  scopedRequestAllowed,
  type RemoteAccess,
  type SingleChatRemoteAccess
} from "./accessTokens.js";
import { CodexBridge } from "./codexBridge.js";
import { CodexRunner } from "./codexRunner.js";
import { ConfirmationDecisions, confirmationForChat } from "./confirmations.js";
import { ConfirmationTable } from "./confirmationTable.js";
import { startConfirmationInbox } from "./confirmationInbox.js";
import { isQueueOrder } from "../shared/queueOrder.js";
import { clearSessionCache, getChat as getCodexChat, listChats as listCodexChats } from "./codexSessions.js";
import {
  claudeProjectsRoot,
  createClaudeChat,
  getClaudeChat,
  isClaudeChatId,
  isInsideClaudeProjects,
  listClaudeChats,
  renameClaudeChat,
  shareWithClaude
} from "./claudeChats.js";
import { getCachedCodexUsage, refreshCodexUsage } from "./codexUsage.js";
import { transcribeAudioWithOpenAI } from "./audioTranscription.js";
import { controlRoomLed } from "./controlRoomLed.js";
import { stopExternalCodexRun } from "./externalRunControl.js";
import { attachPromptRunSettings } from "./promptRunSettings.js";
import { buildControlRoomTrackerSnapshot, type ControlRoomTrackerSnapshot } from "./controlRoomTracker.js";
import {
  getDefaultProjectsRoot,
  resolveNewProjectPath,
  startProjectChat,
  type ProjectChatStartResult
} from "./projectStarter.js";
import { getRunSettings, getRunSettingsOptions, PromptSettingsError, settingsForPrompt, updateRunSettings } from "./runSettings.js";
import { ensureRemoteSkill } from "./remoteSkill.js";
import { promptInputSource } from "./remotePromptContext.js";
import { forkChatSession, renameChatSession } from "./sessionForker.js";
import { listActiveSessionRuns, recordSessionRunTerminal } from "./sessionActivity.js";
import type { BridgeEvent, BridgeState, ChatMessageViewMode, ChatProjectGroup, ChatSummary, CodexRunJob, CodexRunSettings, ShortcutInstructionFile, UploadedPromptFile } from "./types.js";
import {
  countPushSubscriptions,
  getPushPublicKey,
  removePushSubscription,
  savePushSubscription,
  sendJobPushNotification,
  sendTestPushNotification
} from "./webPush.js";

const port = Number(process.env.PORT ?? 8787);
const serverName = process.env.REMOTE_SERVER_NAME?.trim() || os.hostname();
const clientOrigin = process.env.CLIENT_ORIGIN;
const controlToken = process.env.CONTROL_TOKEN?.trim() ?? "";
const controlTokens = new Set(
  [controlToken, ...(process.env.CONTROL_TOKENS ?? "").split(/[\r\n,;]+/)]
    .map((token) => token.trim())
    .filter(Boolean)
);
const controlEnabled = process.env.ENABLE_WINDOW_CONTROL === "true";
const targetTitle = process.env.CODEX_WINDOW_TITLE?.trim() || "Codex";
const tokenRequired = controlEnabled || controlTokens.size > 0 || hasScopedAccessTokens();
const promptDelivery = "cli" as const;
const maxPromptLength = Number(process.env.REMOTE_PROMPT_MAX_CHARS ?? 12000);
const maxUploadFiles = Number(process.env.REMOTE_UPLOAD_MAX_FILES ?? 5);
const maxUploadBytes = Number(process.env.REMOTE_UPLOAD_MAX_BYTES ?? 512 * 1024 * 1024);
const maxUploadTotalBytes = Number(process.env.REMOTE_UPLOAD_MAX_TOTAL_BYTES ?? 1024 * 1024 * 1024);
const maxUploadChunkBytes = Number(process.env.REMOTE_UPLOAD_CHUNK_BYTES ?? 16 * 1024 * 1024);
const socketHeartbeatMs = Math.max(5000, Number(process.env.SOCKET_HEARTBEAT_MS ?? 25000) || 25000);
const usageRefreshIntervalMs = 60_000;
const shortcutInstructionsRoot = path.resolve(
  process.env.SHORTCUT_INSTRUCTIONS_DIR ?? path.join(os.homedir(), "shortcut-instructions")
);
const maxShortcutInstructionBytes = Number(process.env.SHORTCUT_INSTRUCTION_MAX_BYTES ?? 128 * 1024);
const maxShortcutInstructionTotalBytes = Number(process.env.SHORTCUT_INSTRUCTION_MAX_TOTAL_BYTES ?? 768 * 1024);
const maxLocalTextFileBytes = Number(process.env.LOCAL_TEXT_FILE_MAX_BYTES ?? 2 * 1024 * 1024);
const maxDictationAudioBytes = Math.min(25 * 1024 * 1024, Number(process.env.DICTATION_MAX_AUDIO_BYTES ?? 25 * 1024 * 1024));

const app = express();
const server = createServer(app);
const wss = new WebSocketServer({ noServer: true });
const bridge = new CodexBridge({ enabled: controlEnabled, targetTitle });
const remoteSkill = ensureRemoteSkill();
const confirmationDecisions = new ConfirmationDecisions();
const confirmationTable = new ConfirmationTable();
const runner = new CodexRunner({
  getRunSettings,
  remoteSkill,
  getExternalActiveRuns: listActiveSessionRuns,
  onExternalJobsChange: () => {
    clearSessionCache();
    pushState();
  },
  onJobChange(job, event) {
    clearSessionCache();
    pushEvent(event === "failed" ? "error" : "action", job.message ?? `Codex run ${event}`, {
      action: `codex-run-${event}`,
      chatId: job.chatId,
      job
    });

    if ((event === "completed" || event === "failed" || event === "stopped") && job.finishedAt) {
      void recordSessionRunTerminal(job.chatId, job.finishedAt).catch((error: unknown) => {
        pushEvent("error", "Could not persist terminal session activity", {
          action: "session-activity-terminal-persist-failed",
          chatId: job.chatId,
          jobId: job.id,
          error: describeError(error)
        });
      });
    }

    if (event === "completed" || event === "failed") {
      void sendJobPushNotification(job, event)
        .then((result) => {
          if (result.attempted || result.removed || result.failed) {
            pushEvent(result.failed ? "error" : "status", "Push notification processed", {
              action: "push-job-notification",
              chatId: job.chatId,
              jobId: job.id,
              result
            });
          }
        })
        .catch((error: unknown) => {
          pushEvent("error", "Push notification failed", {
            action: "push-job-notification-failed",
            chatId: job.chatId,
            jobId: job.id,
            error: describeError(error)
          });
        });
    }
  }
});
const events: BridgeEvent[] = [];
runner.start();
controlRoomLed.start();
const imageContentTypes = new Map([
  [".png", "image/png"],
  [".jpg", "image/jpeg"],
  [".jpeg", "image/jpeg"],
  [".gif", "image/gif"],
  [".webp", "image/webp"],
  [".bmp", "image/bmp"]
]);
const localTextContentTypes = new Map([
  [".md", "text/markdown; charset=utf-8"],
  [".markdown", "text/markdown; charset=utf-8"],
  [".txt", "text/plain; charset=utf-8"],
  [".log", "text/plain; charset=utf-8"],
  [".json", "application/json; charset=utf-8"],
  [".jsonl", "application/x-ndjson; charset=utf-8"],
  [".yaml", "text/yaml; charset=utf-8"],
  [".yml", "text/yaml; charset=utf-8"],
  [".toml", "text/plain; charset=utf-8"],
  [".ini", "text/plain; charset=utf-8"],
  [".csv", "text/csv; charset=utf-8"],
  [".tsv", "text/tab-separated-values; charset=utf-8"]
]);
const localDownloadContentTypes = new Map([
  [".pdf", "application/pdf"],
  [".zip", "application/zip"],
  [".7z", "application/x-7z-compressed"],
  [".rar", "application/vnd.rar"],
  [".tar", "application/x-tar"],
  [".gz", "application/gzip"],
  [".doc", "application/msword"],
  [".docx", "application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  [".xls", "application/vnd.ms-excel"],
  [".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  [".ppt", "application/vnd.ms-powerpoint"],
  [".pptx", "application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  [".mp3", "audio/mpeg"],
  [".wav", "audio/wav"],
  [".m4a", "audio/mp4"],
  [".mp4", "video/mp4"],
  [".mov", "video/quicktime"],
  [".webm", "video/webm"]
]);
type LiveWebSocket = WebSocket & { isAlive?: boolean; remoteAccess?: RemoteAccess };
type ChatStartMode = "project" | "chat";
type ChatStartTask = {
  id: string;
  mode: ChatStartMode;
  status: "pending" | "completed" | "failed";
  createdAt: string;
  updatedAt: string;
  root?: string;
  folderName?: string;
  projectPath: string;
  projectName: string;
  message: string;
  chat?: ProjectChatStartResult["chat"];
  logPaths?: ProjectChatStartResult["logPaths"];
  error?: string;
};

const chatStartTasks = new Map<string, ChatStartTask>();
const maxChatStartTasks = 40;

/** Codex and Claude chats together, grouped by project folder, newest first. */
async function listChats(): Promise<{ projects: ChatProjectGroup[]; totalChats: number }> {
  const [codex, claude] = await Promise.all([listCodexChats(), listClaudeChats().catch(() => [] as ChatSummary[])]);
  if (!claude.length) return codex;
  const groups = new Map(codex.projects.map((group) => [group.projectPath, { ...group, chats: [...group.chats] }]));
  for (const chat of claude) {
    const group = groups.get(chat.projectPath);
    if (group) {
      group.chats.push(chat);
      group.chats.sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
      if (Date.parse(chat.updatedAt) > Date.parse(group.updatedAt)) group.updatedAt = chat.updatedAt;
    } else {
      groups.set(chat.projectPath, { projectName: chat.projectName, projectPath: chat.projectPath, updatedAt: chat.updatedAt, chats: [chat] });
    }
  }
  return {
    projects: [...groups.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
    totalChats: codex.totalChats + claude.length
  };
}

function getChat(id: string, options: { detailTurns?: number; messageMode?: ChatMessageViewMode } = {}) {
  return isClaudeChatId(id) ? getClaudeChat(id, options) : getCodexChat(id, options);
}

function requestedAgent(value: unknown): "codex" | "claude" {
  return value === "claude" ? "claude" : "codex";
}

/** Create a Claude chat and, if there is an initial prompt, queue it as the first run. */
async function startClaudeChat(options: { projectPath: string; title: string; prompt?: string; createDirectory?: boolean }) {
  const chat = await createClaudeChat(options);
  const prompt = options.prompt?.trim();
  if (prompt) {
    if (prompt.length > maxPromptLength) throw new Error(`Text is longer than the ${maxPromptLength} character safety limit`);
    const summary = summarizePrompt(prompt);
    const job = runner.enqueue({
      chatId: chat.id,
      projectPath: chat.projectPath,
      text: prompt,
      promptPreview: String(summary.promptPreview ?? ""),
      promptHash: String(summary.promptHash ?? ""),
      textLength: prompt.length
    });
    const createdAt = job.createdAt;
    chat.messages = [{ id: `pending-${job.id}`, role: "user", kind: "user_prompt", text: prompt, createdAt }];
    chat.lastPrompt = { text: prompt, createdAt };
    chat.messagePage = { visibleTurns: 1, totalTurns: 1, hasMore: false };
  }
  return chat;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const staticDirCandidates = [
  path.resolve(process.cwd(), "dist"),
  path.resolve(__dirname, "..", "dist"),
  path.resolve(__dirname, "..", "..", "dist")
];
const staticDir =
  staticDirCandidates.find((candidate) => fs.existsSync(path.join(candidate, "index.html"))) ?? staticDirCandidates[0];

if (clientOrigin) {
  app.use(cors({ origin: clientOrigin }));
}

app.use(express.json({ limit: process.env.JSON_BODY_LIMIT ?? "32mb" }));

function safeSegment(value: string): string {
  return value.replace(/[^a-z0-9_.-]/gi, "-").slice(0, 120) || "item";
}

function safeUploadName(name: unknown, index: number): string {
  const rawName = typeof name === "string" && name.trim() ? name.trim() : `file-${index + 1}`;
  const basename = path.win32.basename(path.posix.basename(rawName));
  const sanitized = basename
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);

  return sanitized || `file-${index + 1}`;
}

function sanitizedPath(rawPath: string): string {
  const url = new URL(rawPath, "http://local");

  for (const key of [...url.searchParams.keys()]) {
    if (/token|secret|password|key/i.test(key)) {
      url.searchParams.set(key, "[redacted]");
    }
  }

  return `${url.pathname}${url.search}`;
}

function requestContext(req: express.Request): Record<string, unknown> {
  return {
    method: req.method,
    path: sanitizedPath(req.originalUrl),
    ip: req.ip,
    forwardedFor: req.header("x-forwarded-for")?.split(",")[0]?.trim(),
    userAgent: req.header("user-agent")?.slice(0, 240)
  };
}

function queryStringValue(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    return typeof value[0] === "string" ? value[0] : undefined;
  }

  return typeof value === "string" ? value : undefined;
}

function chatMessageViewModeFromQuery(value: unknown): ChatMessageViewMode {
  const mode = queryStringValue(value);

  return mode === "final" || mode === "codex" ? mode : "codex";
}

function describeError(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) {
    return { message: String(error) };
  }

  return {
    name: error.name,
    message: error.message,
    stack: error.stack?.slice(0, 3000)
  };
}

function pruneChatStartTasks() {
  const tasks = [...chatStartTasks.values()].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));

  for (const task of tasks.slice(maxChatStartTasks)) {
    if (task.status !== "pending") {
      chatStartTasks.delete(task.id);
    }
  }
}

function publicChatStartTask(task: ChatStartTask) {
  return {
    ok: true,
    accepted: task.status === "pending",
    pendingId: task.id,
    mode: task.mode,
    status: task.status,
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
    root: task.root,
    folderName: task.folderName,
    projectPath: task.projectPath,
    projectName: task.projectName,
    message: task.message,
    chat: task.chat,
    logPaths: task.logPaths,
    error: task.error
  };
}

function startChatInBackground(options: {
  mode: ChatStartMode;
  route: string;
  request: Record<string, unknown>;
  projectPath: string;
  projectName: string;
  prompt?: string;
  createDirectory?: boolean;
  root?: string;
  folderName?: string;
}) {
  const now = new Date().toISOString();
  const task: ChatStartTask = {
    id: randomUUID(),
    mode: options.mode,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    root: options.root,
    folderName: options.folderName,
    projectPath: options.projectPath,
    projectName: options.projectName,
    message: options.mode === "project" ? "Project creation accepted" : "Chat start accepted"
  };

  chatStartTasks.set(task.id, task);
  pruneChatStartTasks();

  pushEvent("status", task.message, {
    action: `${options.mode}-create-accepted`,
    route: options.route,
    request: options.request,
    pendingId: task.id,
    projectPath: task.projectPath,
    title: task.projectName
  });

  void (async () => {
    try {
      const result = await startProjectChat({
        cliPath: runner.cliPath,
        bypassSandbox: runner.bypassSandbox,
        skipGitRepoCheck: runner.skipGitRepoCheck,
        projectPath: options.projectPath,
        projectName: options.projectName,
        prompt: options.prompt,
        createDirectory: options.createDirectory,
        settings: getRunSettings(),
        remoteSkill
      });

      task.status = "completed";
      task.updatedAt = new Date().toISOString();
      task.message = options.mode === "project" ? "New project folder and chat started" : "New chat started in project";
      task.projectPath = result.projectPath;
      task.chat = result.chat;
      task.logPaths = result.logPaths;
      pruneChatStartTasks();

      pushEvent("action", task.message, {
        action: `${options.mode}-create-completed`,
        route: options.route,
        request: options.request,
        pendingId: task.id,
        projectPath: result.projectPath,
        chatId: result.chat.id,
        chat: result.chat,
        title: task.projectName,
        logPaths: result.logPaths
      });
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : options.mode === "project"
            ? "Could not create project"
            : "Could not start chat in project";

      task.status = "failed";
      task.updatedAt = new Date().toISOString();
      task.message = message;
      task.error = message;
      pruneChatStartTasks();

      pushEvent("error", message, {
        action: `${options.mode}-create-failed`,
        route: options.route,
        request: options.request,
        pendingId: task.id,
        projectPath: options.projectPath,
        error: describeError(error)
      });
    }
  })();

  return task;
}

function resolveLocalImagePath(rawPath: unknown): { ok: true; path: string; contentType: string } | { ok: false; message: string } {
  if (typeof rawPath !== "string" || !rawPath.trim()) {
    return { ok: false, message: "Image path is required" };
  }

  let decoded = rawPath.trim();

  if (decoded.startsWith("file://")) {
    try {
      decoded = fileURLToPath(decoded);
    } catch {
      decoded = decoded.replace(/^file:\/+/i, "");
    }
  }

  if (/^\/[a-zA-Z]:\//.test(decoded)) {
    decoded = decoded.slice(1);
  }

  const resolved = path.resolve(decoded);
  const extension = path.extname(resolved).toLowerCase();
  const contentType = imageContentTypes.get(extension);

  if (!contentType) {
    return { ok: false, message: "Only local screenshot image files can be displayed" };
  }

  return { ok: true, path: resolved, contentType };
}

function normalizeLocalFilePath(rawPath: unknown): string | null {
  if (typeof rawPath !== "string" || !rawPath.trim()) {
    return null;
  }

  let decoded = rawPath.trim();

  if (decoded.startsWith("file://")) {
    try {
      decoded = fileURLToPath(decoded);
    } catch {
      decoded = decoded.replace(/^file:\/+/i, "");
    }
  }

  if (/^\/[a-zA-Z]:\//.test(decoded)) {
    decoded = decoded.slice(1);
  }

  return decoded;
}

function stripEditorLineSuffix(filePath: string): string {
  const match = filePath.match(/^(.*):\d+(?::\d+)?$/);

  if (!match) {
    return filePath;
  }

  return match[1];
}

function resolveLocalTextFilePath(rawPath: unknown): { ok: true; path: string; contentType: string } | { ok: false; message: string } {
  const normalized = normalizeLocalFilePath(rawPath);

  if (!normalized) {
    return { ok: false, message: "File path is required" };
  }

  if (normalized.includes("\0")) {
    return { ok: false, message: "File path is invalid" };
  }

  const candidates = [...new Set([normalized, stripEditorLineSuffix(normalized)])];

  for (const candidate of candidates) {
    const resolved = path.resolve(candidate);
    const extension = path.extname(resolved).toLowerCase();
    const contentType = localTextContentTypes.get(extension);

    if (contentType) {
      return { ok: true, path: resolved, contentType };
    }
  }

  return { ok: false, message: "Only local markdown and text files can be displayed" };
}

function resolveLocalDownloadPath(rawPath: unknown): { ok: true; path: string; contentType: string } | { ok: false; message: string } {
  const normalized = normalizeLocalFilePath(rawPath);

  if (!normalized) {
    return { ok: false, message: "File path is required" };
  }

  if (normalized.includes("\0")) {
    return { ok: false, message: "File path is invalid" };
  }

  const candidates = [...new Set([normalized, stripEditorLineSuffix(normalized)])];
  const resolved = path.resolve(candidates[0] ?? normalized);
  const strippedResolved = path.resolve(candidates.at(-1) ?? normalized);
  const extension = path.extname(strippedResolved || resolved).toLowerCase();

  return {
    ok: true,
    path: strippedResolved || resolved,
    contentType: localDownloadContentTypes.get(extension) ?? imageContentTypes.get(extension) ?? localTextContentTypes.get(extension) ?? "application/octet-stream"
  };
}

function contentDispositionValue(disposition: "inline" | "attachment", filePath: string) {
  const filename = path.basename(filePath) || "download";
  const quoted = filename.replace(/[\r\n"]/g, "_");
  const encoded = encodeURIComponent(filename).replace(/['()]/g, (character) =>
    `%${character.charCodeAt(0).toString(16).toUpperCase()}`
  );

  return `${disposition}; filename="${quoted}"; filename*=UTF-8''${encoded}`;
}

/**
 * The harness writes files owner-only (UMask=0077). For a Claude chat, open an
 * uploaded file and its upload folders to the shared agent-projects group so
 * the claude-agent user can read the attachment.
 */
async function shareUploadWithClaude(chatId: string, projectPath: string, filePath: string) {
  if (!isClaudeChatId(chatId) || !isInsideClaudeProjects(filePath)) return;
  const project = path.resolve(projectPath);
  for (let dir = path.dirname(filePath); dir.startsWith(`${project}${path.sep}`); dir = path.dirname(dir)) {
    await shareWithClaude(dir, true);
  }
  await shareWithClaude(filePath, false);
}

function uploadRootForProject(projectPath: string, chatId: string, createdAt: Date): string {
  const basePath = fs.existsSync(projectPath) ? projectPath : path.join(os.homedir(), "codex-remote-uploads");
  const timestamp = createdAt.toISOString().replace(/[:.]/g, "-");

  return path.join(basePath, ".codex-remote", "uploads", safeSegment(chatId), timestamp);
}

function uploadDateFromQuery(value: unknown): Date {
  const raw = queryStringValue(value);
  const parsed = raw ? new Date(raw) : null;

  return parsed && Number.isFinite(parsed.getTime()) ? parsed : new Date();
}

function shortcutInstructionMediaUrl(relativePath: string): string {
  return `/media/shortcut-instructions/${relativePath
    .split(/[\\/]+/)
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;
}

function resolveShortcutInstructionPath(rawPath: unknown): { ok: true; path: string; relativePath: string } | { ok: false; message: string } {
  if (typeof rawPath !== "string" || !rawPath.trim()) {
    return { ok: false, message: "Markdown path is required" };
  }

  const normalized = rawPath.trim().replace(/\\/g, "/");

  if (normalized.includes("\0")) {
    return { ok: false, message: "Markdown path is invalid" };
  }

  const resolved = path.resolve(shortcutInstructionsRoot, normalized);
  const relativePath = path.relative(shortcutInstructionsRoot, resolved);

  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    return { ok: false, message: "Markdown path is outside the instruction folder" };
  }

  return { ok: true, path: resolved, relativePath };
}

function numberFromQuery(value: unknown, fallback: number): number {
  const raw = queryStringValue(value);
  const parsed = raw ? Number.parseInt(raw, 10) : Number.NaN;

  return Number.isFinite(parsed) ? parsed : fallback;
}

async function writeRequestBodyToFile(req: express.Request, absolutePath: string, flags: "w" | "a", maxBytes: number): Promise<number> {
  const output = fs.createWriteStream(absolutePath, { flags });
  let bytesWritten = 0;

  try {
    for await (const chunk of req) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      bytesWritten += buffer.byteLength;

      if (bytesWritten > maxBytes) {
        throw new Error(`Each upload chunk must be ${Math.round(maxBytes / 1024 / 1024)} MB or smaller`);
      }

      if (!output.write(buffer)) {
        await once(output, "drain");
      }
    }

    output.end();
    await once(output, "finish");
    return bytesWritten;
  } catch (error) {
    output.destroy();
    throw error;
  }
}

async function readRequestBody(req: express.Request, maxBytes: number): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buffer.byteLength;
    if (totalBytes > maxBytes) throw new Error(`Audio recording must be ${Math.round(maxBytes / 1024 / 1024)} MB or smaller`);
    chunks.push(buffer);
  }
  return Buffer.concat(chunks, totalBytes);
}

function uploadRootsForChat(projectPath: string, chatId: string): string[] {
  const roots = new Set<string>();

  if (fs.existsSync(projectPath)) {
    roots.add(path.join(projectPath, ".codex-remote", "uploads", safeSegment(chatId)));
  }

  roots.add(path.join(os.homedir(), "codex-remote-uploads", ".codex-remote", "uploads", safeSegment(chatId)));

  return [...roots];
}

async function listChatUploadedImages(chatId: string, projectPath: string): Promise<UploadedPromptFile[]> {
  const files: UploadedPromptFile[] = [];

  async function visit(dir: string, root: string) {
    let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;

    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const entryPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        await visit(entryPath, root);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      const extension = path.extname(entry.name).toLowerCase();

      if (!imageContentTypes.has(extension)) {
        continue;
      }

      try {
        const stat = await fsp.stat(entryPath);
        const relativePath = fs.existsSync(projectPath)
          ? path.relative(projectPath, entryPath)
          : path.relative(root, entryPath);

        files.push({
          name: entry.name,
          originalName: entry.name.replace(/^\d+-/, ""),
          type: imageContentTypes.get(extension) ?? "image/*",
          size: stat.size,
          path: entryPath,
          relativePath,
          uploadedAt: new Date(stat.mtimeMs).toISOString()
        });
      } catch {
        continue;
      }
    }
  }

  for (const root of uploadRootsForChat(projectPath, chatId)) {
    await visit(root, root);
  }

  return files.sort((a, b) => Date.parse(b.uploadedAt) - Date.parse(a.uploadedAt));
}

async function listShortcutInstructionFiles(): Promise<ShortcutInstructionFile[]> {
  const root = shortcutInstructionsRoot;
  const files: ShortcutInstructionFile[] = [];
  let totalBytes = 0;

  async function visit(dir: string) {
    let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;

    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }

    for (const entry of entries) {
      const entryPath = path.resolve(dir, entry.name);
      const relativePath = path.relative(root, entryPath);

      if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
        continue;
      }

      if (entry.isDirectory()) {
        await visit(entryPath);
        continue;
      }

      if (!entry.isFile()) {
        continue;
      }

      try {
        const stat = await fsp.stat(entryPath);
        const bytesToRead = Math.min(stat.size, maxShortcutInstructionBytes);

        if (totalBytes >= maxShortcutInstructionTotalBytes) {
          continue;
        }

        const remainingBytes = Math.max(0, maxShortcutInstructionTotalBytes - totalBytes);
        const content = await fsp.readFile(entryPath, "utf8");
        const truncatedByFile = stat.size > maxShortcutInstructionBytes;
        const truncatedByTotal = stat.size > remainingBytes;
        const visibleContent = content.slice(0, Math.min(bytesToRead, remainingBytes));

        totalBytes += Buffer.byteLength(visibleContent, "utf8");
        files.push({
          name: entry.name,
          path: entryPath,
          relativePath,
          mediaUrl: shortcutInstructionMediaUrl(relativePath),
          size: stat.size,
          updatedAt: stat.mtime.toISOString(),
          content:
            truncatedByFile || truncatedByTotal
              ? `${visibleContent}\n\n[truncated: file is larger than the remote preview limit]`
              : visibleContent
        });
      } catch {
        continue;
      }
    }
  }

  await visit(root);

  return files.sort((a, b) => a.relativePath.localeCompare(b.relativePath));
}

function pushEvent(type: BridgeEvent["type"], message: string, detail?: Record<string, unknown>) {
  const event: BridgeEvent = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    createdAt: new Date().toISOString(),
    type,
    message,
    detail
  };

  events.unshift(event);
  events.splice(80);

  void appendAuditEvent(event).catch((error: unknown) => {
    console.error("Could not write audit event", error);
  });

  for (const client of wss.clients) {
    const access = (client as LiveWebSocket).remoteAccess ?? { mode: "full" };
    if (access.mode === "single-chat" && detail?.chatId !== access.chatId) {
      continue;
    }
    sendSocketPayload(client, JSON.stringify({ kind: "event", event, state: getState(access) }));
  }
}

function pushState() {
  for (const client of wss.clients) {
    const access = (client as LiveWebSocket).remoteAccess ?? { mode: "full" };
    sendSocketPayload(client, JSON.stringify({ kind: "state", state: getState(access) }));
  }
}

async function refreshUsageAndPushState() {
  const usage = await refreshCodexUsage();
  pushState();
  return usage;
}

function maintainSockets() {
  for (const client of wss.clients) {
    const socket = client as LiveWebSocket;

    if (socket.isAlive === false) {
      socket.terminate();
      continue;
    }

    socket.isAlive = false;

    try {
      socket.ping();
    } catch {
      socket.terminate();
    }
  }

  pushState();
}

function sendSocketPayload(client: WebSocket, payload: string) {
  if (client.readyState !== client.OPEN) {
    return;
  }

  try {
    client.send(payload);
  } catch {
    client.terminate();
  }
}

function filteredSettingsOptions(access: RemoteAccess) {
  const options = getRunSettingsOptions();
  if (access.mode === "full") {
    return options;
  }

  const capability = options.modelCapabilities[access.settings.model];
  return {
    models: [access.settings.model],
    reasoningEfforts: [access.settings.reasoningEffort],
    speeds: [access.settings.speed],
    modelCapabilities: capability ? { [access.settings.model]: capability } : {}
  };
}

function getState(access: RemoteAccess = { mode: "full" }): BridgeState {
  const recentJobs =
    access.mode === "single-chat" ? runner.recentJobs.filter((job) =>
      job.chatId === access.chatId && (!access.visibleAfter || job.createdAt >= access.visibleAfter)
    ) : runner.recentJobs;
  const activeJobs = recentJobs.filter((job) => job.status === "running").length;
  const queuedJobs = recentJobs.filter((job) => job.status === "queued").length;

  return {
    access:
      access.mode === "single-chat"
        ? {
            mode: access.mode,
            chatId: access.chatId,
            chatTitle: access.chatTitle,
            projectName: access.projectName,
            projectPath: access.projectPath,
            settings: access.settings,
            visibleAfter: access.visibleAfter
          }
        : { mode: "full" },
    bridge: {
      mode: bridge.mode,
      targetTitle: bridge.title,
      controlEnabled,
      promptDelivery,
      tokenConfigured: controlTokens.size > 0 || hasScopedAccessTokens(),
      tokenRequired,
      platform: process.platform
    },
    server: {
      name: serverName,
      uptimeSeconds: Math.round(process.uptime()),
      port,
      clients: wss.clients.size
    },
    runner: {
      mode: runner.mode,
      skill: { name: remoteSkill.name, path: remoteSkill.path },
      cliPath: runner.cliPath,
      bypassSandbox: runner.bypassSandbox,
      skipGitRepoCheck: runner.skipGitRepoCheck,
      settings: access.mode === "single-chat" ? access.settings : getRunSettings(),
      settingsOptions: filteredSettingsOptions(access),
      activeJobs: access.mode === "single-chat" ? activeJobs : runner.activeJobs,
      queuedJobs: access.mode === "single-chat" ? queuedJobs : runner.queuedJobs,
      queueReordering: true,
      recentJobs,
      usage: access.mode === "single-chat" ? null : getCachedCodexUsage()
    },
    recentEvents:
      access.mode === "single-chat" ? events.filter((event) =>
        event.detail?.chatId === access.chatId && (!access.visibleAfter || event.createdAt >= access.visibleAfter)
      ) : events
  };
}

process.on("unhandledRejection", (reason) => {
  pushEvent("error", "Unhandled promise rejection", {
    action: "process-unhandled-rejection",
    error: describeError(reason)
  });
});

process.on("uncaughtException", (error) => {
  pushEvent("error", "Uncaught process exception", {
    action: "process-uncaught-exception",
    error: describeError(error)
  });
  setTimeout(() => process.exit(1), 250);
});

function resolveRemoteAccess(value: unknown): RemoteAccess | null {
  if (typeof value === "string" && controlTokens.has(value)) {
    return { mode: "full" };
  }
  return resolveScopedAccessToken(value);
}

function tokenFromRequest(req: express.Request) {
  return req.header("x-control-token") ?? (typeof req.query.token === "string" ? req.query.token : undefined);
}

function requireControlAuth(req: express.Request, res: express.Response, next: express.NextFunction) {
  if (!tokenRequired) {
    res.locals.remoteAccess = { mode: "full" } satisfies RemoteAccess;
    next();
    return;
  }

  const access = resolveRemoteAccess(tokenFromRequest(req));
  if (!access) {
    pushEvent("error", "Control request rejected because the token was missing or invalid", {
      action: "auth-rejected",
      reason: "invalid-token",
      request: requestContext(req)
    });
    res.status(401).json({
      ok: false,
      message: "Missing or invalid control token"
    });
    return;
  }

  if (access.mode === "single-chat" && !scopedRequestAllowed(req.method, req.path, access)) {
    res.status(403).json({ ok: false, message: "This token is limited to one chat" });
    return;
  }

  if (access.mode === "single-chat" && ["/api/local-image", "/api/local-file", "/api/local-download"].includes(req.path)) {
    const rawPath = normalizeLocalFilePath(req.query.path);
    if (!rawPath || !scopedLocalPathAllowed(path.resolve(rawPath), access)) {
      res.status(403).json({ ok: false, message: "This file is outside the selected chat project" });
      return;
    }
  }

  res.locals.remoteAccess = access;
  next();
}

function requestAccess(res: express.Response): RemoteAccess {
  return (res.locals.remoteAccess as RemoteAccess | undefined) ?? { mode: "full" };
}

const taskRoutes = installTaskRoutes(app, requireControlAuth, {
  enabled: process.env.REMOTE_TASK_DISPATCH === "true" && controlTokens.size > 0,
  database: path.resolve(".runtime/task-dispatch.sqlite"),
  maxPromptLength,
  isFull: access => (access as RemoteAccess | undefined)?.mode === "full",
  getChat,
  settings: input => settingsForPrompt(input) ?? getRunSettings(),
  ready: () => runner.refreshExternalActivity(true),
  activeCount: () => runner.activeJobs,
  reservations: () => runner.dispatchReservations(),
  budgetAvailable: () => {
    const usage = getCachedCodexUsage();
    const windows = [usage?.fiveHour, usage?.weekly].filter(window => window !== null && window !== undefined);
    return windows.length > 0 && windows.every(window => window.usedPercent < 90);
  },
  busy: chat => runner.willQueueBehindExistingJob(chat),
  find(task) {
    return task.jobId
      ? runner.jobsForChat(task.chatId).find(job => job.id === task.jobId)
      : runner.jobForClientRequest(task.chatId,task.requestId);
  },
  dispatch(task,text) {
    const summary=summarizePrompt(text);
    return runner.enqueue({
      taskManaged:true, clientRequestId:task.requestId, chatId:task.chatId, projectPath:task.projectRoot,
      text, promptPreview:String(summary.promptPreview ?? ""), promptHash:String(summary.promptHash ?? ""),
      textLength:text.length, inputSource:"typed", settings:{...task.settings, updatedAt:new Date().toISOString()}
    });
  },
  needsInput: () => false, // Legacy confirmations have no task/attempt identity.
  cancel(task) {
    if (!task.jobId) return false;
    return Boolean(task.status === "queued"
      ? runner.cancelQueuedJob(task.jobId,task.chatId)
      : runner.stopRunningJob(task.jobId,task.chatId));
  },
  steer: (task,text,inputId) => task.jobId ? runner.steerExactTask(task.jobId,task.chatId,text,inputId) : Promise.resolve(null)
});
server.once("close",()=>taskRoutes?.close());

function taskWriteReserved(projectPath: string) {
  if (!taskRoutes) return false;
  try { return taskRoutes.conflicts(fs.realpathSync(projectPath)); } catch { return true; }
}

app.get("/api/live", (_req, res) => {
  res.json({
    ok: true,
    uptimeSeconds: Math.round(process.uptime()),
    clients: wss.clients.size
  });
});

app.get("/api/health", async (_req, res) => {
  const checks = {
    chatIndex: {
      ok: false,
      totalChats: 0,
      error: undefined as string | undefined
    },
    auditLog: {
      ok: false,
      error: undefined as string | undefined
    }
  };

  try {
    const chats = await listChats();

    checks.chatIndex.ok = true;
    checks.chatIndex.totalChats = chats.totalChats;
  } catch (error) {
    checks.chatIndex.error = error instanceof Error ? error.message : String(error);
  }

  try {
    await readAuditEvents(1);
    checks.auditLog.ok = true;
  } catch (error) {
    checks.auditLog.error = error instanceof Error ? error.message : String(error);
  }

  const ok = checks.chatIndex.ok && checks.auditLog.ok;

  res.status(ok ? 200 : 503).json({
    ok,
    uptimeSeconds: Math.round(process.uptime()),
    clients: wss.clients.size,
    checks
  });
});

app.get("/api/auth/status", (_req, res) => {
  res.json({
    ok: true,
    tokenRequired,
    tokenConfigured: controlTokens.size > 0
  });
});

app.post("/api/auth/verify", requireControlAuth, (_req, res) => {
  res.json({ ok: true, state: getState(requestAccess(res)) });
});

app.get("/api/state", requireControlAuth, (_req, res) => {
  res.json(getState(requestAccess(res)));
});

app.get("/api/control-room/led", requireControlAuth, (_req, res) => {
  if (requestAccess(res).mode !== "full") {
    res.status(403).json({ ok: false, message: "Control Room LED status requires full remote access" });
    return;
  }
  res.json({ ok: true, ...controlRoomLed.status() });
});

app.post("/api/control-room/led", requireControlAuth, (req, res) => {
  if (requestAccess(res).mode !== "full") {
    res.status(403).json({ ok: false, message: "Control Room LED updates require full remote access" });
    return;
  }

  const instanceId = typeof req.body?.instanceId === "string" ? req.body.instanceId.trim() : "";
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/i.test(instanceId)) {
    res.status(400).json({ ok: false, message: "A valid Control Room instance ID is required" });
    return;
  }

  const flashing = req.body?.flashing === true;
  const flashingSquares = Number.isFinite(req.body?.flashingSquares) ? Number(req.body.flashingSquares) : flashing ? 1 : 0;
  res.json({ ok: true, ...controlRoomLed.report(instanceId, flashing, flashingSquares) });
});

app.delete("/api/control-room/led/:instanceId", requireControlAuth, (req, res) => {
  if (requestAccess(res).mode !== "full") {
    res.status(403).json({ ok: false, message: "Control Room LED updates require full remote access" });
    return;
  }
  const instanceId = Array.isArray(req.params.instanceId) ? req.params.instanceId[0] : req.params.instanceId;
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/i.test(instanceId)) {
    res.status(400).json({ ok: false, message: "A valid Control Room instance ID is required" });
    return;
  }
  res.json({ ok: true, ...controlRoomLed.remove(instanceId) });
});

app.post("/api/control-room/led/off", requireControlAuth, async (_req, res) => {
  if (requestAccess(res).mode !== "full") {
    res.status(403).json({ ok: false, message: "Control Room LED control requires full remote access" });
    return;
  }
  controlRoomLed.forceOff();
  await controlRoomLed.settled();
  res.json({ ok: true, ...controlRoomLed.status() });
});

app.post("/api/control-room/led/acknowledge", requireControlAuth, async (_req, res) => {
  if (requestAccess(res).mode !== "full") {
    res.status(403).json({ ok: false, message: "Control Room LED control requires full remote access" });
    return;
  }
  controlRoomLed.acknowledge();
  await controlRoomLed.settled();
  res.json({ ok: true, ...controlRoomLed.status() });
});

const controlRoomTrackerCacheMs = 4_000;
let controlRoomTrackerCache: { expiresAt: number; snapshot: ControlRoomTrackerSnapshot } | null = null;
let controlRoomTrackerInFlight: Promise<ControlRoomTrackerSnapshot> | null = null;

async function createControlRoomTrackerSnapshot(): Promise<ControlRoomTrackerSnapshot> {
    const [chatIndex, auditEvents, activeSessionRuns] = await Promise.all([
      listChats(),
      readAuditEvents(5000),
      listActiveSessionRuns()
    ]);
    const externalSettings = new Map<string, Pick<CodexRunSettings, "model" | "reasoningEffort" | "speed">>();
    await Promise.all(
      activeSessionRuns.map(async (run) => {
        try {
          const chat = await getChat(run.chatId);
          if (!chat) return;
          const message = [...chat.messages].reverse().find((candidate) => candidate.model || candidate.reasoningEffort);
          if (message) {
            externalSettings.set(run.chatId, {
              model: message.model ?? getRunSettings().model,
              reasoningEffort: message.reasoningEffort ?? getRunSettings().reasoningEffort,
              speed: getRunSettings().speed
            });
          }
        } catch {
          // The current machine defaults remain an honest fallback for a session still being indexed.
        }
      })
    );

    const snapshot = buildControlRoomTrackerSnapshot({
        serverName,
        projects: chatIndex.projects,
        jobs: runner.recentJobs,
        auditEvents,
        activeSessionRuns,
        defaultSettings: getRunSettings(),
        externalSettings,
        usage: getCachedCodexUsage()
      });
    controlRoomTrackerCache = { expiresAt: Date.now() + controlRoomTrackerCacheMs, snapshot };
    return snapshot;
}

function beginControlRoomTrackerRefresh(): Promise<ControlRoomTrackerSnapshot> {
  if (controlRoomTrackerInFlight) return controlRoomTrackerInFlight;

  const refresh = createControlRoomTrackerSnapshot();
  controlRoomTrackerInFlight = refresh;
  void refresh
    .finally(() => {
      if (controlRoomTrackerInFlight === refresh) controlRoomTrackerInFlight = null;
    })
    .catch(() => undefined);
  return refresh;
}

async function loadControlRoomTrackerSnapshot(): Promise<ControlRoomTrackerSnapshot> {
  if (controlRoomTrackerCache) {
    if (controlRoomTrackerCache.expiresAt <= Date.now() && !controlRoomTrackerInFlight) {
      void beginControlRoomTrackerRefresh().catch(() => undefined);
    }
    return controlRoomTrackerCache.snapshot;
  }

  return beginControlRoomTrackerRefresh();
}

app.get("/api/control-room/tracker", requireControlAuth, async (_req, res) => {
  try {
    const access = requestAccess(res);
    if (access.mode !== "full") {
      res.status(403).json({ ok: false, message: "Machine tracking requires full remote access" });
      return;
    }

    res.json(await loadControlRoomTrackerSnapshot());
  } catch (error) {
    res.status(500).json({ ok: false, message: error instanceof Error ? error.message : "Could not load machine tracker" });
  }
});

app.post("/api/chats/:id/external-run/stop", requireControlAuth, async (req, res) => {
  const access = requestAccess(res);
  if (access.mode !== "full") {
    res.status(403).json({ ok: false, message: "Stopping machine-level tasks requires full remote access" });
    return;
  }

  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  try {
    const result = await stopExternalCodexRun(chatId);
    const finishedAt = new Date().toISOString();
    await recordSessionRunTerminal(chatId, finishedAt);
    controlRoomTrackerCache = null;
    pushEvent("action", result.stoppedProcessIds.length ? "Stopped external Codex task" : "Cleared orphaned Codex task", {
      action: "external-codex-run-stop",
      chatId,
      finishedAt,
      result,
      request: requestContext(req)
    });
    res.json({
      ok: true,
      chatId,
      result,
      message: result.stoppedProcessIds.length
        ? "External Codex task stopped"
        : "No live worker remained; the orphaned task was cleared"
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not stop external Codex task";
    res.status(500).json({ ok: false, message });
  }
});

app.post("/api/usage/refresh", requireControlAuth, async (_req, res) => {
  const usage = await refreshCodexUsage({ force: true });
  pushState();
  res.json({ ok: true, usage });
});

app.patch("/api/run-settings", requireControlAuth, (req, res) => {
  const patch: Partial<CodexRunSettings> = {};

  if (typeof req.body?.model === "string") {
    patch.model = req.body.model;
  }

  if (typeof req.body?.reasoningEffort === "string") {
    patch.reasoningEffort = req.body.reasoningEffort as CodexRunSettings["reasoningEffort"];
  }

  if (typeof req.body?.speed === "string") {
    patch.speed = req.body.speed as CodexRunSettings["speed"];
  }

  const settings = updateRunSettings(patch);

  pushEvent("status", "Codex run settings updated", {
    action: "codex-run-settings-updated",
    settings
  });

  res.json({
    ok: true,
    settings,
    options: getRunSettingsOptions()
  });
});

app.get("/api/shortcut-instructions", requireControlAuth, async (req, res) => {
  try {
    res.json({
      ok: true,
      root: shortcutInstructionsRoot,
      files: await listShortcutInstructionFiles(),
      loadedAt: new Date().toISOString()
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load shortcut instructions";

    pushEvent("error", message, {
      action: "shortcut-instructions",
      request: requestContext(req),
      root: shortcutInstructionsRoot,
      error: describeError(error)
    });
    res.status(500).json({ ok: false, message });
  }
});

app.get(/^\/media\/shortcut-instructions\/(.+)$/, requireControlAuth, async (req, res) => {
  const resolved = resolveShortcutInstructionPath(req.params[0]);

  if (!resolved.ok) {
    res.status(400).json({ ok: false, message: resolved.message });
    return;
  }

  try {
    const stat = await fsp.stat(resolved.path);

    if (!stat.isFile()) {
      res.status(404).json({ ok: false, message: "Markdown file not found" });
      return;
    }

    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Type", "text/markdown; charset=utf-8");
    res.send(await fsp.readFile(resolved.path, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read markdown file";

    pushEvent("error", "Markdown media file could not be served", {
      action: "media-shortcut-instruction",
      request: requestContext(req),
      path: resolved.path,
      relativePath: resolved.relativePath,
      error: describeError(error)
    });
    res.status(404).json({ ok: false, message });
  }
});

app.get("/api/local-image", requireControlAuth, async (req, res) => {
  const resolved = resolveLocalImagePath(req.query.path);

  if (!resolved.ok) {
    res.status(400).json({ ok: false, message: resolved.message });
    return;
  }

  try {
    const stat = await fsp.stat(resolved.path);

    if (!stat.isFile()) {
      res.status(404).json({ ok: false, message: "Screenshot not found" });
      return;
    }

    res.setHeader("Cache-Control", "private, max-age=300");
    res.type(resolved.contentType);
    res.sendFile(resolved.path, { dotfiles: "allow" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read screenshot";

    pushEvent("error", "Local screenshot could not be served", {
      action: "local-image",
      request: requestContext(req),
      path: resolved.path,
      error: describeError(error)
    });
    res.status(404).json({ ok: false, message });
  }
});

app.get("/api/local-file", requireControlAuth, async (req, res) => {
  const resolved = resolveLocalTextFilePath(req.query.path);

  if (!resolved.ok) {
    res.status(400).json({ ok: false, message: resolved.message });
    return;
  }

  try {
    const stat = await fsp.stat(resolved.path);

    if (!stat.isFile()) {
      res.status(404).json({ ok: false, message: "File not found" });
      return;
    }

    if (stat.size > maxLocalTextFileBytes) {
      res.status(413).json({
        ok: false,
        message: `File is larger than ${Math.round(maxLocalTextFileBytes / 1024 / 1024)} MB`
      });
      return;
    }

    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Type", resolved.contentType);
    res.send(await fsp.readFile(resolved.path, "utf8"));
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read file";

    pushEvent("error", "Local text file could not be served", {
      action: "local-file",
      request: requestContext(req),
      path: resolved.path,
      error: describeError(error)
    });
    res.status(404).json({ ok: false, message });
  }
});

app.get("/api/local-download", requireControlAuth, async (req, res) => {
  const resolved = resolveLocalDownloadPath(req.query.path);

  if (!resolved.ok) {
    res.status(400).json({ ok: false, message: resolved.message });
    return;
  }

  try {
    const stat = await fsp.stat(resolved.path);

    if (!stat.isFile()) {
      res.status(404).json({ ok: false, message: "File not found" });
      return;
    }

    const disposition = req.query.disposition === "inline" ? "inline" : "attachment";

    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Type", resolved.contentType);
    res.setHeader("Content-Disposition", contentDispositionValue(disposition, resolved.path));
    res.sendFile(resolved.path, { dotfiles: "allow" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read file";

    pushEvent("error", "Local file could not be served for download", {
      action: "local-download",
      request: requestContext(req),
      path: resolved.path,
      error: describeError(error)
    });
    res.status(404).json({ ok: false, message });
  }
});

app.get("/api/debug/events", requireControlAuth, async (req, res) => {
  const limit = Number.parseInt(String(req.query.limit ?? "80"), 10);

  try {
    res.json({
      ok: true,
      logPath: getAuditLogPath(),
      events: await readAuditEvents(limit)
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not read audit events";
    pushEvent("error", message, {
      action: "debug-events",
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(500).json({ ok: false, message });
  }
});

app.post("/api/debug/keyboard-events", requireControlAuth, async (req, res) => {
  const body = req.body && typeof req.body === "object" ? (req.body as Record<string, unknown>) : {};
  const rawEvents = Array.isArray(body.events) ? body.events : null;
  if (!rawEvents) {
    res.status(400).json({ ok: false, message: "Keyboard trace events are required" });
    return;
  }

  const cleanText = (value: unknown, maxLength: number) =>
    typeof value === "string" ? value.slice(0, maxLength) : "";
  const events = rawEvents.slice(0, 3000).map((rawEvent) => {
    if (!rawEvent || typeof rawEvent !== "object") {
      return { phase: "invalid" };
    }

    return Object.fromEntries(
      Object.entries(rawEvent as Record<string, unknown>)
        .filter(([, value]) => ["string", "number", "boolean"].includes(typeof value) || value === null)
        .slice(0, 24)
        .map(([key, value]) => [key.slice(0, 64), typeof value === "string" ? value.slice(0, 256) : value])
    );
  });

  const event: BridgeEvent = {
    id: randomUUID(),
    createdAt: new Date().toISOString(),
    type: "status",
    message: "iOS custom keyboard trace",
    detail: {
      action: "ios-keyboard-trace",
      sessionId: cleanText(body.sessionId, 120),
      reason: cleanText(body.reason, 80),
      userAgent: cleanText(body.userAgent, 500),
      eventCount: events.length,
      events
    }
  };

  try {
    await appendAuditEvent(event);
    res.json({ ok: true, eventCount: events.length });
  } catch (error) {
    res.status(500).json({
      ok: false,
      message: error instanceof Error ? error.message : "Could not save keyboard trace"
    });
  }
});

app.get("/api/notifications/public-key", requireControlAuth, async (req, res) => {
  try {
    res.json({
      ok: true,
      publicKey: await getPushPublicKey(),
      subscriptions: await countPushSubscriptions()
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not prepare notifications";
    pushEvent("error", message, {
      action: "notifications-public-key",
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(500).json({ ok: false, message });
  }
});

app.post("/api/notifications/subscribe", requireControlAuth, async (req, res) => {
  try {
    const stored = await savePushSubscription(req.body?.subscription, req.header("user-agent")?.slice(0, 240));

    pushEvent("status", "Push notifications enabled for a device", {
      action: "notifications-subscribe",
      request: requestContext(req),
      subscriptionId: stored.id
    });

    res.json({
      ok: true,
      subscriptionId: stored.id
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not save notification subscription";
    pushEvent("error", message, {
      action: "notifications-subscribe-failed",
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(500).json({ ok: false, message });
  }
});

app.delete("/api/notifications/subscribe", requireControlAuth, async (req, res) => {
  try {
    res.json({
      ok: true,
      removed: await removePushSubscription(req.body?.endpoint)
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not remove notification subscription";
    pushEvent("error", message, {
      action: "notifications-unsubscribe-failed",
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(500).json({ ok: false, message });
  }
});

app.post("/api/notifications/test", requireControlAuth, async (req, res) => {
  try {
    const result = await sendTestPushNotification();

    pushEvent(result.failed ? "error" : "status", "Test push notification processed", {
      action: "notifications-test",
      request: requestContext(req),
      result
    });

    res.json({
      ok: result.failed === 0,
      result
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not send test notification";
    pushEvent("error", message, {
      action: "notifications-test-failed",
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(500).json({ ok: false, message });
  }
});

app.get("/api/jobs", requireControlAuth, (_req, res) => {
  const access = requestAccess(res);
  const jobs = access.mode === "single-chat" ? runner.recentJobs.filter((job) => job.chatId === access.chatId && (!access.visibleAfter || job.createdAt >= access.visibleAfter)) : runner.recentJobs;
  res.json({
    ok: true,
    mode: runner.mode,
    activeJobs: jobs.filter((job) => job.status === "running").length,
    queuedJobs: jobs.filter((job) => job.status === "queued").length,
    jobs
  });
});

app.get("/api/chats/activity", requireControlAuth, async (_req, res) => {
  try {
    const access = requestAccess(res);
    const runs = await listActiveSessionRuns();
    res.json({ ok: true, runs: access.mode === "single-chat" ? runs.filter((run) => run.chatId === access.chatId) : runs });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not inspect Codex session activity";
    res.status(500).json({ ok: false, message });
  }
});

app.get("/api/chats/:id/jobs", requireControlAuth, async (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

  try {
    res.json({
      ok: true,
      chatId,
      jobs: [...runner.externalJobs.filter((job) => job.chatId === chatId), ...await runner.reconcileChatJobs(chatId)].filter((job) => {
        const access = requestAccess(res);
        return access.mode === "full" || !access.visibleAfter || job.createdAt >= access.visibleAfter;
      })
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load command queue";
    pushEvent("error", message, {
      action: "chat-jobs",
      chatId,
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(500).json({ ok: false, message });
  }
});

app.post("/api/chats/:id/jobs/:jobId/stop", requireControlAuth, (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const jobId = Array.isArray(req.params.jobId) ? req.params.jobId[0] : req.params.jobId;
  const job = runner.stopRunningJob(jobId, chatId);

  if (!job) {
    res.status(404).json({ ok: false, message: "Running worker not found for this chat" });
    return;
  }

  pushEvent("action", "Stop requested for running Codex worker", {
    action: "chat-worker-stop",
    chatId,
    jobId,
    request: requestContext(req),
    job
  });

  res.json({
    ok: true,
    message: "Stop requested for this chat",
    chatId,
    job
  });
});

app.delete("/api/chats/:id/queued-prompts/:jobId", requireControlAuth, (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const jobId = Array.isArray(req.params.jobId) ? req.params.jobId[0] : req.params.jobId;
  let cancelled;
  try {
    cancelled = runner.cancelQueuedJob(jobId, chatId);
  } catch (error) {
    res.status(409).json({ ok: false, message: error instanceof Error ? error.message : "Prompt is being steered" });
    return;
  }

  if (!cancelled) {
    res.status(404).json({ ok: false, message: "Queued prompt not found" });
    return;
  }

  pushEvent("action", "Queued prompt removed from server queue", {
    action: "chat-prompt-queue-remove",
    chatId,
    jobId,
    request: requestContext(req),
    job: cancelled.job
  });

  res.json({
    ok: true,
    message: "Queued prompt moved back to composer",
    chatId,
    job: cancelled.job,
    text: cancelled.job.composerText ?? cancelled.text,
    attachments: cancelled.job.attachments ?? []
  });
});

app.post("/api/chats/:id/queued-prompts/reorder", requireControlAuth, (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const { jobIds, expectedOrder } = req.body ?? {};
  if (!isQueueOrder(jobIds) || !isQueueOrder(expectedOrder)) {
    res.status(400).json({ ok: false, message: "Supply the new and expected queue orders as unique job IDs." });
    return;
  }
  try {
    const jobs = runner.reorderQueuedJobs(chatId, jobIds, expectedOrder);
    pushEvent("action", "Queued prompt order saved", {
      action: "chat-prompt-queue-reorder", chatId, jobIds, request: requestContext(req)
    });
    res.json({ ok: true, message: "Queue order saved", chatId, jobs });
  } catch (error) {
    res.status(409).json({ ok: false, message: error instanceof Error ? error.message : "Could not reorder the queue" });
  }
});

app.post("/api/chats/:id/queued-prompts/:jobId/prioritize", requireControlAuth, (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const jobId = Array.isArray(req.params.jobId) ? req.params.jobId[0] : req.params.jobId;
  const job = runner.prioritizeQueuedJob(jobId, chatId);

  if (!job) {
    res.status(404).json({ ok: false, message: "Queued prompt not found" });
    return;
  }

  pushEvent("action", "Queued prompt moved to front of server queue", {
    action: "chat-prompt-queue-prioritize",
    chatId,
    jobId,
    request: requestContext(req),
    job
  });

  res.json({
    ok: true,
    message: "Queued prompt moved to run next",
    chatId,
    job
  });
});

app.post("/api/chats/:id/queued-prompts/:jobId/steer", requireControlAuth, async (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const jobId = Array.isArray(req.params.jobId) ? req.params.jobId[0] : req.params.jobId;
  try {
    const result = await runner.steerQueuedJob(jobId, chatId);
    if (!result) {
      res.status(404).json({ ok: false, message: "Queued prompt not found" });
      return;
    }
    const message = result.steered ? "Steering accepted by the active Codex turn" : "The previous turn ended; queued prompt will run next";
    pushEvent("action", message, {
      action: "chat-prompt-queue-steer", chatId, jobId, request: requestContext(req), job: result.job
    });
    res.json({ ok: true, message, chatId, job: result.job, activeJob: result.activeJob });
  } catch (error) {
    res.status(409).json({ ok: false, message: error instanceof Error ? error.message : "Could not steer the active turn" });
  }
});

app.get("/api/chats", requireControlAuth, async (req, res) => {
  try {
    const index = await listChats();
    const access = requestAccess(res);
    if (access.mode === "full") {
      res.json(index);
      return;
    }

      const projects = index.projects
        .map((project) => ({
          ...project,
          chats: project.chats.filter((chat) => chat.id === access.chatId).map((chat) => access.visibleAfter ? ({
            ...chat, createdAt: access.visibleAfter, lastPromptPreview: "", lastResponsePreview: "", hasResponse: false
          }) : chat)
      }))
      .filter((project) => project.chats.length > 0);
    res.json({ projects, totalChats: projects.reduce((count, project) => count + project.chats.length, 0) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load Codex chats";

    pushEvent("error", message, {
      action: "list-chats",
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(500).json({ ok: false, message });
  }
});

app.get("/api/chat-starts/:pendingId", requireControlAuth, (req, res) => {
  const pendingId = String(req.params.pendingId ?? "");
  const task = chatStartTasks.get(pendingId);

  if (!task) {
    res.status(404).json({ ok: false, message: "Chat start request was not found" });
    return;
  }

  res.json(publicChatStartTask(task));
});

app.post("/api/chats", requireControlAuth, async (req, res) => {
  const projectPath = typeof req.body?.projectPath === "string" ? path.resolve(req.body.projectPath) : "";
  const title = typeof req.body?.title === "string" ? req.body.title.replace(/\s+/g, " ").trim() : "";
  const prompt = typeof req.body?.prompt === "string" ? req.body.prompt : undefined;

  if (!projectPath) {
    res.status(400).json({ ok: false, message: "Project path is required" });
    return;
  }

  try {
    const stat = await fsp.stat(projectPath);

    if (!stat.isDirectory()) {
      res.status(400).json({ ok: false, message: "Project path is not a folder" });
      return;
    }

    if (requestedAgent(req.body?.agent) === "claude") {
      if (!isInsideClaudeProjects(projectPath) || projectPath === claudeProjectsRoot) {
        res.status(400).json({ ok: false, message: `Claude can only work in project folders inside ${claudeProjectsRoot}. Start a new Claude project instead.` });
        return;
      }
      const chat = await startClaudeChat({ projectPath, title: title || path.basename(projectPath) || "Claude chat", prompt });
      pushEvent("action", "Claude chat started", {
        action: "chat-create-completed", route: "POST /api/chats", request: requestContext(req), chatId: chat.id, projectPath
      });
      res.status(201).json({ ok: true, message: prompt?.trim() ? "Claude chat started" : "Claude chat created", projectPath, projectName: chat.projectName, chat });
      return;
    }

    const projectTitle = title || path.basename(projectPath) || "New chat";
    const task = startChatInBackground({
      mode: "chat",
      route: "POST /api/chats",
      request: requestContext(req),
      projectPath,
      projectName: projectTitle,
      prompt
    });

    res.status(202).json({
      ok: true,
      accepted: true,
      pendingId: task.id,
      status: task.status,
      message: "Chat start accepted on target laptop",
      projectPath: task.projectPath,
      projectName: task.projectName,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not start chat in project";
    const missing = error && typeof error === "object" && "code" in error && error.code === "ENOENT";

    pushEvent("error", message, {
      action: "chat-create-rejected",
      route: "POST /api/chats",
      request: requestContext(req),
      projectPath,
      error: describeError(error)
    });
    res.status(missing ? 404 : 500).json({ ok: false, message: missing ? "Project folder was not found" : message });
  }
});

app.post("/api/projects", requireControlAuth, async (req, res) => {
  const rawName = typeof req.body?.name === "string" ? req.body.name : "";
  const title = rawName.replace(/\s+/g, " ").trim();
  const prompt = typeof req.body?.prompt === "string" ? req.body.prompt : undefined;

  if (requestedAgent(req.body?.agent) === "claude") {
    try {
      const { folderName } = resolveNewProjectPath(rawName);
      const projectPath = path.join(claudeProjectsRoot, folderName);
      if (fs.existsSync(projectPath)) {
        res.status(409).json({ ok: false, message: "Project folder already exists", root: claudeProjectsRoot, projectPath, folderName });
        return;
      }
      const chat = await startClaudeChat({ projectPath, title: title || folderName, prompt, createDirectory: true });
      pushEvent("action", "Claude project created", {
        action: "project-create-completed", route: "POST /api/projects", request: requestContext(req), chatId: chat.id, projectPath
      });
      res.status(201).json({ ok: true, message: "New Claude project created", root: claudeProjectsRoot, folderName, projectPath, projectName: chat.projectName, chat });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Could not create Claude project";
      pushEvent("error", message, { action: "project-create-rejected", route: "POST /api/projects", request: requestContext(req), error: describeError(error) });
      res.status(400).json({ ok: false, message });
    }
    return;
  }

  try {
    const { folderName, projectPath, root } = resolveNewProjectPath(rawName);

    if (fs.existsSync(projectPath)) {
      res.status(409).json({ ok: false, message: "Project folder already exists", root, projectPath, folderName });
      return;
    }

    const task = startChatInBackground({
      mode: "project",
      route: "POST /api/projects",
      request: requestContext(req),
      projectPath,
      projectName: title || folderName,
      prompt,
      createDirectory: true,
      root,
      folderName
    });

    res.status(202).json({
      ok: true,
      accepted: true,
      pendingId: task.id,
      status: task.status,
      message: "Project creation accepted on target laptop",
      root,
      folderName,
      projectPath: task.projectPath,
      projectName: task.projectName,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not create project";
    const exists = error && typeof error === "object" && "code" in error && error.code === "EEXIST";

    pushEvent("error", message, {
      action: "project-create-rejected",
      route: "POST /api/projects",
      request: requestContext(req),
      root: getDefaultProjectsRoot(),
      error: describeError(error)
    });
    res.status(exists ? 409 : 400).json({ ok: false, message: exists ? "Project folder already exists" : message });
  }
});

const confirmationVersions = new Map<string, string>();
let confirmationScan: Promise<void> | undefined;
let confirmationScanAt: string | null = null;
let confirmationScanError: string | null = null;
function refreshConfirmationTable() {
  if (confirmationScan) return confirmationScan;
  confirmationScan = (async () => {
    const index = await listChats();
    const audit = (await readAuditEvents(5000)).map(event => event.detail?.job).filter((job): job is CodexRunJob => Boolean(job));
    for (const summary of index.projects.flatMap(project => project.chats)) {
      const jobs = runner.jobsForChat(summary.id);
      const version = JSON.stringify([summary.updatedAt, jobs.map(job => [job.id, job.status])]);
      if (confirmationVersions.get(summary.id) === version) continue;
      await confirmationDecisions.exclusive(summary.id, async () => {
        const chat = await getChat(summary.id, { detailTurns: 1, messageMode: "final" });
        if (!chat) return;
        const enriched = attachPromptRunSettings(chat, [...jobs, ...audit]);
        const pending = confirmationForChat(enriched, jobs);
        confirmationTable.sync(enriched, jobs, pending ? confirmationDecisions.get(chat.id, pending.id) : undefined);
        confirmationVersions.set(summary.id, version);
      });
    }
    confirmationScanAt = new Date().toISOString();
    confirmationScanError = null;
  })().catch(error => { confirmationScanError = error instanceof Error ? error.message : "Confirmation indexing failed"; })
    .finally(() => { confirmationScan = undefined; });
  return confirmationScan;
}

app.get("/api/acknowledgments", requireControlAuth, async (req, res) => {
  const pending = req.query.pending;
  if (pending !== undefined && !['true','false','1','0'].includes(String(pending))) {
    res.status(400).json({ ok: false, message: "Invalid pending value" }); return;
  }
  const limit = Math.min(1000, Math.max(1, Number(req.query.limit) || 100));
  const offset = Math.max(0, Number(req.query.offset) || 0);
  if (!Number.isInteger(limit) || !Number.isInteger(offset)) { res.status(400).json({ok:false,message:"Invalid pagination"}); return; }
  if (req.query.refresh === "1") await refreshConfirmationTable();
  const rows = confirmationTable.list(pending===undefined?undefined:pending==='true'||pending==='1', typeof req.query.cid === "string" ? req.query.cid : undefined, limit, offset);
  res.json({ acknowledgments: rows.map(row=>({...row,pending:Boolean(row.pending)})), limit, offset, lastScannedAt: confirmationScanAt, scanning: Boolean(confirmationScan), scanError: confirmationScanError });
});


app.get("/api/chats/:id", requireControlAuth, async (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const turns = Number(Array.isArray(req.query.turns) ? req.query.turns[0] : req.query.turns);
  const messageMode = chatMessageViewModeFromQuery(req.query.mode);

  try {
    const access = requestAccess(res);
    const chat = await getChat(chatId, {
      detailTurns: Number.isFinite(turns) ? turns : undefined,
      messageMode
    });

    if (!chat) {
      res.status(404).json({ ok: false, message: "Chat not found" });
      return;
    }

    const auditEvents = await readAuditEvents(5000);
    const auditedJobs = auditEvents
      .map((event) => event.detail?.job)
      .filter((job): job is CodexRunJob => Boolean(job));
    const enriched = attachPromptRunSettings(chat, [...runner.jobsForChat(chatId), ...auditedJobs]);
    const pending = confirmationForChat(enriched, runner.jobsForChat(chatId));
    const stored = confirmationTable.sync(enriched, runner.jobsForChat(chatId), pending ? confirmationDecisions.get(chatId, pending.id) : undefined);
    if (stored) {
      enriched.pendingConfirmation = { id: String(stored.id), reply: String(stored.word), summary: String(stored.summary),
        model: pending!.model, reasoningEffort: pending!.reasoningEffort };
    }
      if (access.mode === "single-chat" && access.visibleAfter) {
        enriched.messages = enriched.messages.filter((message) => message.createdAt >= access.visibleAfter!);
        const lastPrompt = [...enriched.messages].reverse().find((message) => message.role === "user");
        const lastResponse = [...enriched.messages].reverse().find((message) => message.role === "assistant");
        enriched.lastPrompt = lastPrompt ? { text: lastPrompt.text, createdAt: lastPrompt.createdAt } : null;
        enriched.lastResponse = lastResponse ? { text: lastResponse.text, createdAt: lastResponse.createdAt } : null;
        enriched.hasResponse = Boolean(lastResponse);
        enriched.messagePage = {
          visibleTurns: enriched.messages.filter((message) => message.role === "user").length,
          totalTurns: enriched.messages.filter((message) => message.role === "user").length,
          hasMore: false
        };
        delete enriched.pendingConfirmation;
      }
      res.json(enriched);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load Codex chat";

    pushEvent("error", message, {
      action: "get-chat",
      chatId,
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(500).json({ ok: false, message });
  }
});

app.patch("/api/chats/:id", requireControlAuth, async (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const title = typeof req.body?.title === "string" ? req.body.title : "";

  try {
    const result = isClaudeChatId(chatId) ? { chat: await renameClaudeChat(chatId, title) } : await renameChatSession(chatId, title);

    pushEvent("action", "Codex chat renamed", {
      action: "chat-rename",
      route: "PATCH /api/chats/:id",
      request: requestContext(req),
      chatId,
      title: result.chat.title
    });

    res.json({
      ok: true,
      message: "Chat renamed",
      chat: result.chat
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not rename chat";

    pushEvent("error", message, {
      action: "chat-rename-failed",
      route: "PATCH /api/chats/:id",
      request: requestContext(req),
      chatId,
      error: describeError(error)
    });
    res.status(message === "Chat was not found" ? 404 : 400).json({ ok: false, message });
  }
});

app.post("/api/chats/:id/fork", requireControlAuth, async (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const name = typeof req.body?.name === "string" ? req.body.name : "";

  if (isClaudeChatId(chatId)) {
    res.status(400).json({ ok: false, message: "Forking is only available for Codex chats so far." });
    return;
  }

  try {
    const result = await forkChatSession(chatId, name);

    pushEvent("action", "Codex chat forked", {
      action: "chat-fork",
      route: "POST /api/chats/:id/fork",
      request: requestContext(req),
      sourceChatId: chatId,
      chatId: result.chat.id,
      title: result.chat.title,
      sessionPath: result.sessionPath
    });

    res.status(201).json({
      ok: true,
      message: "Chat forked",
      sourceChatId: chatId,
      chat: result.chat,
      sessionPath: result.sessionPath
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not fork chat";

    pushEvent("error", message, {
      action: "chat-fork-failed",
      route: "POST /api/chats/:id/fork",
      request: requestContext(req),
      sourceChatId: chatId,
      error: describeError(error)
    });
    res.status(message === "Source chat session file was not found" ? 404 : 400).json({ ok: false, message });
  }
});

app.get("/api/chats/:id/uploads", requireControlAuth, async (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;

  try {
    const chat = await getChat(chatId);

    if (!chat) {
      res.status(404).json({ ok: false, message: "Chat not found" });
      return;
    }

    const files = await listChatUploadedImages(chat.id, chat.projectPath);

    res.json({
      ok: true,
      chatId,
      files
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not load uploaded screenshots";

    pushEvent("error", message, {
      action: "chat-uploads-failed",
      request: requestContext(req),
      chatId,
      error: describeError(error)
    });
    res.status(500).json({ ok: false, message });
  }
});

app.put("/api/chats/:id/files/chunk", requireControlAuth, async (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const chunkIndex = numberFromQuery(req.query.chunkIndex, -1);
  const totalChunks = numberFromQuery(req.query.totalChunks, -1);
  const fileIndex = numberFromQuery(req.query.index, 0);
  const totalSize = numberFromQuery(req.query.totalSize, -1);
  const contentLength = Number.parseInt(req.header("content-length") ?? "", 10);
  const uploadedAt = uploadDateFromQuery(req.query.uploadedAt);

  if (chunkIndex < 0 || totalChunks < 1 || chunkIndex >= totalChunks) {
    res.status(400).json({ ok: false, message: "Invalid upload chunk metadata" });
    return;
  }

  if (totalSize <= 0 || totalSize > maxUploadBytes) {
    res.status(400).json({ ok: false, message: `Each file must be ${Math.round(maxUploadBytes / 1024 / 1024)} MB or smaller` });
    return;
  }

  if (Number.isFinite(contentLength) && contentLength > maxUploadChunkBytes) {
    res.status(413).json({ ok: false, message: `Each upload chunk must be ${Math.round(maxUploadChunkBytes / 1024 / 1024)} MB or smaller` });
    return;
  }

  let absolutePath = "";

  try {
    const chat = await getChat(chatId);

    if (!chat) {
      res.status(404).json({ ok: false, message: "Chat not found" });
      return;
    }

    const uploadRoot = uploadRootForProject(chat.projectPath, chatId, uploadedAt);
    await fsp.mkdir(uploadRoot, { recursive: true });

    const originalName = safeUploadName(queryStringValue(req.query.name), fileIndex);
    const storedName = `${String(fileIndex + 1).padStart(2, "0")}-${originalName}`;
    absolutePath = path.join(uploadRoot, storedName);
    const flags = chunkIndex === 0 ? "w" : "a";
    const written = await writeRequestBodyToFile(req, absolutePath, flags, maxUploadChunkBytes);

    if (!written) {
      if (chunkIndex === 0) {
        await fsp.rm(absolutePath, { force: true });
      }
      res.status(400).json({ ok: false, message: "Empty upload chunks are not supported" });
      return;
    }

    const stat = await fsp.stat(absolutePath);
    const complete = chunkIndex === totalChunks - 1;

    if (!complete) {
      res.json({ ok: true, complete: false, receivedBytes: stat.size });
      return;
    }

    if (stat.size !== totalSize) {
      await fsp.rm(absolutePath, { force: true });
      res.status(400).json({ ok: false, message: "Uploaded file size did not match the expected size" });
      return;
    }
    await shareUploadWithClaude(chatId, chat.projectPath, absolutePath);

    const relativePath = fs.existsSync(chat.projectPath)
      ? path.relative(chat.projectPath, absolutePath)
      : path.relative(path.join(os.homedir(), "codex-remote-uploads"), absolutePath);
    const file: UploadedPromptFile = {
      name: storedName,
      originalName,
      type: queryStringValue(req.query.type)?.slice(0, 120) || req.header("content-type")?.slice(0, 120) || "application/octet-stream",
      size: stat.size,
      path: absolutePath,
      relativePath,
      uploadedAt: uploadedAt.toISOString()
    };

    pushEvent("action", "File chunk upload completed for chat", {
      action: "chat-file-chunk-uploaded",
      chatId,
      route: "PUT /api/chats/:id/files/chunk",
      request: requestContext(req),
      file: {
        name: file.originalName,
        size: file.size,
        type: file.type,
        path: file.path
      }
    });

    res.json({
      ok: true,
      complete: true,
      receivedBytes: stat.size,
      file,
      files: [file]
    });
  } catch (error) {
    if (chunkIndex === 0 && absolutePath) {
      await fsp.rm(absolutePath, { force: true }).catch(() => undefined);
    }

    const message = error instanceof Error ? error.message : "Could not upload file chunk";

    pushEvent("error", message, {
      action: "chat-file-chunk-upload-failed",
      chatId,
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(message.includes("chunk must be") ? 413 : 500).json({ ok: false, message });
  }
});

app.post("/api/chats/:id/files", requireControlAuth, async (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const files = Array.isArray(req.body?.files) ? req.body.files : [];

  if (!files.length) {
    res.status(400).json({ ok: false, message: "No files were provided" });
    return;
  }

  if (files.length > maxUploadFiles) {
    res.status(400).json({ ok: false, message: `Upload at most ${maxUploadFiles} files at a time` });
    return;
  }

  try {
    const chat = await getChat(chatId);

    if (!chat) {
      res.status(404).json({ ok: false, message: "Chat not found" });
      return;
    }

    const uploadedAt = new Date();
    const uploadRoot = uploadRootForProject(chat.projectPath, chatId, uploadedAt);
    const savedFiles: UploadedPromptFile[] = [];
    let totalBytes = 0;

    await fsp.mkdir(uploadRoot, { recursive: true });

    for (const [index, file] of files.entries()) {
      const input = file as { name?: unknown; type?: unknown; data?: unknown; size?: unknown };
      const base64 = typeof input.data === "string" ? input.data.replace(/^data:[^,]*,/, "") : "";

      if (!base64) {
        res.status(400).json({ ok: false, message: "Each file must include base64 data" });
        return;
      }

      let bytes: Buffer;

      try {
        bytes = Buffer.from(base64, "base64");
      } catch {
        res.status(400).json({ ok: false, message: "One of the files could not be decoded" });
        return;
      }

      totalBytes += bytes.byteLength;

      if (!bytes.byteLength) {
        res.status(400).json({ ok: false, message: "Empty files are not supported yet" });
        return;
      }

      if (bytes.byteLength > maxUploadBytes) {
        res.status(400).json({ ok: false, message: `Each file must be ${Math.round(maxUploadBytes / 1024 / 1024)} MB or smaller` });
        return;
      }

      if (totalBytes > maxUploadTotalBytes) {
        res.status(400).json({ ok: false, message: `Total upload size must be ${Math.round(maxUploadTotalBytes / 1024 / 1024)} MB or smaller` });
        return;
      }

      const originalName = safeUploadName(input.name, index);
      const storedName = `${String(index + 1).padStart(2, "0")}-${originalName}`;
      const absolutePath = path.join(uploadRoot, storedName);
      const relativePath = fs.existsSync(chat.projectPath)
        ? path.relative(chat.projectPath, absolutePath)
        : path.relative(path.join(os.homedir(), "codex-remote-uploads"), absolutePath);

      await fsp.writeFile(absolutePath, bytes, { flag: "wx" });
      await shareUploadWithClaude(chatId, chat.projectPath, absolutePath);

      savedFiles.push({
        name: storedName,
        originalName,
        type: typeof input.type === "string" ? input.type.slice(0, 120) : "application/octet-stream",
        size: bytes.byteLength,
        path: absolutePath,
        relativePath,
        uploadedAt: uploadedAt.toISOString()
      });
    }

    pushEvent("action", `${savedFiles.length} file${savedFiles.length === 1 ? "" : "s"} uploaded for chat`, {
      action: "chat-files-uploaded",
      chatId,
      route: "POST /api/chats/:id/files",
      request: requestContext(req),
      files: savedFiles.map((file) => ({
        name: file.originalName,
        size: file.size,
        type: file.type,
        path: file.path
      }))
    });

    res.json({
      ok: true,
      files: savedFiles
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not upload files";

    pushEvent("error", message, {
      action: "chat-files-upload-failed",
      chatId,
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(500).json({ ok: false, message });
  }
});

app.post("/api/chats/:id/dictation/transcribe", requireControlAuth, async (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const contentLength = Number(req.header("content-length") ?? 0);
  if (Number.isFinite(contentLength) && contentLength > maxDictationAudioBytes) {
    res.status(413).json({ ok: false, message: `Audio recording must be ${Math.round(maxDictationAudioBytes / 1024 / 1024)} MB or smaller` });
    return;
  }

  try {
    const chat = await getChat(chatId);
    if (!chat) {
      res.status(404).json({ ok: false, message: "Chat not found" });
      return;
    }

    const audio = await readRequestBody(req, maxDictationAudioBytes);
    const draftHeader = req.header("x-dictation-draft") ?? "";
    let draftContext = "";
    try {
      draftContext = decodeURIComponent(draftHeader).slice(-2_000);
    } catch {
      draftContext = draftHeader.slice(-2_000);
    }
    const result = await transcribeAudioWithOpenAI({
      audio,
      mimeType: req.header("content-type") || "audio/webm",
      language: req.header("x-dictation-language") || "",
      draftContext,
      chat
    });

    pushEvent("action", "Voice recording transcribed with audio model", {
      action: "dictation-transcribed",
      chatId,
      route: "POST /api/chats/:id/dictation/transcribe",
      request: requestContext(req),
      audioBytes: audio.byteLength,
      transcriptLength: result.text.length,
      contextLength: result.contextLength,
      humanNameCount: result.humanNameCount
    });
    res.json({ ok: true, text: result.text, source: "openai" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not transcribe audio";
    pushEvent("error", "Voice transcription failed", {
      action: "dictation-transcription-failed",
      chatId,
      route: "POST /api/chats/:id/dictation/transcribe",
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(/must be .* MB or smaller/i.test(message) ? 413 : 502).json({ ok: false, message });
  }
});

app.post("/api/chats/:id/confirmation", requireControlAuth, async (req, res) => {
  const chatId = String(req.params.id);
  const id = req.body?.id;
  const action = req.body?.action;
  if (typeof id !== "string" || !/^[a-f0-9]{64}$/.test(id) || !["accept", "dismiss"].includes(action)) {
    res.status(400).json({ ok: false, message: "Invalid confirmation action" });
    return;
  }
  try {
    await confirmationDecisions.exclusive(chatId, async () => {
      const previous = confirmationDecisions.get(chatId, id);
      const clientRequestId = `confirmation-${id}`;
      const accepted = runner.jobForClientRequest(chatId, clientRequestId) ?? previous?.job;
      if (accepted) {
        confirmationTable.set(chatId, id, "accepted", accepted.id);
        if (action === "dismiss") { res.status(409).json({ok:false,message:"This confirmation was already accepted"}); return; }
        res.status(202).json({ ok: true, job: accepted, disposition: accepted.status === "queued" ? "queued" : "started", message: "Confirmation already accepted" });
        return;
      }
      if (previous?.status === "dismissed" && action === "dismiss") {
        res.json({ ok: true });
        return;
      }
      if (previous) {
        res.status(409).json({ ok: false, message: previous.status === "sending" ? "Confirmation delivery is being reconciled. Check the chat before retrying." : "This confirmation was already dismissed" });
        return;
      }
      clearSessionCache();
      const chat = await getChat(chatId);
      if (!chat) { res.status(404).json({ ok: false, message: "Chat not found" }); return; }
      const auditedJobs = (await readAuditEvents(5000)).map((event) => event.detail?.job).filter((job): job is CodexRunJob => Boolean(job));
      await runner.refreshExternalActivity(true);
      const current = confirmationForChat(attachPromptRunSettings(chat, [...runner.jobsForChat(chatId), ...auditedJobs]), runner.jobsForChat(chatId));
      confirmationTable.sync(attachPromptRunSettings(chat, [...runner.jobsForChat(chatId), ...auditedJobs]), runner.jobsForChat(chatId), current ? confirmationDecisions.get(chatId, current.id) : undefined);
      if (!current || current.id !== id) {
        res.status(409).json({ ok: false, message: "The chat has changed; this confirmation is no longer current" });
        return;
      }
      if (action === "dismiss") {
        confirmationDecisions.set(chatId, id, "dismissed");
        confirmationTable.set(chatId, id, "dismissed");
        res.json({ ok: true });
        return;
      }
      const access = requestAccess(res);
      if (access.mode === "single-chat" && (current.settings.model !== access.settings.model || current.settings.reasoningEffort !== access.settings.reasoningEffort)) {
        res.status(409).json({ ok: false, message: "This worker's settings differ from this shared chat's locked settings" });
        return;
      }
      if (taskWriteReserved(chat.projectPath)) {
        res.status(409).json({ok:false,message:"A tracked task owns this workspace. The confirmation was not sent."});
        return;
      }
      const settings = settingsForPrompt(current.settings);
      const disposition = runner.willQueueBehindExistingJob(chatId) ? "queued" : "started";
      confirmationDecisions.set(chatId, id, "sending");
      confirmationTable.set(chatId, id, "sending");
      const job = runner.enqueue({ chatId, projectPath: chat.projectPath, clientRequestId,
        text: current.reply, composerText: current.reply, attachments: [], inputSource: "typed",
        promptPreview: current.reply, promptHash: String(summarizePrompt(current.reply).promptHash),
        textLength: current.reply.length, settings });
      confirmationDecisions.set(chatId, id, "accepted", job);
      confirmationTable.set(chatId, id, "accepted", job.id);
      res.status(202).json({ ok: true, job, disposition, message: disposition === "queued" ? "Confirmation queued" : "Confirmation sent" });
    });
  } catch (error) {
    res.status(500).json({ ok: false, message: error instanceof Error ? error.message : "Could not submit confirmation" });
  }
});

app.post("/api/chats/:id/prompt", requireControlAuth, async (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const text = typeof req.body?.text === "string" ? req.body.text : "";
  const clientRequestId = typeof req.body?.clientRequestId === "string" ? req.body.clientRequestId.trim() : "";

  if (!text.trim()) {
    res.status(400).json({ ok: false, message: "Text is empty" });
    return;
  }

  if (text.trimEnd().length > maxPromptLength) {
    res.status(400).json({ ok: false, message: `Text is longer than the ${maxPromptLength} character safety limit` });
    return;
  }

  if (clientRequestId && !/^[a-zA-Z0-9._:-]{1,128}$/.test(clientRequestId)) {
    res.status(400).json({ ok: false, message: "Invalid prompt request ID" });
    return;
  }

  try {
    const chat = await getChat(chatId);

    if (!chat) {
      res.status(404).json({ ok: false, message: "Chat not found" });
      return;
    }

    const existingJob = clientRequestId ? runner.jobForClientRequest(chatId, clientRequestId) : undefined;
    if (existingJob) {
      const disposition = existingJob.status === "queued" ? "queued" : "started";
      res.status(202).json({
        ok: true,
        message: "Prompt was already accepted on the target laptop",
        disposition,
        job: existingJob
      });
      return;
    }

    const promptSummary = summarizePrompt(text);
    const composerText = typeof req.body?.composerText === "string" ? req.body.composerText : undefined;
    const attachments = Array.isArray(req.body?.attachments)
      ? (req.body.attachments as unknown[]).filter((value): value is UploadedPromptFile => {
          if (!value || typeof value !== "object") return false;
          const file = value as Partial<UploadedPromptFile>;
          return typeof file.name === "string" && typeof file.originalName === "string"
            && typeof file.type === "string" && typeof file.size === "number" && file.size >= 0
            && typeof file.path === "string" && typeof file.relativePath === "string"
            && typeof file.uploadedAt === "string" && text.includes(file.path);
        }).slice(0, maxUploadFiles)
      : undefined;

    // Reserve threads held by Codex clients outside this Remote before deciding
    // whether the new prompt can start or must remain safely queued.
    await runner.refreshExternalActivity(true);
    if (taskWriteReserved(chat.projectPath)) {
      res.status(409).json({ok:false,message:"A tracked task owns this project workspace. Wait or use its exact task controls."});
      return;
    }
    const disposition = runner.willQueueBehindExistingJob(chatId) ? "queued" : "started";
    const job = runner.enqueue({
      clientRequestId: clientRequestId || undefined,
      chatId,
      projectPath: chat.projectPath,
      text: text.trimEnd(),
      promptPreview: String(promptSummary.promptPreview ?? ""),
      promptHash: String(promptSummary.promptHash ?? ""),
      textLength: Number(promptSummary.textLength ?? text.trimEnd().length),
      composerText,
      attachments,
      settings: requestAccess(res).mode === "single-chat" ? (requestAccess(res) as SingleChatRemoteAccess).settings : settingsForPrompt(req.body?.settings),
      inputSource: promptInputSource(req.body?.inputSource)
    });

    pushEvent("action", "Prompt queued for exact Codex session on target laptop", {
      action: "chat-prompt-queued",
      chatId,
      route: "POST /api/chats/:id/prompt",
      request: requestContext(req),
      disposition,
      ...promptSummary,
      job
    });

    res.status(202).json({
      ok: true,
      message: "Prompt accepted on target laptop; any active command in the same chat will delay it",
      disposition,
      job
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not queue prompt";
    pushEvent("error", message, {
      action: "chat-prompt-queue-failed",
      chatId,
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(error instanceof PromptSettingsError ? 400 : 500).json({ ok: false, message });
  }
});

app.post("/api/chats/:id/steer", requireControlAuth, async (req, res) => {
  const chatId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
  const text = typeof req.body?.text === "string" ? req.body.text : "";
  const clientRequestId = typeof req.body?.clientRequestId === "string" ? req.body.clientRequestId.trim().slice(0, 200) : "";
  let savedJob: CodexRunJob | undefined;

  if (!text.trim()) {
    res.status(400).json({ ok: false, message: "Text is empty" });
    return;
  }
  if (!clientRequestId) {
    res.status(400).json({ ok: false, message: "clientRequestId is required for safe steering retries. Reuse the same ID when retrying this input." });
    return;
  }

  if (text.trimEnd().length > maxPromptLength) {
    res.status(400).json({ ok: false, message: `Text is longer than the ${maxPromptLength} character safety limit` });
    return;
  }

  try {
    const chat = await getChat(chatId);

    if (!chat) {
      res.status(404).json({ ok: false, message: "Chat not found" });
      return;
    }

    const promptSummary = summarizePrompt(text);
    const existing = clientRequestId ? runner.jobForClientRequest(chatId, clientRequestId) : undefined;
    if (!existing && !runner.hasNativeRunningJob(chatId)) {
      res.status(409).json({ ok: false, message: "No native active turn is available to steer. The prompt was not sent." });
      return;
    }
    if (!existing && taskWriteReserved(chat.projectPath)) {
      res.status(409).json({ok:false,message:"A tracked task owns this project. Use its exact task steering control."});
      return;
    }
    const job = existing ?? runner.enqueue({
      clientRequestId: clientRequestId || undefined,
      chatId, projectPath: chat.projectPath, text: text.trimEnd(),
      promptPreview: String(promptSummary.promptPreview ?? ""),
      promptHash: String(promptSummary.promptHash ?? ""),
      textLength: text.trimEnd().length,
      settings: requestAccess(res).mode === "single-chat" ? (requestAccess(res) as SingleChatRemoteAccess).settings : settingsForPrompt(req.body?.settings),
      inputSource: promptInputSource(req.body?.inputSource)
    });
    savedJob = job;
    const result = await runner.steerQueuedJob(job.id, chatId);
    if (!result) {
      res.status(409).json({ ok: false, message: "Prompt is no longer queued for steering", job });
      return;
    }
    pushEvent("action", "Native steering accepted", {
      action: "chat-prompt-steer", chatId, request: requestContext(req), ...promptSummary, job: result.job
    });
    res.status(202).json({ ok: true, message: "Input accepted by Codex", disposition: result.steered ? "steered" : "started", job: result.job });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not send steering prompt";
    pushEvent("error", message, {
      action: "chat-prompt-steer-failed",
      chatId,
      request: requestContext(req),
      error: describeError(error)
    });
    res.status(error instanceof PromptSettingsError ? 400 : 409).json({ ok: false, message, job: savedJob, disposition: savedJob ? "saved" : "not-sent" });
  }
});

app.post("/api/actions/focus", requireControlAuth, async (req, res) => {
  const result = await bridge.focus();
  pushEvent(result.ok ? "action" : "error", result.message, {
    action: "focus",
    simulated: result.simulated,
    request: requestContext(req),
    diagnostics: result.diagnostics
  });
  res.status(result.ok ? 200 : 400).json(result);
});

app.post("/api/actions/send-text", requireControlAuth, async (req, res) => {
  const text = typeof req.body?.text === "string" ? req.body.text : "";
  const submit = Boolean(req.body?.submit);
  const result = await bridge.sendText(text, submit);

  pushEvent(result.ok ? "action" : "error", result.message, {
    action: submit ? "send-submit" : "send-text",
    route: "POST /api/actions/send-text",
    submit,
    simulated: result.simulated,
    request: requestContext(req),
    ...summarizePrompt(text),
    diagnostics: result.diagnostics
  });
  res.status(result.ok ? 200 : 400).json(result);
});

app.post("/api/actions/hotkey", requireControlAuth, async (req, res) => {
  const key = typeof req.body?.key === "string" ? req.body.key : "";
  const result = await bridge.hotkey(key);

  pushEvent(result.ok ? "action" : "error", result.message, {
    action: "hotkey",
    key,
    simulated: result.simulated,
    request: requestContext(req),
    diagnostics: result.diagnostics
  });
  res.status(result.ok ? 200 : 400).json(result);
});

app.post("/api/events/status", requireControlAuth, (req, res) => {
  const message = typeof req.body?.message === "string" ? req.body.message.slice(0, 200) : "Manual status";
  pushEvent("status", message, { action: "manual-status", request: requestContext(req) });
  res.json({ ok: true });
});

app.use("/api", (req, res) => {
  res.status(404).json({
    ok: false,
    message: `API route not found: ${sanitizedPath(req.originalUrl)}`
  });
});

app.use((error: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) {
    next(error);
    return;
  }

  const statusCode =
    typeof error === "object" &&
    error !== null &&
    "status" in error &&
    typeof error.status === "number"
      ? error.status
      : 500;
  const message = error instanceof Error ? error.message : "Unhandled request error";

  pushEvent("error", message, {
    action: "request-error",
    request: requestContext(req),
    error: describeError(error)
  });

  res.status(statusCode).json({ ok: false, message });
});

if (fs.existsSync(path.join(staticDir, "index.html"))) {
  app.use(
    express.static(staticDir, {
      setHeaders(res, filePath) {
        const fileName = path.basename(filePath);

        if (fileName === "index.html" || fileName === "sw.js" || fileName === "manifest.webmanifest") {
          res.setHeader("Cache-Control", "no-store, max-age=0");
        }
      }
    })
  );
  app.get(/.*/, (_req, res) => {
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.sendFile(path.join(staticDir, "index.html"));
  });
}

wss.on("connection", (socket: WebSocket) => {
  const liveSocket = socket as LiveWebSocket;

  liveSocket.isAlive = true;
  liveSocket.on("pong", () => {
    liveSocket.isAlive = true;
  });
  socket.on("error", () => {
    socket.terminate();
  });

  sendSocketPayload(socket, JSON.stringify({ kind: "state", state: getState(liveSocket.remoteAccess ?? { mode: "full" }) }));
});

const socketHeartbeat = setInterval(maintainSockets, socketHeartbeatMs);
server.once("listening", () => {
  const stopInbox = startConfirmationInbox(confirmationTable, `http://127.0.0.1:${port}`, controlToken || [...controlTokens][0] || "");
  server.once("close", stopInbox);
});
void refreshConfirmationTable();
const confirmationTimer = setInterval(() => void refreshConfirmationTable(), 30000);
confirmationTimer.unref();
server.on("close", () => clearInterval(confirmationTimer));
server.on("close", () => clearInterval(socketHeartbeat));
server.on("close", () => controlRoomLed.stop());
void refreshUsageAndPushState();
const usageRefreshTimer = setInterval(() => void refreshUsageAndPushState(), usageRefreshIntervalMs);
usageRefreshTimer.unref();
server.on("close", () => clearInterval(usageRefreshTimer));

server.on("upgrade", (request, socket, head) => {
  const host = request.headers.host ?? `localhost:${port}`;
  const url = new URL(request.url ?? "/", `http://${host}`);

  if (url.pathname !== "/ws") {
    socket.destroy();
    return;
  }

  const access = tokenRequired ? resolveRemoteAccess(url.searchParams.get("token")) : ({ mode: "full" } satisfies RemoteAccess);
  if (!access) {
    socket.destroy();
    return;
  }

  wss.handleUpgrade(request, socket, head, (ws) => {
    (ws as LiveWebSocket).remoteAccess = access;
    wss.emit("connection", ws, request);
  });
});

server.listen(port, "127.0.0.1", () => {
  pushEvent("status", `Bridge listening on port ${port}`, {
    mode: bridge.mode,
    targetTitle
  });
  console.log(`Codex window remote bridge listening on http://localhost:${port}`);
});
