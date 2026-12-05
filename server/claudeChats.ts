import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import type { ChatDetail, ChatMessageViewMode, ChatSummary, ChatTranscriptMessage } from "./types.js";

/**
 * Claude Code chats for the harness.
 *
 * Claude runs as its own Linux user (claude-agent). The harness can only reach
 * it through one root-owned launcher, via a single sudo rule:
 *   sudo -n -u claude-agent /usr/local/libexec/claude-harness-run ...
 * The launcher starts or resumes a session, or returns a read-only, trimmed
 * view of Claude's chat history. The harness never reads Claude's files itself.
 *
 * Harness chat ids for Claude are "claude-<session uuid>", so every route can
 * tell which agent a chat belongs to without a lookup.
 */

export const claudeChatPrefix = "claude-";
export const claudeProjectsRoot = path.resolve(process.env.CLAUDE_PROJECTS_ROOT ?? "/srv/agent-projects");
export const claudeLauncherPath = process.env.CLAUDE_LAUNCHER_PATH ?? "/usr/local/libexec/claude-harness-run";
export const claudeAgentUser = process.env.CLAUDE_AGENT_USER ?? "claude-agent";
/** Optional model for every Claude run, e.g. "opus". Unset uses Claude Code's default. */
export const claudeModel = process.env.CLAUDE_MODEL?.trim() || undefined;

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const listCacheMs = Number(process.env.CLAUDE_CHAT_LIST_CACHE_MS ?? 4000);
const registryPath = path.resolve(process.env.CLAUDE_CHAT_REGISTRY ?? path.join(process.cwd(), ".runtime", "claude-chats.json"));

export function isClaudeChatId(chatId: string): boolean {
  return chatId.startsWith(claudeChatPrefix) && uuidPattern.test(chatId.slice(claudeChatPrefix.length));
}

export function claudeSessionId(chatId: string): string {
  if (!isClaudeChatId(chatId)) throw new Error("Not a Claude chat id");
  return chatId.slice(claudeChatPrefix.length);
}

export function isInsideClaudeProjects(projectPath: string): boolean {
  const resolved = path.resolve(projectPath);
  return resolved === claudeProjectsRoot || resolved.startsWith(`${claudeProjectsRoot}${path.sep}`);
}

/** The command the runner spawns for one Claude run. */
export function claudeRunCommand(chatId: string, projectPath: string): { command: string; args: string[] } {
  const args = ["-n", "-u", claudeAgentUser, claudeLauncherPath, "--session", claudeSessionId(chatId), "--cwd", projectPath];
  if (claudeModel) args.push("--model", claudeModel);
  return { command: "sudo", args };
}

function runLauncher(args: string[], timeoutMs = 20_000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("sudo", ["-n", "-u", claudeAgentUser, claudeLauncherPath, ...args], {
      timeout: timeoutMs,
      maxBuffer: 64 * 1024 * 1024,
      encoding: "utf8"
    }, (error, stdout, stderr) => {
      if (error) {
        reject(new Error(`Claude history is unavailable: ${(stderr || error.message).trim().slice(0, 300)}`));
        return;
      }
      resolve(stdout);
    });
  });
}

// Chats started from the harness, so a new chat is listed with its name
// before Claude has written anything, and so renames have somewhere to live.
type RegistryEntry = { id: string; title: string; projectPath: string; createdAt: string };
type Registry = { version: 1; chats: Record<string, RegistryEntry> };

function readRegistry(): Registry {
  try {
    const parsed = JSON.parse(readFileSync(registryPath, "utf8")) as Registry;
    if (parsed?.version === 1 && parsed.chats && typeof parsed.chats === "object") return parsed;
  } catch {
    // Missing or damaged: start empty.
  }
  return { version: 1, chats: {} };
}

function writeRegistry(registry: Registry) {
  mkdirSync(path.dirname(registryPath), { recursive: true });
  const temp = `${registryPath}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(registry, null, 2)}\n`, "utf8");
  renameSync(temp, registryPath);
}

type SessionSummary = {
  id: string;
  cwd: string | null;
  createdAt: string | null;
  updatedAt: string | null;
  mtimeMs: number;
  firstPrompt: string;
  lastPrompt: string;
  lastResponse: string;
  turns: number;
};

let listCache: { expiresAt: number; sessions: SessionSummary[] } | null = null;
let listPromise: Promise<SessionSummary[]> | null = null;

async function listSessions(): Promise<SessionSummary[]> {
  if (listCache && listCache.expiresAt > Date.now()) return listCache.sessions;
  listPromise ??= runLauncher(["--list-sessions"])
    .then((stdout) => {
      const sessions = stdout.split("\n").flatMap((line) => {
        try {
          const parsed = JSON.parse(line) as SessionSummary;
          return parsed && uuidPattern.test(parsed.id) ? [parsed] : [];
        } catch {
          return [];
        }
      });
      listCache = { expiresAt: Date.now() + listCacheMs, sessions };
      return sessions;
    })
    .finally(() => {
      listPromise = null;
    });
  return listPromise;
}

export function clearClaudeChatCache() {
  listCache = null;
}

function previewText(text: string, fallback: string): string {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return fallback;
  return normalized.length > 84 ? `${normalized.slice(0, 81)}...` : normalized;
}

function titleFrom(prompt: string): string {
  const normalized = prompt.replace(/\s+/g, " ").trim();
  if (!normalized) return "Claude chat";
  return normalized.length > 60 ? `${normalized.slice(0, 57)}...` : normalized;
}

function projectName(projectPath: string): string {
  return path.basename(projectPath) || projectPath || "Claude";
}

export async function listClaudeChats(): Promise<ChatSummary[]> {
  const registry = readRegistry();
  const sessions = await listSessions().catch(() => [] as SessionSummary[]);
  const seen = new Set<string>();
  const summaries: ChatSummary[] = sessions.map((session) => {
    const id = `${claudeChatPrefix}${session.id}`;
    seen.add(id);
    const entry = registry.chats[id];
    const projectPath = session.cwd ?? entry?.projectPath ?? claudeProjectsRoot;
    const updatedAt = session.updatedAt ?? new Date(session.mtimeMs).toISOString();
    return {
      id,
      agent: "claude",
      title: entry?.title || titleFrom(session.firstPrompt),
      projectName: projectName(projectPath),
      projectPath,
      createdAt: entry?.createdAt ?? session.createdAt ?? updatedAt,
      updatedAt,
      lastPromptPreview: previewText(session.lastPrompt, "No prompt yet"),
      lastResponsePreview: previewText(session.lastResponse, "No response yet"),
      hasResponse: Boolean(session.lastResponse)
    };
  });
  for (const entry of Object.values(registry.chats)) {
    if (seen.has(entry.id)) continue;
    summaries.push({
      id: entry.id,
      agent: "claude",
      title: entry.title,
      projectName: projectName(entry.projectPath),
      projectPath: entry.projectPath,
      createdAt: entry.createdAt,
      updatedAt: entry.createdAt,
      lastPromptPreview: "No prompt yet",
      lastResponsePreview: "No response yet",
      hasResponse: false
    });
  }
  return summaries;
}

export async function getClaudeChat(
  chatId: string,
  options: { detailTurns?: number; messageMode?: ChatMessageViewMode } = {}
): Promise<ChatDetail | null> {
  if (!isClaudeChatId(chatId)) return null;
  const entry = readRegistry().chats[chatId];
  const raw = JSON.parse(await runLauncher(["--read-session", claudeSessionId(chatId)])) as {
    found: boolean;
    cwd?: string | null;
    messages?: ChatTranscriptMessage[];
  };
  if (!raw.found && !entry) return null;

  // Loaded lazily: codexSessions reads its environment when first imported,
  // and the runner (which imports this module) must not trigger that early.
  const { messageIncludedInMode, paginateTranscriptMessages } = await import("./codexSessions.js");
  const all = (raw.messages ?? []).filter((message) => messageIncludedInMode(message, options.messageMode ?? "codex"));
  const { messages, page } = paginateTranscriptMessages(all, options.detailTurns ?? Number.NaN);
  const prompts = all.filter((message) => message.role === "user");
  const finals = all.filter((message) => message.role === "assistant" && message.isFinal);
  const lastPrompt = prompts.at(-1);
  const lastResponse = finals.at(-1);
  const projectPath = raw.cwd ?? entry?.projectPath ?? claudeProjectsRoot;
  const createdAt = entry?.createdAt ?? all[0]?.createdAt ?? new Date().toISOString();

  return {
    id: chatId,
    agent: "claude",
    title: entry?.title || titleFrom(prompts[0]?.text ?? ""),
    projectName: projectName(projectPath),
    projectPath,
    createdAt,
    updatedAt: all.at(-1)?.createdAt ?? createdAt,
    lastPrompt: lastPrompt ? { text: lastPrompt.text, createdAt: lastPrompt.createdAt } : null,
    lastResponse: lastResponse ? { text: lastResponse.text, createdAt: lastResponse.createdAt } : null,
    messages,
    messagePage: page,
    hasResponse: Boolean(lastResponse)
  };
}

/** Make a folder or file usable by Claude: group agent-projects, group-writable. */
export async function shareWithClaude(target: string, isDirectory: boolean) {
  if (!isInsideClaudeProjects(target)) return;
  await fs.chmod(target, isDirectory ? 0o2775 : 0o664).catch(() => undefined);
}

/** Register a new Claude chat in a project folder. Claude itself starts on the first prompt. */
export async function createClaudeChat(options: {
  projectPath: string;
  title: string;
  createDirectory?: boolean;
}): Promise<ChatDetail> {
  const projectPath = path.resolve(options.projectPath);
  if (!isInsideClaudeProjects(projectPath) || projectPath === claudeProjectsRoot) {
    throw new Error(`Claude projects must be folders inside ${claudeProjectsRoot}`);
  }
  if (options.createDirectory) {
    await fs.mkdir(projectPath, { recursive: false });
  }
  const stat = await fs.stat(projectPath);
  if (!stat.isDirectory()) throw new Error("Project path is not a folder");
  await shareWithClaude(projectPath, true);

  const id = `${claudeChatPrefix}${randomUUID()}`;
  const createdAt = new Date().toISOString();
  const registry = readRegistry();
  registry.chats[id] = { id, title: options.title.trim() || projectName(projectPath), projectPath, createdAt };
  writeRegistry(registry);
  clearClaudeChatCache();

  return {
    id,
    agent: "claude",
    title: registry.chats[id].title,
    projectName: projectName(projectPath),
    projectPath,
    createdAt,
    updatedAt: createdAt,
    lastPrompt: null,
    lastResponse: null,
    messages: [],
    messagePage: { visibleTurns: 0, totalTurns: 0, hasMore: false },
    hasResponse: false
  };
}

export async function renameClaudeChat(chatId: string, title: string): Promise<ChatDetail> {
  const name = title.replace(/\s+/g, " ").trim();
  if (!name) throw new Error("Chat name is required");
  const chat = await getClaudeChat(chatId, { detailTurns: 1, messageMode: "final" });
  if (!chat) throw new Error("Chat was not found");
  const registry = readRegistry();
  registry.chats[chatId] = {
    id: chatId,
    title: name,
    projectPath: registry.chats[chatId]?.projectPath ?? chat.projectPath,
    createdAt: registry.chats[chatId]?.createdAt ?? chat.createdAt
  };
  writeRegistry(registry);
  clearClaudeChatCache();
  return { ...chat, title: name };
}
