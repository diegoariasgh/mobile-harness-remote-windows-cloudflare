import { TaskInbox } from "./TaskInbox";
import {
  ArrowDown,
  ArrowUp,
  ArrowRight,
  Bell,
  BellOff,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronsDown,
  ChevronsUp,
  CircleX,
  Clock3,
  Copy,
  CornerDownLeft,
  Delete,
  Download,
  Eye,
  FileText,
  Folder,
  FolderPlus,
  GitFork,
  ListChecks,
  Loader2,
  LogOut,
  Menu,
  MessageSquarePlus,
  Mic,
  MonitorUp,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Zap,
  Wifi,
  WifiOff,
  X
} from "lucide-react";
import {
  FormEvent,
  MouseEvent as ReactMouseEvent,
  PointerEvent as ReactPointerEvent,
  KeyboardEvent as ReactKeyboardEvent,
  TouchEvent as ReactTouchEvent,
  isValidElement,
  lazy,
  memo,
  Suspense,
  type CSSProperties,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState
} from "react";
import ReactMarkdown, { defaultUrlTransform } from "react-markdown";
import { clipboardAttachmentFiles } from "./clipboardAttachments";
import { advanceCompletionGlow, type CompletionGlowTracker } from "./controlRoomCompletion";
import remarkGfm from "remark-gfm";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import { mergeRunStatusTimeline, mergeTranscriptWindow, preserveOptimisticRunSettings, stableHash, transcriptRenderItems } from "./chatRefresh";
import { isInjectedInstruction, injectedInstructionsPreferenceKey, readInjectedInstructionsPreference } from "./injectedMessages";
import { capacityRetryStatus } from "./capacityRetry";
import { installComposerOverlap } from "./composerOverlap";
import { composerDOMSnapshot, composerDOMSelection } from "./composerDOM";
import { isConfirmedActiveJob, confirmedActiveJobVersions, activeChatIdsForRevalidation, preferredJobVersion } from "./jobActivity";
import { isPowerBarTheme, powerBarThemes, powerBarTexture, powerBarTint, usePowerBarTheme, type PowerBarTheme } from "./powerBarThemes";
import { isVoiceOrbTheme, useVoiceOrbTheme, voiceOrbThemes, type VoiceOrbTheme } from "./voiceOrbThemes";
import { ConfirmationSuggestions } from "./ConfirmationSuggestions";
const PdfDocumentViewer = lazy(() => import("./PdfDocumentViewer").then((module) => ({ default: module.PdfDocumentViewer })));
import type { PendingConfirmation } from "../shared/confirmation";
import {
  animateTranscriptScroll,
  scrollTranscriptToTop,
  capturePrependScrollSnapshot,
  keepPrependScrollAnchor,
  type TranscriptScrollAnimation,
  type PrependScrollSnapshot,
  type PrependScrollKeeper
} from "./chatScroll";
import { WorkSheet, WorkTrigger, type WorkInput } from "./WorkSheet";
import { composerInputId, readChatDraft, readChatDraftSource, writeChatDraft, writeChatDraftSource } from "./chatDrafts";
import { notificationCopy } from "../shared/notificationCopy";
import { clearNotificationTarget, installNotificationNavigation, readNotificationTarget, type NotificationTarget } from "./notificationNavigation";
import { installStatusBarScrollBridge, supportsStatusBarScrollBridge } from "./statusBarScroll";
import { installMobileViewport } from "./mobileViewport";
import {
  correctAlternatingSingleKeyCadence,
  deleteTextBackward,
  insertTextAtSelection,
  normalizeTextSelection,
  sentenceCapitalizedInsertion,
  shouldCapitalizeAtSelection,
  type TextSelection
} from "./composerEditing";
import {
  nextLiveThinkingDelayMs,
  nextLiveThinkingStatus,
  type LiveThinkingStatus
} from "./liveThinking";
import {
  applySidebarOrder,
  captureSidebarOrder,
  nextProjectCollapseState,
  type SidebarOrderSnapshot
} from "./sidebarOrder";
import { messageHtmlSchema } from "./messageHtml";
import { messageBubbleContent } from "./messageAttachments";
import {
  adjacentPowerSettingIndex,
  resolveControlRoomShortcut,
  type ControlRoomShortcutFeedback
} from "./controlRoomShortcuts";
import { ShortcutControlOverlay, useShortcutControlOverlay } from "./ShortcutControlOverlay";
import { ChatSwitchOverlay, useChatSwitchOverlay } from "./ChatSwitchOverlay";
import { DictationRecordingOverlay } from "./DictationRecordingOverlay";
import { ReorderableQueue } from "./ReorderableQueue";
import type { VoiceAudioMetrics } from "./VoiceOrb";
import { AudioFilePlayer, isAudioFile } from "./AudioFilePlayer";

type BridgeState = {
  access: {
    mode: "full" | "single-chat";
    chatId?: string;
    chatTitle?: string;
    visibleAfter?: string;
    projectName?: string;
    projectPath?: string;
    settings?: CodexRunSettings;
  };
  bridge: {
    mode: "simulation" | "window-control";
    targetTitle: string;
    promptDelivery?: "cli";
    tokenRequired: boolean;
    platform: string;
  };
  server: {
    name: string;
    uptimeSeconds: number;
    clients: number;
  };
  runner: {
    mode: "codex-cli" | "codex-app-server" | "simulation";
    activeJobs: number;
    queuedJobs: number;
    queueReordering?: boolean;
    recentJobs: CodexRunJob[];
    settings: CodexRunSettings;
    settingsOptions: CodexRunSettingsOptions;
    usage: CodexUsage | null;
  };
};

type CodexUsageWindow = {
  usedPercent: number;
  resetsAt?: number;
};

type CodexUsage = {
  updatedAt: string;
  fiveHour?: CodexUsageWindow;
  weekly?: CodexUsageWindow;
  resetCreditsAvailable?: number;
};

type UsageRefreshResult = {
  ok: boolean;
  usage: CodexUsage | null;
};

type CodexRunSettings = {
  model: string;
  reasoningEffort: "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "ultra";
  speed: "default" | "priority";
  updatedAt: string;
};

type CodexModelCapability = {
  model: string;
  label: string;
  description?: string;
  reasoningEfforts: CodexRunSettings["reasoningEffort"][];
  defaultReasoningEffort: CodexRunSettings["reasoningEffort"];
  speeds: CodexRunSettings["speed"][];
};

type CodexRunSettingsOptions = {
  models: string[];
  reasoningEfforts: CodexRunSettings["reasoningEffort"][];
  speeds: CodexRunSettings["speed"][];
  modelCapabilities?: Record<string, CodexModelCapability>;
};

type BridgeEvent = {
  createdAt?: string;
  type: "action" | "error" | "status";
  message: string;
  detail?: {
    action?: string;
    chatId?: string;
    pendingId?: string;
    status?: string;
    chat?: ChatDetail;
    job?: CodexRunJob;
    jobId?: string;
    result?: { sent?: number };
  };
};

type CodexRunJob = {
  /** Browser cache hints are not authoritative until checked with the Remote. */
  activityUnverified?: boolean;
  id: string;
  clientRequestId?: string;
  inputSource?: "typed" | "voice" | "mixed";
  notificationSummary?: string;
  chatId: string;
  projectPath: string;
  status: "queued" | "running" | "steered" | "completed" | "failed" | "stopped";
  kind?: "prompt" | "steer";
  nativeTurnId?: string;
  steeredIntoJobId?: string;
  steeringState?: "sending" | "accepted" | "confirmed" | "uncertain";
  queuePosition?: number;
  notBefore?: string;
  capacityRetryOfJobId?: string;
  rateLimitRetryOfJobId?: string;
  createdAt: string;
  promptPreview: string;
  textLength: number;
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number | null;
  message?: string;
  heartbeat?: string;
  heartbeatAt?: string;
  heartbeatHistory?: string[];
  codexTranscript?: CodexTranscriptStatus;
  settings?: CodexRunSettings;
};

type CodexTranscriptStatus = {
  checkedAt: string;
  promptVisible: boolean;
  responseVisible: boolean;
  sessionPath?: string;
  message: string;
};

type ChatMessageExcerpt = {
  text: string;
  createdAt: string;
};

type ChatTranscriptMessage = ChatMessageExcerpt & {
  id: string;
  role: "user" | "assistant" | "tool" | "system";
  kind?:
    | "user_prompt"
    | "assistant_commentary"
    | "assistant_final"
    | "tool_call"
    | "tool_output"
    | "error"
    | "task_complete"
    | "forked_from"
    | "voice_note";
  isFinal?: boolean;
  label?: string;
  toolName?: string;
  callId?: string;
  status?: string;
  durationMs?: number;
  voiceNoteUrl?: string;
  voiceNoteMimeType?: string;
  queuedJobId?: string;
  clientRequestId?: string;
  serverEchoAt?: string;
  model?: string;
  reasoningEffort?: CodexRunSettings["reasoningEffort"];
  speed?: CodexRunSettings["speed"];
};

type VisibleChatMessage = ChatTranscriptMessage & {
  isRunFailure?: boolean;
  isLiveThinking?: boolean;
};

type ChatAgent = "codex" | "claude";

const claudeProjectsRoot = "/srv/agent-projects";

type ChatSummary = {
  id: string;
  /** Which coding agent owns the chat. Missing means Codex. */
  agent?: ChatAgent;
  title: string;
  projectName: string;
  projectPath: string;
  createdAt: string;
  updatedAt: string;
  lastPromptPreview: string;
  lastResponsePreview: string;
  hasResponse: boolean;
};

type ChatDetail = {
  pendingConfirmation?: PendingConfirmation;
  id: string;
  agent?: ChatAgent;
  title: string;
  projectName: string;
  projectPath: string;
  createdAt: string;
  updatedAt: string;
  lastPrompt: ChatMessageExcerpt | null;
  lastResponse: ChatMessageExcerpt | null;
  messages: ChatTranscriptMessage[];
  messagePage?: {
    visibleTurns: number;
    totalTurns: number;
    hasMore: boolean;
  };
  hasResponse: boolean;
};

type CachedChatHistory = {
  chat: ChatDetail;
  cachedAt: string;
  mode?: ChatMessageViewMode;
};

type ChatProjectGroup = {
  projectName: string;
  projectPath: string;
  updatedAt: string;
  chats: ChatSummary[];
};

type ChatIndex = {
  projects: ChatProjectGroup[];
  totalChats: number;
};

type ProjectChatStartResult = {
  ok: boolean;
  accepted?: boolean;
  pendingId?: string;
  status?: "pending" | "completed" | "failed";
  message?: string;
  root?: string;
  folderName?: string;
  projectPath: string;
  projectName?: string;
  createdAt?: string;
  updatedAt?: string;
  chat?: ChatDetail;
  logPaths?: {
    stdout: string;
    stderr: string;
    lastMessage: string;
  };
  error?: string;
};

type ChatMutationResult = {
  ok: boolean;
  message?: string;
  sourceChatId?: string;
  sessionPath?: string;
  chat: ChatDetail;
};

type ApiResult = {
  ok: boolean;
  message?: string;
  state?: BridgeState;
  job?: CodexRunJob;
};

type PromptSubmitResult = ApiResult & {
  disposition?: "started" | "queued";
};

type ChatJobsResult = {
  ok: boolean;
  chatId: string;
  jobs: CodexRunJob[];
};

type ActiveSessionRun = {
  chatId: string;
  startedAt: string;
};

type SessionActivityResult = {
  ok: boolean;
  runs: ActiveSessionRun[];
};

type QueuedPromptMutationResult = ApiResult & {
  chatId: string;
  job: CodexRunJob;
  stoppedJob?: CodexRunJob;
  text?: string;
  attachments?: UploadedPromptFile[];
};

type RunSettingsResult = {
  ok: boolean;
  settings: CodexRunSettings;
  options: CodexRunSettingsOptions;
};

type PendingAttachment = {
  id: string;
  file?: File;
  uploadedFile?: UploadedPromptFile;
};

type AttachmentUploadStatus = {
  status: "idle" | "uploading" | "uploaded" | "failed";
  progress: number;
  message?: string;
  uploadedFile?: UploadedPromptFile;
};

type FileUploadChunkResult = {
  ok: boolean;
  complete: boolean;
  receivedBytes?: number;
  file?: UploadedPromptFile;
  files?: UploadedPromptFile[];
  message?: string;
};

type DictationVoiceNote = {
  url: string;
  mimeType: string;
};

type DictationTranscriptionResult = {
  ok: boolean;
  text?: string;
  source?: "openai";
  message?: string;
};

type PendingDictationAudio = {
  blob: Blob;
  chatId: string;
  attachments: PendingAttachment[];
  draft: string;
  selection: TextSelection;
  mode: "insert" | "send";
};

type PromptReceipt = {
  id: string;
  chatId: string;
  status: "sending" | "received";
  promptPreview: string;
  message: string;
  createdAt: string;
};

type UploadedPromptFile = {
  name: string;
  originalName: string;
  type: string;
  size: number;
  path: string;
  relativePath: string;
  uploadedAt: string;
};

type ShortcutInstructionFile = {
  name: string;
  path: string;
  relativePath: string;
  mediaUrl: string;
  size: number;
  updatedAt: string;
  content: string;
};

type SelectedLocalPdfFile = {
  path: string;
  label: string;
  mediaUrl: string;
  downloadUrl: string;
};

type ShortcutInstructionsResult = {
  ok: boolean;
  root: string;
  files: ShortcutInstructionFile[];
  loadedAt: string;
};

type PushPublicKeyResult = {
  ok: boolean;
  publicKey: string;
  subscriptions: number;
};

type PushTestResult = {
  ok: boolean;
  result: {
    attempted: number;
    sent: number;
    removed: number;
    failed: number;
  };
};

type RemoteNotificationState = "unsupported" | "default" | "denied" | "enabled" | "local";
type ChatMessageViewMode = "final" | "codex";

const tokenKey = "control-token";
const controlRoomParams = new URLSearchParams(window.location.search);
const notificationChatId = controlRoomParams.get("chat")?.trim() ?? "";
const controlRoomSlotId = controlRoomParams.get("control-room-slot")?.trim() ?? "";
const controlRoomParentOrigin = controlRoomParams.get("control-room-origin")?.trim() ?? "";
const isControlRoomTile = controlRoomParams.get("control-room-tile") === "1" && Boolean(controlRoomSlotId);
const controlRoomStartToken = controlRoomParams.get("control-room-start")?.trim() ?? "";
const isFreshControlRoomStart = (() => {
  if (!isControlRoomTile || !controlRoomStartToken) return false;
  try {
    const key = `control-room-start:${controlRoomSlotId}`;
    if (sessionStorage.getItem(key) === controlRoomStartToken) return false;
    sessionStorage.setItem(key, controlRoomStartToken);
    return true;
  } catch {
    return true;
  }
})();
const collapsedProjectsKey = "collapsed-projects";
const legacyChatHistoryCacheKeys = ["chat-history-cache-v1"];
const chatHistoryCacheKey = "chat-history-cache-v3";
const activeJobsCacheKey = "active-jobs-cache-v1";
const selectedChatIdKey = controlRoomSlotId ? `selected-chat-id:${controlRoomSlotId}` : "selected-chat-id";
const controlRoomMenuOpenKey = controlRoomSlotId ? `menu-open:${controlRoomSlotId}` : "";
const chatMessageViewModesKey = "chat-message-view-modes-v1";
const defaultChatMessageViewMode: ChatMessageViewMode = "final";
const chatMessageViewModeOrder: ChatMessageViewMode[] = ["final", "codex"];
const maxCachedChatHistories = 20;
const maxCachedChatStorageBytes = 2 * 1024 * 1024;
const maxCachedChatBytes = 160 * 1024;
const maxCachedMessageTextLength = 16000;
const defaultChatTurns = 10;
const chatTurnPageSize = 10;
const maxAttachmentFiles = 5;
const maxAttachmentBytes = 512 * 1024 * 1024;
const maxAttachmentTotalBytes = 1024 * 1024 * 1024;
const attachmentChunkBytes = 8 * 1024 * 1024;
const shortcutInstructionSyncIntervalMs = 3000;
const backgroundSyncIntervalMs = 5000;
const activeJobSyncIntervalMs = 4000;
const sessionActivitySyncIntervalMs = 4000;
const controlRoomBackgroundSyncIntervalMs = 30_000;
const controlRoomActiveJobSyncIntervalMs = 10_000;
const controlRoomSessionActivitySyncIntervalMs = 30_000;
const socketReconnectMs = 1500;
const socketWatchdogMs = 5000;
const socketConnectTimeoutMs = 12000;
const socketStaleMs = 45000;
const queuedJobMoveNextGuardMs = 1500;

function isTemporaryChatId(chatId: string | null | undefined) {
  return Boolean(chatId && (chatId.startsWith("optimistic-fork-") || chatId.startsWith("pending-chat-")));
}

function delay(ms: number) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function isChatMessageViewMode(value: unknown): value is ChatMessageViewMode {
  return value === "final" || value === "codex";
}

function readChatMessageViewModes() {
  try {
    const parsed = JSON.parse(localStorage.getItem(chatMessageViewModesKey) ?? "{}");

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    return Object.fromEntries(
      Object.entries(parsed).filter((entry): entry is [string, ChatMessageViewMode] => {
        const [chatId, mode] = entry;
        return typeof chatId === "string" && isChatMessageViewMode(mode);
      })
    );
  } catch {
    return {};
  }
}

function chatMessageViewModeMeta(mode: ChatMessageViewMode) {
  if (mode === "final") {
    return {
      label: "Final",
      title: "Latest update, then final response",
      description: "Shows one live Thinking update while Codex runs, then only the final response."
    };
  }

  if (mode === "codex") {
    return {
      label: "Codex",
      title: "Codex updates",
      description: "Showing prompts, Codex updates, final Codex responses, and run separators. Tool chatter is hidden."
    };
  }

  return chatMessageViewModeMeta(defaultChatMessageViewMode);
}

function nextChatMessageViewMode(mode: ChatMessageViewMode) {
  const index = chatMessageViewModeOrder.indexOf(mode);

  return chatMessageViewModeOrder[(index + 1) % chatMessageViewModeOrder.length];
}

function isFinalCodexMessage(message: ChatTranscriptMessage | VisibleChatMessage) {
  return (
    message.role === "assistant" &&
    (message.isFinal || message.kind === "assistant_final" || !message.kind)
  );
}

function messageVisibleForViewMode(message: VisibleChatMessage, mode: ChatMessageViewMode) {
  if (message.isRunFailure || message.role === "user" || message.kind === "task_complete" || message.kind === "forked_from") {
    return true;
  }

  if (mode === "final") {
    return isFinalCodexMessage(message);
  }

  return message.role === "assistant";
}

function messagesForViewMode(
  messages: VisibleChatMessage[],
  mode: ChatMessageViewMode,
  activeJob: CodexRunJob | undefined
) {
  if (mode === "codex") {
    return messages.filter((message) => messageVisibleForViewMode(message, mode));
  }

  const settledMessages = messages.filter(
    (message) =>
      message.isRunFailure ||
      message.role === "user" ||
      message.kind === "task_complete" ||
      message.kind === "forked_from" ||
      isFinalCodexMessage(message)
  );

  // Transcript order remains reliable when websocket job state arrives late or is
  // lost across a service/PWA restart, so use the latest turn as the authority.
  let latestPromptIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "user") {
      latestPromptIndex = index;
      break;
    }
  }
  const latestTurnMessages = latestPromptIndex >= 0 ? messages.slice(latestPromptIndex + 1) : [];
  const finalArrived = latestTurnMessages.some(isFinalCodexMessage);

  if (finalArrived) {
    return settledMessages;
  }

  const latestUpdate = [...latestTurnMessages]
    .reverse()
    .find((message) => message.role === "assistant" && !isFinalCodexMessage(message));

  if (!latestUpdate && activeJob?.status !== "running") {
    return settledMessages;
  }

  const latestPrompt = latestPromptIndex >= 0 ? messages[latestPromptIndex] : undefined;
  const thinkingId = activeJob?.id ?? (latestPrompt ? stableHash(chatMessageStableSignature(latestPrompt)) : "latest-turn");
  const thinkingMessage: VisibleChatMessage = latestUpdate
    ? { ...latestUpdate, id: `live-thinking-${thinkingId}`, label: "Thinking", isLiveThinking: true }
    : {
        id: `live-thinking-${thinkingId}`,
        role: "assistant",
        kind: "assistant_commentary",
        label: "Thinking",
        text: "",
        createdAt: activeJob?.startedAt ?? activeJob?.createdAt ?? new Date().toISOString(),
        isLiveThinking: true
      };

  return [...settledMessages, thinkingMessage];
}

function formatRelative(value: string) {
  const ms = Date.parse(value);

  if (!Number.isFinite(ms)) {
    return "";
  }

  const diffSeconds = Math.max(0, Math.round((Date.now() - ms) / 1000));

  if (diffSeconds < 60) {
    return "just now";
  }

  const minutes = Math.round(diffSeconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }

  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }

  const days = Math.round(hours / 24);
  return `${days}d ago`;
}

function formatElapsedSeconds(startValue: string | undefined, endValue: string | undefined, nowMs: number) {
  const startMs = Date.parse(startValue ?? "");
  const endMs = endValue ? Date.parse(endValue) : nowMs;

  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
    return "0:00";
  }

  const totalSeconds = Math.max(0, Math.floor((endMs - startMs) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const paddedSeconds = String(seconds).padStart(2, "0");

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${paddedSeconds}`;
  }

  return `${minutes}:${paddedSeconds}`;
}

function formatDate(value: string, compact = false) {
  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "";
  }

  const options: Intl.DateTimeFormatOptions = {
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true
  };

  if (!compact) {
    options.year = "numeric";
  }

  return date.toLocaleString(undefined, options);
}

function messageAgeSeconds(createdAt: string, nowMs: number) {
  const createdMs = Date.parse(createdAt);
  return Number.isFinite(createdMs) ? Math.max(0, Math.floor((nowMs - createdMs) / 1000)) : 0;
}

function formatMessageAge(createdAt: string, nowMs: number) {
  const totalSeconds = messageAgeSeconds(createdAt, nowMs);
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function messageRunSettingsLabel(message: VisibleChatMessage, options: CodexRunSettingsOptions | undefined) {
  if (!message.model && !message.reasoningEffort && message.kind !== "user_prompt") {
    return "";
  }

  const modelLabel = message.model
    ? options?.modelCapabilities?.[message.model]?.label ?? settingLabel(message.model)
    : "Default";
  const reasoningLabel = message.reasoningEffort ? settingLabel(message.reasoningEffort) : "Default";
  const speedLabel = message.speed === "priority" ? "Fast" : message.speed === "default" ? "Standard" : "Speed unknown";
  return `${modelLabel} · ${reasoningLabel} · ${speedLabel}`;
}

function responseRunDuration(messages: ChatTranscriptMessage[], responseIndex: number) {
  const response = messages[responseIndex];

  if (!response || response.role !== "assistant" || response.kind === "assistant_commentary") {
    return "";
  }

  for (let index = responseIndex - 1; index >= 0; index -= 1) {
    const prompt = messages[index];

    if (prompt.role === "user") {
      return formatElapsedSeconds(prompt.createdAt, response.createdAt, Date.parse(response.createdAt));
    }
  }

  return "";
}

function formatDurationMs(durationMs: number | undefined) {
  if (!Number.isFinite(durationMs) || !durationMs) {
    return "";
  }

  const totalSeconds = Math.max(0, Math.floor(durationMs / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }

  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function separatorText(message: ChatTranscriptMessage) {
  if (message.kind === "forked_from") {
    return `${message.text || "Forked from source chat"} at ${formatDate(message.createdAt)}`;
  }

  if (message.kind === "task_complete") {
    const completeDuration = formatDurationMs(message.durationMs);
    return completeDuration ? `Run complete ${completeDuration}` : "Run complete";
  }

  return message.text;
}

function chatMessageEmptyText(message: VisibleChatMessage) {
  if (message.role === "user") {
    return "No prompt text.";
  }

  if (message.role === "tool") {
    return "No tool details.";
  }

  if (message.role === "system") {
    return "No system details.";
  }

  return "No response text.";
}

function chatMessageClassName(message: VisibleChatMessage) {
  return [
    "chat-bubble",
    `is-${message.role}`,
    message.kind ? `is-${message.kind}` : "",
    message.isLiveThinking ? "is-live-thinking" : "",
    message.isRunFailure || message.kind === "error" ? "is-error" : ""
  ]
    .filter(Boolean)
    .join(" ");
}

function firstChatId(index: ChatIndex | null) {
  return index?.projects[0]?.chats[0]?.id ?? null;
}

function previewText(text: string, fallback: string) {
  const normalized = text.replace(/\s+/g, " ").trim();

  if (!normalized) {
    return fallback;
  }

  return normalized.length > 84 ? `${normalized.slice(0, 81)}...` : normalized;
}

function supportedAudioMimeType() {
  if (typeof MediaRecorder === "undefined" || typeof MediaRecorder.isTypeSupported !== "function") {
    return "";
  }

  return ["audio/mp4;codecs=mp4a.40.2", "audio/mp4", "audio/aac", "audio/webm;codecs=opus", "audio/webm"].find((type) =>
    MediaRecorder.isTypeSupported(type)
  ) ?? "";
}

function formatBytes(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const kilobytes = bytes / 1024;
  if (kilobytes < 1024) {
    return `${kilobytes.toFixed(kilobytes >= 100 ? 0 : 1)} KB`;
  }

  const megabytes = kilobytes / 1024;
  return `${megabytes.toFixed(megabytes >= 10 ? 1 : 2)} MB`;
}

function readBlobAsDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.addEventListener("load", () => {
      resolve(typeof reader.result === "string" ? reader.result : "");
    });
    reader.addEventListener("error", () => reject(reader.error ?? new Error("Could not read audio recording")));
    reader.readAsDataURL(blob);
  });
}

function queuedJobCanMoveNext(queuedJob: CodexRunJob, job: CodexRunJob | undefined, nowMs: number) {
  const createdMs = Date.parse(queuedJob.createdAt);
  const oldEnough = Number.isFinite(createdMs) ? nowMs - createdMs >= queuedJobMoveNextGuardMs : true;

  return queuedJob.status === "queued" && !queuedJob.steeringState && job?.status === "running" && oldEnough;
}

function optimisticPromptId(createdAt: string) {
  return `optimistic-user-${Date.parse(createdAt) || Date.now()}`;
}

function optimisticVoiceNoteId(createdAt: string) {
  return `optimistic-voice-${Date.parse(createdAt) || Date.now()}`;
}

function isOptimisticPromptMessage(message: ChatTranscriptMessage) {
  return message.role === "user" && message.id.startsWith("optimistic-user-") && !message.serverEchoAt;
}

function isOptimisticVoiceNoteMessage(message: ChatTranscriptMessage) {
  return message.kind === "voice_note" && message.id.startsWith("optimistic-voice-");
}

function isPersistentVoiceNoteMessage(message: ChatTranscriptMessage) {
  return isOptimisticVoiceNoteMessage(message) && Boolean(message.voiceNoteUrl?.startsWith("data:"));
}

function createOptimisticPromptMessages(
  text: string,
  createdAt: string,
  messageId = optimisticPromptId(createdAt),
  voiceNote?: DictationVoiceNote,
  runSettings?: Pick<CodexRunSettings, "model" | "reasoningEffort" | "speed">
) {
  const messages: ChatTranscriptMessage[] = [];

  if (voiceNote) {
    messages.push({
      id: optimisticVoiceNoteId(createdAt),
      role: "user" as const,
      kind: "voice_note",
      label: "Voice note",
      text: "Voice note",
      createdAt,
      voiceNoteUrl: voiceNote.url,
      voiceNoteMimeType: voiceNote.mimeType
    });
  }

  messages.push({
    id: messageId,
    role: "user" as const,
    kind: "user_prompt",
    label: voiceNote ? "Transcribed prompt" : "You",
    text,
    createdAt,
    model: runSettings?.model,
    reasoningEffort: runSettings?.reasoningEffort,
    speed: runSettings?.speed
  });

  return messages;
}

function findServerPromptMatchIndex(messages: ChatTranscriptMessage[], optimistic: ChatTranscriptMessage) {
  const optimisticTime = Date.parse(optimistic.createdAt);

  return messages.findIndex((message) => {
    if (message.role !== "user" || message.text.trimEnd() !== optimistic.text.trimEnd()) {
      return false;
    }
    // An echo already matched to another send cannot acknowledge this one too.
    if (message.id.startsWith("optimistic-user-")) return message.id === optimistic.id;

    if (optimistic.serverEchoAt) {
      return (message.serverEchoAt ?? message.createdAt) === optimistic.serverEchoAt;
    }

    const messageTime = Date.parse(message.createdAt);

    if (!Number.isFinite(optimisticTime) || !Number.isFinite(messageTime)) {
      return true;
    }

    return messageTime >= optimisticTime - (optimistic.queuedJobId ? 0 : 60000);
  });
}

function acknowledgePromptEcho(server: ChatTranscriptMessage, local: ChatTranscriptMessage): ChatTranscriptMessage {
  // Retain the mounted bubble's key and voice-note pairing, but record that
  // this is now server history even when a later window omits the prompt.
  return {
    ...preserveOptimisticRunSettings(server, local),
    id: local.id,
    createdAt: local.createdAt,
    clientRequestId: local.clientRequestId,
    label: local.label ?? server.label,
    serverEchoAt: server.serverEchoAt ?? server.createdAt
  };
}

function dedupeMessagesById(messages: ChatTranscriptMessage[]) {
  return [...messages.reduce((byId, message) => byId.set(message.id, message), new Map<string, ChatTranscriptMessage>()).values()];
}

function messagesRepresentSameTranscriptItem(a: ChatTranscriptMessage, b: ChatTranscriptMessage) {
  return (
    a.id === b.id ||
    (a.createdAt === b.createdAt && chatMessageStableSignature(a) === chatMessageStableSignature(b))
  );
}

function mergeChatDetailPreservingOptimistic(
  current: ChatDetail | null,
  incoming: ChatDetail,
  preserveExistingMessages = false
) {
  if (!current || current.id !== incoming.id) {
    return incoming;
  }

  const incomingMessages = [...(incoming.messages ?? [])];
  let replacedOptimisticPrompt = false;
  const echoedQueueIds = new Set<string>();
  const currentMessages = current.messages ?? [];
  const pendingMessages = currentMessages.filter((message) => {
    if (isOptimisticVoiceNoteMessage(message)) return true;
    if (!isOptimisticPromptMessage(message) && !message.serverEchoAt) return false;

    const matchingPromptIndex = findServerPromptMatchIndex(incomingMessages, message);
    if (matchingPromptIndex >= 0) {
      incomingMessages[matchingPromptIndex] = acknowledgePromptEcho(incomingMessages[matchingPromptIndex], message);
      replacedOptimisticPrompt = true;
      if (message.queuedJobId) echoedQueueIds.add(message.queuedJobId);
      return false;
    }

    return isOptimisticPromptMessage(message);
  });

  // Merge local items once. Appending them again after the merge used to
  // move old acknowledged prompts beyond the newest reply and divider.
  const historyToKeep = (preserveExistingMessages ? currentMessages : pendingMessages).map(message =>
    message.queuedJobId && echoedQueueIds.has(message.queuedJobId) ? { ...message, queuedJobId: undefined } : message
  );
  const messages = mergeTranscriptWindow(historyToKeep, incomingMessages, messagesRepresentSameTranscriptItem);
  const preservedMessageCount = Math.max(0, messages.length - incomingMessages.length);
  const lastOptimisticPrompt = pendingMessages.filter(message => isOptimisticPromptMessage(message) && !message.queuedJobId).at(-1);

  if (!lastOptimisticPrompt && !pendingMessages.some(message => message.queuedJobId) && !preservedMessageCount) {
    return replacedOptimisticPrompt ? { ...incoming, messages } : incoming;
  }

  const lastResponseTime = incoming.lastResponse ? Date.parse(incoming.lastResponse.createdAt) || 0 : 0;
  const lastPromptTime = lastOptimisticPrompt ? Date.parse(lastOptimisticPrompt.createdAt) || 0 : 0;

  return {
    ...incoming,
    updatedAt:
      lastOptimisticPrompt && lastPromptTime > (Date.parse(incoming.updatedAt) || 0)
        ? lastOptimisticPrompt.createdAt
        : incoming.updatedAt,
    lastPrompt:
      lastOptimisticPrompt && lastPromptTime >= lastResponseTime
        ? { text: lastOptimisticPrompt.text, createdAt: lastOptimisticPrompt.createdAt }
        : incoming.lastPrompt,
    lastResponse: lastOptimisticPrompt && lastPromptTime >= lastResponseTime ? null : incoming.lastResponse,
    messages,
    hasResponse: lastOptimisticPrompt && lastPromptTime >= lastResponseTime ? false : incoming.hasResponse
  };
}

function sameChatDetailForRender(a: ChatDetail | null, b: ChatDetail) {
  if (!a || a.id !== b.id) {
    return false;
  }

  if (
    a.title !== b.title ||
    a.projectName !== b.projectName ||
    a.projectPath !== b.projectPath ||
    a.createdAt !== b.createdAt ||
    a.updatedAt !== b.updatedAt ||
    a.hasResponse !== b.hasResponse ||
    (a.lastPrompt?.text ?? "") !== (b.lastPrompt?.text ?? "") ||
    (a.lastPrompt?.createdAt ?? "") !== (b.lastPrompt?.createdAt ?? "") ||
    (a.lastResponse?.text ?? "") !== (b.lastResponse?.text ?? "") ||
    (a.lastResponse?.createdAt ?? "") !== (b.lastResponse?.createdAt ?? "") ||
    (a.messagePage?.visibleTurns ?? defaultChatTurns) !== (b.messagePage?.visibleTurns ?? defaultChatTurns) ||
    (a.messagePage?.totalTurns ?? 0) !== (b.messagePage?.totalTurns ?? 0) ||
    Boolean(a.messagePage?.hasMore) !== Boolean(b.messagePage?.hasMore)
  ) {
    return false;
  }

  if ((a.messages ?? []).length !== (b.messages ?? []).length) {
    return false;
  }

  return (a.messages ?? []).every((message, index) => {
    const other = b.messages[index];

    return (
      other &&
      message.id === other.id &&
      message.role === other.role &&
      message.kind === other.kind &&
      message.queuedJobId === other.queuedJobId &&
      message.serverEchoAt === other.serverEchoAt &&
      message.createdAt === other.createdAt &&
      message.text === other.text &&
      (message.label ?? "") === (other.label ?? "") &&
      (message.toolName ?? "") === (other.toolName ?? "") &&
      (message.callId ?? "") === (other.callId ?? "") &&
      (message.status ?? "") === (other.status ?? "") &&
      (message.durationMs ?? 0) === (other.durationMs ?? 0) &&
      (message.voiceNoteUrl ?? "") === (other.voiceNoteUrl ?? "") &&
      (message.voiceNoteMimeType ?? "") === (other.voiceNoteMimeType ?? "") &&
      Boolean(message.isFinal) === Boolean(other.isFinal)
    );
  });
}

function sameChatDetailForQuietRefresh(a: ChatDetail | null, b: ChatDetail) {
  if (!a || a.id !== b.id) {
    return false;
  }

  if (
    a.title !== b.title ||
    a.projectName !== b.projectName ||
    a.projectPath !== b.projectPath
  ) {
    return false;
  }

  if ((a.messages ?? []).length !== (b.messages ?? []).length) {
    return false;
  }

  return (a.messages ?? []).every((message, index) => {
    const other = b.messages[index];

    return (
      other &&
      message.queuedJobId === other.queuedJobId &&
      message.serverEchoAt === other.serverEchoAt &&
      chatMessageStableSignature(message) === chatMessageStableSignature(other)
    );
  });
}

function jobStableSignature(job: CodexRunJob) {
  return [
    job.id,
    job.chatId,
    job.status,
    job.activityUnverified ?? false,
    job.kind ?? "",
    job.queuePosition ?? "",
    job.notBefore ?? "",
    job.capacityRetryOfJobId ?? "",
    job.rateLimitRetryOfJobId ?? "",
    job.createdAt,
    job.promptPreview,
    job.textLength,
    job.startedAt ?? "",
    job.finishedAt ?? "",
    job.exitCode ?? "",
    job.message ?? "",
    job.heartbeat ?? "",
    job.codexTranscript?.message ?? "",
    job.settings?.model ?? "",
    job.settings?.reasoningEffort ?? "",
    job.settings?.speed ?? ""
  ].join("\u001f");
}

function sameJobsForRender(a: CodexRunJob[] | undefined, b: CodexRunJob[]) {
  const current = a ?? [];

  if (current.length !== b.length) {
    return false;
  }

  return current.every((job, index) => jobStableSignature(job) === jobStableSignature(b[index]));
}

function chatMessageStableSignature(message: ChatTranscriptMessage | VisibleChatMessage) {
  return [
    message.role,
    message.kind ?? "",
    message.text,
    message.label ?? "",
    message.toolName ?? "",
    message.callId ?? "",
    message.voiceNoteUrl ?? "",
    message.voiceNoteMimeType ?? "",
    message.isFinal ? "final" : ""
  ].join("\u001f");
}

function formatShortcutInstructions(files: ShortcutInstructionFile[]) {
  return files
    .map((file) => `# ${file.relativePath}\n${file.content.trimEnd()}`)
    .join("\n\n---\n\n");
}

function sameSessionRunsForRender(a: ActiveSessionRun[], b: ActiveSessionRun[]) {
  return (
    a.length === b.length &&
    a.every((run, index) => run.chatId === b[index]?.chatId && run.startedAt === b[index]?.startedAt)
  );
}

function terminalJobEndsSessionRun(job: CodexRunJob, run: ActiveSessionRun) {
  if (job.chatId !== run.chatId || !job.finishedAt || (job.status !== "completed" && job.status !== "failed" && job.status !== "stopped")) {
    return false;
  }

  const finishedMs = Date.parse(job.finishedAt);
  const runStartedMs = Date.parse(run.startedAt);
  return Number.isFinite(finishedMs) && Number.isFinite(runStartedMs) && finishedMs >= runStartedMs;
}

function readCachedActiveJobs(): Record<string, CodexRunJob[]> {
  try {
    const parsed = JSON.parse(localStorage.getItem(activeJobsCacheKey) ?? "{}") as unknown;

    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return {};
    }

    const result: Record<string, CodexRunJob[]> = {};

    for (const [chatId, value] of Object.entries(parsed)) {
      if (!Array.isArray(value)) {
        continue;
      }

      const jobs = value.filter((job): job is CodexRunJob => {
        if (!job || typeof job !== "object") {
          return false;
        }

        const candidate = job as Partial<CodexRunJob>;
        return (
          candidate.chatId === chatId &&
          typeof candidate.id === "string" &&
          typeof candidate.createdAt === "string" &&
          typeof candidate.promptPreview === "string" &&
          (candidate.status === "queued" || candidate.status === "running")
        );
      });

      if (jobs.length) {
        result[chatId] = sortJobsForChat(jobs.map(job => ({...job, activityUnverified:true}))).slice(0, 8);
      }
    }

    return result;
  } catch {
    return {};
  }
}

function writeCachedActiveJobs(chatJobs: Record<string, CodexRunJob[]>, recentJobs: CodexRunJob[] = []) {
  const result: Record<string, CodexRunJob[]> = {};
  const addJob = (job: CodexRunJob) => {
    if (!isActiveJob(job)) {
      return;
    }

    result[job.chatId] = mergeJobsForChat(result[job.chatId] ?? [], [job]).filter(isActiveJob).slice(0, 8);
  };

  for (const job of confirmedActiveJobVersions([...Object.values(chatJobs).flat(), ...recentJobs])) {
    addJob(job);
  }

  try {
    localStorage.setItem(activeJobsCacheKey, JSON.stringify(result));
  } catch {
    return;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object";
}

function isCachedChatDetail(value: unknown): value is ChatDetail {
  return (
    isRecord(value) &&
    typeof value.id === "string" &&
    typeof value.title === "string" &&
    typeof value.projectName === "string" &&
    typeof value.projectPath === "string" &&
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string" &&
    Array.isArray(value.messages)
  );
}

function cachedAtMs(value: string) {
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function cachedChatMode(item: CachedChatHistory): ChatMessageViewMode {
  return isChatMessageViewMode(item.mode) ? item.mode : defaultChatMessageViewMode;
}

function cachedChatCanSatisfyMode(item: CachedChatHistory, mode: ChatMessageViewMode) {
  const cachedMode = cachedChatMode(item);

  return cachedMode === mode || (cachedMode === "codex" && mode === "final") || (cachedMode === "final" && mode === "codex");
}

function readCachedChatHistories(): CachedChatHistory[] {
  try {
    const raw = localStorage.getItem(chatHistoryCacheKey) ?? "[]";

    if (raw.length > maxCachedChatStorageBytes) {
      localStorage.removeItem(chatHistoryCacheKey);
      return [];
    }

    const parsed = JSON.parse(raw);

    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed
      .filter(
        (item): item is CachedChatHistory =>
          isRecord(item) && isCachedChatDetail(item.chat) && typeof item.cachedAt === "string"
      )
      // Legacy cache entries used the same ID for confirmed echoes and
      // unconfirmed local prompts. Rehydrate those from history/job receipts.
      .map(item => ({ ...item, chat: { ...item.chat, messages: item.chat.messages.filter(message => !isOptimisticPromptMessage(message)) } }))
      .sort((a, b) => cachedAtMs(b.cachedAt) - cachedAtMs(a.cachedAt))
      .slice(0, maxCachedChatHistories);
  } catch {
    return [];
  }
}

function getCachedChatHistory(chatId: string, mode: ChatMessageViewMode = defaultChatMessageViewMode) {
  return readCachedChatHistories().find((item) => item.chat.id === chatId && cachedChatCanSatisfyMode(item, mode))?.chat ?? null;
}

function newestCachedChatHistory() {
  return readCachedChatHistories()[0]?.chat ?? null;
}

function trimCachedMessage(message: ChatTranscriptMessage): ChatTranscriptMessage {
  const text =
    message.text.length > maxCachedMessageTextLength
      ? `${message.text.slice(0, maxCachedMessageTextLength)}\n\n[Cached preview truncated. Refresh this chat for the full message.]`
      : message.text;

  return {
    ...message,
    text,
    voiceNoteUrl: undefined,
    voiceNoteMimeType: undefined
  };
}

function cacheableChatDetail(chat: ChatDetail): ChatDetail {
  const cacheable: ChatDetail = {
    ...chat,
    lastPrompt: chat.lastPrompt
      ? {
          ...chat.lastPrompt,
          text:
            chat.lastPrompt.text.length > maxCachedMessageTextLength
              ? `${chat.lastPrompt.text.slice(0, maxCachedMessageTextLength)}\n\n[Cached preview truncated. Refresh this chat for the full prompt.]`
              : chat.lastPrompt.text
        }
      : null,
    lastResponse: chat.lastResponse
      ? {
          ...chat.lastResponse,
          text:
            chat.lastResponse.text.length > maxCachedMessageTextLength
              ? `${chat.lastResponse.text.slice(0, maxCachedMessageTextLength)}\n\n[Cached preview truncated. Refresh this chat for the full response.]`
              : chat.lastResponse.text
        }
      : null,
    messages: (chat.messages ?? [])
      .filter((message) => !isOptimisticVoiceNoteMessage(message) && !isOptimisticPromptMessage(message) && !message.queuedJobId)
      .slice(-20)
      .map(trimCachedMessage)
  };

  let serialized = JSON.stringify(cacheable);

  if (serialized.length <= maxCachedChatBytes) {
    return cacheable;
  }

  const compact = {
    ...cacheable,
    messages: cacheable.messages.slice(-8)
  };
  serialized = JSON.stringify(compact);

  if (serialized.length <= maxCachedChatBytes) {
    return compact;
  }

  return {
    ...compact,
    messages: compact.messages.slice(-4).map((message) => ({
      ...message,
      text:
        message.text.length > 4000
          ? `${message.text.slice(0, 4000)}\n\n[Cached preview truncated. Refresh this chat for the full message.]`
          : message.text
    }))
  };
}

function cleanupLegacyChatHistoryCache() {
  try {
    for (const key of legacyChatHistoryCacheKeys) {
      localStorage.removeItem(key);
    }
  } catch {
    return;
  }
}

function readStoredSelectedChatId() {
  try {
    const value = localStorage.getItem(selectedChatIdKey)?.trim();
    return value || null;
  } catch {
    return null;
  }
}

function rememberSelectedChatId(chatId: string | null) {
  try {
    if (isTemporaryChatId(chatId)) {
      return;
    }

    if (chatId) {
      localStorage.setItem(selectedChatIdKey, chatId);
      return;
    }

    localStorage.removeItem(selectedChatIdKey);
  } catch {
    return;
  }
}

function rememberCachedChatHistory(chat: ChatDetail, mode: ChatMessageViewMode = defaultChatMessageViewMode) {
  const cacheableChat = cacheableChatDetail(chat);
  let next = [
    { chat: cacheableChat, mode, cachedAt: new Date().toISOString() },
    ...readCachedChatHistories().filter((item) => !(item.chat.id === chat.id && cachedChatMode(item) === mode))
  ]
    .sort((a, b) => cachedAtMs(b.cachedAt) - cachedAtMs(a.cachedAt))
    .slice(0, maxCachedChatHistories);

  try {
    while (next.length > 1 && JSON.stringify(next).length > maxCachedChatStorageBytes) {
      next = next.slice(0, -1);
    }

    localStorage.setItem(chatHistoryCacheKey, JSON.stringify(next));
  } catch {
    try {
      localStorage.setItem(chatHistoryCacheKey, JSON.stringify(next.slice(0, Math.floor(maxCachedChatHistories / 2))));
    } catch {
      return;
    }
  }
}

function removeCachedChatHistory(chatId: string) {
  try {
    localStorage.setItem(
      chatHistoryCacheKey,
      JSON.stringify(readCachedChatHistories().filter((item) => item.chat.id !== chatId))
    );
  } catch {
    return;
  }
}

function summaryFromChat(chat: ChatDetail): ChatSummary {
  return {
    id: chat.id,
    title: chat.title,
    projectName: chat.projectName,
    projectPath: chat.projectPath,
    createdAt: chat.createdAt,
    updatedAt: chat.updatedAt,
    lastPromptPreview: previewText(chat.lastPrompt?.text ?? "", "No prompt yet"),
    lastResponsePreview: previewText(chat.lastResponse?.text ?? "", "No response yet"),
    hasResponse: chat.hasResponse
  };
}

function chatIndexContainsChat(index: ChatIndex, chatId: string) {
  return index.projects.some((project) => project.chats.some((chat) => chat.id === chatId));
}

function composerShouldExpand(element: HTMLElement) {
  const styles = window.getComputedStyle(element);
  const minHeight = Number.parseFloat(styles.minHeight) || 44;

  return element.scrollHeight > minHeight + 6 || Boolean(element.textContent?.includes("\n"));
}

function rawTextFromComposerEditor(element: HTMLElement) {
  return composerDOMSnapshot(element).text;
}

function syncComposerEditorText(element: HTMLElement, text: string) {
  const currentText = rawTextFromComposerEditor(element);
  if (currentText === text) {
    return;
  }

  const onlyChild = element.childNodes.length === 1 ? element.firstChild : null;
  if (onlyChild instanceof Text) {
    const nodeText = onlyChild.data;
    let prefixLength = 0;
    const sharedLength = Math.min(nodeText.length, text.length);
    while (prefixLength < sharedLength && nodeText[prefixLength] === text[prefixLength]) {
      prefixLength += 1;
    }

    let oldSuffixStart = nodeText.length;
    let newSuffixStart = text.length;
    while (
      oldSuffixStart > prefixLength &&
      newSuffixStart > prefixLength &&
      nodeText[oldSuffixStart - 1] === text[newSuffixStart - 1]
    ) {
      oldSuffixStart -= 1;
      newSuffixStart -= 1;
    }

    onlyChild.replaceData(
      prefixLength,
      oldSuffixStart - prefixLength,
      text.slice(prefixLength, newSuffixStart)
    );
    return;
  }

  element.textContent = text;
}

function promptWithUploadedFiles(text: string, files: UploadedPromptFile[]) {
  const baseText = text.trimEnd() || "Please review the attached file(s).";

  if (!files.length) {
    return baseText;
  }

  const fileLines = files
    .map((file, index) => `${index + 1}. ${file.originalName} (${formatBytes(file.size)})\n   ${file.path}`)
    .join("\n");

  return `${baseText}\n\nAttached files saved on the target laptop:\n${fileLines}\n\nUse these local file paths when working on this request.`;
}

async function readJsonResponse<T>(response: Response, fallbackMessage: string): Promise<T & { message?: string }> {
  const contentType = response.headers.get("content-type") ?? "";
  const text = await response.text();

  if (!contentType.toLowerCase().includes("application/json")) {
    const htmlHint = text.trimStart().startsWith("<") ? " The server returned an HTML page instead of API JSON." : "";
    throw new Error(`${fallbackMessage}.${htmlHint}`);
  }

  try {
    return JSON.parse(text) as T & { message?: string };
  } catch {
    throw new Error(`${fallbackMessage}. The API response was not valid JSON.`);
  }
}

function urlBase64ToUint8Array(value: string) {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = `${value}${padding}`.replace(/-/g, "+").replace(/_/g, "/");
  const raw = window.atob(base64);
  const output = new Uint8Array(raw.length);

  for (let index = 0; index < raw.length; index += 1) {
    output[index] = raw.charCodeAt(index);
  }

  return output;
}

function supportsServiceWorkerNotifications() {
  return "serviceWorker" in navigator && "Notification" in window;
}

function supportsPushNotifications() {
  return supportsServiceWorkerNotifications() && "PushManager" in window;
}

function pushKeysMatch(existingKey: ArrayBuffer | null, publicKey: string) {
  if (!existingKey) {
    return true;
  }

  const existing = new Uint8Array(existingKey);
  const expected = urlBase64ToUint8Array(publicKey);

  if (existing.length !== expected.length) {
    return false;
  }

  return existing.every((value, index) => value === expected[index]);
}

async function getFreshPushSubscription(registration: ServiceWorkerRegistration, publicKey: string) {
  let subscription = await registration.pushManager.getSubscription();

  if (subscription && !pushKeysMatch(subscription.options.applicationServerKey, publicKey)) {
    await subscription.unsubscribe();
    subscription = null;
  }

  return subscription;
}

function projectNameFromPath(projectPath: string) {
  const parts = projectPath.split(/[\\/]/).filter(Boolean);
  return parts.at(-1) || "Codex";
}

function completionNotificationCopy(
  job: CodexRunJob,
  chat?: Pick<ChatDetail, "projectName" | "title"> | null
) {
  return notificationCopy(job, job.status === "completed" ? "completed" : "failed", { projectName: chat?.projectName, chatName: chat?.title });
}

function notificationLabel(status: RemoteNotificationState) {
  if (status === "enabled") {
    return "Notify on";
  }

  if (status === "local") {
    return "Local notify";
  }

  if (status === "denied") {
    return "Notify blocked";
  }

  if (status === "unsupported") {
    return "No notify";
  }

  return "Notify";
}

function isActiveJob(job: CodexRunJob | undefined) {
  return isConfirmedActiveJob(job);
}

function sortJobsForChat(jobs: CodexRunJob[]) {
  const activeRank: Record<CodexRunJob["status"], number> = {
    running: 0,
    queued: 1,
    failed: 2,
    stopped: 3,
    steered: 4,
    completed: 4
  };

  return [...jobs].sort((a, b) => {
    const aActive = isActiveJob(a);
    const bActive = isActiveJob(b);

    if (aActive !== bActive) {
      return aActive ? -1 : 1;
    }

    if (aActive && bActive) {
      const statusDelta = activeRank[a.status] - activeRank[b.status];
      if (statusDelta !== 0) {
        return statusDelta;
      }

      return (a.queuePosition ?? 0) - (b.queuePosition ?? 0) || Date.parse(a.createdAt) - Date.parse(b.createdAt);
    }

    return Date.parse(b.createdAt) - Date.parse(a.createdAt);
  });
}

function mergeJobsForChat(current: CodexRunJob[], incoming: CodexRunJob[]) {
  const merged = new Map(current.map((job) => [job.id, job]));

  for (const job of incoming) {
    merged.set(job.id, preferredJobVersion(merged.get(job.id), { ...merged.get(job.id), ...job, activityUnverified: job.activityUnverified === true }));
  }

  return keepRecentChatJobs([...merged.values()]);
}

function keepRecentChatJobs(jobs: CodexRunJob[]) {
  // Reordering needs the complete pending queue, including queues longer than the history limit.
  return sortJobsForChat(jobs).filter((job, index) => isActiveJob(job) || index < 40);
}

function jobStatusLabel(job: CodexRunJob) {
  if (job.status === "steered") return "Steered";
  if (job.steeringState === "sending") return "Sending steering";
  if (job.steeringState === "uncertain") return "Delivery unconfirmed";
  if (job.status === "queued") {
    return job.queuePosition ? `Queued #${job.queuePosition}` : "Queued";
  }

  if (job.status === "running") {
    return "Running";
  }

  if (job.status === "failed") {
    return "Failed";
  }

  if (job.status === "stopped") {
    return "Stopped";
  }

  return "Completed";
}

function jobDetailText(job: CodexRunJob) {
  if (job.status === "stopped") {
    return job.message ?? "Stopped from the remote for this chat.";
  }

  if (job.status === "failed" && job.message) {
    return job.message;
  }

  if (job.status === "completed" && job.codexTranscript?.message) {
    return job.codexTranscript.message;
  }

  if (job.codexTranscript?.message) {
    return job.codexTranscript.message;
  }

  if (job.message) {
    return job.message;
  }

  return job.status === "queued" ? "Waiting for the target laptop." : "No status details yet.";
}

function jobRunSettingsLabel(job: CodexRunJob, options: CodexRunSettingsOptions | undefined) {
  if (!job.settings?.model && !job.settings?.reasoningEffort) {
    return "";
  }

  const modelLabel = job.settings?.model
    ? options?.modelCapabilities?.[job.settings.model]?.label ?? settingLabel(job.settings.model)
    : "Default";
  const reasoningLabel = job.settings?.reasoningEffort ? settingLabel(job.settings.reasoningEffort) : "Default";
  const speedLabel = job.settings?.speed === "priority" ? "Fast" : job.settings?.speed === "default" ? "Standard" : "Speed unknown";
  return `${modelLabel} · ${reasoningLabel} · ${speedLabel}`;
}

function deliveryLabel(state: BridgeState | null) {
  if (state?.runner.mode === "codex-cli" || state?.bridge.promptDelivery === "cli") {
    return "session-send";
  }

  return state?.runner.mode ?? state?.bridge.mode ?? "ready";
}

const localImageExtensions = /\.(?:png|jpe?g|gif|webp|bmp)$/i;
const localTextFileExtensions = /\.(?:md|markdown|txt|log|json|jsonl|ya?ml|toml|ini|csv|tsv)(?::\d+(?::\d+)?)?$/i;
const localPdfFileExtensions = /\.pdf(?::\d+(?::\d+)?)?$/i;
const localDownloadableFileExtensions = /\.(?:[a-z0-9][a-z0-9_-]{0,15})(?::\d+(?::\d+)?)?$/i;
const localImageLinePattern = /^((?:[a-zA-Z]:[\\/]|\\\\|\/).+\.(?:png|jpe?g|gif|webp|bmp))$/i;
const markdownWindowsImagePattern = /(!\[[^\]]*\]\()([a-zA-Z]:\\[^)\n]+\.(?:png|jpe?g|gif|webp|bmp))(\))/gi;

function normalizeImagePathForMarkdown(value: string) {
  return value.replace(/\\/g, "/");
}

function markdownImageDestination(value: string) {
  const normalized = normalizeImagePathForMarkdown(value);

  return /[\s()<>]/.test(normalized) ? `<${normalized.replace(/>/g, "%3E")}>` : normalized;
}

function normalizeScreenshotMarkdown(value: string) {
  const withNormalizedImageLinks = value.replace(markdownWindowsImagePattern, (_match, open: string, imagePath: string, close: string) => {
    return `${open}${markdownImageDestination(imagePath)}${close}`;
  });

  const lines = withNormalizedImageLinks.split(/\r?\n/);
  const output: string[] = [];

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const trimmed = line.trim();
    const nextLine = lines[index + 1];
    const nextPath = nextLine?.trim().match(localImageLinePattern)?.[1];
    const attachment = trimmed.match(/^(\d+\.\s+)(.+?)(\s+\([^)]*\))$/);

    if (attachment && nextPath) {
      const indent = line.slice(0, line.indexOf(trimmed));
      output.push(`${indent}${attachment[1]}[${attachment[2]}](${markdownImageDestination(nextPath)})${attachment[3]}`);
      index += 1;
      continue;
    }

    if (!trimmed || /!?\[[^\]]*\]\([^)]*\)/.test(trimmed)) {
      output.push(line);
      continue;
    }

    const imagePath = trimmed.match(localImageLinePattern)?.[1];

    if (!imagePath) {
      output.push(line);
      continue;
    }

    const indent = line.slice(0, line.indexOf(trimmed));
    output.push(`${indent}[View screenshot](${markdownImageDestination(imagePath)})`);
  }

  return output.join("\n");
}

function localImagePathFromSrc(src: string | undefined, basePath?: string) {
  if (!src) {
    return null;
  }

  let value = src.trim();

  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value) && !/^[a-zA-Z]:[\\/]/.test(value) && !value.startsWith("file://")) {
    return null;
  }

  try {
    value = decodeURIComponent(value);
  } catch {
    try {
      value = decodeURI(value);
    } catch {
      return null;
    }
  }

  if (value.startsWith("file://")) {
    try {
      const url = new URL(value);
      value = url.pathname;
    } catch {
      value = value.replace(/^file:\/+/i, "");
    }
  }

  value = value.replace(/\\/g, "/");

  if (/^\/[a-zA-Z]:\//.test(value)) {
    value = value.slice(1);
  }

  if (!localImageExtensions.test(value)) {
    return null;
  }

  if (/^(?:[a-zA-Z]:\/|\/\/|\/)/.test(value)) {
    return value;
  }

  if (!basePath?.trim()) {
    return null;
  }

  return `${basePath.replace(/\\/g, "/").replace(/\/+$/, "")}/${value.replace(/^\.?\//, "")}`;
}

function localTextFilePathFromHref(href: string | undefined, basePath?: string) {
  if (!href) {
    return null;
  }

  let value = href.trim();

  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value) && !/^[a-zA-Z]:[\\/]/.test(value) && !value.startsWith("file://")) {
    return null;
  }

  try {
    value = decodeURIComponent(value);
  } catch {
    try {
      value = decodeURI(value);
    } catch {
      return null;
    }
  }

  if (value.startsWith("file://")) {
    try {
      const url = new URL(value);
      value = url.pathname;
    } catch {
      value = value.replace(/^file:\/+/i, "");
    }
  }

  value = value.replace(/\\/g, "/");

  if (/^\/[a-zA-Z]:\//.test(value)) {
    value = value.slice(1);
  }

  if (!localTextFileExtensions.test(value)) {
    return null;
  }

  if (/^(?:[a-zA-Z]:\/|\/\/|\/)/.test(value)) {
    return value;
  }

  if (!basePath?.trim()) {
    return null;
  }

  return `${basePath.replace(/\\/g, "/").replace(/\/+$/, "")}/${value.replace(/^\.?\//, "")}`;
}

function localDownloadFilePathFromHref(href: string | undefined, basePath?: string) {
  if (!href) {
    return null;
  }

  let value = href.trim();

  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(value) && !/^[a-zA-Z]:[\\/]/.test(value) && !value.startsWith("file://")) {
    return null;
  }

  try {
    value = decodeURIComponent(value);
  } catch {
    try {
      value = decodeURI(value);
    } catch {
      return null;
    }
  }

  if (value.startsWith("file://")) {
    try {
      const url = new URL(value);
      value = url.pathname;
    } catch {
      value = value.replace(/^file:\/+/i, "");
    }
  }

  value = value.replace(/\\/g, "/");

  if (/^\/[a-zA-Z]:\//.test(value)) {
    value = value.slice(1);
  }

  if (!localDownloadableFileExtensions.test(value)) {
    return null;
  }

  if (/^(?:[a-zA-Z]:\/|\/\/|\/)/.test(value)) {
    return value;
  }

  if (!basePath?.trim()) {
    return null;
  }

  return `${basePath.replace(/\\/g, "/").replace(/\/+$/, "")}/${value.replace(/^\.?\//, "")}`;
}

function localPdfFilePathFromHref(href: string | undefined, basePath?: string) {
  const localPath = localDownloadFilePathFromHref(href, basePath);

  if (!localPath || !localPdfFileExtensions.test(localPath)) {
    return null;
  }

  return localPath;
}

function localFileLabel(filePath: string, fallback: string) {
  const withoutLine = filePath.replace(/:\d+(?::\d+)?$/, "");
  const name = withoutLine.split(/[\\/]/).filter(Boolean).at(-1);

  return fallback.trim() || name || filePath;
}

function localFileDownloadName(filePath: string, fallback: string, extension?: string) {
  const withoutLine = filePath.replace(/:\d+(?::\d+)?$/, "");
  const pathName = withoutLine.split(/[\\/]/).filter(Boolean).at(-1);
  const rawName = pathName || fallback.trim() || "download";
  const safeName = rawName.replace(/[<>:"/\\|?*\x00-\x1F]/g, "_");

  if (extension && !safeName.toLowerCase().endsWith(extension.toLowerCase())) {
    return `${safeName}${extension}`;
  }

  return safeName;
}

function localDownloadUrl(filePath: string, token: string, disposition: "inline" | "attachment" = "attachment") {
  const params = new URLSearchParams({ path: filePath, disposition });

  if (token) {
    params.set("token", token);
  }

  return `/api/local-download?${params.toString()}`;
}

function markdownUrlTransform(url: string) {
  if (localImagePathFromSrc(url) || localTextFilePathFromHref(url) || localDownloadFilePathFromHref(url)) {
    return url;
  }

  return defaultUrlTransform(url);
}

function AuthenticatedImage({
  src,
  alt,
  token,
  basePath
}: {
  src: string | undefined;
  alt: string | undefined;
  token: string;
  basePath?: string;
}) {
  const localPath = useMemo(() => localImagePathFromSrc(src, basePath), [basePath, src]);
  const [failed, setFailed] = useState(false);
  const imageUrl = useMemo(() => {
    if (!localPath) {
      return src;
    }

    const params = new URLSearchParams({ path: localPath });

    if (token) {
      params.set("token", token);
    }

    return `/api/local-image?${params.toString()}`;
  }, [localPath, src, token]);

  useEffect(() => {
    setFailed(false);
  }, [imageUrl]);

  if (!localPath) {
    return <img className="chat-image" src={imageUrl} alt={alt || "Image"} loading="lazy" />;
  }

  if (failed) {
    return <span className="image-placeholder">Image unavailable</span>;
  }

  return <img className="chat-image" src={imageUrl} alt={alt || "Image"} loading="lazy" onError={() => setFailed(true)} />;
}

function LocalImageAttachment({
  href,
  label,
  token,
  basePath
}: {
  href: string | undefined;
  label: ReactNode;
  token: string;
  basePath?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <span className="image-attachment">
      <button className="image-attachment-toggle" type="button" onClick={() => setOpen((current) => !current)}>
        {label}
      </button>
      {open ? <AuthenticatedImage src={href} alt={typeof label === "string" ? label : "Screenshot"} token={token} basePath={basePath} /> : null}
    </span>
  );
}

function LocalFileDownload({
  filePath,
  label,
  token
}: {
  filePath: string;
  label: ReactNode;
  token: string;
}) {
  const href = useMemo(() => localDownloadUrl(filePath, token, "attachment"), [filePath, token]);

  return (
    <a className="markdown-file-link local-file-download" href={href} download={localFileDownloadName(filePath, textFromReactNode(label))}>
      {label}
    </a>
  );
}

function textFromReactNode(node: ReactNode): string {
  if (typeof node === "string" || typeof node === "number") {
    return String(node);
  }

  if (Array.isArray(node)) {
    return node.map(textFromReactNode).join("");
  }

  if (isValidElement<{ children?: ReactNode }>(node)) {
    return textFromReactNode(node.props.children);
  }

  return "";
}

function CopyButton({
  text,
  label,
  className = "copy-button"
}: {
  text: string;
  label: string;
  className?: string;
}) {
  const [copied, setCopied] = useState(false);

  const copy = useCallback(async () => {
    if (!text) {
      return;
    }

    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } catch {
      setCopied(false);
    }
  }, [text]);

  return (
    <button className={className} type="button" onClick={copy} aria-label={label} title={label}>
      {copied ? <CheckCircle2 size={14} /> : <Copy size={14} />}
    </button>
  );
}

export const FormattedMessage = memo(function FormattedMessage({
  text,
  emptyText,
  token,
  basePath,
  onOpenLocalTextFile,
  onOpenLocalPdfFile
}: {
  text: string | undefined;
  emptyText: string;
  token: string;
  basePath?: string;
  onOpenLocalTextFile?: (filePath: string, label: string) => void;
  onOpenLocalPdfFile?: (filePath: string, label: string) => void;
}) {
  if (!text?.trim()) {
    return <div className="message-empty">{emptyText}</div>;
  }

  return (
    <div className="message-markdown" dir="auto">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, messageHtmlSchema]]}
        urlTransform={markdownUrlTransform}
        components={{
          p: ({ node: _node, dir, ...props }) => <p dir={dir ?? "auto"} {...props} />,
          h1: ({ node: _node, dir, ...props }) => <h1 dir={dir ?? "auto"} {...props} />,
          h2: ({ node: _node, dir, ...props }) => <h2 dir={dir ?? "auto"} {...props} />,
          h3: ({ node: _node, dir, ...props }) => <h3 dir={dir ?? "auto"} {...props} />,
          h4: ({ node: _node, dir, ...props }) => <h4 dir={dir ?? "auto"} {...props} />,
          h5: ({ node: _node, dir, ...props }) => <h5 dir={dir ?? "auto"} {...props} />,
          h6: ({ node: _node, dir, ...props }) => <h6 dir={dir ?? "auto"} {...props} />,
          li: ({ node: _node, dir, ...props }) => <li dir={dir ?? "auto"} {...props} />,
          blockquote: ({ node: _node, dir, ...props }) => <blockquote dir={dir ?? "auto"} {...props} />,
          td: ({ node: _node, dir, ...props }) => <td dir={dir ?? "auto"} {...props} />,
          th: ({ node: _node, dir, ...props }) => <th dir={dir ?? "auto"} {...props} />,
          a: ({ children, href }) => {
            const localImagePath = localImagePathFromSrc(href, basePath);
            const localTextFilePath = localTextFilePathFromHref(href, basePath);
            const localPdfFilePath = localPdfFilePathFromHref(href, basePath);
            const localDownloadFilePath = localDownloadFilePathFromHref(href, basePath);
            const label = textFromReactNode(children);

            if (localDownloadFilePath && isAudioFile(localDownloadFilePath)) {
              return <AudioFilePlayer key={localDownloadFilePath}
                src={localDownloadUrl(localDownloadFilePath, token, "inline")}
                downloadUrl={localDownloadUrl(localDownloadFilePath, token)}
                label={localFileLabel(localDownloadFilePath, label)} />;
            }
            if (href && /^https?:\/\//i.test(href) && isAudioFile(href)) {
              return <AudioFilePlayer key={href} src={href} downloadUrl={href} label={label || "Audio file"} />;
            }

            return localImagePath ? (
              <LocalImageAttachment href={href} label={children} token={token} basePath={basePath} />
            ) : localTextFilePath && onOpenLocalTextFile ? (
              <button
                className="markdown-file-link"
                type="button"
                onClick={() => onOpenLocalTextFile(localTextFilePath, localFileLabel(localTextFilePath, label))}
              >
                {children}
              </button>
            ) : localPdfFilePath && onOpenLocalPdfFile ? (
              <button
                className="markdown-file-link"
                type="button"
                onClick={() => onOpenLocalPdfFile(localPdfFilePath, localFileLabel(localPdfFilePath, label))}
              >
                {children}
              </button>
            ) : localDownloadFilePath ? (
              <LocalFileDownload filePath={localDownloadFilePath} label={children} token={token} />
            ) : (
              <a href={href} target="_blank" rel="noreferrer">
                {children}
              </a>
            );
          },
          img: ({ src, alt }) =>
            localImagePathFromSrc(src, basePath) ? (
              <LocalImageAttachment href={src} label={alt || "Screenshot"} token={token} basePath={basePath} />
            ) : (
              <AuthenticatedImage src={src} alt={alt} token={token} basePath={basePath} />
            ),
          pre: ({ children }) => (
            <div className="code-block">
              <CopyButton className="code-copy-button" text={textFromReactNode(children).trimEnd()} label="Copy code" />
              <pre>{children}</pre>
            </div>
            )
        }}
      >
        {normalizeScreenshotMarkdown(text)}
      </ReactMarkdown>
    </div>
  );
});

function VoiceNotePlayer({ message }: { message: VisibleChatMessage }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);

  if (!message.voiceNoteUrl) {
    return <div className="message-empty">Voice note unavailable.</div>;
  }

  const togglePlayback = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (audio.paused) void audio.play();
    else audio.pause();
  };

  const seek = (value: string) => {
    const audio = audioRef.current;
    if (!audio) return;
    const nextTime = Number(value);
    audio.currentTime = nextTime;
    setCurrentTime(nextTime);
  };

  const progress = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;

  return (
    <div className="voice-note-player">
      <audio
        ref={audioRef}
        src={message.voiceNoteUrl}
        preload="metadata"
        onLoadedMetadata={(event) => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
        onDurationChange={(event) => setDuration(Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0)}
        onTimeUpdate={(event) => setCurrentTime(event.currentTarget.currentTime)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={(event) => {
          event.currentTarget.currentTime = 0;
          setPlaying(false);
          setCurrentTime(0);
        }}
      />
      <button
        className="voice-note-play-button"
        type="button"
        onClick={togglePlayback}
        aria-label={playing ? "Pause voice recording" : "Play voice recording"}
        title={playing ? "Pause" : "Play"}
      >
        {playing ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
      </button>
      <input
        className="voice-note-progress"
        type="range"
        min="0"
        max={Math.max(duration, 0.01)}
        step="0.01"
        value={Math.min(currentTime, Math.max(duration, 0.01))}
        onChange={(event) => seek(event.currentTarget.value)}
        aria-label="Voice recording position"
        style={{ "--voice-progress": `${progress}%` } as CSSProperties}
      />
    </div>
  );
}

function DictationWaveform({ processing, barsRef }: { processing: boolean; barsRef?: Ref<HTMLDivElement> }) {
  return (
    <div className={`dictation-waveform ${processing ? "is-processing" : ""}`} aria-live="polite">
      <span>{processing ? "Processing" : "Recording"}</span>
      <div className="dictation-bars" aria-hidden="true" ref={barsRef}>
        {Array.from({ length: 22 }, (_value, index) => {
          const barHeight = 8 + (index % 7) * 3;

          return <i key={index} style={{ "--bar-index": index, "--bar-height": `${barHeight}px` } as CSSProperties} />;
        })}
      </div>
    </div>
  );
}

type CustomKeyboardMode = "letters" | "numbers" | "symbols";
type KeyboardTraceData = {
  phase: string;
  [key: string]: string | number | boolean | null | undefined;
};
type KeyboardTraceEvent = KeyboardTraceData & {
  sequence: number;
  capturedAt: number;
  chatId: string | null;
};
const keyboardTraceStorageKey = "ios-keyboard-trace-pending-v1";

function readPendingKeyboardTrace() {
  try {
    const parsed = JSON.parse(localStorage.getItem(keyboardTraceStorageKey) ?? "[]");
    return Array.isArray(parsed) ? (parsed.slice(-1000) as KeyboardTraceEvent[]) : [];
  } catch {
    return [];
  }
}

const customKeyboardExitDurationMs = 240;
const customKeyboardTapSlopPx = 10;
const customKeyboardDraftSyncDelayMs = 750;

function browserSelectionInsideComposer(editor: HTMLDivElement) {
  return composerDOMSelection(editor);
}

function selectionInsideComposer(editor: HTMLDivElement, fallback: TextSelection) {
  return (
    browserSelectionInsideComposer(editor) ??
    normalizeTextSelection(rawTextFromComposerEditor(editor), fallback)
  );
}

function scrollComposerCaretIntoView(editor: HTMLDivElement, text: string, selection: TextSelection) {
  if (editor.scrollHeight <= editor.clientHeight) {
    return;
  }

  const normalized = normalizeTextSelection(text, selection);
  if (normalized.start === normalized.end && normalized.end === text.length) {
    // A collapsed range immediately after a trailing newline has no reliable
    // client rect in iOS WebKit. Following the end explicitly keeps new lines visible.
    editor.scrollTop = editor.scrollHeight;
    return;
  }

  const browserSelection = window.getSelection();
  if (!browserSelection?.rangeCount) {
    return;
  }

  const range = browserSelection.getRangeAt(0);
  if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) {
    return;
  }

  const caretRect = range.getBoundingClientRect();
  const editorRect = editor.getBoundingClientRect();
  const inset = 6;
  if (caretRect.bottom > editorRect.bottom - inset) {
    editor.scrollTop += caretRect.bottom - editorRect.bottom + inset;
  } else if (caretRect.top < editorRect.top + inset) {
    editor.scrollTop -= editorRect.top + inset - caretRect.top;
  }
}

function restoreComposerSelection(editor: HTMLDivElement, text: string, selection: TextSelection) {
  if (document.activeElement !== editor) {
    editor.focus({ preventScroll: true });
  }

  const normalized = normalizeTextSelection(text, selection);
  const browserSelection = window.getSelection();
  if (!browserSelection) {
    return normalized;
  }

  const range = document.createRange();
  const snapshot = composerDOMSnapshot(editor);
  const start = snapshot.pointAt(normalized.start);
  const end = snapshot.pointAt(normalized.end);
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);

  browserSelection.removeAllRanges();
  browserSelection.addRange(range);
  scrollComposerCaretIntoView(editor, text, normalized);
  return normalized;
}

function applyComposerMutation(editor: HTMLDivElement, text: string, selection: TextSelection) {
  syncComposerEditorText(editor, text);
  return restoreComposerSelection(editor, text, selection);
}

function patchComposerInsertion(
  editor: HTMLDivElement,
  currentText: string,
  selection: TextSelection,
  insertedText: string,
  expectedText: string
) {
  const textNode = editor.childNodes.length === 1 && editor.firstChild instanceof Text ? editor.firstChild : null;
  if (!textNode || textNode.length !== currentText.length) {
    syncComposerEditorText(editor, expectedText);
    return false;
  }

  const normalized = normalizeTextSelection(currentText, selection);
  textNode.replaceData(normalized.start, normalized.end - normalized.start, insertedText);
  return textNode.length === expectedText.length;
}

function patchComposerDeletion(
  editor: HTMLDivElement,
  currentText: string,
  selection: TextSelection,
  mutation: { text: string; selection: TextSelection }
) {
  const textNode = editor.childNodes.length === 1 && editor.firstChild instanceof Text ? editor.firstChild : null;
  if (!textNode || textNode.length !== currentText.length) {
    syncComposerEditorText(editor, mutation.text);
    return false;
  }

  const normalized = normalizeTextSelection(currentText, selection);
  const deleteFrom = mutation.selection.start;
  textNode.replaceData(deleteFrom, normalized.end - deleteFrom, "");
  return textNode.length === mutation.text.length;
}

function insertIntoComposer(editor: HTMLDivElement, text: string, fallback: TextSelection) {
  const currentText = rawTextFromComposerEditor(editor);
  const mutation = insertTextAtSelection(currentText, fallback, text);
  return applyComposerMutation(editor, mutation.text, mutation.selection);
}

function deleteFromComposer(editor: HTMLDivElement, fallback: TextSelection) {
  const currentText = rawTextFromComposerEditor(editor);
  const mutation = deleteTextBackward(currentText, fallback);
  return applyComposerMutation(editor, mutation.text, mutation.selection);
}

const customKeyboardRows: Record<CustomKeyboardMode, string[][]> = {
  letters: [
    [..."qwertyuiop"],
    [..."asdfghjkl"],
    [..."zxcvbnm"]
  ],
  numbers: [
    [..."1234567890"],
    ["-", "/", ":", ";", "(", ")", "$", "&", "@", '"'],
    [".", ",", "?", "!", "'"]
  ],
  symbols: [
    ["[", "]", "{", "}", "#", "%", "^", "*", "+", "="],
    ["_", "\\", "|", "~", "<", ">", "`"],
    [".", ",", "?", "!", "'", '"']
  ]
};

const CustomKeyboard = memo(function CustomKeyboard({
  autoShifted,
  onText,
  onBackspace,
  onRequestComposerFocus,
  onTrace,
  onClose
}: {
  autoShifted: boolean;
  onText: (text: string) => boolean | undefined;
  onBackspace: () => boolean | undefined;
  onRequestComposerFocus: () => void;
  onTrace: (event: KeyboardTraceData) => void;
  onClose: () => void;
}) {
  const keyboardRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<CustomKeyboardMode>("letters");
  const [shifted, setShifted] = useState(false);
  const [automaticShifted, setAutomaticShifted] = useState(autoShifted);
  const modeRef = useRef<CustomKeyboardMode>(mode);
  const shiftedRef = useRef(shifted);
  const automaticShiftedRef = useRef(automaticShifted);
  const backspaceDelayRef = useRef<number | undefined>(undefined);
  const backspaceRepeatRef = useRef<number | undefined>(undefined);

  modeRef.current = mode;
  shiftedRef.current = shifted;
  automaticShiftedRef.current = automaticShifted;

  const stopBackspaceRepeat = useCallback(() => {
    window.clearTimeout(backspaceDelayRef.current);
    window.clearInterval(backspaceRepeatRef.current);
    backspaceDelayRef.current = undefined;
    backspaceRepeatRef.current = undefined;
  }, []);

  const setKeyboardMode = useCallback((nextMode: CustomKeyboardMode) => {
    modeRef.current = nextMode;
    setMode(nextMode);
  }, []);

  const setKeyboardShifted = useCallback((nextShifted: boolean) => {
    shiftedRef.current = nextShifted;
    setShifted(nextShifted);
  }, []);

  const setKeyboardAutomaticShifted = useCallback((nextShifted: boolean) => {
    automaticShiftedRef.current = nextShifted;
    setAutomaticShifted(nextShifted);
  }, []);

  const pressText = useCallback((text: string) => {
    const manualShift = modeRef.current === "letters" && shiftedRef.current;
    const shouldShift = modeRef.current === "letters" && (manualShift || automaticShiftedRef.current);
    const nextAutomaticShift = onText(shouldShift ? text.toUpperCase() : text);
    if (typeof nextAutomaticShift === "boolean") {
      setKeyboardAutomaticShifted(nextAutomaticShift);
    }
    if (manualShift) {
      shiftedRef.current = false;
      setShifted(false);
    }
  }, [onText, setKeyboardAutomaticShifted]);

  const toggleShift = useCallback(() => {
    if (automaticShiftedRef.current && !shiftedRef.current) {
      setKeyboardAutomaticShifted(false);
      return;
    }
    setKeyboardShifted(!shiftedRef.current);
  }, [setKeyboardAutomaticShifted, setKeyboardShifted]);

  const toggleAlternateMode = useCallback(() => {
    setKeyboardMode(modeRef.current === "numbers" ? "symbols" : "numbers");
  }, [setKeyboardMode]);

  const toggleLettersMode = useCallback(() => {
    setKeyboardMode(modeRef.current === "letters" ? "numbers" : "letters");
    setKeyboardShifted(false);
  }, [setKeyboardMode, setKeyboardShifted]);

  // iOS can defer or drop synthesized click events during rapid multi-key tapping.
  // Mutate the composer on pointerdown; reserve detail=0 clicks for assistive activation.
  const pressOnPointerDown = (event: ReactPointerEvent<HTMLButtonElement>, action: () => void) => {
    if (event.pointerType === "touch") {
      return;
    }
    if (event.pointerType === "mouse" && event.button !== 0) {
      return;
    }
    event.preventDefault();
    action();
  };

  const pressOnAccessibleClick = (event: ReactMouseEvent<HTMLButtonElement>, action: () => void) => {
    // Prevent WebKit's synthesized click from focusing the key after pointerdown.
    // That focus transfer collapses the mobile composer and changes the scroll geometry.
    event.preventDefault();
    if (event.detail !== 0) {
      return;
    }
    action();
  };

  const commitBackspace = useCallback(() => {
    const nextAutomaticShift = onBackspace();
    if (typeof nextAutomaticShift === "boolean") {
      setKeyboardAutomaticShifted(nextAutomaticShift);
    }
  }, [onBackspace, setKeyboardAutomaticShifted]);

  const beginBackspaceRepeat = useCallback(() => {
    commitBackspace();
    stopBackspaceRepeat();
    backspaceDelayRef.current = window.setTimeout(() => {
      backspaceRepeatRef.current = window.setInterval(commitBackspace, 70);
    }, 360);
  }, [commitBackspace, stopBackspaceRepeat]);

  const startBackspaceRepeat = (event: ReactPointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    if (event.pointerType !== "touch") {
      beginBackspaceRepeat();
    }
  };

  const commitTouchAction = useCallback(
    (action: string, value: string) => {
      switch (action) {
        case "text":
          pressText(value);
          break;
        case "shift":
          toggleShift();
          break;
        case "alternate-mode":
          toggleAlternateMode();
          break;
        case "letters-mode":
          toggleLettersMode();
          break;
        case "close":
          onClose();
          break;
      }
    },
    [onClose, pressText, toggleAlternateMode, toggleLettersMode, toggleShift]
  );

  useEffect(() => {
    const keyboard = keyboardRef.current;
    if (!keyboard) {
      return;
    }

    type TrackedTouch = {
      action: string;
      button: HTMLButtonElement;
      source: "target" | "point" | "nearest";
      value: string;
    };
    type PointerCommit = TrackedTouch & {
      pointerId: number;
    };

    const activeTouches = new Map<number, TrackedTouch>();
    const activePointers = new Map<number, PointerCommit>();
    const trackedFromButton = (
      button: Element | null | undefined,
      source: TrackedTouch["source"]
    ): TrackedTouch | null => {
      if (!(button instanceof HTMLButtonElement) || !keyboard.contains(button)) {
        return null;
      }

      return {
        action: button.dataset.keyboardAction ?? "",
        button,
        source,
        value: button.dataset.keyboardValue ?? ""
      };
    };
    const buttonFromTarget = (target: EventTarget | null) =>
      target instanceof Element ? target.closest("button[data-keyboard-action]") : null;
    const canResolveDocumentContact = (target: EventTarget | null, x: number, y: number) => {
      if (target instanceof Node && keyboard.contains(target)) {
        return true;
      }
      const rect = keyboard.getBoundingClientRect();
      return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
    };
    const nearestKey = (x: number, y: number) => {
      const keyboardRect = keyboard.getBoundingClientRect();
      if (
        x < keyboardRect.left - 12 ||
        x > keyboardRect.right + 12 ||
        y < keyboardRect.top - 12 ||
        y > keyboardRect.bottom + 12
      ) {
        return null;
      }

      let best: { button: HTMLButtonElement; distance: number } | null = null;
      let lowerRowEdge: { button: HTMLButtonElement; distance: number } | null = null;
      for (const button of Array.from(keyboard.querySelectorAll<HTMLButtonElement>(".custom-keyboard-row .custom-key"))) {
        const rect = button.getBoundingClientRect();
        const dx = x < rect.left ? rect.left - x : x > rect.right ? x - rect.right : 0;
        const dy = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
        const distance = Math.hypot(dx, dy);
        if (!best || distance < best.distance) {
          best = { button, distance };
        }
        if (dx === 0 && y < rect.top && dy <= 12 && (!lowerRowEdge || dy < lowerRowEdge.distance)) {
          lowerRowEdge = { button, distance: dy };
        }
      }

      // Apple keyboards accept near-edge contacts, especially around A/Shift.
      // A touch center also sits above the intended cap, so row-gap contacts
      // prefer the lower visible key. Keep both forms of forgiveness bounded.
      return lowerRowEdge?.button ?? (best && best.distance <= 18 ? best.button : null);
    };
    const keyAtPoint = (target: EventTarget | null, x: number, y: number): TrackedTouch | null => {
      const pointMatch = trackedFromButton(buttonFromTarget(document.elementFromPoint(x, y)), "point");
      if (pointMatch) {
        return pointMatch;
      }

      const targetMatch = trackedFromButton(buttonFromTarget(target), "target");
      return targetMatch ?? trackedFromButton(nearestKey(x, y), "nearest");
    };
    const keyAtTouch = (touch: Touch) => keyAtPoint(touch.target, touch.clientX, touch.clientY);
    const matchingPointerCommit = (tracked: TrackedTouch, identifier: number) => {
      const pointerCommit = activePointers.get(identifier);
      if (
        !pointerCommit ||
        pointerCommit.action !== tracked.action ||
        pointerCommit.value !== tracked.value
      ) {
        return null;
      }

      // WebKit gives PointerEvent.pointerId and Touch.identifier the same contact
      // ID. Never dedupe by time and position: an omitted pointerdown followed by
      // a fast repeat on A or Space can occupy the same coordinates within 80ms.
      return pointerCommit;
    };

    const handlePointerDown = (event: PointerEvent) => {
      if (event.pointerType !== "touch" || event.button !== 0) {
        return;
      }
      if (!canResolveDocumentContact(event.target, event.clientX, event.clientY)) {
        return;
      }

      const tracked = keyAtPoint(event.target, event.clientX, event.clientY);
      if (!tracked || tracked.action === "close") {
        if (!tracked) {
          onTrace({
            phase: "pointer-unresolved",
            pointerId: event.pointerId,
            x: Math.round(event.clientX),
            y: Math.round(event.clientY)
          });
        }
        return;
      }

      const stalePointer = activePointers.get(event.pointerId);
      if (stalePointer) {
        stalePointer.button.classList.remove("is-touch-active");
        if (stalePointer.action === "backspace") {
          stopBackspaceRepeat();
        }
        activePointers.delete(event.pointerId);
      }

      const pointerCommit: PointerCommit = {
        ...tracked,
        pointerId: event.pointerId
      };
      activePointers.set(event.pointerId, pointerCommit);
      tracked.button.classList.add("is-touch-active");
      if (tracked.action === "backspace") {
        beginBackspaceRepeat();
      } else {
        commitTouchAction(tracked.action, tracked.value);
      }
      onTrace({
        phase: "pointer-start",
        pointerId: event.pointerId,
        action: tracked.action,
        value: tracked.value,
        source: tracked.source,
        x: Math.round(event.clientX),
        y: Math.round(event.clientY)
      });
    };

    const releasePointer = (event: PointerEvent) => {
      if (event.pointerType !== "touch") {
        return;
      }
      const tracked = activePointers.get(event.pointerId);
      if (!tracked) {
        return;
      }
      activePointers.delete(event.pointerId);
      tracked.button.classList.remove("is-touch-active");
      if (tracked.action === "backspace") {
        stopBackspaceRepeat();
      }
    };

    const releaseTouch = (touch: Touch, phase: "touch-end" | "touch-cancel") => {
      const tracked = activeTouches.get(touch.identifier);
      if (phase === "touch-cancel" || !tracked) {
        onTrace({
          phase,
          identifier: touch.identifier,
          tracked: Boolean(tracked),
          activeBefore: activeTouches.size
        });
      }
      if (!tracked) {
        return;
      }

      activeTouches.delete(touch.identifier);
      tracked.button.classList.remove("is-touch-active");
      if (tracked.action === "backspace") {
        stopBackspaceRepeat();
      }
    };

    const handleTouchStart = (event: TouchEvent) => {
      for (const touch of Array.from(event.changedTouches)) {
        if (!canResolveDocumentContact(touch.target, touch.clientX, touch.clientY)) {
          continue;
        }
        const stale = activeTouches.get(touch.identifier);
        if (stale) {
          // WebKit occasionally omits a release while focus is moving. Touch IDs
          // are then reused, so discard the stale visual instead of dropping the
          // first key of the next contact.
          stale.button.classList.remove("is-touch-active");
          if (stale.action === "backspace") {
            stopBackspaceRepeat();
          }
          activeTouches.delete(touch.identifier);
          onTrace({
            phase: "stale-touch-replaced",
            identifier: touch.identifier,
            staleAction: stale.action,
            staleValue: stale.value
          });
        }

        const tracked = keyAtTouch(touch);
        if (!tracked) {
          onTrace({
            phase: "touch-unresolved",
            identifier: touch.identifier,
            x: Math.round(touch.clientX),
            y: Math.round(touch.clientY),
            touches: event.touches.length,
            changedTouches: event.changedTouches.length
          });
          continue;
        }

        event.preventDefault();
        const pointerCommit = matchingPointerCommit(tracked, touch.identifier);

        onTrace({
          phase: pointerCommit ? "touch-start-deduped" : "touch-start",
          identifier: touch.identifier,
          action: tracked.action,
          value: tracked.value,
          source: tracked.source,
          x: Math.round(touch.clientX),
          y: Math.round(touch.clientY),
          activeBefore: activeTouches.size,
          touches: event.touches.length,
          changedTouches: event.changedTouches.length,
          eventTime: Math.round(event.timeStamp)
        });
        activeTouches.set(touch.identifier, tracked);
        tracked.button.classList.add("is-touch-active");
        if (pointerCommit) {
          continue;
        }
        if (tracked.action === "backspace") {
          beginBackspaceRepeat();
        } else if (tracked.action !== "close") {
          // Character order is the order fingers land, not the order they lift.
          // Do not move this commit to touchend: overlapping iPhone taps commonly
          // release in reverse order and touchcancel would silently drop a key.
          commitTouchAction(tracked.action, tracked.value);
        }
      }
    };

    const handleTouchEnd = (event: TouchEvent) => {
      for (const touch of Array.from(event.changedTouches)) {
        if (activeTouches.has(touch.identifier)) {
          event.preventDefault();
        }
        releaseTouch(touch, "touch-end");
      }
    };

    const handleTouchCancel = (event: TouchEvent) => {
      for (const touch of Array.from(event.changedTouches)) {
        releaseTouch(touch, "touch-cancel");
      }
    };

    document.addEventListener("pointerdown", handlePointerDown, true);
    document.addEventListener("pointerup", releasePointer, true);
    document.addEventListener("pointercancel", releasePointer, true);
    document.addEventListener("touchstart", handleTouchStart, { passive: false, capture: true });
    document.addEventListener("touchend", handleTouchEnd, { passive: false, capture: true });
    document.addEventListener("touchcancel", handleTouchCancel, { passive: false, capture: true });
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown, true);
      document.removeEventListener("pointerup", releasePointer, true);
      document.removeEventListener("pointercancel", releasePointer, true);
      document.removeEventListener("touchstart", handleTouchStart, true);
      document.removeEventListener("touchend", handleTouchEnd, true);
      document.removeEventListener("touchcancel", handleTouchCancel, true);
      for (const tracked of activeTouches.values()) {
        tracked.button.classList.remove("is-touch-active");
      }
      for (const tracked of activePointers.values()) {
        tracked.button.classList.remove("is-touch-active");
      }
      stopBackspaceRepeat();
    };
  }, [beginBackspaceRepeat, commitTouchAction, onTrace, stopBackspaceRepeat]);

  useEffect(() => stopBackspaceRepeat, [stopBackspaceRepeat]);

  const rows = customKeyboardRows[mode];
  const effectiveShifted = shifted || automaticShifted;

  return (
    <div
      ref={keyboardRef}
      className="custom-keyboard"
      role="group"
      aria-label="On-screen keyboard"
      onPointerDown={(event) => {
        if (event.pointerType !== "touch") {
          event.preventDefault();
        }
      }}
      onFocusCapture={(event) => {
        if (
          event.target instanceof HTMLButtonElement &&
          event.target.dataset.keyboardAction !== "close"
        ) {
          onRequestComposerFocus();
        }
      }}
    >
      {rows.map((row, rowIndex) => (
        <div className={`custom-keyboard-row row-${rowIndex + 1}`} key={`${mode}-${rowIndex}`}>
          {rowIndex === 2 && mode === "letters" ? (
            <button
              className={`custom-key is-modifier ${effectiveShifted ? "is-active" : ""}`}
              type="button"
              tabIndex={-1}
              data-keyboard-action="shift"
              onPointerDown={(event) => pressOnPointerDown(event, toggleShift)}
              onClick={(event) => pressOnAccessibleClick(event, toggleShift)}
              aria-label={effectiveShifted ? "Turn off shift" : "Shift"}
              aria-pressed={effectiveShifted}
            >
              <ArrowUp size={20} strokeWidth={2.2} />
            </button>
          ) : rowIndex === 2 ? (
            <button
              className="custom-key is-modifier"
              type="button"
              tabIndex={-1}
              data-keyboard-action="alternate-mode"
              onPointerDown={(event) => pressOnPointerDown(event, toggleAlternateMode)}
              onClick={(event) => pressOnAccessibleClick(event, toggleAlternateMode)}
            >
              {mode === "numbers" ? "#+=" : "123"}
            </button>
          ) : null}
          {row.map((key) => (
            <button
              className="custom-key"
              type="button"
              tabIndex={-1}
              data-keyboard-action="text"
              data-keyboard-value={key}
              onPointerDown={(event) => pressOnPointerDown(event, () => pressText(key))}
              onClick={(event) => pressOnAccessibleClick(event, () => pressText(key))}
              key={key}
            >
              <span className="custom-key-label">{mode === "letters" && effectiveShifted ? key.toUpperCase() : key}</span>
              {mode === "letters" ? (
                <span className="custom-key-preview" aria-hidden="true">
                  {effectiveShifted ? key.toUpperCase() : key}
                </span>
              ) : null}
            </button>
          ))}
          {rowIndex === 2 ? (
            <button
              className="custom-key is-modifier"
              type="button"
              tabIndex={-1}
              data-keyboard-action="backspace"
              onPointerDown={startBackspaceRepeat}
              onPointerUp={stopBackspaceRepeat}
              onPointerCancel={stopBackspaceRepeat}
              onPointerLeave={stopBackspaceRepeat}
              onClick={(event) => pressOnAccessibleClick(event, onBackspace)}
              aria-label="Backspace"
            >
              <Delete size={20} />
            </button>
          ) : null}
        </div>
      ))}
      <div className={`custom-keyboard-row is-command-row ${mode === "letters" ? "is-native-letters-row" : ""}`}>
        <button
          className="custom-key is-modifier is-mode-key"
          type="button"
          tabIndex={-1}
          data-keyboard-action="letters-mode"
          onPointerDown={(event) => pressOnPointerDown(event, toggleLettersMode)}
          onClick={(event) => pressOnAccessibleClick(event, toggleLettersMode)}
        >
          {mode === "letters" ? "123" : "ABC"}
        </button>
        <button
          className="custom-key"
          type="button"
          tabIndex={-1}
          data-keyboard-action="text"
          data-keyboard-value=","
          onPointerDown={(event) => pressOnPointerDown(event, () => pressText(","))}
          onClick={(event) => pressOnAccessibleClick(event, () => pressText(","))}
          aria-label="Comma"
        >
          ,
        </button>
        <button
          className="custom-key is-space-key"
          type="button"
          tabIndex={-1}
          data-keyboard-action="text"
          data-keyboard-value=" "
          onPointerDown={(event) => pressOnPointerDown(event, () => pressText(" "))}
          onClick={(event) => pressOnAccessibleClick(event, () => pressText(" "))}
        >
          space
        </button>
        {mode === "letters" ? null : (
          <button
            className="custom-key"
            type="button"
            tabIndex={-1}
            data-keyboard-action="text"
            data-keyboard-value="."
            onPointerDown={(event) => pressOnPointerDown(event, () => pressText("."))}
            onClick={(event) => pressOnAccessibleClick(event, () => pressText("."))}
            aria-label="Period"
          >
            .
          </button>
        )}
        <button
          className="custom-key is-modifier is-return-key"
          type="button"
          tabIndex={-1}
          data-keyboard-action="text"
          data-keyboard-value={"\n"}
          onPointerDown={(event) => pressOnPointerDown(event, () => pressText("\n"))}
          onClick={(event) => pressOnAccessibleClick(event, () => pressText("\n"))}
          aria-label="Return"
        >
          <CornerDownLeft size={19} />
        </button>
      </div>
      <div className="custom-keyboard-footer">
        <button
          className="custom-keyboard-dismiss"
          type="button"
          tabIndex={-1}
          data-keyboard-action="close"
          onPointerDown={(event) => {
            if (event.pointerType === "mouse" && event.button !== 0) {
              return;
            }
            event.preventDefault();
            event.stopPropagation();
            onTrace({ phase: "close-pointer", pointerType: event.pointerType || "unknown" });
            onClose();
          }}
          onClick={(event) => {
            event.preventDefault();
            onClose();
          }}
          aria-label="Hide keyboard"
        >
          <ChevronDown size={21} />
        </button>
      </div>
    </div>
  );
});

function JobStatusIcon({ job }: { job: CodexRunJob }) {
  if (job.status === "running") {
    return <Loader2 className="spin" size={15} />;
  }

  if (job.status === "completed") {
    return <CheckCircle2 size={15} />;
  }

  if (job.status === "failed" || job.status === "stopped") {
    return <CircleX size={15} />;
  }

  return <Clock3 size={15} />;
}

function NotificationButton({
  status,
  busy,
  onClick
}: {
  status: RemoteNotificationState;
  busy: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={`icon-button notification-button ${status === "enabled" ? "is-active" : ""}`}
      type="button"
      onClick={onClick}
      disabled={busy || status === "unsupported" || status === "denied"}
      aria-label={status === "enabled" ? "Send test notification" : "Enable notifications"}
      title={
        status === "enabled"
          ? "Send test notification"
          : status === "denied"
            ? "Notifications are blocked in browser settings"
            : "Enable notifications"
      }
    >
      {busy ? (
        <Loader2 className="spin" size={18} />
      ) : status === "denied" || status === "unsupported" ? (
        <BellOff size={18} />
      ) : (
        <Bell size={18} />
      )}
      <span className="notification-label">{notificationLabel(status)}</span>
    </button>
  );
}

function StatusControls({
  socketLive,
  state,
  notificationStatus,
  notificationBusy,
  onNotifications,
  onLogout
}: {
  socketLive: boolean;
  state: BridgeState | null;
  notificationStatus: RemoteNotificationState;
  notificationBusy: boolean;
  onNotifications: () => void;
  onLogout: () => void;
}) {
  return (
    <div className="status-row">
      <span className={`status-pill ${socketLive ? "is-live" : "is-offline"}`}>
        {socketLive ? <Wifi size={15} /> : <WifiOff size={15} />}
        {socketLive ? "Live" : "Offline"}
      </span>
      <span className="status-pill is-muted">
        <CheckCircle2 size={15} />
        {deliveryLabel(state)}
      </span>
      <span className="status-pill is-muted">
        <MonitorUp size={15} />
        {state ? `${state.runner.activeJobs}/${state.runner.queuedJobs}` : "0/0"}
      </span>
      <NotificationButton status={notificationStatus} busy={notificationBusy} onClick={onNotifications} />
      <button className="icon-button" type="button" onClick={onLogout} aria-label="Sign out">
        <LogOut size={18} />
      </button>
    </div>
  );
}

function settingLabel(value: string) {
  if (value === "default") {
    return "Default";
  }

  if (value === "xhigh") {
    return "X High";
  }

  if (value === "priority") {
    return "Fast";
  }

  return value
    .split(/[-_]/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

const codexPowerSettings: Array<{
  model: string;
  reasoningEffort: CodexRunSettings["reasoningEffort"];
  modelLabel: string;
  effortLabel: string;
}> = [
  { model: "gpt-6-luna", reasoningEffort: "low", modelLabel: "Luna", effortLabel: "Light" },
  { model: "gpt-6-luna", reasoningEffort: "max", modelLabel: "Luna", effortLabel: "Max" },
  { model: "gpt-6.2-sol", reasoningEffort: "low", modelLabel: "Sol 6.2", effortLabel: "Low" },
  { model: "gpt-6.2-sol", reasoningEffort: "medium", modelLabel: "Sol 6.2", effortLabel: "Medium" },
  { model: "gpt-6.2-sol", reasoningEffort: "max", modelLabel: "Sol 6.2", effortLabel: "Max" },
  { model: "gpt-6.2-astra", reasoningEffort: "max", modelLabel: "Astra 6.2", effortLabel: "Max" }
];

function powerSettingLabel(setting: (typeof codexPowerSettings)[number]) {
  return `${setting.modelLabel} ${setting.effortLabel}`;
}

function UsageBar({
  label,
  usage,
  refreshing = false,
  onRefresh
}: {
  label: string;
  usage: CodexUsageWindow | undefined;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  const resetDate = usage?.resetsAt ? new Date(usage.resetsAt * 1000) : null;
  const resetExpired = Boolean(resetDate && !Number.isNaN(resetDate.getTime()) && resetDate.getTime() <= Date.now());
  const usedPercent = Math.min(100, Math.max(0, usage?.usedPercent ?? 0));
  const remainingPercent = 100 - usedPercent;
  const resetLabel = resetExpired
    ? "Last reported"
    : resetDate && !Number.isNaN(resetDate.getTime())
      ? resetDate.toLocaleString(undefined, {
          weekday: "short",
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit"
        })
      : "Waiting for Codex usage data";
  const title = !usage
    ? `${label} usage unavailable`
    : resetExpired
      ? `${label}: ${Math.round(remainingPercent)}% left (last reported)`
      : `Resets ${resetLabel}`;
  const contents = (
    <>
      <div className="usage-meter-label">
        <span>{label}</span>
        <strong className="usage-meter-status" aria-live="polite">
          {refreshing ? (
            <>
              <Loader2 className="spin" size={12} aria-hidden="true" />
              <span>Refreshing...</span>
            </>
          ) : (
            <>
              <span>{usage ? `${Math.round(remainingPercent)}% left` : "Unavailable"}</span>
              {onRefresh ? <RefreshCw className="usage-meter-refresh-icon" size={12} aria-hidden="true" /> : null}
            </>
          )}
        </strong>
      </div>
      <div
        className="usage-meter-track"
        role="progressbar"
        aria-label={`${label} remaining`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(remainingPercent)}
      >
        <span style={{ width: `${remainingPercent}%` }} />
      </div>
      <small>
        {refreshing
          ? "Measuring with Codex..."
          : usage
            ? resetExpired
              ? resetLabel
              : `Resets ${resetLabel}`
            : label === "5 hours"
              ? "Not provided by Codex"
              : resetLabel}
      </small>
    </>
  );

  return onRefresh ? (
    <button
      className="usage-meter usage-meter-button"
      type="button"
      data-testid="usage-refresh-button"
      disabled={refreshing}
      aria-busy={refreshing}
      aria-label={refreshing ? `Refreshing ${label} usage` : `Refresh ${label} usage`}
      title={`${title}. Tap to refresh.`}
      onClick={onRefresh}
    >
      {contents}
    </button>
  ) : (
    <div className="usage-meter" title={title}>
      {contents}
    </div>
  );
}

export function RunSettingsPanel({
  settings,
  options,
  usage,
  usageRefreshing = false,
  busy,
  onChange,
  onRefreshUsage,
  powerBarTheme,
  onPowerBarThemeChange,
  voiceOrbTheme,
  onVoiceOrbThemeChange,
  showInjectedInstructions = false,
  onShowInjectedInstructionsChange,
  compactOnly = false
}: {
  settings?: CodexRunSettings;
  options?: CodexRunSettingsOptions;
  usage?: CodexUsage | null;
  usageRefreshing?: boolean;
  busy: boolean;
  onChange: (patch: Partial<Pick<CodexRunSettings, "model" | "reasoningEffort" | "speed">>) => void;
  onRefreshUsage?: () => void;
  powerBarTheme: PowerBarTheme;
  onPowerBarThemeChange: (theme: PowerBarTheme) => void;
  voiceOrbTheme: VoiceOrbTheme;
  onVoiceOrbThemeChange: (theme: VoiceOrbTheme) => void;
  showInjectedInstructions?: boolean;
  onShowInjectedInstructionsChange?: (show: boolean) => void;
  compactOnly?: boolean;
}) {
  const current = settings ?? {
    model: "default",
    reasoningEffort: "xhigh" as const,
    speed: "default" as const,
    updatedAt: ""
  };
  const available = options ?? {
    models: ["default"],
    reasoningEfforts: ["minimal", "low", "medium", "high", "xhigh", "max", "ultra"] as CodexRunSettings["reasoningEffort"][],
    speeds: ["default", "priority"] as CodexRunSettings["speed"][],
    modelCapabilities: {}
  };
  const selectedCapability = available.modelCapabilities?.[current.model];
  const availableReasoningEfforts = selectedCapability?.reasoningEfforts ?? available.reasoningEfforts;
  const availableSpeeds = selectedCapability?.speeds ?? available.speeds;
  const powerSettings = useMemo(
    () =>
      codexPowerSettings.filter((setting) => {
        if (!available.models.includes(setting.model)) {
          return false;
        }

        const capability = available.modelCapabilities?.[setting.model];
        return capability ? capability.reasoningEfforts.includes(setting.reasoningEffort) : true;
      }),
    [available.modelCapabilities, available.models]
  );
  const selectedPowerIndex = powerSettings.findIndex(
    (setting) => setting.model === current.model && setting.reasoningEffort === current.reasoningEffort
  );
  const [powerPreviewIndex, setPowerPreviewIndex] = useState(Math.max(selectedPowerIndex, 0));
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const powerCommitTimerRef = useRef<number | undefined>(undefined);
  const compactModeAvailable = powerSettings.length >= 2 && selectedPowerIndex >= 0;
  const advancedVisible = advancedOpen || !compactModeAvailable;
  const safePowerPreviewIndex = Math.min(Math.max(powerPreviewIndex, 0), Math.max(powerSettings.length - 1, 0));
  const previewPowerSetting = powerSettings[safePowerPreviewIndex];
  const powerPercent = powerSettings.length > 1 ? (safePowerPreviewIndex / (powerSettings.length - 1)) * 100 : 0;
  const powerFillWidth = `calc(${powerPercent}% + ${14 - powerPercent * 0.28}px)`;
  const solLowIndex = Math.max(0, powerSettings.findIndex((setting) => setting.model === "gpt-6.2-sol" && setting.reasoningEffort === "low"));
  const opaquePowerPercent = powerSettings.length > 1 ? (solLowIndex / (powerSettings.length - 1)) * 100 : 0;
  const opaquePowerEnd = `calc(${opaquePowerPercent}% + ${14 - opaquePowerPercent * 0.28}px)`;
  const fastModeSupported = availableSpeeds.includes("priority");
  const fastModeEnabled = current.speed === "priority";
  const ultraSelected = previewPowerSetting?.reasoningEffort === "ultra";

  useEffect(() => {
    if (selectedPowerIndex >= 0) {
      setPowerPreviewIndex(selectedPowerIndex);
    }
  }, [selectedPowerIndex]);

  useEffect(
    () => () => {
      if (powerCommitTimerRef.current !== undefined) {
        window.clearTimeout(powerCommitTimerRef.current);
      }
    },
    []
  );

  const commitPowerSetting = (index: number) => {
    const selection = powerSettings[index];
    if (!selection || (selection.model === current.model && selection.reasoningEffort === current.reasoningEffort)) {
      return;
    }

    onChange({ model: selection.model, reasoningEffort: selection.reasoningEffort });
  };

  const previewAndQueuePowerSetting = (index: number) => {
    setPowerPreviewIndex(index);
    if (powerCommitTimerRef.current !== undefined) {
      window.clearTimeout(powerCommitTimerRef.current);
    }
    powerCommitTimerRef.current = window.setTimeout(() => {
      powerCommitTimerRef.current = undefined;
      commitPowerSetting(index);
    }, 160);
  };

  const commitQueuedPowerSetting = (index: number) => {
    if (powerCommitTimerRef.current !== undefined) {
      window.clearTimeout(powerCommitTimerRef.current);
      powerCommitTimerRef.current = undefined;
    }
    commitPowerSetting(index);
  };

  const currentLabel = compactModeAvailable && previewPowerSetting
    ? powerSettingLabel(previewPowerSetting)
    : `${available.modelCapabilities?.[current.model]?.label ?? settingLabel(current.model)} ${settingLabel(current.reasoningEffort)}`;

  const compactPowerControl = compactModeAvailable ? (
    <div className="run-settings-power-row" data-ultra={ultraSelected} data-bar-theme={powerBarTheme}>
      <div className="run-settings-power-slider">
        <span className="run-settings-power-track" aria-hidden="true">
          <span
            className="run-settings-power-fill"
            style={{ clipPath: `inset(0 calc(100% - ${powerFillWidth}) 0 0)`, backgroundImage: powerBarTexture(powerBarTheme) }}
          >
            <span
              className="run-settings-power-tint"
              style={{ backgroundImage: powerBarTint(powerBarTheme, opaquePowerEnd) }}
            />
          </span>
          {powerSettings.map((setting, index) => {
            const tickPercent = powerSettings.length > 1 ? (index / (powerSettings.length - 1)) * 100 : 0;
            const tickLeft = `calc(${tickPercent}% + ${14 - tickPercent * 0.28}px)`;
            return (
              <span
                className="run-settings-power-tick"
                data-selected={index <= safePowerPreviewIndex}
                key={`${setting.model}:${setting.reasoningEffort}`}
                style={{ left: tickLeft }}
              />
            );
          })}
        </span>
        <input
          aria-label={compactOnly ? "Composer global power" : "Global power"}
          aria-valuetext={currentLabel}
          type="range"
          min={0}
          max={Math.max(powerSettings.length - 1, 1)}
          step={1}
          value={safePowerPreviewIndex}
          disabled={busy || powerSettings.length < 2}
          onChange={(event) => previewAndQueuePowerSetting(Number(event.currentTarget.value))}
          onPointerUp={(event) => commitQueuedPowerSetting(Number(event.currentTarget.value))}
          onKeyUp={(event) => {
            if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"].includes(event.key)) {
              commitQueuedPowerSetting(Number(event.currentTarget.value));
            }
          }}
        />
      </div>
      {compactOnly ? (
        <span className="composer-power-model" title={`${powerSettingLabel(previewPowerSetting)} reasoning`}>
          {powerSettingLabel(previewPowerSetting)}
        </span>
      ) : (
        <button
          className="run-settings-fast-toggle"
          type="button"
          aria-label={fastModeEnabled ? "Enable standard speed" : "Enable fast mode"}
          aria-pressed={fastModeEnabled}
          disabled={busy || !fastModeSupported}
          title="1.5x speed, more usage"
          onClick={() => onChange({ speed: fastModeEnabled ? "default" : "priority" })}
        >
          <Zap size={17} fill={fastModeEnabled ? "currentColor" : "none"} aria-hidden="true" />
        </button>
      )}
    </div>
  ) : null;

  if (compactOnly) {
    return compactPowerControl ? (
      <div className="composer-power-control" aria-label={`${currentLabel} run settings`}>
        {compactPowerControl}
      </div>
    ) : null;
  }

  return (
    <section className="run-settings-panel" aria-label="Global Codex run settings" data-advanced={advancedVisible}>
      <div className="run-settings-summary">
        <span className="run-settings-power-value">
          {busy ? <Loader2 className="spin" size={13} /> : null}
          {currentLabel}
        </span>
        <button
          className="run-settings-advanced-toggle"
          type="button"
          aria-expanded={advancedVisible}
          disabled={!compactModeAvailable}
          onClick={() => setAdvancedOpen((open) => !open)}
        >
          <span>Advanced</span>
          <ChevronRight size={13} aria-hidden="true" />
        </button>
      </div>

      {!advancedVisible ? compactPowerControl : null}

      {advancedVisible ? (
        <div className="run-settings-grid">
            <label>
            <span>Model</span>
            <select
              value={current.model}
              disabled={busy}
              onChange={(event) => onChange({ model: event.currentTarget.value })}
              aria-label="Global model"
            >
              {available.models.map((model) => (
                <option key={model} value={model}>
                  {available.modelCapabilities?.[model]?.label ?? (model === "default" ? "Default" : model)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Reasoning</span>
            <select
              value={current.reasoningEffort}
              disabled={busy}
              onChange={(event) => onChange({ reasoningEffort: event.currentTarget.value as CodexRunSettings["reasoningEffort"] })}
              aria-label="Global reasoning level"
            >
              {availableReasoningEfforts.map((effort) => (
                <option key={effort} value={effort}>
                  {settingLabel(effort)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span>Speed</span>
            <select
              value={current.speed}
              disabled={busy}
              onChange={(event) => onChange({ speed: event.currentTarget.value as CodexRunSettings["speed"] })}
              aria-label="Global speed"
            >
              {availableSpeeds.map((speed) => (
                <option key={speed} value={speed}>
                  {settingLabel(speed)}
                </option>
              ))}
            </select>
            </label>
          <details className="run-settings-appearance">
            <summary>Appearance</summary>
            {onShowInjectedInstructionsChange ? (
              <label>
                <span>Show injected instructions</span>
                <input
                  type="checkbox"
                  aria-label="Show injected instructions"
                  checked={showInjectedInstructions}
                  onChange={event => onShowInjectedInstructionsChange(event.currentTarget.checked)}
                />
              </label>
            ) : null}
            <label>
              <span>Model bar style</span>
              <select
                aria-label="Model bar style"
                value={powerBarTheme}
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  if (isPowerBarTheme(next)) onPowerBarThemeChange(next);
                }}
              >
                {Object.entries(powerBarThemes).map(([key, theme]) => (
                  <option key={key} value={key}>{theme.label}</option>
                ))}
              </select>
            </label>
            <span
              className="run-settings-style-preview"
              aria-hidden="true"
              style={{ backgroundImage: `${powerBarTint(powerBarTheme, "20%")}, ${powerBarTexture(powerBarTheme)}` }}
            />
            <label>
              <span>Voice animation</span>
              <select
                aria-label="Voice animation"
                value={voiceOrbTheme}
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  if (isVoiceOrbTheme(next)) onVoiceOrbThemeChange(next);
                }}
              >
                <option value="random">Random each recording</option>
                {Object.entries(voiceOrbThemes).map(([key, theme]) => (
                  <option key={key} value={key}>{theme.label}</option>
                ))}
              </select>
            </label>
            <img
              className="run-settings-voice-preview"
              src={voiceOrbThemes[voiceOrbTheme === "random" ? "water" : voiceOrbTheme].poster}
              alt=""
              aria-hidden="true"
              loading="lazy"
              draggable={false}
            />
          </details>
        </div>
      ) : null}

      <div className="usage-meters" aria-label="Codex usage limits">
        <UsageBar label="5 hours" usage={usage?.fiveHour} refreshing={usageRefreshing} onRefresh={onRefreshUsage} />
        <UsageBar label="Weekly" usage={usage?.weekly} />
        <div className="usage-reset-credits">
          <span>Resets available</span>
          <strong>{usage?.resetCreditsAvailable ?? "—"}</strong>
        </div>
      </div>
    </section>
  );
}

function RunBoard({
  open,
  jobs,
  chatById,
  nowMs,
  onClose
}: {
  open: boolean;
  jobs: CodexRunJob[];
  chatById: Map<string, ChatSummary>;
  nowMs: number;
  onClose: () => void;
}) {
  if (!open) {
    return null;
  }

  const runningCount = jobs.filter((job) => job.status === "running").length;
  const queuedCount = jobs.filter((job) => job.status === "queued").length;

  return (
    <section className="run-board-overlay" aria-label="Active Codex runs">
      <header className="run-board-header">
        <div>
          <p>Codex Remote</p>
          <h2>Active Runs</h2>
        </div>
        <div className="run-board-header-side">
          <div className="run-board-counts" aria-label="Run counts">
            <span>
              <strong>{runningCount}</strong>
              running
            </span>
            <span>
              <strong>{queuedCount}</strong>
              queued
            </span>
          </div>
          <button className="run-board-close" type="button" onClick={onClose} aria-label="Close run board">
            <X size={36} />
          </button>
        </div>
      </header>

      {jobs.length ? (
        <div className="run-board-grid">
          {jobs.map((job) => {
            const chat = chatById.get(job.chatId);
            const projectName = chat?.projectName ?? projectNameFromPath(job.projectPath);
            const chatTitle = chat?.title ?? previewText(job.promptPreview || job.chatId, "Codex chat");
            const timer =
              job.status === "running"
                ? formatElapsedSeconds(job.startedAt ?? job.createdAt, job.finishedAt, nowMs)
                : formatElapsedSeconds(job.createdAt, undefined, nowMs);

            return (
              <article className={`run-board-card is-${job.status}`} key={job.id}>
                <div className="run-board-card-top">
                  <span className="run-board-status">
                    <Loader2 className={job.status === "running" ? "spin" : ""} size={48} />
                    {job.status === "running" ? "Running" : "Queued"}
                  </span>
                  {job.status === "queued" && job.queuePosition ? <span className="run-board-position">#{job.queuePosition}</span> : null}
                </div>
                <div className="run-board-timer">{timer}</div>
                <div className="run-board-copy">
                  <p>{projectName}</p>
                  <h3>{chatTitle}</h3>
                  <strong>{previewText(job.promptPreview, "Prompt")}</strong>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="run-board-empty">
          <CheckCircle2 size={96} />
          <h3>All Clear</h3>
          <p>No active Codex runs right now.</p>
        </div>
      )}
    </section>
  );
}

export function App() {
  const initialChatSelection = useMemo(() => {
    if (isFreshControlRoomStart) return { id: null, chat: null };
    if (notificationChatId) {
      return { id: notificationChatId, chat: getCachedChatHistory(notificationChatId) };
    }
    const pendingNotification = !isControlRoomTile ? readNotificationTarget(localStorage) : null;
    if (pendingNotification) return { id: pendingNotification.chatId, chat: getCachedChatHistory(pendingNotification.chatId) };
    const storedChatId = readStoredSelectedChatId();
    const storedChat = storedChatId ? getCachedChatHistory(storedChatId) : null;
    const fallbackChat = storedChat ?? (!storedChatId ? newestCachedChatHistory() : null);

    return {
      id: storedChatId ?? fallbackChat?.id ?? null,
      chat: storedChat ?? fallbackChat
    };
  }, []);
  const [token, setToken] = useState(() => localStorage.getItem(tokenKey) ?? "");
  const [loginToken, setLoginToken] = useState(() => localStorage.getItem(tokenKey) ?? "");
  const [powerBarTheme, setPowerBarTheme] = usePowerBarTheme(controlRoomSlotId);
  const [voiceOrbTheme, setVoiceOrbTheme] = useVoiceOrbTheme(controlRoomSlotId);
  const [showInjectedInstructions, setShowInjectedInstructions] = useState(() => readInjectedInstructionsPreference(localStorage));
  const updateInjectedInstructions = useCallback((show: boolean) => {
    setShowInjectedInstructions(show);
    try {
      localStorage.setItem(injectedInstructionsPreferenceKey, String(show));
    } catch {
      // Keep the display toggle usable if storage is unavailable.
    }
  }, []);
  useEffect(() => {
    const updatePreference = (event: StorageEvent) => {
      if (event.key === injectedInstructionsPreferenceKey || event.key === null)
        setShowInjectedInstructions(readInjectedInstructionsPreference(localStorage));
    };
    window.addEventListener("storage", updatePreference);
    return () => window.removeEventListener("storage", updatePreference);
  }, []);

  const [collapsedProjects, setCollapsedProjects] = useState<Set<string>>(() => {
    const saved = localStorage.getItem(collapsedProjectsKey);

    if (!saved) {
      return new Set();
    }

    try {
      const parsed = JSON.parse(saved) as unknown;

      return Array.isArray(parsed) ? new Set(parsed.filter((value): value is string => typeof value === "string")) : new Set();
    } catch {
      return new Set();
    }
  });
  const [authenticated, setAuthenticated] = useState(false);
  const [checkingAuth, setCheckingAuth] = useState(true);
  const [authError, setAuthError] = useState("");
  const controlRoomVerificationRef = useRef<{ token: string; promise: Promise<void> } | null>(null);
  const [state, setState] = useState<BridgeState | null>(null);
  const [chatIndex, setChatIndex] = useState<ChatIndex | null>(null);
  const [selectedChatId, setSelectedChatId] = useState<string | null>(initialChatSelection.id);
  const [workOpen, setWorkOpen] = useState(() => !isControlRoomTile && Boolean(controlRoomParams.get("job")));
  const [workJob, setWorkJob] = useState(() => controlRoomParams.get("job"));
  const [workReview, setWorkReview] = useState<WorkInput | null>(null);
  const [workPush, setWorkPush] = useState<Record<string, { chatId: string; at: number; accepted: boolean }>>({});
  const [workInputs, setWorkInputs] = useState<WorkInput[]>([]);
  const [workFreshness, setWorkFreshness] = useState("Checking server…");
  const [recentChatIds, setRecentChatIds] = useState<string[]>(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem("remote-recent-chats-v1") ?? "[]");
      return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string").slice(0, 8) : [];
    } catch { return []; }
  });
  const [chatDetail, setSelectedChat] = useState<ChatDetail | null>(initialChatSelection.chat);
  // Selection can change independently of its loaded history (for example
  // when the chat index chooses a fallback). Scope the detail before rendering.
  const selectedChat = chatDetail?.id === selectedChatId ? chatDetail : null;
  const [chatMessageViewModes, setChatMessageViewModes] = useState<Record<string, ChatMessageViewMode>>(() =>
    readChatMessageViewModes()
  );
  const [chatScrollVersion, setChatScrollVersion] = useState(0);
  const [loadingChats, setLoadingChats] = useState(false);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [loadingMoreMessages, setLoadingMoreMessages] = useState(false);
  const [sidebarSearch, setSidebarSearch] = useState("");
  const [draftsByChat, setDraftsByChat] = useState<Record<string, string>>(() =>
    initialChatSelection.id ? { [initialChatSelection.id]: readChatDraft(localStorage, initialChatSelection.id) } : {}
  );
  const [sending, setSending] = useState(false);
  const [stoppingJobIds, setStoppingJobIds] = useState<Set<string>>(() => new Set());
  const [, setNotice] = useState("");
  const [socketLive, setSocketLive] = useState(false);
  const [chatJobs, setChatJobs] = useState<Record<string, CodexRunJob[]>>(() => readCachedActiveJobs());
  const chatJobsRef = useRef(chatJobs);
  chatJobsRef.current = chatJobs;
  const chatJobsRequestIdsRef = useRef(new Map<string, number>());
  const reorderingChatIdsRef = useRef(new Set<string>());
  const [activeSessionRuns, setActiveSessionRuns] = useState<ActiveSessionRun[]>([]);
  const [promptReceipt, setPromptReceipt] = useState<PromptReceipt | null>(null);
  // Pending sends are a view overlay, not transcript history. A refresh can
  // replace the transcript without losing this bubble or caching an unsent turn.
  const [pendingPrompt, setPendingPrompt] = useState<{
    chatId: string;
    clientRequestId: string;
    messages: ChatTranscriptMessage[];
  } | null>(null);
  const [pendingAttachments, setPendingAttachments] = useState<PendingAttachment[]>([]);
  const [attachmentUploadStatuses, setAttachmentUploadStatuses] = useState<Record<string, AttachmentUploadStatus>>({});
  const [unreadChatIds, setUnreadChatIds] = useState<Set<string>>(() => new Set());
  const [refreshingChat, setRefreshingChat] = useState(false);
  const [notificationStatus, setNotificationStatus] = useState<RemoteNotificationState>("default");
  const [notificationBusy, setNotificationBusy] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [usageRefreshing, setUsageRefreshing] = useState(false);
  const [chatTurnLimits, setChatTurnLimits] = useState<Record<string, number>>({});
  const [menuOpen, setMenuOpen] = useState(() => {
    if (isFreshControlRoomStart) return true;
    if (!isControlRoomTile || !controlRoomMenuOpenKey) return false;
    try {
      return localStorage.getItem(controlRoomMenuOpenKey) === "true";
    } catch {
      return false;
    }
  });
  const [sidebarOrderSnapshot, setSidebarOrderSnapshot] = useState<SidebarOrderSnapshot | null>(null);
  const [runBoardOpen, setRunBoardOpen] = useState(false);
  const [instructionsOpen, setInstructionsOpen] = useState(false);
  const [instructionsLoading, setInstructionsLoading] = useState(false);
  const [instructionsError, setInstructionsError] = useState("");
  const [shortcutInstructions, setShortcutInstructions] = useState<ShortcutInstructionsResult | null>(null);
  const [selectedInstructionFile, setSelectedInstructionFile] = useState<ShortcutInstructionFile | null>(null);
  const [selectedInstructionContent, setSelectedInstructionContent] = useState("");
  const [selectedInstructionLoading, setSelectedInstructionLoading] = useState(false);
  const [selectedInstructionError, setSelectedInstructionError] = useState("");
  const [selectedPdfFile, setSelectedPdfFile] = useState<SelectedLocalPdfFile | null>(null);
  const [pdfDownloading, setPdfDownloading] = useState(false);
  const [projectActionMode, setProjectActionMode] = useState<"project" | "chat" | null>(null);
  const [projectActionBusy, setProjectActionBusy] = useState(false);
  const [projectActionError, setProjectActionError] = useState("");
  const [newProjectName, setNewProjectName] = useState("");
  const [newProjectPrompt, setNewProjectPrompt] = useState("");
  const [newChatTitle, setNewChatTitle] = useState("");
  const [newChatPrompt, setNewChatPrompt] = useState("");
  const [newAgent, setNewAgent] = useState<ChatAgent>("codex");
  const [newChatProjectPath, setNewChatProjectPath] = useState("");
  const [chatActionMode, setChatActionMode] = useState<"rename" | "fork" | null>(null);
  const [chatActionName, setChatActionName] = useState("");
  const [chatActionBusy, setChatActionBusy] = useState(false);
  const [chatActionError, setChatActionError] = useState("");
  const [composerExpanded, setComposerExpanded] = useState(false);
  // The custom keyboard experiment is archived on archive/custom-ios-keyboard.
  // Main always delegates text entry to the device keyboard.
  const customKeyboardEnabled = false;
  const [customKeyboardOpen, setCustomKeyboardOpen] = useState(false);
  const [customKeyboardMounted, setCustomKeyboardMounted] = useState(false);
  const [dictationStarting, setDictationStarting] = useState(false);
  const [dictationRecording, setDictationRecording] = useState(false);
  const [dictationProcessing, setDictationProcessing] = useState(false);
  const [dictationOverlayExitRequested, setDictationOverlayExitRequested] = useState(false);
  const [dictationRetryAvailable, setDictationRetryAvailable] = useState(false);
  const [durationNow, setDurationNow] = useState(Date.now());
  const shortcutOverlay = useShortcutControlOverlay();
  const chatSwitchOverlay = useChatSwitchOverlay();
  const [liveThinkingDisplay, setLiveThinkingDisplay] = useState<{ runKey: string; status: LiveThinkingStatus }>({
    runKey: "",
    status: "Thinking"
  });
  const [scrollDistanceFromBottom, setScrollDistanceFromBottom] = useState(0);
  const selectedChatIdRef = useRef<string | null>(initialChatSelection.id);
  const notificationChatRef = useRef<string | null>(notificationChatId || (!isControlRoomTile ? readNotificationTarget(localStorage)?.chatId : null) || null);
  const notificationNavigationHandlerRef = useRef<(target: NotificationTarget) => void>(() => {});
  const completionGlowTrackerRef = useRef<CompletionGlowTracker>({ chatId: null, pendingJobIds: [] });
  const shortcutPressedCodesRef = useRef(new Set<string>());
  const shortcutPowerIndexRef = useRef(-1);
  const shortcutFastEnabledRef = useRef(false);
  const pendingChatShortcutRef = useRef<{ chatId: string } | null>(null);
  const chatShortcutCommitTimerRef = useRef<number | undefined>(undefined);
  const chatContentRef = useRef<HTMLDivElement | null>(null);
  const chatWorkspaceRef = useRef<HTMLElement | null>(null);
  const composerContainerRef = useRef<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!authenticated || checkingAuth || isControlRoomTile) return;
    const workspace = chatWorkspaceRef.current, composer = composerContainerRef.current, scroller = chatContentRef.current;
    if (workspace && composer && scroller) return installComposerOverlap(workspace, composer, scroller);
  }, [authenticated, checkingAuth, isControlRoomTile]);
  const composerEditorRef = useRef<HTMLDivElement | null>(null);
  const composerSelectionRef = useRef<TextSelection>({ start: 0, end: 0 });
  const chatDetailRequestRef = useRef(0);
  const composerComposingRef = useRef(false);
  const sendingNowRef = useRef(false);
  const [composerComposing, setComposerComposing] = useState(false);
  const uncertainSendsRef = useRef(new Map<string, { key: string; id: string }>());
  const [sendFeedback, setSendFeedback] = useState<{ chatId: string; message: string } | null>(null);
  const promptReceiptClearTimerRef = useRef<number | undefined>(undefined);
  const customKeyboardExitTimerRef = useRef<number | undefined>(undefined);
  const customKeyboardDomSyncFrameRef = useRef<number | undefined>(undefined);
  const customKeyboardDraftSyncTimerRef = useRef<number | undefined>(undefined);
  const pendingCustomKeyboardDraftRef = useRef<{ chatId: string; text: string } | null>(null);
  const customKeyboardEditRef = useRef<{ chatId: string; text: string; selection: TextSelection } | null>(null);
  const customKeyboardFocusOpenSuppressedRef = useRef(false);
  const customKeyboardSelectionAdoptionPendingRef = useRef(false);
  const customKeyboardLastContactRef = useRef<{ chatId: string; at: number } | null>(null);
  const sessionRunChatRefreshRef = useRef(new Set<string>());
  const keyboardTraceBufferRef = useRef<KeyboardTraceEvent[]>(readPendingKeyboardTrace());
  const keyboardTraceSequenceRef = useRef(0);
  const keyboardTraceSessionRef = useRef(
    globalThis.crypto?.randomUUID?.() ?? "keyboard-" + Date.now() + "-" + Math.random().toString(16).slice(2)
  );
  const scrollButtonLastActivationRef = useRef(0);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const dictationStreamRef = useRef<MediaStream | null>(null);
  const dictationChunksRef = useRef<Blob[]>([]);
  const dictationChatIdRef = useRef<string | null>(null);
  const dictationDraftSnapshotRef = useRef("");
  const dictationDraftSelectionRef = useRef<TextSelection>({ start: 0, end: 0 });
  const dictationSubmitModeRef = useRef<"insert" | "send">("insert");
  const pendingDictationAudioRef = useRef<PendingDictationAudio | null>(null);
  const dictationSessionRef = useRef(0);
  const dictationStartingRef = useRef(false);
  const dictationBarsRef = useRef<HTMLDivElement | null>(null);
  const dictationAudioContextRef = useRef<AudioContext | null>(null);
  const dictationAudioSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const dictationAudioResumeHandlerRef = useRef<(() => void) | null>(null);
  const dictationWaveformFrameRef = useRef<number | undefined>(undefined);
  const dictationOverlayExitTimerRef = useRef<number | undefined>(undefined);
  const dictationAudioMetricsRef = useRef<VoiceAudioMetrics>({
    amplitude: 0,
    bass: 0,
    mid: 0,
    treble: 0,
    peak: 0
  });
  const chatShouldAutoScrollRef = useRef(true);
  const chatTopRequestedRef = useRef(false);
  const chatTopScrollAfterRef = useRef(0);
  const chatScrollAnimationRef = useRef<TranscriptScrollAnimation | null>(null);
  const forceNextChatScrollRef = useRef(false);
  const preserveChatScrollRef = useRef<PrependScrollSnapshot | null>(null);
  const prependScrollKeeperRef = useRef<PrependScrollKeeper | null>(null);
  const chatScrollGenerationRef = useRef(0);
  const loadingMoreMessagesRef = useRef(false);
  const menuOpenRef = useRef(menuOpen);
  const activeServerJobIdsByChatRef = useRef<Map<string, Set<string>>>(new Map());
  const chatTurnLimitsRef = useRef<Record<string, number>>({});
  const chatMessageViewModesRef = useRef<Record<string, ChatMessageViewMode>>(chatMessageViewModes);
  const edgeSwipeStartRef = useRef<{ x: number; y: number } | null>(null);
  const notificationStatusRef = useRef<RemoteNotificationState>("default");
  useEffect(
    () => () => {
      if (dictationOverlayExitTimerRef.current !== undefined) window.clearTimeout(dictationOverlayExitTimerRef.current);
    },
    []
  );
  const recordKeyboardTrace = useCallback((event: KeyboardTraceData) => {
    keyboardTraceSequenceRef.current += 1;
    keyboardTraceBufferRef.current.push({
      ...event,
      sequence: keyboardTraceSequenceRef.current,
      capturedAt: Math.round(performance.now() * 100) / 100,
      chatId: selectedChatIdRef.current
    });
    if (keyboardTraceBufferRef.current.length > 3000) {
      keyboardTraceBufferRef.current.splice(0, keyboardTraceBufferRef.current.length - 3000);
    }
  }, []);
  const draft = selectedChatId ? (draftsByChat[selectedChatId] ?? readChatDraft(localStorage, selectedChatId)) : "";
  const latestDraftRef = useRef(draft);
  const customKeyboardDraftPresenceRef = useRef(Boolean(draft.trim()));
  latestDraftRef.current = draft;
  const setDraftForChat = useCallback((chatId: string, text: string) => {
    if (!writeChatDraft(localStorage, chatId, text)) {
      console.warn("[composer] Failed to persist chat draft", { chatId, length: text.length });
    }
    setDraftsByChat((current) => {
      if ((current[chatId] ?? "") === text) {
        return current;
      }

      const next = { ...current };
      if (text) {
        next[chatId] = text;
      } else {
        delete next[chatId];
      }
      return next;
    });
  }, []);
  const setDraft = useCallback(
    (text: string) => {
      const chatId = selectedChatIdRef.current;
      if (chatId) {
        setDraftForChat(chatId, text);
      }
    },
    [setDraftForChat]
  );
  const flushCustomKeyboardDomSync = useCallback(() => {
    window.cancelAnimationFrame(customKeyboardDomSyncFrameRef.current ?? 0);
    customKeyboardDomSyncFrameRef.current = undefined;

    const editor = composerEditorRef.current;
    const chatId = editor?.dataset.chatId;
    const model = customKeyboardEditRef.current;
    if (!editor || !chatId || model?.chatId !== chatId) {
      return;
    }

    composerSelectionRef.current = applyComposerMutation(editor, model.text, model.selection);
    recordKeyboardTrace({
      phase: "dom-flush",
      modelLength: model.text.length,
      domLength: rawTextFromComposerEditor(editor).length,
      caret: model.selection.end
    });
  }, [recordKeyboardTrace]);
  const scheduleCustomKeyboardDomSync = useCallback(() => {
    if (customKeyboardDomSyncFrameRef.current !== undefined) {
      return;
    }

    customKeyboardDomSyncFrameRef.current = window.requestAnimationFrame(() => {
      customKeyboardDomSyncFrameRef.current = undefined;
      const editor = composerEditorRef.current;
      const chatId = editor?.dataset.chatId;
      const model = customKeyboardEditRef.current;
      if (!editor || !chatId || model?.chatId !== chatId) {
        return;
      }

      composerSelectionRef.current = applyComposerMutation(editor, model.text, model.selection);
      recordKeyboardTrace({
        phase: "dom-frame",
        modelLength: model.text.length,
        domLength: rawTextFromComposerEditor(editor).length,
        caret: model.selection.end
      });
    });
  }, [recordKeyboardTrace]);
  const flushCustomKeyboardDraftSync = useCallback(() => {
    window.clearTimeout(customKeyboardDraftSyncTimerRef.current);
    customKeyboardDraftSyncTimerRef.current = undefined;

    const pending = pendingCustomKeyboardDraftRef.current;
    pendingCustomKeyboardDraftRef.current = null;
    if (!pending) {
      return;
    }

    setDraftForChat(pending.chatId, pending.text);
    const editor = composerEditorRef.current;
    if (editor?.dataset.chatId === pending.chatId) {
      setComposerExpanded(composerShouldExpand(editor));
    }
  }, [setDraftForChat]);
  const scheduleCustomKeyboardDraftSync = useCallback((textOverride?: string) => {
    const editor = composerEditorRef.current;
    const chatId = editor?.dataset.chatId;
    if (!editor || !chatId) {
      return;
    }

    const text = textOverride ?? rawTextFromComposerEditor(editor);
    pendingCustomKeyboardDraftRef.current = { chatId, text };
    window.clearTimeout(customKeyboardDraftSyncTimerRef.current);

    // React renders the complete transcript, so do not schedule one for every key.
    // Empty/non-empty transitions stay immediate for Send-button state; full draft
    // persistence happens once the rapid touch stream has been idle briefly.
    const hasContent = customKeyboardDraftPresenceRef.current ? text.length > 0 : /\S/.test(text);
    if (hasContent !== customKeyboardDraftPresenceRef.current) {
      customKeyboardDraftPresenceRef.current = hasContent;
      flushCustomKeyboardDraftSync();
      return;
    }

    customKeyboardDraftSyncTimerRef.current = window.setTimeout(
      flushCustomKeyboardDraftSync,
      customKeyboardDraftSyncDelayMs
    );
  }, [flushCustomKeyboardDraftSync]);
  const rememberComposerSelection = useCallback((editor: HTMLDivElement) => {
    composerSelectionRef.current = selectionInsideComposer(editor, composerSelectionRef.current);
  }, []);
  const adoptBrowserComposerSelection = useCallback((editor: HTMLDivElement) => {
    const selection = browserSelectionInsideComposer(editor);
    const chatId = editor.dataset.chatId;
    if (!selection || !chatId) {
      return false;
    }

    const text = rawTextFromComposerEditor(editor);
    composerSelectionRef.current = selection;
    customKeyboardEditRef.current = { chatId, text, selection };
    recordKeyboardTrace({
      phase: "browser-selection-adopted",
      start: selection.start,
      end: selection.end,
      textLength: text.length
    });
    return true;
  }, [recordKeyboardTrace]);
  const beginBrowserComposerSelection = useCallback((editor: HTMLDivElement) => {
    // Flush any pending model caret before WebKit performs its default tap/drag
    // selection. Selection events are accepted only until the next custom key.
    flushCustomKeyboardDomSync();
    customKeyboardSelectionAdoptionPendingRef.current = true;
    recordKeyboardTrace({
      phase: "browser-selection-start",
      textLength: rawTextFromComposerEditor(editor).length
    });
  }, [flushCustomKeyboardDomSync, recordKeyboardTrace]);
  const adoptPendingBrowserComposerSelection = useCallback((editor: HTMLDivElement) => {
    if (!customKeyboardSelectionAdoptionPendingRef.current) {
      return;
    }

    adoptBrowserComposerSelection(editor);
    // Clear before patching the DOM. Any delayed selectionchange caused by the
    // patch must not move the authoritative caret during rapid typing.
    customKeyboardSelectionAdoptionPendingRef.current = false;
  }, [adoptBrowserComposerSelection]);
  const commitComposerEditorState = useCallback(
    (editor: HTMLDivElement, selectionOverride?: TextSelection) => {
      const chatId = editor.dataset.chatId;
      if (!chatId) {
        return;
      }

      const text = rawTextFromComposerEditor(editor);
      const selection = selectionOverride ?? selectionInsideComposer(editor, composerSelectionRef.current);
      composerSelectionRef.current = selection;
      setDraftForChat(chatId, text);
      setComposerExpanded(composerShouldExpand(editor));
    },
    [setDraftForChat]
  );
  const preserveComposerForTransientFocus = useCallback(() => {
    const editor = composerEditorRef.current;
    const chatId = editor?.dataset.chatId;
    if (!editor || !chatId) {
      return null;
    }

    const liveText = rawTextFromComposerEditor(editor);
    const selection =
      document.activeElement === editor
        ? selectionInsideComposer(editor, composerSelectionRef.current)
        : normalizeTextSelection(liveText, composerSelectionRef.current);
    const snapshot = {
      chatId,
      text: liveText,
      selection
    };
    composerSelectionRef.current = selection;
    setDraftForChat(chatId, liveText);
    return snapshot;
  }, [setDraftForChat]);
  const restoreComposerAfterTransientFocus = useCallback((snapshot: { chatId: string; text: string; selection: TextSelection } | null) => {
    const editor = composerEditorRef.current;
    const chatId = editor?.dataset.chatId;
    if (!editor || !chatId || snapshot?.chatId !== chatId) {
      return;
    }

    syncComposerEditorText(editor, snapshot.text);
    composerSelectionRef.current = snapshot.selection;
  }, []);
  const attachComposerEditor = useCallback((editor: HTMLDivElement | null) => {
    composerEditorRef.current = editor;
    if (!editor) {
      return;
    }

    // Authentication can finish after the draft effect has already run. Restore on the
    // stable editor node itself so a delayed mount never leaves a persisted draft invisible.
    syncComposerEditorText(editor, latestDraftRef.current);
    const end = rawTextFromComposerEditor(editor).length;
    composerSelectionRef.current = { start: end, end };
    setComposerExpanded(composerShouldExpand(editor));
  }, []);
  const insertCustomKeyboardText = useCallback(
    (text: string) => {
      const editor = composerEditorRef.current;
      const chatId = editor?.dataset.chatId;
      if (!editor || !chatId) {
        return;
      }

      adoptPendingBrowserComposerSelection(editor);
      const current =
        customKeyboardEditRef.current?.chatId === chatId
          ? customKeyboardEditRef.current
          : { chatId, text: rawTextFromComposerEditor(editor), selection: composerSelectionRef.current };
      const contactAt = performance.now();
      const previousContact = customKeyboardLastContactRef.current;
      const elapsedSincePreviousContact = previousContact?.chatId === chatId
        ? contactAt - previousContact.at
        : Number.POSITIVE_INFINITY;
      customKeyboardLastContactRef.current = { chatId, at: contactAt };
      const capitalizedText = sentenceCapitalizedInsertion(current.text, current.selection, text);
      const insertedText = correctAlternatingSingleKeyCadence(
        current.text,
        current.selection,
        capitalizedText,
        elapsedSincePreviousContact
      );
      const mutation = insertTextAtSelection(current.text, current.selection, insertedText);
      const domPatched = patchComposerInsertion(editor, current.text, current.selection, insertedText, mutation.text);
      customKeyboardEditRef.current = { chatId, ...mutation };
      composerSelectionRef.current = mutation.selection;
      recordKeyboardTrace({
        phase: "model-insert",
        value: insertedText,
        physicalValue: text,
        cadenceCorrected: insertedText !== capitalizedText,
        contactIntervalMs: Number.isFinite(elapsedSincePreviousContact)
          ? Math.round(elapsedSincePreviousContact)
          : null,
        beforeLength: current.text.length,
        afterLength: mutation.text.length,
        beforeCaret: current.selection.end,
        afterCaret: mutation.selection.end,
        domPatched,
        domLength: editor.firstChild instanceof Text ? editor.firstChild.length : -1
      });
      scheduleCustomKeyboardDomSync();
      scheduleCustomKeyboardDraftSync(mutation.text);
      return shouldCapitalizeAtSelection(mutation.text, mutation.selection);
    },
    [adoptPendingBrowserComposerSelection, recordKeyboardTrace, scheduleCustomKeyboardDomSync, scheduleCustomKeyboardDraftSync]
  );
  const backspaceCustomKeyboardText = useCallback(() => {
    const editor = composerEditorRef.current;
    const chatId = editor?.dataset.chatId;
    if (!editor || !chatId) {
      return;
    }

    customKeyboardLastContactRef.current = null;
    adoptPendingBrowserComposerSelection(editor);
    const current =
      customKeyboardEditRef.current?.chatId === chatId
        ? customKeyboardEditRef.current
        : { chatId, text: rawTextFromComposerEditor(editor), selection: composerSelectionRef.current };
    const mutation = deleteTextBackward(current.text, current.selection);
    const domPatched = patchComposerDeletion(editor, current.text, current.selection, mutation);
    customKeyboardEditRef.current = { chatId, ...mutation };
    composerSelectionRef.current = mutation.selection;
    recordKeyboardTrace({
      phase: "model-backspace",
      beforeLength: current.text.length,
      afterLength: mutation.text.length,
      beforeCaret: current.selection.end,
      afterCaret: mutation.selection.end,
      domPatched,
      domLength: editor.firstChild instanceof Text ? editor.firstChild.length : -1
    });
    scheduleCustomKeyboardDomSync();
    scheduleCustomKeyboardDraftSync(mutation.text);
    return shouldCapitalizeAtSelection(mutation.text, mutation.selection);
  }, [adoptPendingBrowserComposerSelection, recordKeyboardTrace, scheduleCustomKeyboardDomSync, scheduleCustomKeyboardDraftSync]);
  const closeCustomKeyboard = useCallback(() => {
    flushCustomKeyboardDomSync();
    flushCustomKeyboardDraftSync();
    customKeyboardFocusOpenSuppressedRef.current = true;
    customKeyboardSelectionAdoptionPendingRef.current = false;
    setCustomKeyboardOpen(false);
    // Keyboard dismissal is also a composer dismissal. Keep the draft, but
    // return the prompt bar and power slider to their compact idle state.
    setComposerExpanded(false);
    const editor = composerEditorRef.current;
    editor?.blur();
    window.requestAnimationFrame(() => {
      if (customKeyboardFocusOpenSuppressedRef.current && document.activeElement === editor) {
        editor?.blur();
      }
    });
  }, [flushCustomKeyboardDomSync, flushCustomKeyboardDraftSync]);
  const openMobileMenu = useCallback(() => {
    setWorkOpen(false);
    composerEditorRef.current?.blur();
    setComposerExpanded(false);
    setMenuOpen(true);
  }, []);
  const restoreCustomKeyboardComposerFocus = useCallback(() => {
    flushCustomKeyboardDomSync();
    const editor = composerEditorRef.current;
    if (editor && document.activeElement !== editor) {
      composerSelectionRef.current = restoreComposerSelection(
        editor,
        rawTextFromComposerEditor(editor),
        composerSelectionRef.current
      );
    }
  }, [flushCustomKeyboardDomSync]);

  const authHeaders = useMemo(
    () => ({
      "Content-Type": "application/json",
      ...(token ? { "x-control-token": token } : {})
    }),
    [token]
  );

  useEffect(() => {
    cleanupLegacyChatHistoryCache();
  }, []);

  useEffect(() => {
    composerSelectionRef.current = { start: 0, end: 0 };
  }, [selectedChatId]);

  useEffect(() => {
    chatTurnLimitsRef.current = chatTurnLimits;
  }, [chatTurnLimits]);

  const selectedJobs = useMemo(() => {
    if (!selectedChatId) {
      return [];
    }

    return mergeJobsForChat(
      (chatJobs[selectedChatId] ?? []).filter((job) => job.chatId === selectedChatId),
      (state?.runner.recentJobs ?? []).filter((job) => job.chatId === selectedChatId)
    );
  }, [chatJobs, selectedChatId, state?.runner.recentJobs]);

  useEffect(() => {
    if (!isControlRoomTile || window.parent === window) return;

    const advanced = advanceCompletionGlow(completionGlowTrackerRef.current, selectedChatId, selectedJobs);
    completionGlowTrackerRef.current = advanced.tracker;

    if (advanced.completedJobId && selectedChatId) {
      window.parent.postMessage(
        {
          type: "codex-control-room-task-complete",
          slotId: controlRoomSlotId,
          chatId: selectedChatId,
          jobId: advanced.completedJobId
        },
        controlRoomParentOrigin || "*"
      );
    }
  }, [selectedChatId, selectedJobs]);

  useEffect(() => {
    if (!isControlRoomTile || window.parent === window) return;

    const reportControlRoomInteraction = () => {
      window.parent.postMessage(
        { type: "codex-control-room-active", slotId: controlRoomSlotId },
        controlRoomParentOrigin || "*"
      );
      window.parent.postMessage(
        { type: "codex-control-room-task-complete-dismiss", slotId: controlRoomSlotId },
        controlRoomParentOrigin || "*"
      );
    };

    window.addEventListener("pointerdown", reportControlRoomInteraction, true);
    return () => window.removeEventListener("pointerdown", reportControlRoomInteraction, true);
  }, []);
  const selectedChatMessageViewMode = selectedChatId ? (chatMessageViewModes[selectedChatId] ?? defaultChatMessageViewMode) : defaultChatMessageViewMode;
  const selectedChatMessageViewMeta = chatMessageViewModeMeta(selectedChatMessageViewMode);
  const projectOptions = useMemo(() => chatIndex?.projects ?? [], [chatIndex?.projects]);
  // Claude runs as its own user and can only work in folders under /srv/agent-projects.
  const newChatProjectOptions = useMemo(
    () => newAgent === "claude" ? projectOptions.filter((project) => project.projectPath.startsWith(claudeProjectsRoot + "/")) : projectOptions,
    [newAgent, projectOptions]
  );
  const newChatSelectedProjectPath = [newChatProjectPath, selectedChat?.projectPath]
    .find((candidate) => candidate && newChatProjectOptions.some((project) => project.projectPath === candidate))
    ?? newChatProjectOptions[0]?.projectPath ?? "";
  const allProjectsCollapsed =
    projectOptions.length > 0 && projectOptions.every((project) => collapsedProjects.has(project.projectPath));
  const normalizedSidebarSearch = sidebarSearch.trim().toLowerCase();

  useEffect(() => {
    if (!menuOpen) {
      setSidebarOrderSnapshot(null);
      return;
    }

    if (chatIndex) {
      setSidebarOrderSnapshot((current) => current ?? captureSidebarOrder(chatIndex.projects));
    }
  }, [chatIndex, menuOpen]);

  const sidebarProjectGroups = useMemo(() => {
    if (!chatIndex) {
      return [];
    }

    return menuOpen && sidebarOrderSnapshot
      ? applySidebarOrder(chatIndex.projects, sidebarOrderSnapshot)
      : chatIndex.projects;
  }, [chatIndex, menuOpen, sidebarOrderSnapshot]);

  const filteredProjectGroups = useMemo(() => {
    if (!normalizedSidebarSearch) {
      return sidebarProjectGroups;
    }

    return sidebarProjectGroups
      .map((project) => {
        const projectMatches = project.projectName.toLowerCase().includes(normalizedSidebarSearch);
        const chats = projectMatches
          ? project.chats
          : project.chats.filter((chat) => chat.title.toLowerCase().includes(normalizedSidebarSearch));

        return chats.length
          ? {
              ...project,
              chats
            }
          : null;
      })
      .filter((project): project is ChatProjectGroup => Boolean(project));
  }, [normalizedSidebarSearch, sidebarProjectGroups]);
  const queuedServerJobs = useMemo(() => {
    const jobsById = new Map<string, CodexRunJob>();

    for (const job of state?.runner.recentJobs ?? []) {
      if (job.status === "queued" && !chatJobs[job.chatId]) {
        jobsById.set(job.id, job);
      }
    }

    for (const jobs of Object.values(chatJobs)) {
      for (const job of jobs) {
        if (job.status === "queued" && isActiveJob(job)) {
          jobsById.set(job.id, job);
        }
      }
    }

    return sortJobsForChat([...jobsById.values()]);
  }, [chatJobs, state?.runner.recentJobs]);
  const selectedQueuedServerJobs = useMemo(
    () => (selectedChatId ? queuedServerJobs.filter((job) => job.chatId === selectedChatId) : []),
    [queuedServerJobs, selectedChatId]
  );
  const chatSummaryById = useMemo(() => {
    const chats = new Map<string, ChatSummary>();

    for (const project of chatIndex?.projects ?? []) {
      for (const chat of project.chats) {
        chats.set(chat.id, chat);
      }
    }

    return chats;
  }, [chatIndex]);
  const activeRunJobs = useMemo(() => {
    const jobsById = new Map<string, CodexRunJob>();
    const knownJobs: CodexRunJob[] = [];

    const addJob = (job: CodexRunJob) => {
      if (!isActiveJob(job)) {
        return;
      }

      jobsById.set(job.id, { ...jobsById.get(job.id), ...job });
    };

    for (const job of state?.runner.recentJobs ?? []) {
      knownJobs.push(job);
    }

    for (const jobs of Object.values(chatJobs)) {
      for (const job of jobs) {
        knownJobs.push(job);
      }
    }

    for (const job of confirmedActiveJobVersions(knownJobs)) addJob(job);

    const serverRunningChatIds = new Set(
      [...jobsById.values()].filter((job) => job.status === "running").map((job) => job.chatId)
    );

    for (const run of activeSessionRuns) {
      if (
        serverRunningChatIds.has(run.chatId) ||
        !chatSummaryById.has(run.chatId) ||
        knownJobs.some((job) => terminalJobEndsSessionRun(job, run))
      ) {
        continue;
      }

      addJob({
        id: `session-run-${run.chatId}-${run.startedAt}`,
        chatId: run.chatId,
        projectPath: "",
        status: "running",
        createdAt: run.startedAt,
        startedAt: run.startedAt,
        promptPreview: "Started outside this remote",
        textLength: 0,
        message: "Running in Codex"
      });
    }

    return sortJobsForChat([...jobsById.values()]);
  }, [activeSessionRuns, chatJobs, chatSummaryById, state?.runner.recentJobs]);
  const activeRunJobKey = useMemo(
    () =>
      activeRunJobs
        .filter((job) => job.status === "running")
        .map((job) => job.id)
        .join("|"),
    [activeRunJobs]
  );
  const firstIndexedChatId = useMemo(() => firstChatId(chatIndex), [chatIndex]);
  const selectedChatSummaryId =
    selectedChatId ?? firstIndexedChatId;
  const selectedChatSummary = selectedChatSummaryId ? (chatSummaryById.get(selectedChatSummaryId) ?? null) : null;
  const selectedChatForActions = useMemo<ChatDetail | null>(() => {
    if (selectedChat) {
      return selectedChat;
    }

    if (!selectedChatSummary) {
      return null;
    }

    return {
      id: selectedChatSummary.id,
      title: selectedChatSummary.title,
      projectName: selectedChatSummary.projectName,
      projectPath: selectedChatSummary.projectPath,
      createdAt: selectedChatSummary.createdAt,
      updatedAt: selectedChatSummary.updatedAt,
      lastPrompt: null,
      lastResponse: null,
      messages: [],
      messagePage: {
        visibleTurns: 0,
        totalTurns: 0,
        hasMore: false
      },
      hasResponse: selectedChatSummary.hasResponse
    };
  }, [selectedChat, selectedChatSummary]);
  const busyServerChatIds = useMemo(() => {
    const chatIds = new Set<string>();

    for (const job of state?.runner.recentJobs ?? []) {
      if (isActiveJob(job)) {
        chatIds.add(job.chatId);
      }
    }

    for (const jobs of Object.values(chatJobs)) {
      for (const job of jobs) {
        if (isActiveJob(job)) {
          chatIds.add(job.chatId);
        }
      }
    }

    return chatIds;
  }, [chatJobs, state?.runner.recentJobs]);
  const activeJobsByChatId = useMemo(() => {
    const activeJobs = new Map<string, { count: number; running: boolean; startedAt?: string }>();
    const seenJobIds = new Set<string>();

    const addJob = (job: CodexRunJob) => {
      if (!isActiveJob(job) || seenJobIds.has(job.id)) {
        return;
      }

      seenJobIds.add(job.id);
      const current = activeJobs.get(job.chatId) ?? { count: 0, running: false, startedAt: undefined };
      const jobStartedAt = job.status === "running" ? (job.startedAt ?? job.createdAt) : undefined;
      activeJobs.set(job.chatId, {
        count: current.count + 1,
        running: current.running || job.status === "running",
        startedAt:
          current.startedAt && jobStartedAt
            ? Date.parse(current.startedAt) <= Date.parse(jobStartedAt)
              ? current.startedAt
              : jobStartedAt
            : current.startedAt ?? jobStartedAt
      });
    };

    for (const job of activeRunJobs) {
      addJob(job);
    }

    return activeJobs;
  }, [activeRunJobs]);
  const trackServerJob = useCallback((job: CodexRunJob) => {
    const activeJobs = activeServerJobIdsByChatRef.current;
    const current = new Set(activeJobs.get(job.chatId));

    if (isActiveJob(job)) {
      current.add(job.id);
      activeJobs.set(job.chatId, current);
      return;
    }

    current.delete(job.id);

    if (current.size) {
      activeJobs.set(job.chatId, current);
    } else {
      activeJobs.delete(job.chatId);
    }
  }, []);
  const replaceTrackedServerJobsForChat = useCallback((chatId: string, jobs: CodexRunJob[]) => {
    const activeJobs = activeServerJobIdsByChatRef.current;

    if (!jobs.length) {
      activeJobs.delete(chatId);
      return;
    }

    const current = new Set(activeJobs.get(chatId));

    for (const job of jobs) {
      if (isActiveJob(job)) {
        current.add(job.id);
      } else {
        current.delete(job.id);
      }
    }

    if (current.size) {
      activeJobs.set(chatId, current);
    } else {
      activeJobs.delete(chatId);
    }
  }, []);
  const serverChatIsBusyNow = useCallback((chatId: string) => {
    return Boolean(activeServerJobIdsByChatRef.current.get(chatId)?.size);
  }, []);
  const selectedJob = selectedJobs.find(isActiveJob);
  const selectedSessionJob = activeRunJobs.find(
    (job) => job.chatId === selectedChatId && job.status === "running" && job.id.startsWith("session-run-")
  );
  const selectedDisplayJob = selectedJob?.status === "running" ? selectedJob : (selectedSessionJob ?? selectedJob);
  const selectedDisplayJobIsExternal = Boolean(selectedDisplayJob?.id.startsWith("session-run-"));
  const selectedPromptReceipt = promptReceipt?.chatId === selectedChatId ? promptReceipt : null;
  const selectedQueueCount = selectedQueuedServerJobs.length;
  const hasScheduledCapacityRetry = selectedQueuedServerJobs.some(job => Boolean((job.capacityRetryOfJobId || job.rateLimitRetryOfJobId) && job.notBefore));
  const selectedMessagePage = selectedChat?.messagePage;
  const selectedCanLoadMoreMessages = Boolean(selectedChatId && selectedMessagePage?.hasMore);
  const runFailureMessages = useMemo<VisibleChatMessage[]>(
    () =>
      selectedJobs
        .filter((job) => job.status === "failed" || job.status === "stopped")
        .map((job) => ({
          id: `run-status-${job.id}`,
          role: "assistant" as const,
          text: jobDetailText(job),
          createdAt: job.finishedAt ?? job.createdAt,
          isRunFailure: true
        })),
    [selectedJobs]
  );
  const selectedJobDuration =
    selectedDisplayJob?.status === "running"
      ? formatElapsedSeconds(selectedDisplayJob.startedAt ?? selectedDisplayJob.createdAt, selectedDisplayJob.finishedAt, durationNow)
      : "";
  const transcriptMessages = useMemo<ChatTranscriptMessage[]>(() => {
    if (!selectedChat) {
      return [];
    }

    if ((selectedChat.messages ?? []).length) {
      return selectedChat.messages ?? [];
    }

    const fallback: ChatTranscriptMessage[] = [];

    if (selectedChat.lastPrompt) {
      fallback.push({
        id: "last-prompt",
        role: "user",
        kind: "user_prompt",
        label: "You",
        text: selectedChat.lastPrompt.text,
        createdAt: selectedChat.lastPrompt.createdAt
      });
    }

    if (selectedChat.lastResponse) {
      fallback.push({
        id: "last-response",
        role: "assistant",
        kind: "assistant_final",
        label: "Codex",
        text: selectedChat.lastResponse.text,
        createdAt: selectedChat.lastResponse.createdAt,
        isFinal: true
      });
    }

    return fallback;
  }, [selectedChat]);
  const timelineMessages = useMemo<VisibleChatMessage[]>(
    () => {
      const firstTranscriptMs = Date.parse(transcriptMessages[0]?.createdAt ?? "");
      const scopedRunFailures = Number.isFinite(firstTranscriptMs)
        ? runFailureMessages.filter((message) => (Date.parse(message.createdAt) || 0) >= firstTranscriptMs)
        : runFailureMessages;

      return mergeRunStatusTimeline<VisibleChatMessage>(transcriptMessages, scopedRunFailures);
    },
    [runFailureMessages, transcriptMessages]
  );
  const visibleMessages = useMemo<VisibleChatMessage[]>(() => {
    const queueCardIds = new Set(selectedQueuedServerJobs.map(job => job.id));
    // Keep the preview for the handoff to the transcript, but render only the
    // queue card while that same job is visible in Command queue.
    const queuedPreviews = timelineMessages.filter(message => message.queuedJobId && !queueCardIds.has(message.queuedJobId));
    const running = selectedJobs.find(job => job.status === "running" && isActiveJob(job) &&
      job.clientRequestId && job.kind !== "steer" && !job.id.startsWith("session-run-") && !queueCardIds.has(job.id));
    const preview = running?.promptPreview?.trim();
    const runningAt = running ? Date.parse(running.createdAt) : NaN;
    const alreadyShown = running && (
      (pendingPrompt && pendingPrompt.chatId === selectedChatId && pendingPrompt.clientRequestId === running.clientRequestId) ||
      timelineMessages.some(message => {
        if (message.role !== "user" || message.kind === "voice_note") return false;
        if (message.clientRequestId === running.clientRequestId || message.queuedJobId === running.id) return true;
        if (!preview || !(Date.parse(message.createdAt) >= runningAt)) return false;
        const text = message.text.replace(/\s+/g, " ").trim();
        return text === preview || (preview.endsWith("...") && text.startsWith(preview.slice(0, -3)));
      })
    );
    const settledMessages = timelineMessages.filter(message => !message.queuedJobId && (showInjectedInstructions || !isInjectedInstruction(message)));
    if (running && preview && !alreadyShown) {
      // A restored PWA has no in-memory send overlay. Use the confirmed job
      // until its user turn becomes available in the transcript.
      settledMessages.push({
        id: `running-prompt-${running.id}`,
        role: "user",
        kind: "user_prompt",
        text: preview,
        createdAt: running.createdAt,
        model: running.settings?.model,
        reasoningEffort: running.settings?.reasoningEffort,
        speed: running.settings?.speed
      });
    }
    const messages = messagesForViewMode(
      settledMessages,
      selectedChatMessageViewMode,
      selectedDisplayJob
    ).concat(queuedPreviews);
    if (!pendingPrompt || pendingPrompt.chatId !== selectedChatId) return messages;
    // A job event can put the card on screen before the POST reply arrives.
    if (selectedQueuedServerJobs.some(job => job.clientRequestId === pendingPrompt.clientRequestId)) return messages;
    const prompt = pendingPrompt.messages.at(-1);
    if (prompt && transcriptMessages.some(message =>
      message.role === "user" &&
      (message.id === prompt.id ||
        (message.text.trimEnd() === prompt.text.trimEnd() &&
          Date.parse(message.createdAt) >= Date.parse(prompt.createdAt)))
    )) return messages;
    return [...messages, ...pendingPrompt.messages];
  }, [durationNow, selectedChatMessageViewMode, selectedDisplayJob, timelineMessages, showInjectedInstructions, pendingPrompt, selectedChatId, transcriptMessages, selectedQueuedServerJobs, selectedJobs]);
  const visibleMessageItems = useMemo(
    () => transcriptRenderItems(visibleMessages, chatMessageStableSignature),
    [visibleMessages]
  );
  const liveThinkingMessage = visibleMessages.find((message) => message.isLiveThinking);
  const selectedViewHasLiveThinking = Boolean(liveThinkingMessage);
  const liveThinkingRunKey = liveThinkingMessage ? `${selectedChatId ?? "chat"}:${liveThinkingMessage.id}` : "";
  const liveThinkingStatus =
    liveThinkingDisplay.runKey === liveThinkingRunKey ? liveThinkingDisplay.status : "Thinking";
  const lastVisibleMessageKey = visibleMessageItems.at(-1)?.renderKey ?? "";
  const firstVisibleMessageKey = visibleMessageItems.at(0)?.renderKey ?? "";
  const chatShellIsLoading =
    loadingDetail || (loadingChats && !selectedChat) || Boolean(authenticated && selectedChatId && !selectedChat && !chatIndex);
  const topbarTitle = selectedChat?.title ?? selectedChatSummary?.title ?? (chatShellIsLoading ? "Loading chat" : "Select a chat");
  const serverDisplayName = state?.server.name || "Codex";
  const singleChatAccess = state?.access.mode === "single-chat";

  const apiFetch = useCallback(
    async <T,>(url: string, init?: RequestInit): Promise<T> => {
      const response = await fetch(url, {
        ...init,
        headers: {
          ...authHeaders,
          ...(init?.headers ?? {})
        }
      });
      const payload = await readJsonResponse<T>(response, "API request failed");

      if (response.status === 401) {
        localStorage.removeItem(tokenKey);
        setToken("");
        setLoginToken("");
        setAuthenticated(false);
        setState(null);
        setAuthError("Authentication expired. Enter the current control token.");
      }

      if (!response.ok) {
        throw Object.assign(new Error(payload.message ?? "Request failed"), { httpStatus: response.status });
      }

      return payload;
    },
    [authHeaders]
  );
  useEffect(() => {
    if (!workReview || workOpen || selectedChat?.id !== workReview.cid ||
        selectedChat.pendingConfirmation?.id !== workReview.id) return;
    const approval = document.getElementById("pending-chat-confirmation");
    if (approval) {
      approval.focus();
      setWorkReview(null);
    }
  }, [selectedChat, workOpen, workReview]);

  const refreshWork = useCallback(async (signal?: AbortSignal) => {
    if (!authenticated || !state?.access) return;
    try {
      const jobs = await apiFetch<ChatJobsResult>("/api/jobs", { signal });
      if (signal?.aborted) return;
      setChatJobs(current => {
        const next = { ...current };
        for (const job of jobs.jobs) next[job.chatId] = mergeJobsForChat(next[job.chatId] ?? [], [job]);
        return next;
      });
      if (state.access.mode === "full") {
        const inbox = await apiFetch<{ acknowledgments: WorkInput[]; scanError?: string }>("/api/acknowledgments?pending=true&limit=50", { signal });
        if (signal?.aborted) return;
        setWorkInputs(inbox.acknowledgments);
        setWorkFreshness(inbox.scanError ? "Jobs refreshed · confirmation scan unavailable" : "Updated " + new Date().toLocaleTimeString());
      } else {
        setWorkInputs([]);
        setWorkFreshness("Updated " + new Date().toLocaleTimeString());
      }
    } catch {
      if (!signal?.aborted) setWorkFreshness("Could not refresh · showing last known state");
    }
  }, [apiFetch, authenticated, state?.access?.mode]);
  useEffect(() => {
    if (!authenticated || isControlRoomTile) return;
    const controller = new AbortController();
    let refreshing = false;
    const update = () => {
      if (refreshing || document.hidden || !navigator.onLine) return;
      refreshing = true;
      void refreshWork(controller.signal).finally(() => { refreshing = false; });
    };
    const offline = () => setWorkFreshness("Offline · showing last known state");
    if (!navigator.onLine) offline();
    update();
    const timer = window.setInterval(update, workOpen ? 15000 : 60000);
    document.addEventListener("visibilitychange", update);
    window.addEventListener("online", update);
    window.addEventListener("offline", offline);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("online", update);
      window.removeEventListener("offline", offline);
    };
  }, [authenticated, workOpen, refreshWork]);
  const flushKeyboardTrace = useCallback(
    async (reason: string) => {
      const events = keyboardTraceBufferRef.current.splice(0);
      if (!events.length) {
        return;
      }

      try {
        await apiFetch<{ ok: boolean }>("/api/debug/keyboard-events", {
          method: "POST",
          body: JSON.stringify({
            sessionId: keyboardTraceSessionRef.current,
            reason,
            userAgent: navigator.userAgent,
            events
          })
        });
        localStorage.removeItem(keyboardTraceStorageKey);
      } catch {
        keyboardTraceBufferRef.current.unshift(...events);
        if (keyboardTraceBufferRef.current.length > 3000) {
          keyboardTraceBufferRef.current.length = 3000;
        }
        try {
          localStorage.setItem(
            keyboardTraceStorageKey,
            JSON.stringify(keyboardTraceBufferRef.current.slice(-1000))
          );
        } catch {
          // A trace must never interfere with prompt delivery.
        }
      }
    },
    [apiFetch]
  );

  const loadState = useCallback(async () => {
    if (!authenticated) {
      return;
    }

    try {
      setState(await apiFetch<BridgeState>("/api/state", { signal: AbortSignal.timeout(10000) }));
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not load bridge state");
    }
  }, [apiFetch, authenticated]);

  const updateRunSettings = useCallback(
    async (patch: Partial<Pick<CodexRunSettings, "model" | "reasoningEffort" | "speed">>) => {
      if (!authenticated) {
        return;
      }

      setSettingsSaving(true);

      try {
        const result = await apiFetch<RunSettingsResult>("/api/run-settings", {
          method: "PATCH",
          body: JSON.stringify(patch)
        });

        setState((current) =>
          current
            ? {
                ...current,
                runner: {
                  ...current.runner,
                  settings: result.settings,
                  settingsOptions: result.options
                }
              }
            : current
        );
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Could not update run settings");
      } finally {
        setSettingsSaving(false);
      }
    },
    [apiFetch, authenticated]
  );

  const ensureNotificationRegistration = useCallback(async () => {
    if (!supportsServiceWorkerNotifications()) {
      throw new Error("Notifications are not supported in this browser mode");
    }

    const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
    void registration.update().catch(() => {});
    return registration;
  }, []);

  const refreshNotificationStatus = useCallback(async () => {
    if (!authenticated) {
      return;
    }

    if (!supportsServiceWorkerNotifications()) {
      setNotificationStatus("unsupported");
      return;
    }

    if (Notification.permission === "denied") {
      setNotificationStatus("denied");
      return;
    }

    if (!supportsPushNotifications()) {
      setNotificationStatus(Notification.permission === "granted" ? "local" : "default");
      return;
    }

    try {
      const registration = await ensureNotificationRegistration();
      const { publicKey } = await apiFetch<PushPublicKeyResult>("/api/notifications/public-key");
      let subscription = await getFreshPushSubscription(registration, publicKey);

      if (!subscription && Notification.permission === "granted") {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey)
        });
      }

      if (Notification.permission === "granted" && subscription) {
        await apiFetch<ApiResult>("/api/notifications/subscribe", {
          method: "POST",
          body: JSON.stringify({ subscription: subscription.toJSON() })
        });
        setNotificationStatus("enabled");
        return;
      }

      setNotificationStatus(Notification.permission === "granted" ? "default" : Notification.permission);
    } catch {
      setNotificationStatus(Notification.permission === "granted" ? "local" : "default");
    }
  }, [apiFetch, authenticated, ensureNotificationRegistration]);

  const showLocalNotification = useCallback(
    async (payload: { title: string; body: string; tag: string; chatId?: string; jobId?: string }) => {
      if (!supportsServiceWorkerNotifications() || Notification.permission !== "granted") {
        return;
      }

      try {
        const registration = await ensureNotificationRegistration();
        await registration.showNotification(payload.title, {
          body: payload.body,
          tag: payload.tag,
          icon: "/icon-192.png",
          badge: "/apple-touch-icon.png",
          data: {
            url: payload.chatId ? `/?chat=${encodeURIComponent(payload.chatId)}` : "/",
            chatId: payload.chatId,
            jobId: payload.jobId
          }
        });
      } catch {
        return;
      }
    },
    [ensureNotificationRegistration]
  );

  const localNotificationCopyForJob = useCallback(
    async (job: CodexRunJob) => {
      try {
        const chat = await apiFetch<ChatDetail>(`/api/chats/${encodeURIComponent(job.chatId)}`);
        return completionNotificationCopy(job, chat);
      } catch {
        return completionNotificationCopy(job);
      }
    },
    [apiFetch]
  );

  const refreshUsage = useCallback(async () => {
    if (!authenticated) {
      return;
    }

    setUsageRefreshing(true);

    try {
      const [usage] = await Promise.all([
        apiFetch<UsageRefreshResult>("/api/usage/refresh", { method: "POST" })
          .then((result) => result.usage)
          // Older running backends do not expose the on-demand refresh route.
          // Keep tap-to-reload useful until their idle restart activates it.
          .catch(() => apiFetch<BridgeState>("/api/state").then((result) => result.runner.usage)),
        new Promise((resolve) => window.setTimeout(resolve, 800))
      ]);

      setState((current) =>
        current
          ? {
              ...current,
              runner: {
                ...current.runner,
                usage
              }
            }
          : current
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not refresh usage limits");
    } finally {
      setUsageRefreshing(false);
    }
  }, [apiFetch, authenticated]);

  const sendTestNotification = useCallback(async () => {
    const result = await apiFetch<PushTestResult>("/api/notifications/test", {
      method: "POST",
      body: JSON.stringify({})
    });

    if (result.result.sent === 0) {
      await showLocalNotification({
        title: "Codex notifications are on",
        body: "You will get a notification when a remote Codex run finishes.",
        tag: "codex-remote-test"
      });
    }
  }, [apiFetch, showLocalNotification]);

  const enableNotifications = useCallback(async () => {
    if (!supportsServiceWorkerNotifications()) {
      setNotificationStatus("unsupported");
      setNotice("Notifications are not supported in this browser mode.");
      return;
    }

    setNotificationBusy(true);

    try {
      const registration = await ensureNotificationRegistration();
      const permission = Notification.permission === "granted" ? "granted" : await Notification.requestPermission();

      if (permission === "denied") {
        setNotificationStatus("denied");
        setNotice("Notifications are blocked. Enable them in browser settings, then try again.");
        return;
      }

      if (permission !== "granted") {
        setNotificationStatus("default");
        setNotice("Notification permission was not granted.");
        return;
      }

      if (!supportsPushNotifications()) {
        setNotificationStatus("local");
        await showLocalNotification({
          title: "Codex notifications are on",
          body: "This browser can show notifications while the app is open.",
          tag: "codex-remote-local-test"
        });
        return;
      }

      const { publicKey } = await apiFetch<PushPublicKeyResult>("/api/notifications/public-key");
      let subscription = await getFreshPushSubscription(registration, publicKey);

      if (!subscription) {
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey)
        });
      }

      await apiFetch<ApiResult>("/api/notifications/subscribe", {
        method: "POST",
        body: JSON.stringify({ subscription: subscription.toJSON() })
      });

      setNotificationStatus("enabled");
      await sendTestNotification();
      setNotice("Notifications enabled. A test notification was sent.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not enable notifications");
      await refreshNotificationStatus();
    } finally {
      setNotificationBusy(false);
    }
  }, [apiFetch, ensureNotificationRegistration, refreshNotificationStatus, sendTestNotification, showLocalNotification]);

  const handleNotificationsClick = useCallback(() => {
    if (notificationStatusRef.current === "enabled") {
      setNotificationBusy(true);
      void sendTestNotification()
        .then(() => setNotice("Test notification sent."))
        .catch((error: unknown) => setNotice(error instanceof Error ? error.message : "Could not send test notification"))
        .finally(() => setNotificationBusy(false));
      return;
    }

    void enableNotifications();
  }, [enableNotifications, sendTestNotification]);

  const verifyToken = useCallback(
    async (value: string) => {
      const verifiesStoredToken = localStorage.getItem(tokenKey) === value;
      setCheckingAuth(true);
      setAuthError("");

      try {
        const response = await fetch("/api/auth/verify", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(value ? { "x-control-token": value } : {})
          }
        });
        const payload = await readJsonResponse<ApiResult>(response, "Could not verify control token");

        if (!response.ok || !payload.ok) {
          throw new Error(payload.message ?? "Invalid token");
        }

        localStorage.setItem(tokenKey, value);
        const verifiedState = payload.state ?? null;
        if (verifiedState?.access.mode === "single-chat" && verifiedState.access.chatId) {
          selectedChatIdRef.current = verifiedState.access.chatId;
          setSelectedChatId(verifiedState.access.chatId);
          setSelectedChat(null);
          rememberSelectedChatId(verifiedState.access.chatId);
        }

        setToken(value);
        setLoginToken(value);
        setState(verifiedState);
        setAuthenticated(true);
      } catch (error) {
        if (verifiesStoredToken) {
          localStorage.removeItem(tokenKey);
          setToken("");
          setLoginToken("");
        }
        setAuthenticated(false);
        setAuthError(error instanceof Error ? error.message : "Invalid token");
      } finally {
        setCheckingAuth(false);
      }
    },
    []
  );

  const verifyControlRoomToken = useCallback((value: string) => {
    const current = controlRoomVerificationRef.current;
    if (current?.token === value) return current.promise;

    const promise = verifyToken(value);
    controlRoomVerificationRef.current = { token: value, promise };
    void promise.finally(() => {
      if (controlRoomVerificationRef.current?.promise === promise) {
        controlRoomVerificationRef.current = null;
      }
    });
    return promise;
  }, [verifyToken]);

  useEffect(() => {
    if (!isControlRoomTile || window.parent === window) {
      return;
    }

    const targetOrigin = controlRoomParentOrigin || "*";
    const notifyParent = (status: "ready" | "authenticated" | "unauthorized", serverName?: string) => {
      window.parent.postMessage(
        {
          type: "codex-control-room-status",
          slotId: controlRoomSlotId,
          status,
          serverName,
          projectName: selectedChatForActions?.projectName ?? "",
          chatTitle: selectedChatForActions?.title ?? ""
        },
        targetOrigin
      );
    };

    const receiveControlRoomAuthentication = (event: MessageEvent<unknown>) => {
      if (controlRoomParentOrigin && event.origin !== controlRoomParentOrigin) return;
      if (event.source !== window.parent || !event.data || typeof event.data !== "object") return;

      const message = event.data as Record<string, unknown>;
      if (
        message.type !== "codex-control-room-auth" ||
        message.slotId !== controlRoomSlotId ||
        typeof message.token !== "string"
      ) {
        return;
      }

      if (authenticated && token === message.token) {
        notifyParent("authenticated", state?.server.name);
        return;
      }

      void verifyControlRoomToken(message.token);
    };

    window.addEventListener("message", receiveControlRoomAuthentication);
    notifyParent(authenticated ? "authenticated" : authError ? "unauthorized" : "ready", state?.server.name);
    return () => window.removeEventListener("message", receiveControlRoomAuthentication);
  }, [authError, authenticated, selectedChatForActions?.projectName, selectedChatForActions?.title, state?.server.name, token, verifyControlRoomToken]);

  const loadChats = useCallback(async () => {
    if (!authenticated) {
      return;
    }

    setLoadingChats(true);
    try {
      const index = await apiFetch<ChatIndex>("/api/chats");
      setChatIndex(index);
      setSelectedChatId((current) => {
        const next = current && (current === notificationChatRef.current || current === new URL(window.location.href).searchParams.get("chat") || isTemporaryChatId(current) || chatIndexContainsChat(index, current))
          ? current
          : isFreshControlRoomStart
            ? null
            : firstChatId(index);

        if (next) {
          selectedChatIdRef.current = next;
        }

        return next;
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not load chats");
    } finally {
      setLoadingChats(false);
    }
  }, [apiFetch, authenticated]);

  const loadSessionActivity = useCallback(async () => {
    if (!authenticated) {
      return;
    }

    try {
      const result = await apiFetch<SessionActivityResult>("/api/chats/activity");
      const runs = [...(result.runs ?? [])].sort((left, right) => Date.parse(right.startedAt) - Date.parse(left.startedAt));
      setActiveSessionRuns((current) => (sameSessionRunsForRender(current, runs) ? current : runs));
    } catch {
      // Session activity is supplemental; normal chat and queue refreshes remain authoritative.
    }
  }, [apiFetch, authenticated]);

  const chatIsNearBottom = useCallback((element = chatContentRef.current) => {
    if (!element) {
      return true;
    }

    return element.scrollHeight - element.scrollTop - element.clientHeight < 96;
  }, []);

  // Explicit chat navigation always uses the same scroll owner. Guessing from
  // the last touch could select a code block, editor, or the iOS page sentinel.
  const resolveScrollElement = useCallback((_preferred?: HTMLElement | null) => chatContentRef.current, []);

  const updateScrollDebugPosition = useCallback((element?: HTMLElement | null) => {
    const target = resolveScrollElement(element);

    if (!target) {
      setScrollDistanceFromBottom(0);
      return;
    }

    const maxScrollTop = Math.max(0, target.scrollHeight - target.clientHeight);
    const distanceFromBottom = Math.max(0, Math.round(maxScrollTop - target.scrollTop));

    setScrollDistanceFromBottom(distanceFromBottom);
  }, [resolveScrollElement]);

  const updateChatAutoScrollState = useCallback((event?: { currentTarget?: HTMLDivElement }) => {
    const scroller = event?.currentTarget ?? resolveScrollElement();
    chatShouldAutoScrollRef.current = chatIsNearBottom(scroller);
    updateScrollDebugPosition(scroller);
  }, [chatIsNearBottom, resolveScrollElement, updateScrollDebugPosition]);

  const scrollChatToBottom = useCallback((behavior: ScrollBehavior = "auto") => {
    chatScrollAnimationRef.current?.cancel();
    chatScrollAnimationRef.current = null;
    chatTopRequestedRef.current = false;
    preserveChatScrollRef.current = null;
    prependScrollKeeperRef.current?.stop();
    const generation = ++chatScrollGenerationRef.current;
    const refreshScrollPosition = () => {
      updateScrollDebugPosition(resolveScrollElement());
    };

    const performScroll = () => {
      if (generation !== chatScrollGenerationRef.current) return;
      const element = chatContentRef.current;
      if (!element) return;
      const destination = Math.max(0, element.scrollHeight - element.clientHeight);
      if (behavior === "smooth") {
        let animation: TranscriptScrollAnimation;
        animation = animateTranscriptScroll(element, destination, {
          shouldContinue: () => generation === chatScrollGenerationRef.current,
          onScroll: refreshScrollPosition,
          onComplete: () => {
            if (chatScrollAnimationRef.current === animation) chatScrollAnimationRef.current = null;
            refreshScrollPosition();
          }
        });
        chatScrollAnimationRef.current = animation.active ? animation : null;
        return;
      }
      element.scrollTo({ top: destination, left: element.scrollLeft, behavior: "instant" });
      refreshScrollPosition();
    };
    performScroll();
    if (behavior !== "smooth") {
      window.requestAnimationFrame(performScroll);
      window.setTimeout(performScroll, 80);
      window.setTimeout(performScroll, 300);
    }

    chatShouldAutoScrollRef.current = true;
  }, [resolveScrollElement, updateScrollDebugPosition]);

  const releaseChatScroll = useCallback(() => {
    // Touch/wheel/keyboard input is a new navigation intent, not just a reason
    // to clear the top flag. Cancel every delayed bottom/history correction.
    chatScrollGenerationRef.current += 1;
    chatScrollAnimationRef.current?.cancel();
    chatScrollAnimationRef.current = null;
    chatTopRequestedRef.current = false;
    forceNextChatScrollRef.current = false;
    chatShouldAutoScrollRef.current = false;
    // While an older page is fetching, keep its intent: loadChatDetail captures
    // the reader's updated position immediately before inserting that page.
    if (!loadingMoreMessagesRef.current) preserveChatScrollRef.current = null;
    prependScrollKeeperRef.current?.stop();
  }, []);

  const scrollChatToTop = useCallback(() => {
    // Return to reading the transcript. Leaving a native keyboard focused can
    // make Safari pan its visual viewport back to the offscreen composer.
    const focusedEditor = document.activeElement;
    const editingPrompt = focusedEditor instanceof HTMLElement && focusedEditor.closest(".composer")
      && focusedEditor.matches("input, textarea, [contenteditable=true]");
    const nativeStatusTap = document.documentElement.dataset.statusBarScroll === "true";
    const keyboardDelay = nativeStatusTap ? (editingPrompt ? 450 : 200) : 0;
    if (editingPrompt) focusedEditor.blur();
    // Explicit navigation wins over delayed bottom-following and older-message
    // anchor restoration. Target the transcript, never a nested code block.
    chatScrollAnimationRef.current?.cancel();
    chatScrollAnimationRef.current = null;
    const generation = ++chatScrollGenerationRef.current;
    forceNextChatScrollRef.current = false;
    chatShouldAutoScrollRef.current = false;
    chatTopRequestedRef.current = true;
    chatTopScrollAfterRef.current = performance.now() + keyboardDelay;
    preserveChatScrollRef.current = null;
    prependScrollKeeperRef.current?.stop();
    const scroller = chatContentRef.current;
    if (!scroller) return;
    const performScroll = () => {
      if (generation !== chatScrollGenerationRef.current || !chatTopRequestedRef.current) return;
      const remainingDelay = chatTopScrollAfterRef.current - performance.now();
      if (remainingDelay > 0) {
        window.setTimeout(performScroll, Math.ceil(remainingDelay));
        return;
      }
      chatTopRequestedRef.current = false;
      let animation: TranscriptScrollAnimation;
      animation = animateTranscriptScroll(scroller, 0, {
        shouldContinue: () => generation === chatScrollGenerationRef.current,
        onScroll: () => updateScrollDebugPosition(scroller),
        onComplete: () => {
          if (chatScrollAnimationRef.current === animation) chatScrollAnimationRef.current = null;
          updateScrollDebugPosition(scroller);
        }
      });
      chatScrollAnimationRef.current = animation.active ? animation : null;
    };
    // Finish the native document animation (or keyboard dismissal) before
    // changing the transcript. Repeated writes during it corrupt iOS tiles.
    if (keyboardDelay) window.setTimeout(performScroll, keyboardDelay);
    else performScroll();
  }, [updateScrollDebugPosition]);

  useEffect(() => {
    if (isControlRoomTile || window.top !== window || !window.matchMedia("(pointer: coarse)").matches) return;
    return installMobileViewport(window);
  }, []);

  useEffect(() => {
    if (!authenticated || !selectedChatId || isControlRoomTile || window.top !== window || menuOpen
      || selectedInstructionFile || selectedPdfFile || dictationStarting || dictationRecording || dictationProcessing
      || !supportsStatusBarScrollBridge(navigator, window.matchMedia("(display-mode: standalone)").matches)) return;
    return installStatusBarScrollBridge(window, scrollChatToTop);
  }, [authenticated, selectedChatId, menuOpen, selectedInstructionFile, selectedPdfFile, dictationStarting,
    dictationRecording, dictationProcessing, scrollChatToTop]);

  useEffect(() => {
    if (!isControlRoomTile || window.parent === window) return;
    const receiveControlRoomCommand = (event: MessageEvent<unknown>) => {
      if (controlRoomParentOrigin && event.origin !== controlRoomParentOrigin) return;
      if (event.source !== window.parent || !event.data || typeof event.data !== "object") return;
      const message = event.data as Record<string, unknown>;
      if (message.type === "codex-control-room-scroll-bottom" && message.slotId === controlRoomSlotId) {
        scrollChatToBottom("auto");
      }
    };
    const requestGlobalScroll = (event: KeyboardEvent) => {
      if (event.ctrlKey && !event.altKey && !event.metaKey && event.key === "ArrowDown") {
        event.preventDefault();
        window.parent.postMessage(
          { type: "codex-control-room-scroll-all-request", slotId: controlRoomSlotId },
          controlRoomParentOrigin || "*"
        );
      }
    };
    window.addEventListener("message", receiveControlRoomCommand);
    window.addEventListener("keydown", requestGlobalScroll);
    return () => {
      window.removeEventListener("message", receiveControlRoomCommand);
      window.removeEventListener("keydown", requestGlobalScroll);
    };
  }, [scrollChatToBottom]);

  const requestChatScroll = useCallback((force = true) => {
    if (force) {
      chatTopRequestedRef.current = false;
      forceNextChatScrollRef.current = true;
      preserveChatScrollRef.current = null;
      prependScrollKeeperRef.current?.stop();
      chatScrollGenerationRef.current += 1;
    }

    setChatScrollVersion((version) => version + 1);
  }, []);

  const loadChatDetail = useCallback(
    async (
      chatId: string,
      quiet = false,
      requestedTurns?: number,
      requestedMode?: ChatMessageViewMode
    ) => {
      // A skipped refresh must not invalidate the in-flight history request.
      if (selectedChatIdRef.current !== chatId ||
          (quiet && requestedTurns === undefined && loadingMoreMessagesRef.current)) {
        return false;
      }
      const requestId = chatDetailRequestRef.current + 1;
      chatDetailRequestRef.current = requestId;
      const messageMode = requestedMode ?? chatMessageViewModesRef.current[chatId] ?? defaultChatMessageViewMode;
      const cachedDetail = getCachedChatHistory(chatId, messageMode);
      const turns = Math.max(1, requestedTurns ?? chatTurnLimitsRef.current[chatId] ?? defaultChatTurns);
      const preserveExistingMessages = quiet && requestedMode === undefined;
      const isCurrent = () => requestId === chatDetailRequestRef.current && selectedChatIdRef.current === chatId;

      if (!quiet) {
        setLoadingDetail(!cachedDetail);
      }

      const cachedTurns = cachedDetail?.messagePage?.visibleTurns ?? defaultChatTurns;

      // Cache is for foreground loads only. Applying cached detail during quiet polling causes a
      // cache-to-server transcript bounce every interval, which is visible as flicker in iOS PWAs.
      if (!quiet && cachedDetail && cachedTurns >= turns && isCurrent()) {
        setSelectedChat((current) => {
          if (!isCurrent()) return current;
          const next = mergeChatDetailPreservingOptimistic(current, cachedDetail, preserveExistingMessages);

          // Quiet polling is a freshness check. Do not replace the rendered chat for volatile IDs/status/metadata churn:
          // iOS PWAs repaint and can jump scroll every polling tick when the transcript array is needlessly replaced.
          if (quiet && sameChatDetailForQuietRefresh(current, next)) {
            return current;
          }

          return sameChatDetailForRender(current, next) ? current : next;
        });
        if (!quiet) {
          requestChatScroll();
        }
      }

      try {
        const detail = await apiFetch<ChatDetail>(
          `/api/chats/${encodeURIComponent(chatId)}?turns=${encodeURIComponent(String(turns))}&mode=${encodeURIComponent(messageMode)}`
        );

        if (!isCurrent()) {
          return false;
        }

        if (detail.id !== chatId) {
          throw new Error("Chat history did not match the requested chat");
        }

        // The reader may have scrolled while the page was fetching. Capture the
        // latest position immediately before committing the expanded transcript.
        const pendingScroll = preserveChatScrollRef.current;
        if (requestedTurns !== undefined && pendingScroll?.chatId === chatId) {
          const scroller = pendingScroll.scroller ?? chatContentRef.current;
          if (scroller) preserveChatScrollRef.current = capturePrependScrollSnapshot(scroller, chatId);
        }

        setSelectedChat((current) => {
          if (!isCurrent()) return current;
          // Quiet refreshes return a moving last-N-turn window. Keep the already-rendered
          // prefix and merge the new tail into it; dropping the first turn here changes the
          // scroll height underneath mobile Safari every time a new prompt reaches Codex.
          const next = mergeChatDetailPreservingOptimistic(current, detail, preserveExistingMessages);

          // Quiet polling is a freshness check. Do not replace the rendered chat for volatile IDs/status/metadata churn:
          // iOS PWAs repaint and can jump scroll every polling tick when the transcript array is needlessly replaced.
          if (quiet && sameChatDetailForQuietRefresh(current, next)) {
            return current;
          }

          return sameChatDetailForRender(current, next) ? current : next;
        });
        if (!quiet) {
          requestChatScroll();
        }
        return true;
      } catch (error) {
        if (!isCurrent()) {
          return false;
        }

        setNotice(error instanceof Error ? error.message : "Could not load chat");
        return false;
      } finally {
        if (isCurrent()) {
          setLoadingDetail(false);
        }
      }
    },
    [apiFetch, requestChatScroll]
  );

  const loadChatJobs = useCallback(
    async (chatId: string) => {
      if (reorderingChatIdsRef.current.has(chatId)) return;
      const requestId = (chatJobsRequestIdsRef.current.get(chatId) ?? 0) + 1;
      chatJobsRequestIdsRef.current.set(chatId, requestId);
      try {
        const result = await apiFetch<ChatJobsResult>(`/api/chats/${encodeURIComponent(chatId)}/jobs`, { signal: AbortSignal.timeout(10000) });
        if (chatJobsRequestIdsRef.current.get(chatId) !== requestId || reorderingChatIdsRef.current.has(chatId)) return;
        replaceTrackedServerJobsForChat(chatId, result.jobs);
        setChatJobs((current) => {
          const nextJobs = keepRecentChatJobs(result.jobs);

          return sameJobsForRender(current[chatId], nextJobs)
            ? current
            : {
                ...current,
                [chatId]: nextJobs
              };
        });
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Could not load command queue");
      }
    },
    [apiFetch, replaceTrackedServerJobsForChat]
  );

  const loadShortcutInstructions = useCallback(async () => {
    if (!authenticated) {
      return;
    }

    setInstructionsLoading(true);
    setInstructionsError("");

    try {
      setShortcutInstructions(await apiFetch<ShortcutInstructionsResult>("/api/shortcut-instructions"));
    } catch (error) {
      setInstructionsError(error instanceof Error ? error.message : "Could not load shortcut instructions");
    } finally {
      setInstructionsLoading(false);
    }
  }, [apiFetch, authenticated]);

  const copyInstructions = useCallback(
    async (files: ShortcutInstructionFile[]) => {
      try {
        await navigator.clipboard.writeText(formatShortcutInstructions(files));
        setNotice(files.length === 1 ? "Instruction file copied" : "Shortcut instructions copied");
      } catch {
        setNotice("Clipboard copy is unavailable in this browser");
      }
    },
    []
  );

  const openInstructionFile = useCallback((file: ShortcutInstructionFile) => {
    setSelectedInstructionFile(file);
    setSelectedInstructionContent(file.content ?? "");
    setSelectedInstructionError("");
    setSelectedInstructionLoading(true);
  }, []);

  const openLocalTextFile = useCallback((filePath: string, label: string) => {
    const params = new URLSearchParams({ path: filePath });
    const name = localFileLabel(filePath, label);

    setSelectedInstructionFile({
      name,
      path: filePath,
      relativePath: name,
      mediaUrl: `/api/local-file?${params.toString()}`,
      size: 0,
      updatedAt: new Date().toISOString(),
      content: ""
    });
    setSelectedInstructionContent("");
    setSelectedInstructionError("");
    setSelectedInstructionLoading(true);
  }, []);

  const openLocalPdfFile = useCallback((filePath: string, label: string) => {
    setSelectedPdfFile({
      path: filePath,
      label: localFileLabel(filePath, label),
      mediaUrl: localDownloadUrl(filePath, token, "inline"),
      downloadUrl: localDownloadUrl(filePath, token, "attachment")
    });
  }, [token]);

  const closeInstructionFile = useCallback(() => {
    setSelectedInstructionFile(null);
    setSelectedInstructionContent("");
    setSelectedInstructionError("");
    setSelectedInstructionLoading(false);
  }, []);

  const closePdfFile = useCallback(() => {
    setSelectedPdfFile(null);
    setPdfDownloading(false);
  }, []);

  const downloadSelectedPdfFile = useCallback(async () => {
    if (!selectedPdfFile || pdfDownloading) {
      return;
    }

    setPdfDownloading(true);

    try {
      const response = await fetch(selectedPdfFile.downloadUrl, {
        headers: token ? { "x-control-token": token } : undefined
      });

      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || "Could not download PDF");
      }

      const blob = await response.blob();
      const fileName = localFileDownloadName(selectedPdfFile.path, selectedPdfFile.label, ".pdf");
      const file = new File([blob], fileName, { type: blob.type || "application/pdf" });
      const sharePayload: ShareData = {
        files: [file],
        title: selectedPdfFile.label
      };

      if (navigator.canShare?.(sharePayload) && navigator.share) {
        await navigator.share(sharePayload);
        return;
      }

      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = objectUrl;
      link.download = fileName;
      link.rel = "noopener";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not download PDF");
    } finally {
      setPdfDownloading(false);
    }
  }, [pdfDownloading, selectedPdfFile, token]);

  const rememberJob = useCallback(
    (job: CodexRunJob) => {
      trackServerJob(job);
      setChatJobs((current) => ({
        ...current,
        [job.chatId]: mergeJobsForChat(current[job.chatId] ?? [], [job])
      }));
    },
    [trackServerJob]
  );

  const startPromptReceipt = useCallback((chatId: string, promptText: string, message = "Sending to server") => {
    const receipt: PromptReceipt = {
      id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
      chatId,
      status: "sending",
      promptPreview: previewText(promptText, "Prompt"),
      message,
      createdAt: new Date().toISOString()
    };

    if (promptReceiptClearTimerRef.current !== undefined) {
      window.clearTimeout(promptReceiptClearTimerRef.current);
      promptReceiptClearTimerRef.current = undefined;
    }

    setPromptReceipt(receipt);
    return receipt.id;
  }, []);

  const finishPromptReceipt = useCallback((receiptId: string, message = "Server received") => {
    setPromptReceipt((current) => (current?.id === receiptId ? { ...current, status: "received", message } : current));

    if (promptReceiptClearTimerRef.current !== undefined) {
      window.clearTimeout(promptReceiptClearTimerRef.current);
    }

    promptReceiptClearTimerRef.current = window.setTimeout(() => {
      setPromptReceipt((current) => (current?.id === receiptId ? null : current));
      promptReceiptClearTimerRef.current = undefined;
    }, 1400);
  }, []);

  const clearPromptReceipt = useCallback((receiptId?: string) => {
    if (promptReceiptClearTimerRef.current !== undefined) {
      window.clearTimeout(promptReceiptClearTimerRef.current);
      promptReceiptClearTimerRef.current = undefined;
    }

    setPromptReceipt((current) => (!receiptId || current?.id === receiptId ? null : current));
  }, []);

  const refreshWorkspace = useCallback(async () => {
    if (!authenticated) {
      return;
    }

    setNotice("");
    await Promise.all([
      loadChats(),
      loadState(),
      selectedChatId
        ? loadChatDetail(selectedChatId, true)
        : Promise.resolve(),
      selectedChatId ? loadChatJobs(selectedChatId) : Promise.resolve()
    ]);
  }, [authenticated, loadChatDetail, loadChatJobs, loadChats, loadState, selectedChatId]);

  const refreshSelectedChat = useCallback(async () => {
    const chatId = selectedChatIdRef.current;

    if (!authenticated || !chatId || refreshingChat) {
      return;
    }

    setNotice("");
    setRefreshingChat(true);

    try {
      await loadChatJobs(chatId);
      await loadChatDetail(chatId, true);
    } finally {
      setRefreshingChat(false);
    }
  }, [authenticated, loadChatDetail, loadChatJobs, refreshingChat]);

  const cycleSelectedChatMessageViewMode = useCallback(() => {
    const chatId = selectedChatIdRef.current;

    if (!chatId) {
      return;
    }

    const nextMode = nextChatMessageViewMode(chatMessageViewModesRef.current[chatId] ?? defaultChatMessageViewMode);
    setChatMessageViewModes((current) => {
      const next = {
        ...current,
        [chatId]: nextMode
      };
      chatMessageViewModesRef.current = next;
      return next;
    });
    setSelectedChat((current) => getCachedChatHistory(chatId, nextMode) ?? current);
    void loadChatDetail(chatId, true, undefined, nextMode);
  }, [loadChatDetail]);

  const loadMoreMessages = useCallback(async () => {
    const chatId = selectedChatIdRef.current;

    if (!authenticated || !chatId || loadingMoreMessagesRef.current) {
      return;
    }

    const currentLimit = chatTurnLimitsRef.current[chatId] ?? selectedChat?.messagePage?.visibleTurns ?? defaultChatTurns;
    const nextLimit = currentLimit + chatTurnPageSize;
    const scroller = resolveScrollElement(chatContentRef.current);

    prependScrollKeeperRef.current?.stop();
    chatScrollGenerationRef.current += 1;
    chatShouldAutoScrollRef.current = false;
    chatTopRequestedRef.current = false;
    forceNextChatScrollRef.current = false;
    preserveChatScrollRef.current = scroller ? capturePrependScrollSnapshot(scroller, chatId) : null;

    loadingMoreMessagesRef.current = true;
    setLoadingMoreMessages(true);
    setChatTurnLimits((current) => {
      const next = { ...current, [chatId]: nextLimit };
      chatTurnLimitsRef.current = next;
      return next;
    });

    try {
      const applied = await loadChatDetail(chatId, true, nextLimit);
      if (!applied) {
        if (preserveChatScrollRef.current?.chatId === chatId) preserveChatScrollRef.current = null;
        setChatTurnLimits((current) => {
          if (current[chatId] !== nextLimit) return current;
          const next = { ...current, [chatId]: currentLimit };
          chatTurnLimitsRef.current = next;
          return next;
        });
      }
    } finally {
      loadingMoreMessagesRef.current = false;
      setLoadingMoreMessages(false);
      if (selectedChatIdRef.current === chatId) requestChatScroll(false);
    }
  }, [authenticated, loadChatDetail, requestChatScroll, resolveScrollElement, selectedChat?.messagePage?.visibleTurns]);

  const openRunBoard = useCallback(() => {
    setRunBoardOpen(true);
    document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);

  const closeRunBoard = useCallback(() => {
    setRunBoardOpen(false);

    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => undefined);
    }
  }, []);

  const selectStartedChat = useCallback(
    async (chat: ChatDetail) => {
      rememberCachedChatHistory(chat);
      chatDetailRequestRef.current += 1;
      selectedChatIdRef.current = chat.id;
      setSelectedChatId(chat.id);
      setSelectedChat(chat);
      setChatTurnLimits((current) => ({ ...current, [chat.id]: Math.max(chat.messagePage?.visibleTurns ?? defaultChatTurns, defaultChatTurns) }));
      setProjectActionMode(null);
      setProjectActionError("");
      setChatActionMode(null);
      setChatActionError("");
      setInstructionsOpen(false);
      setMenuOpen(false);
      requestChatScroll();
      await loadChats();
      selectedChatIdRef.current = chat.id;
      setSelectedChatId(chat.id);
      setSelectedChat(chat);
      void loadChatJobs(chat.id);
      void loadChatDetail(chat.id, true);
    },
    [loadChatDetail, loadChatJobs, loadChats, requestChatScroll]
  );

  function upsertChatSummary(chat: ChatDetail, previousChatId?: string) {
    setChatIndex((current) => {
      if (!current) {
        return current;
      }

      const summary = summaryFromChat(chat);
      let foundProject = false;
      let addedNewChat = false;
      const projects = current.projects.map((project) => {
        const filteredChats = project.chats.filter((candidate) => candidate.id !== chat.id && candidate.id !== previousChatId);

        if (project.projectPath !== chat.projectPath) {
          return {
            ...project,
            chats: filteredChats
          };
        }

        foundProject = true;
        addedNewChat = !project.chats.some((candidate) => candidate.id === chat.id || candidate.id === previousChatId);

        return {
          ...project,
          updatedAt: chat.updatedAt,
          chats: [summary, ...filteredChats]
        };
      });

      if (!foundProject) {
        addedNewChat = true;
        projects.unshift({
          projectName: chat.projectName,
          projectPath: chat.projectPath,
          updatedAt: chat.updatedAt,
          chats: [summary]
        });
      }

      return {
        ...current,
        totalChats: current.totalChats + (addedNewChat ? 1 : 0),
        projects
      };
    });
  }

  function removeChatSummary(chatId: string) {
    setChatIndex((current) => {
      if (!current) {
        return current;
      }

      let removed = false;
      const projects = current.projects.map((project) => {
        const chats = project.chats.filter((chat) => {
          const keep = chat.id !== chatId;

          if (!keep) {
            removed = true;
          }

          return keep;
        });

        return { ...project, chats };
      });

      return {
        ...current,
        totalChats: Math.max(0, current.totalChats - (removed ? 1 : 0)),
        projects
      };
    });
  }

  function selectOptimisticFork(sourceChat: ChatDetail, name: string) {
    const createdAt = new Date().toISOString();
    const optimisticId = `optimistic-fork-${Date.parse(createdAt) || Date.now()}`;
    const forkMarker: ChatTranscriptMessage = {
      id: `forked-from-${optimisticId}`,
      role: "system",
      kind: "forked_from",
      label: "Forked chat",
      text: `Forked from ${sourceChat.title}`,
      createdAt
    };
    const optimisticChat: ChatDetail = {
      ...sourceChat,
      id: optimisticId,
      title: name,
      createdAt,
      updatedAt: createdAt,
      messages: [...(sourceChat.messages ?? []), forkMarker],
      messagePage: sourceChat.messagePage
        ? { ...sourceChat.messagePage }
        : {
            visibleTurns: defaultChatTurns,
            totalTurns: 0,
            hasMore: false
          }
    };

    upsertChatSummary(optimisticChat);
    chatDetailRequestRef.current += 1;
    selectedChatIdRef.current = optimisticId;
    setSelectedChatId(optimisticId);
    setSelectedChat(optimisticChat);
    setChatTurnLimits((current) => ({ ...current, [optimisticId]: Math.max(optimisticChat.messagePage?.visibleTurns ?? defaultChatTurns, defaultChatTurns) }));
    setChatActionMode(null);
    setChatActionError("");
    requestChatScroll();

    return { optimisticId, optimisticChat };
  }

  function selectPendingStartedChat(input: {
    pendingId: string;
    projectPath: string;
    projectName: string;
    title: string;
    prompt?: string;
    createdAt?: string;
  }) {
    const createdAt = input.createdAt ?? new Date().toISOString();
    const optimisticId = `pending-chat-${input.pendingId}`;
    const prompt = input.prompt?.trim() ?? "";
    const messages: ChatTranscriptMessage[] = prompt
      ? [
          {
            id: `pending-prompt-${input.pendingId}`,
            role: "user",
            kind: "user_prompt",
            text: prompt,
            createdAt
          }
        ]
      : [];
    const optimisticChat: ChatDetail = {
      id: optimisticId,
      title: input.title,
      projectName: input.projectName,
      projectPath: input.projectPath,
      createdAt,
      updatedAt: createdAt,
      lastPrompt: prompt ? { text: prompt, createdAt } : null,
      lastResponse: null,
      messages,
      messagePage: {
        visibleTurns: defaultChatTurns,
        totalTurns: prompt ? 1 : 0,
        hasMore: false
      },
      hasResponse: false
    };

    upsertChatSummary(optimisticChat);
    chatDetailRequestRef.current += 1;
    selectedChatIdRef.current = optimisticId;
    setSelectedChatId(optimisticId);
    setSelectedChat(optimisticChat);
    setChatTurnLimits((current) => ({ ...current, [optimisticId]: defaultChatTurns }));
    setProjectActionMode(null);
    setProjectActionError("");
    setInstructionsOpen(false);
    setMenuOpen(false);
    requestChatScroll();

    return { optimisticId, optimisticChat };
  }

  async function waitForStartedChat(pendingId: string, optimisticId: string) {
    const deadline = Date.now() + 4 * 60 * 1000;
    let lastStatus: ProjectChatStartResult | null = null;

    while (Date.now() < deadline) {
      await delay(1500);

      try {
        const result = await apiFetch<ProjectChatStartResult>(`/api/chat-starts/${encodeURIComponent(pendingId)}`);
        lastStatus = result;

        if (result.status === "completed" && result.chat) {
          removeCachedChatHistory(optimisticId);
          upsertChatSummary(result.chat, optimisticId);
          rememberCachedChatHistory(result.chat);
          setNotice(result.message ?? "Chat started");

          if (selectedChatIdRef.current === optimisticId) {
            chatDetailRequestRef.current += 1;
            selectedChatIdRef.current = result.chat.id;
            setSelectedChatId(result.chat.id);
            setSelectedChat(result.chat);
            setChatTurnLimits((current) => ({
              ...current,
              [result.chat!.id]: Math.max(result.chat!.messagePage?.visibleTurns ?? defaultChatTurns, defaultChatTurns)
            }));
            requestChatScroll();
            void loadChatJobs(result.chat.id);
            void loadChatDetail(result.chat.id, true);
          } else {
            setUnreadChatIds((current) => new Set(current).add(result.chat!.id));
          }

          void loadChats();
          return;
        }

        if (result.status === "failed") {
          removeCachedChatHistory(optimisticId);
          removeChatSummary(optimisticId);

          if (selectedChatIdRef.current === optimisticId) {
            selectedChatIdRef.current = null;
            setSelectedChatId(null);
            setSelectedChat(null);
          }

          setProjectActionError(result.error ?? result.message ?? "Could not start chat");
          setNotice(result.error ?? result.message ?? "Could not start chat");
          void loadChats();
          return;
        }
      } catch (error) {
        lastStatus = null;
      }
    }

    setNotice(lastStatus?.message ?? "Chat start is still running. Refresh the chat list in a moment.");
  }

  function openProjectAction(mode: "project" | "chat") {
    setProjectActionMode((current) => (current === mode ? null : mode));
    setProjectActionError("");
    setChatActionMode(null);
    setChatActionError("");
    setInstructionsOpen(false);

    if (mode === "chat" && !newChatProjectPath) {
      setNewChatProjectPath(selectedChat?.projectPath ?? projectOptions[0]?.projectPath ?? "");
    }
  }

  function openChatAction(mode: "rename" | "fork") {
    if (!selectedChatForActions) {
      return;
    }

    setChatActionMode((current) => (current === mode ? null : mode));
    setChatActionName(mode === "rename" ? selectedChatForActions.title : `${selectedChatForActions.title} fork`);
    setChatActionError("");
    setProjectActionMode(null);
    setProjectActionError("");
    setInstructionsOpen(false);
  }

  async function submitChatAction(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!selectedChatForActions || !chatActionMode || chatActionBusy) {
      return;
    }

    const name = chatActionName.replace(/\s+/g, " ").trim();

    if (!name) {
      setChatActionError("Chat name is required");
      return;
    }

    const mode = chatActionMode;
    const sourceChat = selectedChatForActions;
    const optimisticFork = mode === "fork" ? selectOptimisticFork(sourceChat, name) : null;

    setChatActionBusy(true);
    setChatActionError("");

    try {
      const result = await apiFetch<ChatMutationResult>(
        mode === "rename" ? `/api/chats/${encodeURIComponent(sourceChat.id)}` : `/api/chats/${encodeURIComponent(sourceChat.id)}/fork`,
        {
          method: mode === "rename" ? "PATCH" : "POST",
          body: JSON.stringify(mode === "rename" ? { title: name } : { name })
        }
      );

      setNotice(result.message ?? (mode === "rename" ? "Chat renamed" : "Chat forked"));
      setChatActionMode(null);
      setChatActionName("");

      if (mode === "fork") {
        if (optimisticFork) {
          removeCachedChatHistory(optimisticFork.optimisticId);
          upsertChatSummary(result.chat, optimisticFork.optimisticId);
        }

        rememberCachedChatHistory(result.chat);
        chatDetailRequestRef.current += 1;
        selectedChatIdRef.current = result.chat.id;
        setSelectedChatId(result.chat.id);
        setSelectedChat(result.chat);
        setChatTurnLimits((current) => ({ ...current, [result.chat.id]: Math.max(result.chat.messagePage?.visibleTurns ?? defaultChatTurns, defaultChatTurns) }));
        requestChatScroll();
        await loadChats();
        void loadChatJobs(result.chat.id);
        void loadChatDetail(result.chat.id, true);
        return;
      }

      rememberCachedChatHistory(result.chat);
      selectedChatIdRef.current = result.chat.id;
      setSelectedChatId(result.chat.id);
      setSelectedChat(result.chat);
      await loadChats();
      void loadChatDetail(result.chat.id, true);
    } catch (error) {
      if (optimisticFork) {
        removeCachedChatHistory(optimisticFork.optimisticId);
        removeChatSummary(optimisticFork.optimisticId);
        selectedChatIdRef.current = sourceChat.id;
        setSelectedChatId(sourceChat.id);
        setSelectedChat(sourceChat);
        setChatActionMode("fork");
        setChatActionName(name);
      }

      setChatActionError(error instanceof Error ? error.message : mode === "rename" ? "Could not rename chat" : "Could not fork chat");
    } finally {
      setChatActionBusy(false);
    }
  }

  async function submitNewProject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (projectActionBusy) {
      return;
    }

    const name = newProjectName.trim();

    if (!name) {
      setProjectActionError("Project name is required");
      return;
    }

    setProjectActionBusy(true);
    setProjectActionError("");

    try {
      const result = await apiFetch<ProjectChatStartResult>("/api/projects", {
        method: "POST",
        body: JSON.stringify({
          name,
          prompt: newProjectPrompt.trim() || undefined,
          agent: newAgent
        })
      });

      setNewProjectName("");
      setNewProjectPrompt("");
      setNotice(result.message ?? "Project created");
      if (result.chat) {
        await selectStartedChat(result.chat);
        return;
      }

      if (result.accepted && result.pendingId) {
        const pending = selectPendingStartedChat({
          pendingId: result.pendingId,
          projectPath: result.projectPath,
          projectName: result.projectName ?? result.folderName ?? name,
          title: result.projectName ?? result.folderName ?? name,
          prompt: newProjectPrompt.trim() || undefined,
          createdAt: result.createdAt
        });
        void waitForStartedChat(result.pendingId, pending.optimisticId);
        return;
      }

      throw new Error("Project creation did not return a chat or pending request");
    } catch (error) {
      setProjectActionError(error instanceof Error ? error.message : "Could not create project");
    } finally {
      setProjectActionBusy(false);
    }
  }

  async function submitNewChat(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (projectActionBusy) {
      return;
    }

    const title = newChatTitle.trim();
    const projectPath = newChatSelectedProjectPath;

    if (!projectPath) {
      setProjectActionError("Project folder is required");
      return;
    }

    if (!title) {
      setProjectActionError("Chat name is required");
      return;
    }

    setProjectActionBusy(true);
    setProjectActionError("");

    try {
      const result = await apiFetch<ProjectChatStartResult>("/api/chats", {
        method: "POST",
        body: JSON.stringify({
          projectPath,
          title,
          prompt: newChatPrompt.trim() || undefined,
          agent: newAgent
        })
      });

      setNewChatTitle("");
      setNewChatPrompt("");
      setNotice(result.message ?? "Chat started");
      if (result.chat) {
        await selectStartedChat(result.chat);
        return;
      }

      if (result.accepted && result.pendingId) {
        const selectedProject = projectOptions.find((project) => project.projectPath === projectPath);
        const pending = selectPendingStartedChat({
          pendingId: result.pendingId,
          projectPath,
          projectName: result.projectName ?? selectedProject?.projectName ?? title,
          title,
          prompt: newChatPrompt.trim() || undefined,
          createdAt: result.createdAt
        });
        void waitForStartedChat(result.pendingId, pending.optimisticId);
        return;
      }

      throw new Error("Chat start did not return a chat or pending request");
    } catch (error) {
      setProjectActionError(error instanceof Error ? error.message : "Could not start chat");
    } finally {
      setProjectActionBusy(false);
    }
  }

  const applyOptimisticPrompt = useCallback((
    chatId: string,
    text: string,
    createdAt: string,
    messageId = optimisticPromptId(createdAt),
    voiceNote?: DictationVoiceNote,
    runSettings?: Pick<CodexRunSettings, "model" | "reasoningEffort" | "speed">,
    queuedJobId?: string,
    clientRequestId?: string
  ) => {
    setSelectedChat((current) => {
      if (!current || current.id !== chatId) {
        return current;
      }

      const newMessages = createOptimisticPromptMessages(text, createdAt, messageId, voiceNote, runSettings)
        .map(message => ({ ...message, queuedJobId, clientRequestId }));
      const messages = [...(current.messages ?? [])];

      for (const message of newMessages) {
        if (isOptimisticPromptMessage(message)) {
          const matchingPromptIndex = findServerPromptMatchIndex(messages, message);

          if (matchingPromptIndex >= 0) {
            const serverMessage = messages[matchingPromptIndex];
            messages[matchingPromptIndex] = acknowledgePromptEcho(serverMessage, message);
            continue;
          }
        }

        if (!messages.some((candidate) => candidate.id === message.id)) {
          messages.push(message);
        }
      }

      if (queuedJobId) return { ...current, messages: dedupeMessagesById(messages) };

      const lastResponseTime = Date.parse(current.lastResponse?.createdAt ?? "") || 0;
      const promptTime = Date.parse(createdAt) || 0;
      const responseIsNewer = lastResponseTime >= promptTime;

      return {
        ...current,
        updatedAt: promptTime >= (Date.parse(current.updatedAt) || 0) ? createdAt : current.updatedAt,
        lastPrompt: { text, createdAt },
        lastResponse: responseIsNewer ? current.lastResponse : null,
        messages: dedupeMessagesById(messages),
        hasResponse: responseIsNewer ? current.hasResponse : false
      };
    });

    if (queuedJobId) return;
    setChatIndex((current) => {
      if (!current) {
        return current;
      }

      return {
        ...current,
        projects: current.projects.map((project) => ({
          ...project,
          updatedAt: project.chats.some((chat) => chat.id === chatId) ? createdAt : project.updatedAt,
          chats: project.chats.map((chat) =>
            chat.id === chatId
              ? {
                  ...chat,
                  updatedAt: createdAt,
                  lastPromptPreview: previewText(text, "No prompt yet"),
                  lastResponsePreview: "Waiting for response...",
                  hasResponse: false
                }
              : chat
          )
        }))
      };
    });
  }, []);

  function closeMobileMenuPanels() {
    setMenuOpen(false);
    setInstructionsOpen(false);
    setProjectActionMode(null);
    setProjectActionError("");
    setChatActionMode(null);
    setChatActionError("");
  }

  function selectChat(chatId: string, options: { fromNotification?: boolean; fromWork?: boolean; history?: boolean; jobId?: string } = {}) {
    if (state?.access.mode === "single-chat" && state.access.chatId !== chatId) return;
    setWorkReview(null);
    if (!options.fromNotification) {
      notificationChatRef.current = null;
      clearNotificationTarget(localStorage);
    }
    const editor = composerEditorRef.current;
    if (!sendingNowRef.current && editor?.dataset.chatId === selectedChatIdRef.current && selectedChatIdRef.current !== chatId) {
      commitComposerEditorState(editor);
    }
    composerComposingRef.current = false;
    setComposerComposing(false);
    if (!options.history && !isControlRoomTile && !isTemporaryChatId(chatId)) {
      const url = new URL(window.location.href);
      url.searchParams.set("chat", chatId);
      if (options.jobId) url.searchParams.set("job", options.jobId);
      else url.searchParams.delete("job");
      const navigationState = { ...window.history.state, workJobInChat: Boolean(options.fromWork && options.jobId) };
      if (url.href !== window.location.href) {
        if (!options.fromNotification && !new URL(window.location.href).searchParams.has("chat")) {
          const previous = selectedChatIdRef.current;
          if (previous && !isTemporaryChatId(previous)) {
            const previousUrl = new URL(window.location.href);
            previousUrl.searchParams.set("chat", previous);
            window.history.replaceState(window.history.state, "", previousUrl);
          }
        }
        if (options.fromNotification) window.history.replaceState(navigationState, "", url);
        else window.history.pushState(navigationState, "", url);
      } else if (options.fromWork || options.fromNotification) {
        window.history.replaceState(navigationState, "", url);
      }
    }
    setWorkJob(options.jobId ?? null);
    setWorkOpen(Boolean(options.fromNotification && options.jobId));
    if (!isControlRoomTile && !isTemporaryChatId(chatId)) {
      setRecentChatIds(current => {
        const next = [chatId, ...current.filter(id => id !== chatId)].slice(0, 8);
        try { localStorage.setItem("remote-recent-chats-v1", JSON.stringify(next)); } catch {}
        return next;
      });
    }
    setUnreadChatIds((current) => {
      if (!current.has(chatId)) {
        return current;
      }

      const next = new Set(current);
      next.delete(chatId);
      return next;
    });

    if (selectedChatIdRef.current !== chatId) {
      chatDetailRequestRef.current += 1;
      selectedChatIdRef.current = chatId;
      setSelectedChat(getCachedChatHistory(chatId, chatMessageViewModesRef.current[chatId] ?? defaultChatMessageViewMode));
      setSelectedChatId(chatId);
    }

    closeMobileMenuPanels();
  }

  const selectChatRef = useRef(selectChat);
  selectChatRef.current = selectChat;
  useEffect(() => {
    if (isControlRoomTile) return;
    const restore = (event: PopStateEvent) => {
      const params = new URL(window.location.href).searchParams;
      const chat = params.get("chat") ?? readStoredSelectedChatId();
      const job = params.get("job") ?? undefined;
      if (chat) selectChatRef.current(chat, { history: true, jobId: job });
      setWorkOpen(Boolean(job && !event.state?.workJobInChat));
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  notificationNavigationHandlerRef.current = (target) => {
    if (state?.access.mode === "single-chat" && state.access.chatId !== target.chatId) {
      setNotice("This notification targets another chat. Sign in with full Remote access to open it.");
      throw new Error("Notification target is outside this chat's access");
    }
    notificationChatRef.current = target.chatId;
    rememberSelectedChatId(target.chatId);
    selectChat(target.chatId, { fromNotification: true, jobId: target.jobId });
    requestChatScroll();
    if (authenticated) void loadChatDetail(target.chatId, true).then(applied => {
      if (applied && selectedChatIdRef.current === target.chatId) requestChatScroll();
    });
  };

  useEffect(() => {
    if (isControlRoomTile || window.top !== window || !("serviceWorker" in navigator)) return;
    return installNotificationNavigation({ serviceWorker: navigator.serviceWorker, storage: localStorage, onTarget: target => notificationNavigationHandlerRef.current(target) });
  }, []);

  useEffect(() => {
    if (!authenticated || !selectedChat || selectedChat.id !== notificationChatRef.current || selectedChat.id !== selectedChatId) return;
    clearNotificationTarget(localStorage, selectedChat.id);

  }, [authenticated, selectedChat, selectedChatId]);

  useEffect(() => {
    async function bootstrap() {
      try {
        const response = await fetch("/api/auth/status");
        const status = await readJsonResponse<{ tokenRequired: boolean }>(response, "Bridge unavailable");

        if (!status.tokenRequired) {
          await verifyToken("");
          return;
        }

        if (token) {
          await (isControlRoomTile ? verifyControlRoomToken(token) : verifyToken(token));
          return;
        }

        setCheckingAuth(false);
      } catch {
        setAuthError("Bridge unavailable");
        setCheckingAuth(false);
      }
    }

    void bootstrap();
  }, [token, verifyControlRoomToken, verifyToken]);

  useEffect(() => {
    void loadChats();
  }, [loadChats]);

  useEffect(() => {
    if (!authenticated) {
      setActiveSessionRuns([]);
      return;
    }

    void loadSessionActivity();
    const interval = window.setInterval(
      () => void loadSessionActivity(),
      isControlRoomTile ? controlRoomSessionActivitySyncIntervalMs : sessionActivitySyncIntervalMs
    );
    return () => window.clearInterval(interval);
  }, [authenticated, loadSessionActivity]);

  useEffect(() => {
    const activeIds = new Set(activeSessionRuns.map((run) => run.chatId));
    for (const chatId of sessionRunChatRefreshRef.current) {
      if (!activeIds.has(chatId)) {
        sessionRunChatRefreshRef.current.delete(chatId);
      }
    }

    const unknownRunIds = activeSessionRuns
      .map((run) => run.chatId)
      .filter((chatId) => !chatSummaryById.has(chatId) && !sessionRunChatRefreshRef.current.has(chatId));

    if (!authenticated || !unknownRunIds.length) {
      return;
    }

    for (const chatId of unknownRunIds) {
      sessionRunChatRefreshRef.current.add(chatId);
    }
    void loadChats();
  }, [activeSessionRuns, authenticated, chatSummaryById, loadChats]);

  useEffect(() => {
    selectedChatIdRef.current = selectedChatId;
    rememberSelectedChatId(selectedChatId);
  }, [selectedChatId]);

  useEffect(() => {
    notificationStatusRef.current = notificationStatus;
  }, [notificationStatus]);

  useEffect(() => {
    void refreshNotificationStatus();
  }, [refreshNotificationStatus]);

  useEffect(() => {
    if (!selectedChatId) {
      return;
    }

    closeMobileMenuPanels();
    chatShouldAutoScrollRef.current = true;
    forceNextChatScrollRef.current = true;
    preserveChatScrollRef.current = null;
    prependScrollKeeperRef.current?.stop();
    chatScrollGenerationRef.current += 1;
    setPendingAttachments([]);
    setAttachmentUploadStatuses({});
  }, [selectedChatId]);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeMobileMenuPanels();
      }
    }

    window.addEventListener("keydown", closeOnEscape);

    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [menuOpen]);

  useEffect(() => {
    if (!runBoardOpen) {
      return;
    }

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closeRunBoard();
      }
    }

    window.addEventListener("keydown", closeOnEscape);

    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [closeRunBoard, runBoardOpen]);

  useEffect(() => {
    if (!authenticated) {
      return;
    }

    function onTouchStart(event: TouchEvent) {
      const touch = event.touches[0];

      if (!touch || menuOpen || touch.clientX > 24) {
        edgeSwipeStartRef.current = null;
        return;
      }

      edgeSwipeStartRef.current = { x: touch.clientX, y: touch.clientY };
    }

    function onTouchMove(event: TouchEvent) {
      const start = edgeSwipeStartRef.current;
      const touch = event.touches[0];

      if (!start || !touch) {
        return;
      }

      const deltaX = touch.clientX - start.x;
      const deltaY = Math.abs(touch.clientY - start.y);

      if (deltaX > 72 && deltaY < 48) {
        openMobileMenu();
        edgeSwipeStartRef.current = null;
      }
    }

    function onTouchEnd() {
      edgeSwipeStartRef.current = null;
    }

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    window.addEventListener("touchcancel", onTouchEnd, { passive: true });

    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      window.removeEventListener("touchcancel", onTouchEnd);
    };
  }, [authenticated, menuOpen, openMobileMenu]);

  useEffect(() => {
    localStorage.setItem(collapsedProjectsKey, JSON.stringify([...collapsedProjects]));
  }, [collapsedProjects]);

  useEffect(() => {
    chatMessageViewModesRef.current = chatMessageViewModes;
    localStorage.setItem(chatMessageViewModesKey, JSON.stringify(chatMessageViewModes));
  }, [chatMessageViewModes]);

  useEffect(() => {
    writeCachedActiveJobs(chatJobs, state?.runner.recentJobs ?? []);
  }, [chatJobs, state?.runner.recentJobs]);

  useEffect(() => {
    if (selectedChat && !isTemporaryChatId(selectedChat.id)) {
      rememberCachedChatHistory(selectedChat, selectedChatMessageViewMode);
    }
  }, [selectedChat, selectedChatMessageViewMode]);

  useEffect(
    () => () => {
      if (promptReceiptClearTimerRef.current !== undefined) {
        window.clearTimeout(promptReceiptClearTimerRef.current);
      }

      dictationSessionRef.current += 1;
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
        mediaRecorderRef.current.stop();
      }
      stopDictationTracks();
    },
    []
  );

  useEffect(() => {
    if (!authenticated || !instructionsOpen) {
      return;
    }

    void loadShortcutInstructions();

    const interval = window.setInterval(() => {
      void loadShortcutInstructions();
    }, shortcutInstructionSyncIntervalMs);

    return () => window.clearInterval(interval);
  }, [authenticated, instructionsOpen, loadShortcutInstructions]);

  useEffect(() => {
    if (!authenticated || !selectedInstructionFile) {
      return;
    }

    let cancelled = false;
    let loadedOnce = false;

    const fetchInstructionContent = async () => {
      if (!selectedInstructionFile.mediaUrl) {
        setSelectedInstructionError("Instruction file does not have a media URL");
        setSelectedInstructionLoading(false);
        return;
      }

      if (!loadedOnce) {
        setSelectedInstructionLoading(true);
      }

      try {
        const response = await fetch(selectedInstructionFile.mediaUrl, {
          headers: token ? { "x-control-token": token } : undefined
        });
        const text = await response.text();

        if (!response.ok) {
          throw new Error(text || "Could not load markdown file");
        }

        if (cancelled) {
          return;
        }

        loadedOnce = true;
        setSelectedInstructionContent((current) => (current === text ? current : text));
        setSelectedInstructionError("");
      } catch (error) {
        if (!cancelled) {
          setSelectedInstructionError(error instanceof Error ? error.message : "Could not load markdown file");
        }
      } finally {
        if (!cancelled) {
          setSelectedInstructionLoading(false);
        }
      }
    };

    void fetchInstructionContent();
    const interval = window.setInterval(() => {
      void fetchInstructionContent();
    }, shortcutInstructionSyncIntervalMs);

    return () => {
      cancelled = true;
      window.clearInterval(interval);
    };
  }, [authenticated, selectedInstructionFile, token]);

  useEffect(() => {
    if (selectedJob?.status !== "running" && !activeRunJobKey && !selectedViewHasLiveThinking && !hasScheduledCapacityRetry) {
      return;
    }

    setDurationNow(Date.now());

    const interval = window.setInterval(() => {
      setDurationNow(Date.now());
    }, 1000);

    return () => window.clearInterval(interval);
  }, [activeRunJobKey, selectedJob?.id, selectedJob?.status, selectedViewHasLiveThinking, hasScheduledCapacityRetry]);

  useEffect(() => {
    if (!liveThinkingRunKey) {
      return;
    }

    let timeoutId: number | undefined;
    let stopped = false;

    setLiveThinkingDisplay({ runKey: liveThinkingRunKey, status: "Thinking" });

    const scheduleNextStatus = () => {
      timeoutId = window.setTimeout(() => {
        if (stopped) {
          return;
        }

        setLiveThinkingDisplay((current) => ({
          runKey: liveThinkingRunKey,
          status: nextLiveThinkingStatus(current.runKey === liveThinkingRunKey ? current.status : "Thinking")
        }));
        scheduleNextStatus();
      }, nextLiveThinkingDelayMs());
    };

    scheduleNextStatus();

    return () => {
      stopped = true;
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
    };
  }, [liveThinkingRunKey]);

  useEffect(() => {
    if (!authenticated || !selectedChatId || isTemporaryChatId(selectedChatId)) {
      return;
    }

    void loadChatDetail(selectedChatId);
    void loadChatJobs(selectedChatId);
  }, [authenticated, loadChatDetail, loadChatJobs, selectedChatId]);

  useLayoutEffect(() => {
    if (!selectedChatId || chatShellIsLoading) {
      return;
    }

    const scroller = resolveScrollElement(chatContentRef.current);
    const preservedScroll = preserveChatScrollRef.current;

    if (chatTopRequestedRef.current && scroller) {
      if (performance.now() < chatTopScrollAfterRef.current) return;
      const target = scrollTranscriptToTop(scroller);
      chatShouldAutoScrollRef.current = false;
      updateScrollDebugPosition(target);
      return;
    }

    if (preservedScroll) {
      // A socket update can render while the older page is still in flight.
      // Do not consume its anchor until that page has actually been applied.
      if (loadingMoreMessagesRef.current) return;
      const nextScroller = preservedScroll.scroller ?? scroller;
      if (!nextScroller || preservedScroll.chatId !== selectedChatIdRef.current) return;
      prependScrollKeeperRef.current?.stop();
      prependScrollKeeperRef.current = keepPrependScrollAnchor(nextScroller, preservedScroll, () => {
        updateScrollDebugPosition(nextScroller);
        chatShouldAutoScrollRef.current = false;
      });
      preserveChatScrollRef.current = null;
      forceNextChatScrollRef.current = false;
      return;
    }

    if (!forceNextChatScrollRef.current && (loadingMoreMessagesRef.current || prependScrollKeeperRef.current?.active)) return;

    const shouldScroll = forceNextChatScrollRef.current || chatShouldAutoScrollRef.current || chatIsNearBottom(scroller);
    forceNextChatScrollRef.current = false;

    if (!shouldScroll) {
      updateScrollDebugPosition(scroller);
      return;
    }

    const generation = chatScrollGenerationRef.current;
    const scrollToBottom = () => {
      if (generation !== chatScrollGenerationRef.current) return;
      scrollChatToBottom();
    };
    const firstFrame = window.requestAnimationFrame(() => {
      scrollToBottom();
      window.requestAnimationFrame(scrollToBottom);
    });
    const imageLoadFallback = window.setTimeout(scrollToBottom, 250);

    return () => {
      window.cancelAnimationFrame(firstFrame);
      window.clearTimeout(imageLoadFallback);
    };
  }, [
    chatIsNearBottom,
    chatScrollVersion,
    chatShellIsLoading,
    firstVisibleMessageKey,
    lastVisibleMessageKey,
    resolveScrollElement,
    scrollChatToBottom,
    selectedChatId,
    updateScrollDebugPosition
  ]);

  useEffect(() => () => {
    prependScrollKeeperRef.current?.stop();
    chatScrollAnimationRef.current?.cancel();
    chatScrollGenerationRef.current += 1;
  }, []);

  useEffect(() => {
    if (!selectedChatId || chatShellIsLoading) {
      updateScrollDebugPosition();
      return;
    }

    const frame = window.requestAnimationFrame(() => {
      updateScrollDebugPosition();
      chatShouldAutoScrollRef.current = chatIsNearBottom();
    });

    return () => window.cancelAnimationFrame(frame);
  }, [chatIsNearBottom, chatShellIsLoading, lastVisibleMessageKey, selectedChatId, updateScrollDebugPosition]);

  useEffect(() => {
    if (!selectedChatId || chatShellIsLoading) {
      return;
    }

    let frame: number | undefined;
    const scrollListenerOptions: AddEventListenerOptions = { capture: true, passive: true };

    const refreshPosition = () => {
      if (frame !== undefined) {
        window.cancelAnimationFrame(frame);
      }

      frame = window.requestAnimationFrame(() => {
        frame = undefined;
        const scroller = resolveScrollElement();
        updateScrollDebugPosition(scroller);
        chatShouldAutoScrollRef.current = chatIsNearBottom(scroller);
      });
    };

    const handleCapturedScroll = (event: Event) => {
      if (event.type !== "scroll" || event.target === chatContentRef.current) refreshPosition();
    };
    const handleScrollKey = (event: KeyboardEvent) => {
      if (!["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) return;
      if (!event.ctrlKey && !event.metaKey && event.target instanceof Element
        && event.target.closest("input, textarea, [contenteditable=true]")) return;
      releaseChatScroll();
    };
    const handleScrollPointer = (event: PointerEvent) => {
      if (event.target instanceof Element && event.target.closest(".chat-content")) releaseChatScroll();
    };
    const handleWheel = (event: WheelEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest(".chat-content")) return;
      releaseChatScroll();
      refreshPosition();
    };
    const handleTouchMove = (event: TouchEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest(".chat-content")) return;
      releaseChatScroll();
      refreshPosition();
    };

    // Observe only the transcript's scroll events, not the page sentinel or
    // nested code/table panels. They must not re-enable bottom-following.
    window.addEventListener("scroll", handleCapturedScroll, scrollListenerOptions);
    window.addEventListener("wheel", handleWheel, scrollListenerOptions);
    window.addEventListener("keydown", handleScrollKey, true);
    window.addEventListener("pointerdown", handleScrollPointer, true);
    window.addEventListener("touchmove", handleTouchMove, scrollListenerOptions);
    window.addEventListener("touchend", handleCapturedScroll, scrollListenerOptions);
    window.addEventListener("resize", handleCapturedScroll);
    window.visualViewport?.addEventListener("resize", handleCapturedScroll);
    const resizeObserver = "ResizeObserver" in window ? new ResizeObserver(() => refreshPosition()) : null;
    const initialScroller = resolveScrollElement();
    if (initialScroller) {
      resizeObserver?.observe(initialScroller);
    }
    refreshPosition();

    return () => {
      if (frame !== undefined) {
        window.cancelAnimationFrame(frame);
      }

      window.removeEventListener("scroll", handleCapturedScroll, scrollListenerOptions);
      window.removeEventListener("wheel", handleWheel, scrollListenerOptions);
      window.removeEventListener("keydown", handleScrollKey, true);
      window.removeEventListener("pointerdown", handleScrollPointer, true);
      window.removeEventListener("touchmove", handleTouchMove, scrollListenerOptions);
      window.removeEventListener("touchend", handleCapturedScroll, scrollListenerOptions);
      window.removeEventListener("resize", handleCapturedScroll);
      window.visualViewport?.removeEventListener("resize", handleCapturedScroll);
      resizeObserver?.disconnect();
    };
  }, [
    chatIsNearBottom,
    chatShellIsLoading,
    releaseChatScroll,
    lastVisibleMessageKey,
    resolveScrollElement,
    selectedChatId,
    updateScrollDebugPosition
  ]);

  useEffect(() => {
    menuOpenRef.current = menuOpen;
    if (isControlRoomTile && controlRoomMenuOpenKey) {
      try {
        localStorage.setItem(controlRoomMenuOpenKey, String(menuOpen));
      } catch {
        // The live state remains usable when storage is unavailable.
      }
    }
    chatShouldAutoScrollRef.current = chatIsNearBottom();
    updateScrollDebugPosition();
  }, [chatIsNearBottom, menuOpen, updateScrollDebugPosition]);

  useEffect(() => {
    const editor = composerEditorRef.current;

    if (editor) {
      if (composerComposingRef.current) return;
      if (document.activeElement !== editor) {
        syncComposerEditorText(editor, draft);
        const end = rawTextFromComposerEditor(editor).length;
        composerSelectionRef.current = { start: end, end };
      } else {
        rememberComposerSelection(editor);
      }

      setComposerExpanded(composerShouldExpand(editor));
    }
  }, [draft, rememberComposerSelection, selectedChatId]);

  useEffect(() => {
    if (!state?.runner.recentJobs.length) {
      return;
    }

    setChatJobs((current) => {
      const next = { ...current };

      for (const job of state.runner.recentJobs) {
        trackServerJob(job);
        next[job.chatId] = mergeJobsForChat(next[job.chatId] ?? [], [job]);
      }

      return next;
    });
  }, [state, trackServerJob]);

  useEffect(() => {
    if (!authenticated) {
      return;
    }

    const protocol = window.location.protocol === "https:" ? "wss" : "ws";
    const encodedToken = token ? `?token=${encodeURIComponent(token)}` : "";
    let socket: WebSocket | null = null;
    let reconnectTimer: number | undefined;
    let watchdogTimer: number | undefined;
    let lastSocketActivity = 0;
    let stopped = false;

    const scheduleReconnect = (delay = socketReconnectMs) => {
      if (stopped || reconnectTimer !== undefined) {
        return;
      }

      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = undefined;
        connect();
      }, delay);
    };

    const reviveSocket = () => {
      if (stopped) {
        return;
      }

      if (!socket || socket.readyState === WebSocket.CLOSED || socket.readyState === WebSocket.CLOSING) {
        setSocketLive(false);
        scheduleReconnect(0);
        return;
      }

      const staleFor = Date.now() - lastSocketActivity;
      const staleLimit = socket.readyState === WebSocket.CONNECTING ? socketConnectTimeoutMs : socketStaleMs;

      if (staleFor > staleLimit) {
        setSocketLive(false);
        socket.close();
        scheduleReconnect(250);
      }
    };

    const connect = () => {
      const nextSocket = new WebSocket(`${protocol}://${window.location.host}/ws${encodedToken}`);

      socket = nextSocket;
      lastSocketActivity = Date.now();

      nextSocket.addEventListener("open", () => {
        if (socket !== nextSocket) {
          return;
        }

        lastSocketActivity = Date.now();
        setSocketLive(true);
        void loadState();
      });
      nextSocket.addEventListener("close", () => {
        if (socket !== nextSocket) {
          return;
        }

        setSocketLive(false);

        if (!stopped) {
          // A token rotation rejects the reconnect before the socket can open.
          // Probe authenticated HTTP immediately so a stale PWA returns to Unlock.
          void loadState();
          scheduleReconnect();
        }
      });
      nextSocket.addEventListener("error", () => {
        if (socket !== nextSocket) {
          return;
        }

        setSocketLive(false);
        nextSocket.close();
      });
      nextSocket.addEventListener("message", (event) => {
        if (socket !== nextSocket) {
          return;
        }

        lastSocketActivity = Date.now();
        let payload: { state?: BridgeState; event?: BridgeEvent };

        try {
          payload = JSON.parse(event.data as string) as { state?: BridgeState; event?: BridgeEvent };
        } catch {
          setNotice("Received an invalid socket message");
          return;
        }

        if (payload.state) {
          setState(payload.state);
        }

        const push = payload.event?.detail;
        if ((push?.action === "push-job-notification" || push?.action === "push-job-notification-failed") &&
            push.chatId && push.jobId) {
          const { chatId, jobId } = push;
          const at = Date.parse(payload.event?.createdAt ?? "");
          const accepted = (push.result?.sent ?? 0) > 0;
          if (Number.isFinite(at)) setWorkPush(current => {
            if ((current[jobId]?.at ?? -Infinity) >= at) return current;
            return Object.fromEntries([...Object.entries(current).filter(([id]) => id !== jobId).slice(-99),
              [jobId, { chatId, at, accepted }]]);
          });
        }

        const job = payload.event?.detail?.job;
        if (job) {
          rememberJob(job);

          const jobReachedTerminalState = job.status === "completed" || job.status === "failed" || job.status === "stopped";
          if (job.chatId === selectedChatIdRef.current && (!isControlRoomTile || jobReachedTerminalState)) {
            void loadChatJobs(job.chatId);
            void loadChatDetail(job.chatId, true);
          }

          if (job.status === "completed" || job.status === "failed") {
            if (notificationStatusRef.current === "local") {
              void localNotificationCopyForJob(job).then(({ title, body }) =>
                showLocalNotification({
                  title,
                  body,
                  tag: `codex-job-${job.id}`,
                  chatId: job.chatId,
                  jobId: job.id
                })
              );
            }

            void loadChats();

            if (job.chatId !== selectedChatIdRef.current) {
              setUnreadChatIds((current) => {
                if (current.has(job.chatId)) {
                  return current;
                }

                return new Set(current).add(job.chatId);
              });
            }
          }
        }
      });
    };

    connect();
    watchdogTimer = window.setInterval(reviveSocket, socketWatchdogMs);
    window.addEventListener("focus", reviveSocket);
    window.addEventListener("online", reviveSocket);
    document.addEventListener("visibilitychange", reviveSocket);

    return () => {
      stopped = true;
      window.clearTimeout(reconnectTimer);
      window.clearInterval(watchdogTimer);
      window.removeEventListener("focus", reviveSocket);
      window.removeEventListener("online", reviveSocket);
      document.removeEventListener("visibilitychange", reviveSocket);
      socket?.close();
    };
  }, [
    authenticated,
    loadChatDetail,
    loadChatJobs,
    loadChats,
    loadState,
    localNotificationCopyForJob,
    rememberJob,
    showLocalNotification,
    token
  ]);

  useEffect(() => {
    if (!authenticated) {
      return;
    }

    const interval = window.setInterval(() => {
      void loadState();

      const chatId = selectedChatIdRef.current;
      if (chatId && !isTemporaryChatId(chatId)) {
        void loadChatJobs(chatId);
        void loadChatDetail(chatId, true);
      }

      const queuedChatIds = new Set(queuedServerJobs.map((job) => job.chatId));

      for (const queuedChatId of queuedChatIds) {
        if (queuedChatId && queuedChatId !== chatId && !isTemporaryChatId(queuedChatId)) {
          void loadChatJobs(queuedChatId);
        }
      }
    }, isControlRoomTile && socketLive ? controlRoomBackgroundSyncIntervalMs : backgroundSyncIntervalMs);

    return () => window.clearInterval(interval);
  }, [authenticated, loadChatDetail, loadChatJobs, loadState, queuedServerJobs, socketLive]);

  useEffect(() => {
    if (!authenticated) return;
    let stopped = false;
    let refreshing = false;
    const reconcile = async () => {
      if (stopped || refreshing) return;
      refreshing = true;
      try {
        const ids = activeChatIdsForRevalidation(chatJobsRef.current).filter(id => !isTemporaryChatId(id));
        let cursor = 0;
        // Refresh inactive/unselected chats too, without a request storm on reload.
        await Promise.all(Array.from({length:Math.min(4, ids.length)}, async () => {
          while (!stopped && cursor < ids.length) await loadChatJobs(ids[cursor++]);
        }));
      } finally {
        refreshing = false;
      }
    };
    const onVisible = () => { if (document.visibilityState === "visible") void reconcile(); };
    void reconcile();
    const timer = window.setInterval(() => void reconcile(), 30_000);
    window.addEventListener("focus", onVisible);
    window.addEventListener("online", onVisible);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      window.clearInterval(timer);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener("online", onVisible);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [authenticated, loadChatJobs]);

  async function restoreQueuedJobToComposer(job: CodexRunJob) {
    if (job.status !== "queued") {
      return;
    }

    try {
      const result = await apiFetch<QueuedPromptMutationResult>(
        `/api/chats/${encodeURIComponent(job.chatId)}/queued-prompts/${encodeURIComponent(job.id)}`,
        { method: "DELETE" }
      );
      removeCachedChatHistory(job.chatId);
      setSelectedChat(current => current?.id === job.chatId
        ? { ...current, messages: current.messages?.filter(message => message.queuedJobId !== job.id) }
        : current);
      setDraftForChat(job.chatId, result.text ?? "");
      writeChatDraftSource(localStorage, job.chatId, result.job?.inputSource ?? job.inputSource ?? "typed");
      const restoredAttachments = (result.attachments ?? []).map((uploadedFile, index) => ({
        id: `restored-${job.id}-${index}`,
        uploadedFile
      }));
      setPendingAttachments(restoredAttachments);
      setAttachmentUploadStatuses(Object.fromEntries(restoredAttachments.map((attachment) => [
        attachment.id,
        { status: "uploaded" as const, progress: 100, uploadedFile: attachment.uploadedFile }
      ])));
      setNotice(result.message ?? "Queued prompt moved back to composer");
      selectChat(job.chatId);
      await Promise.all([
        loadState(),
        loadChatJobs(job.chatId),
        selectedChatIdRef.current === job.chatId ? loadChatDetail(job.chatId, true) : Promise.resolve()
      ]);
      window.requestAnimationFrame(() => {
        const editor = composerEditorRef.current;

        if (editor) {
          setComposerExpanded(composerShouldExpand(editor));
        }
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not remove queued prompt");
    }
  }

  async function reorderQueuedJobs(jobIds: string[], expectedOrder: string[]) {
    const chatId = selectedChatId;
    if (!chatId || reorderingChatIdsRef.current.has(chatId)) throw new Error("Wait for the current queue change to finish.");
    reorderingChatIdsRef.current.add(chatId);
    chatJobsRequestIdsRef.current.set(chatId, (chatJobsRequestIdsRef.current.get(chatId) ?? 0) + 1);
    try {
      const result = await apiFetch<ApiResult & { jobs: CodexRunJob[] }>(
        `/api/chats/${encodeURIComponent(chatId)}/queued-prompts/reorder`,
        { method: "POST", body: JSON.stringify({ jobIds, expectedOrder }), signal: AbortSignal.timeout(15000) }
      );
      setChatJobs((current) => ({
        ...current,
        [chatId]: keepRecentChatJobs([...(current[chatId] ?? []).filter((job) => job.status !== "queued"), ...result.jobs])
      }));
      for (const job of result.jobs) trackServerJob(job);
    } finally {
      reorderingChatIdsRef.current.delete(chatId);
      await Promise.all([loadState(), loadChatJobs(chatId)]);
    }
  }

  async function steerQueuedJob(job: CodexRunJob) {
    if (!queuedJobCanMoveNext(job, selectedJob, Date.now())) {
      return;
    }

    try {
      const result = await apiFetch<QueuedPromptMutationResult>(
        `/api/chats/${encodeURIComponent(job.chatId)}/queued-prompts/${encodeURIComponent(job.id)}/steer`,
        { method: "POST" }
      );

      if (result.job) {
        rememberJob(result.job);
      }

      setNotice(result.message ?? "Steering accepted by the active Codex turn");
      await Promise.all([loadState(), loadChatJobs(job.chatId)]);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not steer queued prompt");
    }
  }

  async function stopRunningJob(job: CodexRunJob) {
    if (job.status !== "running" || stoppingJobIds.has(job.id)) {
      return;
    }

    setStoppingJobIds((current) => new Set(current).add(job.id));

    try {
      const external = job.id.startsWith("session-run-");
      const result = await apiFetch<ApiResult>(
        external
          ? `/api/chats/${encodeURIComponent(job.chatId)}/external-run/stop`
          : `/api/chats/${encodeURIComponent(job.chatId)}/jobs/${encodeURIComponent(job.id)}/stop`,
        { method: "POST" }
      );

      if (result.job) {
        rememberJob(result.job);
      }

      setNotice(result.message ?? "Stop requested for this chat");
      await Promise.all([loadState(), loadChatJobs(job.chatId)]);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not stop running worker");
    } finally {
      setStoppingJobIds((current) => {
        const next = new Set(current);
        next.delete(job.id);
        return next;
      });
    }
  }

  useEffect(() => {
    if (!authenticated || !selectedChatId || !selectedJob || !["queued", "running"].includes(selectedJob.status)) {
      return;
    }

    const interval = window.setInterval(() => {
      void loadChats();
      void loadChatJobs(selectedChatId);
      void loadChatDetail(selectedChatId, true);
    }, isControlRoomTile ? controlRoomActiveJobSyncIntervalMs : activeJobSyncIntervalMs);

    return () => window.clearInterval(interval);
  }, [authenticated, loadChatDetail, loadChatJobs, loadChats, selectedChatId, selectedJob]);

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await verifyToken(loginToken.trim());
  }

  function addAttachments(files: ArrayLike<File> | null) {
    if (!files?.length) {
      return;
    }

    const availableSlots = Math.max(0, maxAttachmentFiles - pendingAttachments.length);
    const accepted = Array.from(files).slice(0, availableSlots);
    const rejectedCount = files.length - accepted.length;
    const tooLarge = accepted.filter((file) => file.size > maxAttachmentBytes);
    const valid = accepted.filter((file) => file.size <= maxAttachmentBytes);
    const nextTotalBytes = pendingAttachments.reduce(
      (total, attachment) => total + (attachment.file?.size ?? attachment.uploadedFile?.size ?? 0),
      0
    ) + valid.reduce((total, file) => total + file.size, 0);

    if (tooLarge.length > 0) {
      setNotice(`Files must be ${formatBytes(maxAttachmentBytes)} or smaller.`);
    } else if (nextTotalBytes > maxAttachmentTotalBytes) {
      setNotice(`Attached files must be ${formatBytes(maxAttachmentTotalBytes)} or smaller in total.`);
      return;
    } else if (rejectedCount > 0) {
      setNotice(`Attach up to ${maxAttachmentFiles} files at a time.`);
    } else {
      setNotice("");
    }

    const nextAttachments = valid.map((file) => ({
      id: `${file.name}-${file.size}-${file.lastModified}-${Math.random().toString(16).slice(2)}`,
      file
    }));

    setPendingAttachments((current) => [
      ...current,
      ...nextAttachments
    ]);
    setAttachmentUploadStatuses((current) => ({
      ...current,
      ...Object.fromEntries(nextAttachments.map((attachment) => [attachment.id, { status: "idle" as const, progress: 0 }]))
    }));
  }

  function openAttachmentPicker() {
    const composerSnapshot = preserveComposerForTransientFocus();
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.tabIndex = -1;
    input.style.position = "fixed";
    input.style.left = "-9999px";
    input.style.width = "1px";
    input.style.height = "1px";
    input.setAttribute("aria-hidden", "true");

    let removed = false;
    let restored = false;
    const restoreComposer = () => {
      if (restored) {
        return;
      }

      restored = true;
      window.requestAnimationFrame(() => restoreComposerAfterTransientFocus(composerSnapshot));
    };
    const removeInput = () => {
      if (removed) {
        return;
      }

      removed = true;
      window.removeEventListener("focus", restoreComposer);
      input.remove();
    };

    input.addEventListener(
      "change",
      () => {
        addAttachments(input.files);
        restoreComposer();
        removeInput();
      },
      { once: true }
    );

    input.addEventListener(
      "cancel",
      () => {
        restoreComposer();
        removeInput();
      },
      { once: true }
    );

    document.body.append(input);
    window.addEventListener("focus", restoreComposer, { once: true });
    input.click();
    window.setTimeout(removeInput, 60000);
  }

  function removeAttachment(id: string) {
    setPendingAttachments((current) => current.filter((attachment) => attachment.id !== id));
    setAttachmentUploadStatuses((current) => {
      const next = { ...current };
      delete next[id];
      return next;
    });
  }

  function updateAttachmentUploadStatus(id: string, patch: Partial<AttachmentUploadStatus>) {
    setAttachmentUploadStatuses((current) => ({
      ...current,
      [id]: {
        ...(current[id] ?? { status: "idle", progress: 0 }),
        ...patch
      }
    }));
  }

  function uploadAttachmentChunk({
    chatId,
    attachment,
    uploadedAt,
    fileIndex,
    chunkIndex,
    totalChunks,
    start,
    end
  }: {
    chatId: string;
    attachment: PendingAttachment;
    uploadedAt: string;
    fileIndex: number;
    chunkIndex: number;
    totalChunks: number;
    start: number;
    end: number;
  }) {
    const { file } = attachment;
    if (!file) throw new Error("Attachment data is unavailable for upload");
    const chunk = file.slice(start, end, file.type || "application/octet-stream");
    const params = new URLSearchParams({
      name: file.name,
      type: file.type || "application/octet-stream",
      index: String(fileIndex),
      chunkIndex: String(chunkIndex),
      totalChunks: String(totalChunks),
      totalSize: String(file.size),
      uploadedAt
    });

    return new Promise<FileUploadChunkResult>((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open("PUT", `/api/chats/${encodeURIComponent(chatId)}/files/chunk?${params.toString()}`);
      xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
      if (token) {
        xhr.setRequestHeader("x-control-token", token);
      }

      xhr.upload.onprogress = (event) => {
        const loaded = event.lengthComputable ? event.loaded : Math.min(chunk.size, event.loaded || 0);
        const progress = file.size ? Math.min(99, Math.round(((start + loaded) / file.size) * 100)) : 0;
        updateAttachmentUploadStatus(attachment.id, {
          status: "uploading",
          progress,
          message: `Uploading ${chunkIndex + 1}/${totalChunks}`
        });
      };
      xhr.onload = () => {
        let payload: FileUploadChunkResult | null = null;

        try {
          payload = JSON.parse(xhr.responseText || "{}") as FileUploadChunkResult;
        } catch {
          reject(new Error("Upload returned an invalid response"));
          return;
        }

        if (xhr.status < 200 || xhr.status >= 300 || !payload.ok) {
          reject(new Error(payload.message ?? `Upload failed with HTTP ${xhr.status}`));
          return;
        }

        resolve(payload);
      };
      xhr.onerror = () => reject(new Error("Network error while uploading file"));
      xhr.onabort = () => reject(new Error("Upload was interrupted"));
      xhr.ontimeout = () => reject(new Error("Upload timed out"));
      xhr.send(chunk);
    });
  }

  async function uploadAttachmentFile(chatId: string, attachment: PendingAttachment, fileIndex: number, uploadedAt: string) {
    const { file } = attachment;

    if (!file) {
      throw new Error("Attachment data is unavailable for upload");
    }

    if (!file.size) {
      throw new Error(`${file.name} is empty`);
    }

    if (file.size > maxAttachmentBytes) {
      throw new Error(`${file.name} must be ${formatBytes(maxAttachmentBytes)} or smaller`);
    }

    const totalChunks = Math.max(1, Math.ceil(file.size / attachmentChunkBytes));
    updateAttachmentUploadStatus(attachment.id, {
      status: "uploading",
      progress: 0,
      message: totalChunks > 1 ? `Uploading 1/${totalChunks}` : "Uploading"
    });

    try {
      let uploadedFile: UploadedPromptFile | undefined;

      for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
        const start = chunkIndex * attachmentChunkBytes;
        const end = Math.min(file.size, start + attachmentChunkBytes);
        const result = await uploadAttachmentChunk({
          chatId,
          attachment,
          uploadedAt,
          fileIndex,
          chunkIndex,
          totalChunks,
          start,
          end
        });

        if (result.complete) {
          uploadedFile = result.file ?? result.files?.[0];
        }
      }

      if (!uploadedFile) {
        throw new Error("Upload finished without a saved file path");
      }

      updateAttachmentUploadStatus(attachment.id, {
        status: "uploaded",
        progress: 100,
        message: "Uploaded",
        uploadedFile
      });
      return uploadedFile;
    } catch (error) {
      const message = error instanceof Error ? error.message : "Upload failed";
      updateAttachmentUploadStatus(attachment.id, {
        status: "failed",
        message
      });
      throw error;
    }
  }

  async function uploadAttachments(chatId: string, attachments: PendingAttachment[]) {
    if (!attachments.length) {
      return [];
    }

    const totalBytes = attachments.reduce(
      (total, attachment) => total + (attachment.file?.size ?? attachment.uploadedFile?.size ?? 0),
      0
    );
    if (totalBytes > maxAttachmentTotalBytes) {
      throw new Error(`Attached files must be ${formatBytes(maxAttachmentTotalBytes)} or smaller in total`);
    }

    const uploadedAt = new Date().toISOString();
    const uploadedFiles: UploadedPromptFile[] = [];

    for (const [index, attachment] of attachments.entries()) {
      const status = attachmentUploadStatuses[attachment.id];

      if (attachment.uploadedFile ?? status?.uploadedFile) {
        uploadedFiles.push((attachment.uploadedFile ?? status?.uploadedFile)!);
        continue;
      }

      if (!attachment.file) {
        throw new Error("The restored attachment is no longer available on the target laptop");
      }

      uploadedFiles.push(await uploadAttachmentFile(chatId, attachment, index, uploadedAt));
    }

    return uploadedFiles;
  }

  async function retryAttachmentUpload(attachment: PendingAttachment) {
    if (!selectedChatId || sending) {
      return;
    }

    const fileIndex = Math.max(0, pendingAttachments.findIndex((candidate) => candidate.id === attachment.id));
    if (!attachment.file) return;
    setNotice(`Retrying ${attachment.file.name}...`);

    try {
      await uploadAttachmentFile(selectedChatId, attachment, fileIndex, new Date().toISOString());
      setNotice("Upload ready. Press Send to submit the prompt.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Upload failed");
    }
  }

  function resetDictationWaveformBars() {
    const metrics = dictationAudioMetricsRef.current;
    metrics.amplitude = 0;
    metrics.bass = 0;
    metrics.mid = 0;
    metrics.treble = 0;
    metrics.peak = 0;

    dictationBarsRef.current?.querySelectorAll("i").forEach((bar) => {
      bar.style.setProperty("--bar-level", "0.25");
    });
  }

  function stopDictationWaveform() {
    if (dictationWaveformFrameRef.current !== undefined) {
      window.cancelAnimationFrame(dictationWaveformFrameRef.current);
      dictationWaveformFrameRef.current = undefined;
    }

    dictationAudioSourceRef.current?.disconnect();
    dictationAudioSourceRef.current = null;

    const resumeHandler = dictationAudioResumeHandlerRef.current;
    if (resumeHandler) {
      document.removeEventListener("visibilitychange", resumeHandler);
      window.removeEventListener("pageshow", resumeHandler);
      dictationAudioResumeHandlerRef.current = null;
    }

    const audioContext = dictationAudioContextRef.current;
    dictationAudioContextRef.current = null;
    if (audioContext && audioContext.state !== "closed") {
      void audioContext.close().catch(() => undefined);
    }

    resetDictationWaveformBars();
  }

  function primeDictationAudioContext() {
    stopDictationWaveform();

    const AudioContextCtor =
      window.AudioContext ?? (window as Window & typeof globalThis & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!AudioContextCtor) {
      return null;
    }

    try {
      const audioContext = new AudioContextCtor();
      dictationAudioContextRef.current = audioContext;
      void audioContext.resume().catch(() => undefined);
      return audioContext;
    } catch {
      return null;
    }
  }

  function startDictationWaveform(stream: MediaStream, primedAudioContext: AudioContext | null) {
    const AudioContextCtor =
      window.AudioContext ?? (window as Window & typeof globalThis & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    if (!primedAudioContext && !AudioContextCtor) {
      return;
    }

    try {
      const audioContext = primedAudioContext ?? (AudioContextCtor ? new AudioContextCtor() : null);
      if (!audioContext) return;
      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();

      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.78;
      const frequencyData = new Uint8Array(analyser.frequencyBinCount);
      const waveformData = new Uint8Array(analyser.fftSize);
      source.connect(analyser);

      dictationAudioContextRef.current = audioContext;
      dictationAudioSourceRef.current = source;
      const resumeAudio = () => {
        if (document.visibilityState === "visible" && audioContext.state !== "running") {
          void audioContext.resume().catch(() => undefined);
        }
      };
      dictationAudioResumeHandlerRef.current = resumeAudio;
      document.addEventListener("visibilitychange", resumeAudio);
      window.addEventListener("pageshow", resumeAudio);
      resumeAudio();

      const update = () => {
        analyser.getByteFrequencyData(frequencyData);
        analyser.getByteTimeDomainData(waveformData);

        let squaredTotal = 0;
        let waveformPeak = 0;
        for (const sample of waveformData) {
          const normalized = (sample - 128) / 128;
          squaredTotal += normalized * normalized;
          waveformPeak = Math.max(waveformPeak, Math.abs(normalized));
        }

        const rms = Math.sqrt(squaredTotal / waveformData.length);
        const bandAverage = (minimumHz: number, maximumHz: number) => {
          const hertzPerBin = audioContext.sampleRate / analyser.fftSize;
          const start = Math.max(1, Math.floor(minimumHz / hertzPerBin));
          const end = Math.min(frequencyData.length, Math.ceil(maximumHz / hertzPerBin));
          let total = 0;
          for (let index = start; index < end; index += 1) total += frequencyData[index] ?? 0;
          return total / Math.max(1, end - start) / 180;
        };

        const metrics = dictationAudioMetricsRef.current;
        const amplitudeTarget = Math.min(1, Math.max(0, (rms - 0.012) * 5.8 + waveformPeak * 0.24));
        const easeMetric = (current: number, target: number, attack: number, release: number) =>
          current + (target - current) * (target > current ? attack : release);
        // Keep the orb responsive in both directions: these values settle a
        // microphone change in roughly 100ms at the analyser's frame rate.
        metrics.amplitude = easeMetric(metrics.amplitude, amplitudeTarget, 0.4, 0.4);
        metrics.peak = easeMetric(metrics.peak, Math.min(1, waveformPeak * 1.45), 0.4, 0.4);
        metrics.bass = easeMetric(metrics.bass, Math.min(1, bandAverage(55, 260)), 0.24, 0.08);
        metrics.mid = easeMetric(metrics.mid, Math.min(1, bandAverage(260, 2_200)), 0.22, 0.09);
        metrics.treble = easeMetric(metrics.treble, Math.min(1, bandAverage(2_200, 8_500)), 0.2, 0.1);

        const bars = Array.from(dictationBarsRef.current?.querySelectorAll("i") ?? []);
        const barCount = bars.length;
        if (barCount) {
          const bucketSize = Math.max(2, Math.floor((frequencyData.length * 0.72) / barCount));

          bars.forEach((bar, index) => {
            const start = index * bucketSize;
            const end = Math.min(frequencyData.length, start + bucketSize);
            let total = 0;

            for (let dataIndex = start; dataIndex < end; dataIndex += 1) {
              total += frequencyData[dataIndex] ?? 0;
            }

            const average = total / Math.max(1, end - start);
            const level = Math.max(0.18, Math.min(1.35, average / 145));
            bar.style.setProperty("--bar-level", level.toFixed(3));
          });
        }

        dictationWaveformFrameRef.current = window.requestAnimationFrame(update);
      };

      update();
    } catch {
      stopDictationWaveform();
    }
  }

  function stopDictationTracks() {
    stopDictationWaveform();
    dictationStreamRef.current?.getTracks().forEach((track) => track.stop());
    dictationStreamRef.current = null;
  }

  function insertDictationTranscript(pending: PendingDictationAudio, transcript: string) {
    const selection = normalizeTextSelection(pending.draft, pending.selection);
    const before = pending.draft.slice(0, selection.start);
    const after = pending.draft.slice(selection.end);
    const insertion = `${before && !/\s$/.test(before) ? " " : ""}${transcript}${after && !/^\s/.test(after) ? " " : ""}`;
    const mutation = insertTextAtSelection(pending.draft, selection, insertion);
    setDraftForChat(pending.chatId, mutation.text);
    writeChatDraftSource(localStorage, pending.chatId, pending.draft.trim() ? "mixed" : "voice");

    if (selectedChatIdRef.current === pending.chatId) {
      latestDraftRef.current = mutation.text;
      window.requestAnimationFrame(() => {
        const editor = composerEditorRef.current;
        if (!editor || editor.dataset.chatId !== pending.chatId) return;
        syncComposerEditorText(editor, mutation.text);
        composerSelectionRef.current = mutation.selection;
        setComposerExpanded(composerShouldExpand(editor));
        editor.focus();
        restoreComposerSelection(editor, mutation.text, mutation.selection);
      });
    }
  }

  async function transcribeDictation(pending: PendingDictationAudio) {
    pendingDictationAudioRef.current = pending;
    setDictationRetryAvailable(false);
    setDictationProcessing(true);
    setNotice("Transcribing recording with conversation context...");

    try {
      const result = await apiFetch<DictationTranscriptionResult>(
        `/api/chats/${encodeURIComponent(pending.chatId)}/dictation/transcribe`,
        {
          method: "POST",
          headers: {
            "Content-Type": pending.blob.type || "audio/webm",
            "x-dictation-language": navigator.language || "en-US",
            "x-dictation-draft": encodeURIComponent(pending.draft.slice(-2_000))
          },
          body: pending.blob
        }
      );
      const transcript = result.text?.trim() ?? "";
      if (!transcript) throw new Error("No speech was transcribed. Try recording again.");

      if (pending.mode === "send") {
        const voiceNoteUrl = await readBlobAsDataUrl(pending.blob).catch(() => URL.createObjectURL(pending.blob));
        const accepted = await sendPrompt({
          textOverride: transcript,
          voiceNote: { url: voiceNoteUrl, mimeType: pending.blob.type || "audio recording" },
          chatIdOverride: pending.chatId,
          attachmentsOverride: pending.attachments,
          preserveDraft: true
        });
        if (!accepted) throw new Error("Prompt could not be sent");
      } else {
        insertDictationTranscript(pending, transcript);
        setNotice("Transcription inserted. Review it, then send when ready.");
      }
      pendingDictationAudioRef.current = null;
    } catch (error) {
      pendingDictationAudioRef.current = pending;
      setDictationRetryAvailable(true);
      setNotice(error instanceof Error ? `${error.message}. Recording kept for retry.` : "Transcription failed. Recording kept for retry.");
    } finally {
      setDictationOverlayExitRequested(true);
      if (dictationOverlayExitTimerRef.current !== undefined) window.clearTimeout(dictationOverlayExitTimerRef.current);
      dictationOverlayExitTimerRef.current = window.setTimeout(() => {
        dictationOverlayExitTimerRef.current = undefined;
        setDictationOverlayExitRequested(false);
      }, 460);
      setDictationProcessing(false);
    }
  }

  function retryDictationTranscription() {
    const pending = pendingDictationAudioRef.current;
    if (pending && !dictationProcessing) void transcribeDictation(pending);
  }

  function stopDictation(mode: "insert" | "send" = "send") {
    dictationSubmitModeRef.current = mode;

    if (dictationStartingRef.current) {
      dictationSessionRef.current += 1;
      dictationStartingRef.current = false;
      stopDictationTracks();
      mediaRecorderRef.current = null;
      dictationChatIdRef.current = null;
      dictationDraftSnapshotRef.current = "";
      dictationDraftSelectionRef.current = { start: 0, end: 0 };
      setDictationStarting(false);
      setDictationRecording(false);
      setDictationProcessing(false);
      return;
    }

    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      setDictationProcessing(true);
      setNotice("Processing dictation...");
      recorder.stop();
      return;
    }

    stopDictationTracks();
    dictationChatIdRef.current = null;
    dictationDraftSnapshotRef.current = "";
    dictationStartingRef.current = false;
    setDictationStarting(false);
    setDictationRecording(false);
    setDictationProcessing(false);
  }

  function cancelDictation() {
    if (!dictationStartingRef.current && !dictationRecording) {
      return;
    }

    const chatId = dictationChatIdRef.current;
    const draftSnapshot = dictationDraftSnapshotRef.current;
    const selectionSnapshot = normalizeTextSelection(draftSnapshot, dictationDraftSelectionRef.current);
    const composerSnapshot = chatId
      ? { chatId, text: draftSnapshot, selection: selectionSnapshot }
      : null;

    // Invalidate recorder callbacks before stopping; a cancelled recording must never send.
    dictationSessionRef.current += 1;
    dictationStartingRef.current = false;

    const recorder = mediaRecorderRef.current;
    mediaRecorderRef.current = null;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }

    stopDictationTracks();
    dictationChunksRef.current = [];
    pendingDictationAudioRef.current = null;
    dictationChatIdRef.current = null;
    dictationDraftSnapshotRef.current = "";
    dictationDraftSelectionRef.current = { start: 0, end: 0 };
    setDictationStarting(false);
    setDictationRecording(false);
    setDictationProcessing(false);
    setDictationRetryAvailable(false);

    if (composerSnapshot) {
      setDraftForChat(composerSnapshot.chatId, composerSnapshot.text);
      window.requestAnimationFrame(() => restoreComposerAfterTransientFocus(composerSnapshot));
    }

    setNotice("Voice recording cancelled.");
  }

  async function startDictation() {
    if (
      singleChatAccess ||
      !selectedChatId ||
      sending ||
      dictationStartingRef.current ||
      dictationRecording ||
      dictationProcessing ||
      dictationOverlayExitRequested
    ) {
      return;
    }

    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNotice("Audio recording is not supported in this browser.");
      return;
    }

    const composerSnapshot = preserveComposerForTransientFocus();
    const dictationChatId = selectedChatId;
    // Keep this recording's files with its chat, including transcription retries
    // after the user has switched to another composer.
    const attachmentsSnapshot = [...pendingAttachments];
    const draftSnapshot = composerSnapshot?.chatId === dictationChatId ? composerSnapshot.text : draft;
    const selectionSnapshot =
      composerSnapshot?.chatId === dictationChatId
        ? composerSnapshot.selection
        : normalizeTextSelection(draftSnapshot, composerSelectionRef.current);
    const dictationSessionId = dictationSessionRef.current + 1;
    const dictationStartingVisualAt = performance.now();
    dictationSessionRef.current = dictationSessionId;
    dictationStartingRef.current = true;
    dictationChatIdRef.current = dictationChatId;
    dictationDraftSnapshotRef.current = draftSnapshot;
    dictationDraftSelectionRef.current = selectionSnapshot;
    setDictationStarting(true);
    setDictationRecording(false);
    setDictationProcessing(false);
    // Prime Web Audio synchronously inside the initiating tap. iOS may leave an
    // AudioContext created after getUserMedia resolves permanently suspended.
    const primedAudioContext = primeDictationAudioContext();

    try {
      // Yield through a paint before requesting the microphone. The overlay and
      // its fade should respond to the tap immediately, even when permissions or
      // device initialization take several seconds.
      await new Promise<void>((resolve) => window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve())));
      if (dictationSessionRef.current !== dictationSessionId) {
        return;
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: { ideal: 2 },
          sampleRate: { ideal: 48_000 }
        }
      });
      if (dictationSessionRef.current !== dictationSessionId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      const mimeType = supportedAudioMimeType();
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);

      dictationStreamRef.current = stream;
      mediaRecorderRef.current = recorder;
      dictationChunksRef.current = [];
      pendingDictationAudioRef.current = null;
      setDictationRetryAvailable(false);
      startDictationWaveform(stream, primedAudioContext);

      recorder.addEventListener("dataavailable", (event) => {
        if (dictationSessionRef.current === dictationSessionId && event.data.size > 0) {
          dictationChunksRef.current.push(event.data);
        }
      });

      recorder.addEventListener(
        "stop",
        async () => {
          if (dictationSessionRef.current !== dictationSessionId) {
            return;
          }

          const blob = new Blob(dictationChunksRef.current, { type: recorder.mimeType || "audio/webm" });

          mediaRecorderRef.current = null;
          stopDictationTracks();
          dictationStartingRef.current = false;
          setDictationStarting(false);
          setDictationRecording(false);

          const targetChatId = dictationChatIdRef.current;
          if (!blob.size || !targetChatId) {
            setNotice("No audio was recorded. Try recording again.");
            dictationChatIdRef.current = null;
            dictationDraftSnapshotRef.current = "";
            dictationDraftSelectionRef.current = { start: 0, end: 0 };
            setDictationProcessing(false);
            return;
          }

          const pending: PendingDictationAudio = {
            blob,
            chatId: targetChatId,
            attachments: attachmentsSnapshot,
            draft: dictationDraftSnapshotRef.current,
            selection: dictationDraftSelectionRef.current,
            mode: dictationSubmitModeRef.current
          };
          dictationChatIdRef.current = null;
          dictationDraftSnapshotRef.current = "";
          dictationDraftSelectionRef.current = { start: 0, end: 0 };
          await transcribeDictation(pending);
        },
        { once: true }
      );

      // Keep the starting state visible long enough for the entrance fade and
      // one complete 1 Hz opacity pulse. Slow permission/device startup
      // naturally satisfies this without adding any further delay.
      const remainingStartingVisualMs = Math.max(0, 1_000 - (performance.now() - dictationStartingVisualAt));
      if (remainingStartingVisualMs > 0) {
        await new Promise<void>((resolve) => window.setTimeout(resolve, remainingStartingVisualMs));
      }
      if (dictationSessionRef.current !== dictationSessionId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      recorder.start();
      dictationStartingRef.current = false;
      setDictationStarting(false);
      setDictationRecording(true);
      setNotice("Recording dictation...");
    } catch (error) {
      if (dictationSessionRef.current !== dictationSessionId) {
        return;
      }

      stopDictationTracks();
      mediaRecorderRef.current = null;
      dictationStartingRef.current = false;
      dictationChatIdRef.current = null;
      dictationDraftSnapshotRef.current = "";
      dictationDraftSelectionRef.current = { start: 0, end: 0 };
      setDictationStarting(false);
      setDictationRecording(false);
      setDictationProcessing(false);
      setNotice(error instanceof Error ? error.message : "Could not start dictation");
    }
  }

  useEffect(() => {
    const settings = state?.runner.settings;
    const options = state?.runner.settingsOptions;
    const powerSettings = codexPowerSettings.filter((setting) => {
      if (!options?.models.includes(setting.model)) return false;
      const capability = options.modelCapabilities?.[setting.model];
      return !capability || capability.reasoningEfforts.includes(setting.reasoningEffort);
    });
    const selectedIndex = powerSettings.findIndex(
      (setting) => setting.model === settings?.model && setting.reasoningEffort === settings?.reasoningEffort
    );
    if (!settingsSaving && selectedIndex >= 0) shortcutPowerIndexRef.current = selectedIndex;
    if (!settingsSaving && settings) shortcutFastEnabledRef.current = settings.speed === "priority";

    const report = (feedback: ControlRoomShortcutFeedback) => {
      shortcutOverlay.show(feedback);
    };

    const commitPendingChat = () => {
      window.clearTimeout(chatShortcutCommitTimerRef.current);
      chatShortcutCommitTimerRef.current = undefined;
      const pending = pendingChatShortcutRef.current;
      if (!pending) return;
      pendingChatShortcutRef.current = null;
      chatSwitchOverlay.commit();
      selectChat(pending.chatId);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      shortcutPressedCodesRef.current.add(event.code);
      shortcutPressedCodesRef.current.add(event.key.toLowerCase());
      const action = resolveControlRoomShortcut(event, shortcutPressedCodesRef.current);
      if (!action) return;
      if ((dictationStarting || dictationRecording || dictationProcessing) && action !== "mic-toggle") {
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();

      if (action === "scroll-up" || action === "scroll-down") {
        const scroller = resolveScrollElement(chatContentRef.current);
        if (!scroller) return;
        releaseChatScroll();
        const distance = Math.max(96, Math.min(240, Math.round(scroller.clientHeight * 0.24)));
        scroller.scrollBy({ top: action === "scroll-up" ? -distance : distance, left: 0, behavior: "auto" });
        updateScrollDebugPosition(scroller);
        chatShouldAutoScrollRef.current = chatIsNearBottom(scroller);
        return;
      }

      if (action === "chat-cycle") {
        const currentChatId = pendingChatShortcutRef.current?.chatId ?? selectedChatId;
        const project = chatIndex?.projects.find((candidate) =>
          candidate.chats.some((chat) => chat.id === currentChatId)
        );
        if (!project?.chats.length || !currentChatId) {
          report({ action: "unavailable", label: "Chat unavailable", detail: "Select a project chat first" });
          return;
        }
        const currentIndex = Math.max(0, project.chats.findIndex((chat) => chat.id === currentChatId));
        const selectedIndex = (currentIndex + 1) % project.chats.length;
        const previousIndex = (selectedIndex - 1 + project.chats.length) % project.chats.length;
        const nextIndex = (selectedIndex + 1) % project.chats.length;
        const targetChat = project.chats[selectedIndex];
        pendingChatShortcutRef.current = { chatId: targetChat.id };
        chatSwitchOverlay.show({
          projectName: project.projectName,
          previousTitle: project.chats[previousIndex].title,
          selectedTitle: targetChat.title,
          nextTitle: project.chats[nextIndex].title
        });
        window.clearTimeout(chatShortcutCommitTimerRef.current);
        chatShortcutCommitTimerRef.current = window.setTimeout(commitPendingChat, 450);
        return;
      }

      if (action === "model-left" || action === "model-right") {
        if (!settings || powerSettings.length < 2) {
          report({ action: "unavailable", label: "Model unavailable", detail: "No selectable model range" });
          return;
        }
        const direction = action === "model-left" ? "left" : "right";
        const currentIndex = shortcutPowerIndexRef.current >= 0 ? shortcutPowerIndexRef.current : selectedIndex;
        const nextIndex = adjacentPowerSettingIndex(currentIndex, direction, powerSettings.length);
        const next = powerSettings[nextIndex];
        if (!next || nextIndex === currentIndex) {
          const current = powerSettings[Math.max(currentIndex, 0)];
          report({ action, label: current ? powerSettingLabel(current) : "Model limit", detail: `${direction} edge of model range` });
          return;
        }
        shortcutPowerIndexRef.current = nextIndex;
        report({ action, label: powerSettingLabel(next), detail: `Model selection moved ${direction}` });
        void updateRunSettings({ model: next.model, reasoningEffort: next.reasoningEffort });
        return;
      }

      if (action === "fast-toggle") {
        if (!settings || !options?.speeds.includes("priority")) {
          report({ action: "unavailable", label: "Fast unavailable", detail: "This model does not support fast mode" });
          return;
        }
        const enabling = !shortcutFastEnabledRef.current;
        shortcutFastEnabledRef.current = enabling;
        report({ action: enabling ? "fast-on" : "fast-off", label: enabling ? "Fast mode on" : "Fast mode off", detail: "Run speed updated" });
        void updateRunSettings({ speed: enabling ? "priority" : "default" });
        return;
      }

      if (dictationRecording) {
        report({ action: "mic-sending", label: "Sending prompt", detail: "Recording stopped and submitted" });
        stopDictation();
      } else if (singleChatAccess || !selectedChatId || sending || dictationStarting || dictationProcessing) {
        report({
          action: "unavailable",
          label: "Mic unavailable",
          detail: dictationStarting ? "Microphone is starting" : dictationProcessing ? "Transcription in progress" : "Select an idle chat first"
        });
      } else {
        report({ action: "mic-recording", label: "Mic recording", detail: "Press Ctrl + B + 1 again to send" });
        void startDictation();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      const releasedKey = event.key.toLowerCase();
      if (
        pendingChatShortcutRef.current &&
        (["Digit2", "KeyB", "ControlLeft", "ControlRight"].includes(event.code) || ["2", "b", "control"].includes(releasedKey))
      ) commitPendingChat();
      shortcutPressedCodesRef.current.delete(event.code);
      shortcutPressedCodesRef.current.delete(event.key.toLowerCase());
    };
    const clearPressedCodes = () => {
      shortcutPressedCodesRef.current.clear();
      commitPendingChat();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", clearPressedCodes);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", clearPressedCodes);
      window.clearTimeout(chatShortcutCommitTimerRef.current);
    };
  }, [chatIndex?.projects, chatIsNearBottom, chatSwitchOverlay.commit, chatSwitchOverlay.show, dictationProcessing, dictationRecording, dictationStarting, pendingAttachments, releaseChatScroll, resolveScrollElement, selectedChatId, sending, settingsSaving, shortcutOverlay.show, state?.runner.settings, state?.runner.settingsOptions, updateRunSettings, updateScrollDebugPosition]);

  async function sendPrompt(
    options: {
      textOverride?: string;
      voiceNote?: DictationVoiceNote;
      chatIdOverride?: string;
      attachmentsOverride?: PendingAttachment[];
      preserveDraft?: boolean;
    } = {}
  ) {
    const targetChatId = options.chatIdOverride ?? selectedChatId;
    const editor = composerEditorRef.current;
    const liveComposerDraft =
      targetChatId && editor?.dataset.chatId === targetChatId ? rawTextFromComposerEditor(editor) : undefined;
    const outgoingDraft = options.textOverride ?? liveComposerDraft ?? draft;
    const outgoingAttachments = options.attachmentsOverride ?? pendingAttachments;

    if (sendingNowRef.current || (!options.voiceNote && composerComposingRef.current) || !targetChatId || (!outgoingDraft.trim() && !outgoingAttachments.length)) {
      return false;
    }

    const optimisticAt = new Date().toISOString();
    const optimisticMessageId = optimisticPromptId(optimisticAt);
    const retryKey = JSON.stringify([outgoingDraft, outgoingAttachments.map(file => file.id), Boolean(options.voiceNote)]);
    const priorSend = uncertainSendsRef.current.get(targetChatId);
    if (priorSend && priorSend.key !== retryKey) {
      setSendFeedback({ chatId: targetChatId, message: "The previous send is unconfirmed. Check its job or restore the original draft and files before retrying." });
      return false;
    }
    const clientRequestId = priorSend?.id ??
      (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`);
    sendingNowRef.current = true;
    setSendFeedback(null);
    if (!options.preserveDraft) writeChatDraft(localStorage, targetChatId, outgoingDraft);
    let receiptId: string | undefined;
    let submittedPromptText = outgoingDraft;
    let promptRequestAttempted = false;

    const clearSubmittedAttachments = () => {
      if (!outgoingAttachments.length) return;
      const submittedIds = new Set(outgoingAttachments.map((attachment) => attachment.id));
      // Only acknowledge this submission's files. A different chat (or newer
      // composer edit) may now own the attachment list while the request settles.
      setPendingAttachments((current) => current.filter((attachment) => !submittedIds.has(attachment.id)));
      setAttachmentUploadStatuses((current) =>
        Object.fromEntries(Object.entries(current).filter(([id]) => !submittedIds.has(id)))
      );
    };

    setSending(true);
    setNotice(outgoingAttachments.length ? "Uploading files..." : "");
    const showPendingPrompt = (text: string) => setPendingPrompt({
      chatId: targetChatId,
      clientRequestId,
      messages: createOptimisticPromptMessages(text, optimisticAt, optimisticMessageId, options.voiceNote, state?.runner.settings)
    });
    showPendingPrompt(promptWithUploadedFiles(outgoingDraft, []));
    chatShouldAutoScrollRef.current = true;
    requestChatScroll(true);
    window.requestAnimationFrame(() => scrollChatToBottom("auto"));

    if (!options.preserveDraft) {
      // Hide the submitted text immediately, but keep its persisted draft until
      // the server acknowledges it so a PWA close during upload remains recoverable.
      setDraftsByChat((current) =>
        current[targetChatId] === "" ? current : { ...current, [targetChatId]: "" }
      );
      if (selectedChatIdRef.current === targetChatId) {
        latestDraftRef.current = "";
        setComposerExpanded(false);

        if (composerEditorRef.current) {
          syncComposerEditorText(composerEditorRef.current, "");
          composerSelectionRef.current = { start: 0, end: 0 };
        }
      }
    }

    try {
      const uploadedFiles = await uploadAttachments(targetChatId, outgoingAttachments);
      const promptText = promptWithUploadedFiles(outgoingDraft, uploadedFiles);
      submittedPromptText = promptText;
      showPendingPrompt(promptText);

      const sameChatIsBusy = busyServerChatIds.has(targetChatId) || serverChatIsBusyNow(targetChatId);
      const expectedDisposition = sameChatIsBusy ? "queued" : "started";
      receiptId = startPromptReceipt(
        targetChatId,
        promptText,
        expectedDisposition === "queued" ? "Queueing prompt on server" : "Sending to server"
      );
      setNotice(expectedDisposition === "queued" ? "Queueing prompt on server..." : "Sending to target laptop...");

      promptRequestAttempted = true;
      const result = await apiFetch<PromptSubmitResult>(`/api/chats/${encodeURIComponent(targetChatId)}/prompt`, {
        method: "POST",
        body: JSON.stringify({
          text: promptText,
          composerText: outgoingDraft,
          attachments: uploadedFiles,
          clientRequestId,
          inputSource: options.voiceNote ? "voice" : readChatDraftSource(localStorage, targetChatId)
        })
      });
      const disposition = result.disposition ?? expectedDisposition;

      if (result.job) {
        rememberJob(result.job);
      }

      applyOptimisticPrompt(
        targetChatId,
        promptText,
        optimisticAt,
        optimisticMessageId,
        options.voiceNote,
        result.job?.settings ?? state?.runner.settings,
        disposition === "queued" ? result.job?.id ?? clientRequestId : undefined,
        clientRequestId
      );
      if (disposition === "started") {
        chatShouldAutoScrollRef.current = true;
        requestChatScroll(true);
        window.requestAnimationFrame(() => scrollChatToBottom("auto"));
        finishPromptReceipt(receiptId, "Server received");
        setNotice(result.message ?? "Prompt sent to target laptop");
      } else {
        finishPromptReceipt(receiptId, "Queued on server");
        setNotice(result.message ?? "Queued on server for this chat");
      }

      uncertainSendsRef.current.delete(targetChatId);
      if (!options.preserveDraft) {
        setDraftForChat(targetChatId, "");
      }
      clearSubmittedAttachments();
      void loadState();
      void loadChatJobs(targetChatId);
      return true;
    } catch (error) {
      let acceptedJob: CodexRunJob | undefined;

      // The POST can reach the laptop even if its response is lost by an iOS PWA,
      // tunnel, or service-worker transition. Reconcile the idempotent request
      // before treating it as failed; otherwise a successfully sent prompt is
      // incorrectly restored into the composer.
      if (promptRequestAttempted) {
        for (let attempt = 0; attempt < 3 && !acceptedJob; attempt += 1) {
          if (attempt > 0) {
            await new Promise((resolve) => window.setTimeout(resolve, attempt * 300));
          }

          try {
            const jobsResult = await apiFetch<ChatJobsResult>(
              `/api/chats/${encodeURIComponent(targetChatId)}/jobs`
            );
            acceptedJob = jobsResult.jobs.find((job) => job.clientRequestId === clientRequestId);
          } catch {
            // Keep trying briefly; the original request may still be settling.
          }
        }
      }

      if (acceptedJob) {
        uncertainSendsRef.current.delete(targetChatId);
        rememberJob(acceptedJob);
        const acceptedDisposition = acceptedJob.status === "queued" ? "queued" : "started";
        applyOptimisticPrompt(
          targetChatId,
          submittedPromptText,
          optimisticAt,
          optimisticMessageId,
          options.voiceNote,
          acceptedJob.settings ?? state?.runner.settings,
          acceptedDisposition === "queued" ? acceptedJob.id : undefined,
          clientRequestId
        );
        if (receiptId) {
          finishPromptReceipt(receiptId, acceptedDisposition === "queued" ? "Queued on server" : "Server received");
        }
        if (!options.preserveDraft) {
          setDraftForChat(targetChatId, "");
        }
        clearSubmittedAttachments();
        setNotice(acceptedDisposition === "queued" ? "Queued on server for this chat" : "Prompt sent to target laptop");
        void loadState();
        void loadChatJobs(targetChatId);
        return true;
      }

      if (!options.preserveDraft) {
        setDraftForChat(targetChatId, outgoingDraft);
        if (selectedChatIdRef.current === targetChatId) {
          latestDraftRef.current = outgoingDraft;

          if (composerEditorRef.current) {
            syncComposerEditorText(composerEditorRef.current, outgoingDraft);
            const end = outgoingDraft.length;
            composerSelectionRef.current = { start: end, end };
            setComposerExpanded(composerShouldExpand(composerEditorRef.current));
          }
        }
      }
      // Files stay in the composer until acknowledgement. On failure, leave
      // them and their upload progress intact so typed and voice sends can retry.
      if (receiptId) {
        clearPromptReceipt(receiptId);
      }
      const status = (error as { httpStatus?: number } | null)?.httpStatus;
      const deliveryUnknown = Boolean(priorSend) || (promptRequestAttempted && (status === undefined || status >= 500 || status === 408));
      if (deliveryUnknown) uncertainSendsRef.current.set(targetChatId, { key: retryKey, id: clientRequestId });
      const reason = error instanceof Error ? error.message : "Prompt failed";
      setSendFeedback({ chatId: targetChatId, message: deliveryUnknown
        ? "Delivery unconfirmed. Check the job or retry the unchanged draft in this tab."
        : reason + (options.preserveDraft ? ". Use the microphone retry to try again." : " Your draft is still here.") });
      return false;
    } finally {
      sendingNowRef.current = false;
      setPendingPrompt(null);
      setSending(false);
    }
  }

  async function checkUnconfirmedSend(chatId: string) {
    const pending = uncertainSendsRef.current.get(chatId);
    if (sendingNowRef.current || !pending) return;
    try {
      const result = await apiFetch<ChatJobsResult>(`/api/chats/${encodeURIComponent(chatId)}/jobs`);
      if (uncertainSendsRef.current.get(chatId) !== pending || sendingNowRef.current || selectedChatIdRef.current !== chatId) return;
      const job = result.jobs.find(item => item.clientRequestId === pending.id);
      if (!job) {
        setSendFeedback({ chatId, message: "No matching job yet. Retry the unchanged draft in this tab to reuse the same request ID." });
        return;
      }
      rememberJob(job);
      uncertainSendsRef.current.delete(chatId);
      setSendFeedback({ chatId, message: "The server received your previous send. Your draft was kept so you can keep editing." });
      selectChat(chatId, { jobId: job.id });
      setWorkOpen(true);
    } catch {
      setSendFeedback({ chatId, message: "Could not check the server. Your draft is still here." });
    }
  }

  function sendPromptFromPointer(event: ReactPointerEvent<HTMLButtonElement>) {
    // Preserve keyboard focus for mouse activation. Touch is sent on the click,
    // so dragging away or canceling a tap cannot send a prompt.
    if (event.pointerType === "mouse" && event.button === 0) event.preventDefault();
  }

  function activateScrollButton(event: ReactPointerEvent<HTMLButtonElement> | ReactTouchEvent<HTMLButtonElement> | ReactMouseEvent<HTMLButtonElement>) {
    event.preventDefault();
    event.stopPropagation();
    event.currentTarget.blur();

    const now = Date.now();
    if (now - scrollButtonLastActivationRef.current < 250) {
      return;
    }

    scrollButtonLastActivationRef.current = now;
    scrollChatToBottom("smooth");
  }

  function sendPromptFromClick() {
    if (dictationRecording) {
      stopDictation();
      return;
    }

    void sendPrompt();
  }

  function sendPromptFromKeyboard(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229 || composerComposingRef.current ||
      window.matchMedia("(pointer: coarse)").matches ||
      sending ||
      dictationStarting ||
      dictationRecording ||
      dictationProcessing ||
      !selectedChatId ||
      (!rawTextFromComposerEditor(event.currentTarget).trim() && !pendingAttachments.length)
    ) {
      return;
    }

    event.preventDefault();
    void sendPrompt();
  }

  function logout() {
    stopDictation();
    localStorage.removeItem(tokenKey);
    setToken("");
    setLoginToken("");
    setAuthenticated(false);
    setChatIndex(null);
    setSelectedChat(null);
    selectedChatIdRef.current = null;
    activeServerJobIdsByChatRef.current.clear();
    chatDetailRequestRef.current += 1;
    setSelectedChatId(null);
    setInstructionsOpen(false);
    setShortcutInstructions(null);
    setSelectedInstructionFile(null);
    setProjectActionMode(null);
    setProjectActionError("");
    setPendingAttachments([]);
    setAttachmentUploadStatuses({});
  }

  function toggleProject(projectPath: string) {
    setCollapsedProjects((current) => {
      const next = new Set(current);

      if (next.has(projectPath)) {
        next.delete(projectPath);
      } else {
        next.add(projectPath);
      }

      return next;
    });
  }

  function toggleAllProjects() {
    const projectPaths = projectOptions.map((project) => project.projectPath);
    setCollapsedProjects((current) => nextProjectCollapseState(current, projectPaths));
  }

  if (checkingAuth) {
    return (
      <main className="auth-shell">
        <Loader2 className="spin" size={24} />
      </main>
    );
  }

  if (!authenticated) {
    return (
      <main className="auth-shell">
        <form className="auth-panel" onSubmit={submitLogin}>
          <div className="auth-mark" aria-hidden="true">
            <ShieldCheck size={26} />
          </div>
          <h1>Codex Remote</h1>
          <label htmlFor="control-token">Control token</label>
          <div className="auth-row">
            <input
              id="control-token"
              name="control-token-field"
              type="password"
              value={loginToken}
              onChange={(event) => setLoginToken(event.target.value)}
              autoComplete="off"
              data-lpignore="true"
              data-1p-ignore="true"
            />
            <button type="submit" aria-label="Unlock">
              <ArrowRight size={18} />
            </button>
          </div>
          {authError ? <p className="auth-error">{authError}</p> : null}
        </form>
      </main>
    );
  }

  return (
    <main className={`remote-shell ${menuOpen ? "is-menu-open" : ""} ${singleChatAccess ? "is-single-chat" : ""} ${isControlRoomTile ? "is-control-room-tile" : ""} ${dictationStarting || dictationRecording ? "is-dictation-recording" : ""}`}>
      <ShortcutControlOverlay feedback={shortcutOverlay.feedback} visible={shortcutOverlay.visible} />
      <ChatSwitchOverlay preview={chatSwitchOverlay.preview} visible={chatSwitchOverlay.visible} committing={chatSwitchOverlay.committing} />
      {!singleChatAccess && (dictationStarting || dictationRecording || dictationProcessing || dictationOverlayExitRequested) ? (
        <DictationRecordingOverlay
          projectName={selectedChatForActions?.projectName ?? ""}
          chatTitle={selectedChatForActions?.title ?? ""}
          audioMetricsRef={dictationAudioMetricsRef}
          orbTheme={voiceOrbTheme}
          phase={dictationProcessing || dictationOverlayExitRequested ? "processing" : dictationRecording ? "recording" : "starting"}
          exitRequested={dictationOverlayExitRequested}
          onCancel={cancelDictation}
          onSend={() => stopDictation("send")}
        />
      ) : null}
      {!singleChatAccess ? (
      <aside className="chat-sidebar" aria-label="Project chats">
        <div className="sidebar-header">
          <div className="sidebar-heading-row">
            <div className="sidebar-title-copy">
              <h1>{serverDisplayName}</h1>
              <span>{chatIndex?.totalChats ?? 0} chats</span>
            </div>
            <div className="sidebar-account-actions">
              <NotificationButton status={notificationStatus} busy={notificationBusy} onClick={handleNotificationsClick} />
              <button className="icon-button" type="button" onClick={logout} aria-label="Sign out" title="Sign out">
                <LogOut size={18} />
              </button>
            </div>
          </div>
          <div className="sidebar-actions">
            <button
              className={`icon-button ${allProjectsCollapsed ? "is-active" : ""}`}
              type="button"
              onClick={toggleAllProjects}
              aria-label={allProjectsCollapsed ? "Expand all projects" : "Collapse all projects"}
              aria-pressed={allProjectsCollapsed}
              title={allProjectsCollapsed ? "Expand all projects" : "Collapse all projects"}
            >
              {allProjectsCollapsed ? <ChevronsDown size={18} /> : <ChevronsUp size={18} />}
            </button>
            <button
              className={`icon-button ${projectActionMode === "project" ? "is-active" : ""}`}
              type="button"
              onClick={() => openProjectAction("project")}
              aria-label="Create project"
              aria-pressed={projectActionMode === "project"}
              title="Create project"
            >
              <FolderPlus size={18} />
            </button>
            <button
              className={`icon-button ${projectActionMode === "chat" ? "is-active" : ""}`}
              type="button"
              onClick={() => openProjectAction("chat")}
              aria-label="Start chat"
              aria-pressed={projectActionMode === "chat"}
              title="Start chat"
            >
              <MessageSquarePlus size={18} />
            </button>
            <button
              className={`icon-button ${instructionsOpen ? "is-active" : ""}`}
              type="button"
              onClick={() => {
                setProjectActionMode(null);
                setProjectActionError("");
                setInstructionsOpen((open) => !open);
              }}
              aria-label="Show shortcut instructions"
              aria-pressed={instructionsOpen}
              title="Shortcut instructions"
            >
              <FileText size={18} />
            </button>
            <button className="icon-button" type="button" onClick={refreshWorkspace} aria-label="Refresh chats">
              {loadingChats ? <Loader2 className="spin" size={18} /> : <RefreshCw size={18} />}
            </button>
            <button className="icon-button mobile-close-button" type="button" onClick={closeMobileMenuPanels} aria-label="Close menu">
              <X size={18} />
            </button>
          </div>
        </div>

        <RunSettingsPanel
          powerBarTheme={powerBarTheme}
          onPowerBarThemeChange={setPowerBarTheme}
          voiceOrbTheme={voiceOrbTheme}
          onVoiceOrbThemeChange={setVoiceOrbTheme}
          showInjectedInstructions={showInjectedInstructions}
          onShowInjectedInstructionsChange={updateInjectedInstructions}
          settings={state?.runner.settings}
          options={state?.runner.settingsOptions}
          usage={state?.runner.usage}
          usageRefreshing={usageRefreshing}
          busy={settingsSaving}
          onChange={updateRunSettings}
          onRefreshUsage={() => void refreshUsage()}
        />

        <label className="sidebar-search" aria-label="Search projects and chats">
          <Search size={16} />
          <input
            value={sidebarSearch}
            onChange={(event) => setSidebarSearch(event.currentTarget.value)}
            placeholder="Search projects or chats"
            type="text"
            autoComplete="off"
            spellCheck={false}
          />
          {sidebarSearch ? (
            <button type="button" onClick={() => setSidebarSearch("")} aria-label="Clear sidebar search">
              <X size={15} />
            </button>
          ) : null}
        </label>

        {projectActionMode ? (
          <form
            className="new-project-panel"
            onSubmit={projectActionMode === "project" ? submitNewProject : submitNewChat}
            aria-label={projectActionMode === "project" ? "Create project" : "Start chat"}
          >
            <div className="new-project-panel-header">
              <h2>{projectActionMode === "project" ? "New project" : "New chat"}</h2>
              <button
                className="icon-button"
                type="button"
                onClick={() => {
                  setProjectActionMode(null);
                  setProjectActionError("");
                }}
                aria-label="Close"
              >
                <X size={15} />
              </button>
            </div>
            <label>
              <span>Agent</span>
              <select
                value={newAgent}
                onChange={(event) => setNewAgent(event.currentTarget.value === "claude" ? "claude" : "codex")}
                disabled={projectActionBusy}
              >
                <option value="codex">Codex</option>
                <option value="claude">Claude</option>
              </select>
            </label>
            {projectActionMode === "chat" && newAgent === "claude" && !newChatProjectOptions.length ? (
              <p className="new-project-hint">No Claude projects yet. Start a new project with Claude first.</p>
            ) : null}
            {projectActionMode === "project" ? (
              <>
                <label>
                  <span>Project name</span>
                  <input
                    value={newProjectName}
                    onChange={(event) => setNewProjectName(event.currentTarget.value)}
                    disabled={projectActionBusy}
                    autoComplete="off"
                  />
                </label>
                <label>
                  <span>Initial prompt</span>
                  <textarea
                    value={newProjectPrompt}
                    onChange={(event) => setNewProjectPrompt(event.currentTarget.value)}
                    disabled={projectActionBusy}
                    placeholder="Optional"
                  />
                </label>
              </>
            ) : (
              <>
                <label>
                  <span>Project folder</span>
                  <select
                    value={newChatSelectedProjectPath}
                    onChange={(event) => setNewChatProjectPath(event.currentTarget.value)}
                    disabled={projectActionBusy || !newChatProjectOptions.length}
                  >
                    {newChatProjectOptions.map((project) => (
                      <option key={project.projectPath} value={project.projectPath}>
                        {project.projectName}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Chat name</span>
                  <input
                    value={newChatTitle}
                    onChange={(event) => setNewChatTitle(event.currentTarget.value)}
                    disabled={projectActionBusy}
                    autoComplete="off"
                  />
                </label>
                <label>
                  <span>Initial prompt</span>
                  <textarea
                    value={newChatPrompt}
                    onChange={(event) => setNewChatPrompt(event.currentTarget.value)}
                    disabled={projectActionBusy}
                    placeholder="Optional"
                  />
                </label>
              </>
            )}
            {projectActionError ? <p className="new-project-error">{projectActionError}</p> : null}
            <button type="submit" disabled={projectActionBusy || (projectActionMode === "chat" && !projectOptions.length)}>
              {projectActionBusy ? <Loader2 className="spin" size={16} /> : <Plus size={16} />}
              {projectActionMode === "project" ? "Create" : "Start"}
            </button>
          </form>
        ) : null}

        {instructionsOpen ? (
          <div className="instructions-panel" aria-label="Shortcut instruction files">
            <div className="instructions-header">
              <div>
                <h2>Shortcut instructions</h2>
                <p>{shortcutInstructions?.root ?? "C:\\Users\\ibrah\\shortcut-instructions"}</p>
              </div>
              <div className="instructions-actions">
                <button className="icon-button" type="button" onClick={loadShortcutInstructions} aria-label="Refresh shortcut instructions">
                  {instructionsLoading ? <Loader2 className="spin" size={17} /> : <RefreshCw size={17} />}
                </button>
                <button
                  className="icon-button"
                  type="button"
                  onClick={() => copyInstructions(shortcutInstructions?.files ?? [])}
                  disabled={!shortcutInstructions?.files.length}
                  aria-label="Copy all shortcut instructions"
                >
                  <Copy size={17} />
                </button>
              </div>
            </div>

            {instructionsError ? <p className="instructions-error">{instructionsError}</p> : null}
            {!instructionsError && !shortcutInstructions?.files.length && !instructionsLoading ? (
              <p className="instructions-empty">No instruction files found.</p>
            ) : null}

            <div className="instructions-list">
              {shortcutInstructions?.files.map((file) => (
                <article className="instruction-file" key={file.path}>
                  <div className="instruction-file-header">
                    <div>
                      <h3>{file.relativePath}</h3>
                      <p>
                        {formatBytes(file.size)} · updated {formatRelative(file.updatedAt)}
                      </p>
                    </div>
                    <div className="instruction-file-actions">
                      <button className="icon-button" type="button" onClick={() => openInstructionFile(file)} aria-label={`Open ${file.name}`}>
                        <FileText size={15} />
                      </button>
                      <button className="icon-button" type="button" onClick={() => copyInstructions([file])} aria-label={`Copy ${file.name}`}>
                        <Copy size={15} />
                      </button>
                    </div>
                  </div>
                  <button className="instruction-file-open" type="button" onClick={() => openInstructionFile(file)}>
                    Open Markdown viewer
                  </button>
                </article>
              ))}
            </div>
          </div>
        ) : (
          <div className="project-list">
            {filteredProjectGroups.length ? (
              filteredProjectGroups.map((project) => {
                const listId = `project-${project.projectPath.replace(/[^a-z0-9]/gi, "-")}`;
                const isCollapsed = !normalizedSidebarSearch && collapsedProjects.has(project.projectPath);
                const ChevronIcon = isCollapsed ? ChevronRight : ChevronDown;
                let projectActiveCount = 0;
                let projectHasRunningJob = false;

                for (const chat of project.chats) {
                  const activeJob = activeJobsByChatId.get(chat.id);
                  if (activeJob) {
                    projectActiveCount += activeJob.count;
                    projectHasRunningJob ||= activeJob.running;
                  }
                }

                return (
                  <section key={project.projectPath} className="project-group">
                    <button
                      type="button"
                      className="project-heading"
                      aria-expanded={!isCollapsed}
                      aria-controls={listId}
                      onClick={() => toggleProject(project.projectPath)}
                    >
                      <ChevronIcon className="project-chevron" size={16} />
                      <Folder size={16} />
                      <span className="project-copy">
                        <span className="project-title">{project.projectName}</span>
                        <span className="project-path" title={project.projectPath}>
                          {project.projectPath}
                        </span>
                      </span>
                      <span className="project-meta">
                        {isCollapsed && projectActiveCount > 0 ? (
                          <span
                            className={`chat-active-indicator project-active-indicator ${projectHasRunningJob ? "is-running" : ""}`}
                            title={`${projectActiveCount} active command${projectActiveCount === 1 ? "" : "s"} in this project`}
                          >
                            <Loader2 className="spin" size={13} />
                            {projectActiveCount > 1 ? <span>{projectActiveCount}</span> : null}
                          </span>
                        ) : null}
                        <span className="project-count">{project.chats.length}</span>
                      </span>
                    </button>
                    {!isCollapsed ? (
                      <div id={listId} className="chat-list">
                        {project.chats.map((chat) => {
                          const activeJob = activeJobsByChatId.get(chat.id);
                          const hasUnread = unreadChatIds.has(chat.id);

                          return (
                            <button
                              key={chat.id}
                              type="button"
                              className={`chat-link ${selectedChatId === chat.id ? "is-active" : ""} ${hasUnread ? "has-unread" : ""}`}
                              onClick={() => selectChat(chat.id)}
                            >
                              <span className="chat-title-row">
                                <span className="chat-title-text">{chat.title}</span>
                                {chat.agent === "claude" ? <span className="chat-agent-badge">Claude</span> : null}
                                {hasUnread ? <span className="chat-unread-dot" aria-label="Unread completed response" /> : null}
                              </span>
                              <span className="chat-meta">
                                <small className={activeJob?.running ? "chat-running-since" : undefined}>
                                  {activeJob?.running && activeJob.startedAt
                                    ? `Running ${formatElapsedSeconds(activeJob.startedAt, undefined, durationNow)}`
                                    : formatRelative(chat.updatedAt)}
                                </small>
                                {activeJob ? (
                                  <span
                                    className={`chat-active-indicator ${activeJob.running ? "is-running" : ""}`}
                                    title={`${activeJob.count} active command${activeJob.count === 1 ? "" : "s"}`}
                                  >
                                    <Loader2 className="spin" size={13} />
                                    {activeJob.count > 1 ? <span>{activeJob.count}</span> : null}
                                  </span>
                                ) : null}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    ) : null}
                  </section>
                );
              })
            ) : (
              <div className="sidebar-empty-state">
                <Search size={20} />
                <span>No matching projects or chats</span>
              </div>
            )}
          </div>
        )}
      </aside>
      ) : null}

      {selectedInstructionFile ? (
        <div className="markdown-viewer-overlay" role="dialog" aria-modal="true" aria-labelledby="markdown-viewer-title">
          <section className="markdown-viewer">
            <header className="markdown-viewer-header">
              <div>
                <h2 id="markdown-viewer-title">{selectedInstructionFile.relativePath}</h2>
                <p>{selectedInstructionFile.path}</p>
              </div>
              <button className="icon-button" type="button" onClick={closeInstructionFile} aria-label="Close Markdown viewer">
                <X size={18} />
              </button>
            </header>
            <div className="markdown-viewer-body">
              {selectedInstructionLoading && !selectedInstructionContent ? (
                <div className="markdown-viewer-state">
                  <Loader2 className="spin" size={18} />
                  <span>Loading markdown</span>
                </div>
              ) : null}
              {selectedInstructionError ? <p className="markdown-viewer-error">{selectedInstructionError}</p> : null}
              {selectedInstructionContent ? <ReactMarkdown remarkPlugins={[remarkGfm]}>{selectedInstructionContent}</ReactMarkdown> : null}
            </div>
          </section>
        </div>
      ) : null}

      {selectedPdfFile ? (
        <div className="markdown-viewer-overlay pdf-viewer-overlay" role="dialog" aria-modal="true" aria-labelledby="pdf-viewer-title">
          <section className="markdown-viewer pdf-viewer">
            <header className="markdown-viewer-header pdf-viewer-header">
              <div>
                <h2 id="pdf-viewer-title">{selectedPdfFile.label}</h2>
                <p>{selectedPdfFile.path}</p>
              </div>
              <button
                className="icon-button"
                type="button"
                onClick={downloadSelectedPdfFile}
                disabled={pdfDownloading}
                aria-label="Download PDF to Files"
                title="Download PDF to Files"
              >
                {pdfDownloading ? <Loader2 className="spin" size={18} /> : <Download size={18} />}
              </button>
              <button className="icon-button" type="button" onClick={closePdfFile} aria-label="Close PDF viewer">
                <X size={18} />
              </button>
            </header>
            <div className="pdf-viewer-body">
              <Suspense fallback={<div className="pdf-document-state"><Loader2 className="spin" size={24} /><span>Opening PDF</span></div>}>
                <PdfDocumentViewer source={selectedPdfFile.mediaUrl} label={selectedPdfFile.label} />
              </Suspense>
            </div>
          </section>
        </div>
      ) : null}

      <section className="chat-workspace" ref={chatWorkspaceRef} aria-label="Selected chat">
        <header className="chat-topbar">
          {!singleChatAccess ? (
            <button
              className="icon-button mobile-menu-button"
              type="button"
              onClick={openMobileMenu}
              aria-label="Open menu"
              aria-expanded={menuOpen}
            >
              <Menu size={18} />
            </button>
          ) : null}
          <div className="chat-title-copy">
            <p className="overline">{serverDisplayName}</p>
            <h2>{topbarTitle}</h2>
          </div>
          {!isControlRoomTile && state?.access && <WorkTrigger
            pending={singleChatAccess ? Number(Boolean(selectedChat?.pendingConfirmation)) : workInputs.length}
            active={state.access.mode === "single-chat"
              ? selectedJobs.filter(job => isActiveJob(job) && !job.activityUnverified &&
                  (state.access?.mode !== "single-chat" || !state.access.visibleAfter || job.createdAt >= state.access.visibleAfter)).length
              : state.runner.activeJobs + state.runner.queuedJobs}
            open={workOpen}
            onOpen={() => setWorkOpen(true)}
          />}
          <div className="chat-topbar-actions">
            {!singleChatAccess ? (
              <>
                <button
                  className={`icon-button ${chatActionMode === "rename" ? "is-active" : ""}`}
                  type="button"
                  onClick={() => openChatAction("rename")}
                  disabled={!selectedChatForActions || chatActionBusy}
                  aria-label="Rename chat"
                  aria-pressed={chatActionMode === "rename"}
                  title="Rename chat"
                >
                  <Pencil size={18} />
                </button>
                <button
                  className={`icon-button ${chatActionMode === "fork" ? "is-active" : ""}`}
                  type="button"
                  onClick={() => openChatAction("fork")}
                  disabled={!selectedChatForActions || chatActionBusy}
                  aria-label="Fork chat"
                  aria-pressed={chatActionMode === "fork"}
                  title="Fork chat"
                >
                  <GitFork size={18} />
                </button>
              </>
            ) : null}
            <button
              className={`icon-button message-view-button is-${selectedChatMessageViewMode}`}
              type="button"
              onClick={cycleSelectedChatMessageViewMode}
              disabled={!selectedChatId}
              aria-label={`Message view: ${selectedChatMessageViewMeta.title}. Press to switch.`}
              aria-pressed={selectedChatMessageViewMode === "final"}
              title={`${selectedChatMessageViewMeta.description} Press to switch.`}
            >
              <Eye size={18} />
              <span className="message-view-label">{selectedChatMessageViewMeta.label}</span>
            </button>
            <button
              className="icon-button"
              type="button"
              onClick={refreshSelectedChat}
              disabled={!selectedChatId || refreshingChat}
              aria-label="Refresh this chat"
              title="Refresh this chat"
            >
              {refreshingChat ? <Loader2 className="spin" size={18} /> : <RefreshCw size={18} />}
            </button>
            {!singleChatAccess ? <div className="desktop-status-controls">
              <StatusControls
                socketLive={socketLive}
                state={state}
                notificationStatus={notificationStatus}
                notificationBusy={notificationBusy}
                onNotifications={handleNotificationsClick}
                onLogout={logout}
              />
            </div> : (
              <button className="icon-button" type="button" onClick={logout} aria-label="Sign out" title="Sign out">
                <LogOut size={18} />
              </button>
            )}
          </div>
        </header>

        {!singleChatAccess && chatActionMode && selectedChatForActions ? (
          <form className="chat-action-panel" onSubmit={submitChatAction} aria-label={chatActionMode === "rename" ? "Rename chat" : "Fork chat"}>
            <label>
              <span>{chatActionMode === "rename" ? "New chat name" : "Fork name"}</span>
              <input
                value={chatActionName}
                onChange={(event) => setChatActionName(event.currentTarget.value)}
                disabled={chatActionBusy}
                autoComplete="off"
              />
            </label>
            {chatActionError ? <p>{chatActionError}</p> : null}
            <div className="chat-action-buttons">
              <button className="ghost-button" type="button" onClick={() => setChatActionMode(null)} disabled={chatActionBusy}>
                Cancel
              </button>
              <button type="submit" disabled={chatActionBusy}>
                {chatActionBusy ? <Loader2 className="spin" size={15} /> : chatActionMode === "rename" ? <Pencil size={15} /> : <GitFork size={15} />}
                {chatActionMode === "rename" ? "Rename" : "Fork"}
              </button>
            </div>
          </form>
        ) : null}

        <div className="chat-content" ref={chatContentRef} onScroll={updateChatAutoScrollState}>
          {chatShellIsLoading && selectedChat?.id !== selectedChatId ? (
            <div className="loading-state">
              <Loader2 className="spin" size={24} />
            </div>
          ) : selectedChat ? (
            <div className="chat-thread" aria-label="Recent chat messages">
              {selectedCanLoadMoreMessages ? (
                <button className="load-more-messages" type="button" onClick={loadMoreMessages} disabled={loadingMoreMessages}>
                  {loadingMoreMessages ? <Loader2 className="spin" size={15} /> : <ChevronDown size={15} />}
                  Load 10 more
                </button>
              ) : null}
              {visibleMessageItems.length ? (
                visibleMessageItems.map(({ message, renderKey }, index) => {
                  const bubbleContent = messageBubbleContent(message);
                  const attachmentLabel = bubbleContent.attachmentCount === 1
                    ? "This message has 1 attachment"
                    : `This message has ${bubbleContent.attachmentCount} attachments`;
                  const precedingMessage = visibleMessageItems[index - 1]?.message;
                  const followingMessage = visibleMessageItems[index + 1]?.message;
                  const attachedVoiceNote =
                    message.kind === "user_prompt" &&
                    precedingMessage?.kind === "voice_note" &&
                    precedingMessage.createdAt === message.createdAt
                      ? precedingMessage
                      : message.kind === "user_prompt" &&
                          followingMessage?.kind === "voice_note" &&
                          followingMessage.createdAt === message.createdAt
                        ? followingMessage
                        : null;
                  const runDuration = message.isRunFailure ? "" : responseRunDuration(visibleMessages, index);
                  const runSettingsLabel =
                    message.role === "user" || isFinalCodexMessage(message)
                      ? messageRunSettingsLabel(message, state?.runner.settingsOptions)
                      : "";
                  const showFinalFallbackSeparator =
                    message.role === "assistant" &&
                    message.isFinal &&
                    visibleMessageItems[index + 1]?.message.kind !== "task_complete" &&
                    visibleMessageItems[index + 1]?.message.kind !== "forked_from";

                  if (message.kind === "task_complete" || message.kind === "forked_from") {
                    return (
                      <div className="run-complete-separator" role="separator" aria-label={message.kind === "forked_from" ? "Forked chat" : "Run complete"} data-render-key={renderKey} key={renderKey}>
                        <span>{separatorText(message)}</span>
                      </div>
                    );
                  }

                  if (
                    message.kind === "voice_note" &&
                    ((followingMessage?.kind === "user_prompt" && followingMessage.createdAt === message.createdAt) ||
                      (precedingMessage?.kind === "user_prompt" && precedingMessage.createdAt === message.createdAt))
                  ) {
                    return null;
                  }

                  return (
                    <div className={`chat-message-group ${message.isLiveThinking ? "is-live-thinking-group" : ""}`} data-render-key={renderKey} key={renderKey}>
                      {message.isLiveThinking ? (
                        <div className="thinking-status">
                          <span className="thinking-label">{liveThinkingStatus}</span>
                          <span className="thinking-age" aria-label={`${messageAgeSeconds(message.createdAt, durationNow)} seconds since latest Codex update`}>
                            {formatMessageAge(message.createdAt, durationNow)}
                          </span>
                        </div>
                      ) : null}
                      <article className={chatMessageClassName(message)} data-render-key={renderKey}>
                        {!message.isLiveThinking ? (
                          <div className="bubble-meta">
                            <time className="bubble-time-full" dateTime={message.createdAt}>{formatDate(message.createdAt)}</time>
                            <time className="bubble-time-compact" dateTime={message.createdAt}>{formatDate(message.createdAt, true)}</time>
                            {runSettingsLabel ? <span className="bubble-run-settings">{runSettingsLabel}</span> : null}
                            {message.queuedJobId && !selectedJobs.some(job => job.id === message.queuedJobId && job.status !== "queued")
                              ? <span className="bubble-run-settings">Queued</span> : null}
                            {runDuration ? (
                              <span className="bubble-duration" title="Run duration">
                                <Clock3 size={12} />
                                {runDuration}
                              </span>
                            ) : null}
                            {bubbleContent.attachmentCount ? (
                              <span className="bubble-attachments" role="img" aria-label={attachmentLabel} title={attachmentLabel}>
                                <Paperclip size={14} aria-hidden="true" />
                                {bubbleContent.attachmentCount > 1 ? <span aria-hidden="true">{bubbleContent.attachmentCount}</span> : null}
                              </span>
                            ) : null}
                            {message.role === "user" && message.kind !== "voice_note" ? (
                              <CopyButton className="bubble-copy-button" text={message.text} label="Copy prompt" />
                            ) : null}
                          </div>
                        ) : null}
                        {message.isLiveThinking && !message.text ? null : message.kind === "voice_note" ? (
                          <VoiceNotePlayer message={message} />
                        ) : (
                          <>
                            <FormattedMessage
                              text={bubbleContent.text}
                              emptyText={chatMessageEmptyText(message)}
                              token={token}
                              basePath={selectedChat.projectPath}
                              onOpenLocalTextFile={openLocalTextFile}
                              onOpenLocalPdfFile={openLocalPdfFile}
                            />
                            {attachedVoiceNote ? <VoiceNotePlayer message={attachedVoiceNote} /> : null}
                          </>
                        )}
                      </article>
                      {showFinalFallbackSeparator ? (
                        <div className="run-complete-separator" role="separator" aria-label="Run complete" data-render-key={`${renderKey}-complete`} key={`${renderKey}-complete`}>
                          <span>Run complete</span>
                        </div>
                      ) : null}
                    </div>
                  );
                })
              ) : (
                <div className="empty-chat">
                  <Clock3 size={26} />
                </div>
              )}
              <div aria-hidden="true" />
            </div>
          ) : (
            <div className="empty-chat">
              <Clock3 size={26} />
            </div>
          )}
        </div>

        {selectedQueueCount ? (
          <section className="command-queue" aria-labelledby="command-queue-title">
            <div className="queue-header">
              <div className="queue-title">
                <ListChecks size={17} />
                <h3 id="command-queue-title">Command queue</h3>
              </div>
              <span className="queue-count">
                {selectedQueueCount} queued
              </span>
            </div>

            <ReorderableQueue key={selectedChatId} jobs={selectedQueuedServerJobs}
              enabled={state?.runner.queueReordering === true && !selectedQueuedServerJobs.some((job) => job.steeringState)}
              onReorder={reorderQueuedJobs}>
              {(job, index, handle, locked) => <>
                  <div className="queue-status-row">
                    <span className="queue-status">
                      {handle ?? <JobStatusIcon job={job} />}
                      {job.steeringState ? jobStatusLabel(job) : `#${index + 1}`}
                    </span>
                    <span className="queue-actions">
                      <time dateTime={job.notBefore ?? job.createdAt} title={job.notBefore ? `Automatic ${job.rateLimitRetryOfJobId ? "resend" : "resume"} scheduled for ${formatDate(job.notBefore)}` : undefined}>
                        {capacityRetryStatus(job, durationNow) ?? formatRelative(job.finishedAt ?? job.startedAt ?? job.createdAt)}
                      </time>
                      <button
                        className="queue-steer"
                        type="button"
                        onClick={() => void steerQueuedJob(job)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                          }
                        }}
                        disabled={locked || !queuedJobCanMoveNext(job, selectedJob, durationNow)}
                        aria-label="Steer the active turn with this queued prompt"
                        title="Steer the active turn without stopping it; keeps its model, reasoning level, and speed"
                      >
                        <ArrowRight size={14} />
                      </button>
                      <button
                        className="queue-remove"
                        type="button"
                        onClick={() => void restoreQueuedJobToComposer(job)}
                        disabled={locked}
                        aria-label="Move queued prompt back to composer"
                        title="Move back to composer"
                      >
                        <X size={14} />
                      </button>
                    </span>
                  </div>
                  <p className="queue-preview">{job.promptPreview || "Prompt"}</p>
                  {jobRunSettingsLabel(job, state?.runner.settingsOptions) ? (
                    <p className="queue-settings">{jobRunSettingsLabel(job, state?.runner.settingsOptions)}</p>
                  ) : null}
                  <p className="queue-detail">{jobDetailText(job)}</p>
              </>}
            </ReorderableQueue>
          </section>
        ) : null}

        {selectedPromptReceipt ? (
          <div className={`job-strip is-${selectedPromptReceipt.status}`}>
            {selectedPromptReceipt.status === "sending" ? <Loader2 className="spin" size={16} /> : <CheckCircle2 size={16} />}
            <span className="job-strip-status">
              <span className="job-strip-label">{selectedPromptReceipt.message}</span>
            </span>
            <small>{selectedPromptReceipt.promptPreview}</small>
          </div>
        ) : selectedDisplayJob && ["queued", "running"].includes(selectedDisplayJob.status) ? (
          <div className="job-strip">
            <Loader2 className={selectedDisplayJob.status === "running" ? "spin" : ""} size={16} />
            <span className="job-strip-status">
              <span className="job-strip-label">
                {selectedDisplayJob.status === "running"
                  ? selectedDisplayJobIsExternal
                    ? "Running in Codex"
                    : "Running on target laptop"
                  : capacityRetryStatus(selectedDisplayJob, durationNow) ?? "Queued on target laptop"}
              </span>
              {selectedDisplayJob.status === "running" ? (
                <span className="job-duration" aria-label={`Elapsed ${selectedJobDuration}`}>
                  <Clock3 size={13} />
                  {selectedJobDuration}
                </span>
              ) : null}
            </span>
            <small>{selectedDisplayJob.promptPreview}</small>
            {selectedDisplayJob.status === "running" ? (
              <button
                className={`job-stop-button${selectedDisplayJobIsExternal ? " job-stop-external" : ""}`}
                type="button"
                onClick={() => void stopRunningJob(selectedDisplayJob)}
                disabled={stoppingJobIds.has(selectedDisplayJob.id)}
                aria-label="Stop this chat's running worker"
                title="Stop this chat's running worker"
              >
                {stoppingJobIds.has(selectedDisplayJob.id) ? <Loader2 className="spin" size={14} /> : <CircleX size={15} />}
              </button>
            ) : null}
          </div>
        ) : null}

        <div className={`composer ${composerExpanded ? "is-expanded" : ""}`} ref={composerContainerRef} data-composer="chat">
          {selectedChat?.id === selectedChatId && selectedChat.pendingConfirmation ? (
            <ConfirmationSuggestions
              key={`${selectedChatId}:${selectedChat.pendingConfirmation.id}`}
              chatId={selectedChatId}
              request={selectedChat.pendingConfirmation}
              disabled={sending || dictationStarting || dictationRecording || dictationProcessing}
              focusComposer={() => composerEditorRef.current?.focus({ preventScroll: true })}
              onDismiss={async () => {
                await apiFetch(`/api/chats/${encodeURIComponent(selectedChat.id)}/confirmation`, {
                  method: "POST", body: JSON.stringify({ id: selectedChat.pendingConfirmation!.id, action: "dismiss" })
                });
              }}
              onAccept={async () => {
                const result = await apiFetch<PromptSubmitResult>(`/api/chats/${encodeURIComponent(selectedChat.id)}/confirmation`, {
                  method: "POST", body: JSON.stringify({ id: selectedChat.pendingConfirmation!.id, action: "accept" })
                });
                if (result.job) rememberJob(result.job);
                setNotice(result.message ?? "Confirmation sent");
              }}
            />
          ) : null}
          {singleChatAccess ? (
            <div className="scoped-run-settings" aria-label="Locked run settings">
              <ShieldCheck size={14} />
              <span>Sol Medium</span>
            </div>
          ) : (
            <RunSettingsPanel
              powerBarTheme={powerBarTheme}
              onPowerBarThemeChange={setPowerBarTheme}
              voiceOrbTheme={voiceOrbTheme}
              onVoiceOrbThemeChange={setVoiceOrbTheme}
              showInjectedInstructions={showInjectedInstructions}
              onShowInjectedInstructionsChange={updateInjectedInstructions}
              compactOnly
              settings={state?.runner.settings}
              options={state?.runner.settingsOptions}
              busy={settingsSaving}
              onChange={updateRunSettings}
            />
          )}
          <div className={`composer-field ${singleChatAccess ? "is-single-chat" : ""}`}>
            <button
              className="attach-button"
              type="button"
              onPointerDown={preserveComposerForTransientFocus}
              onClick={openAttachmentPicker}
              disabled={!selectedChatId || sending || dictationStarting || dictationRecording || dictationProcessing || pendingAttachments.length >= maxAttachmentFiles}
              aria-label="Attach files"
              title="Attach files"
            >
              <Paperclip size={18} />
            </button>
            {!singleChatAccess ? (
              <button
                className={`dictation-button ${dictationStarting ? "is-starting" : ""} ${dictationRecording ? "is-recording" : ""} ${dictationProcessing ? "is-processing" : ""}`}
                type="button"
                onClick={() => {
                  if (dictationRetryAvailable) retryDictationTranscription();
                  else void startDictation();
                }}
                disabled={!selectedChatId || sending || dictationStarting || dictationRecording || dictationProcessing || dictationOverlayExitRequested}
                aria-label={dictationStarting ? "Starting microphone" : dictationProcessing ? "Processing dictation" : dictationRetryAvailable ? "Retry transcription" : "Start dictation"}
                title={dictationStarting ? "Starting microphone" : dictationProcessing ? "Processing dictation" : dictationRetryAvailable ? "Retry saved recording" : "Start dictation"}
              >
                {dictationStarting || dictationProcessing || dictationRetryAvailable ? <Loader2 className={dictationStarting || dictationProcessing ? "spin" : ""} size={18} /> : <Mic size={18} />}
              </button>
            ) : null}
            {!singleChatAccess && dictationProcessing ? (
              <DictationWaveform processing={dictationProcessing} barsRef={dictationBarsRef} />
            ) : (
              <div
                key={selectedChatId}
                id={composerInputId(selectedChatId)}
                ref={attachComposerEditor}
                className="composer-editor"
                role="textbox"
                aria-label="New prompt"
                aria-multiline="true"
                aria-disabled={!selectedChatId || sending}
                data-placeholder="New prompt"
                data-disabled={!selectedChatId || sending ? "true" : "false"}
                data-chat-id={selectedChatId ?? ""}
                contentEditable={Boolean(selectedChatId && !sending)}
                suppressContentEditableWarning
                inputMode="text"
                autoCapitalize="sentences"
                autoCorrect="on"
                spellCheck={false}
                data-form-type="other"
                data-lpignore="true"
                data-1p-ignore="true"
                onPointerUp={(event) => {
                  const editor = event.currentTarget;
                  window.requestAnimationFrame(() => {
                    rememberComposerSelection(editor);
                  });
                }}
                onFocus={(event) => {
                  const editor = event.currentTarget;
                  window.requestAnimationFrame(() => rememberComposerSelection(editor));
                }}
                onCompositionStart={() => {
                  composerComposingRef.current = true;
                  setComposerComposing(true);
                }}
                onCompositionEnd={(event) => {
                  composerComposingRef.current = false;
                  setComposerComposing(false);
                  commitComposerEditorState(event.currentTarget);
                }}
                onInput={(event) => {
                  if (!composerComposingRef.current) commitComposerEditorState(event.currentTarget);
                }}
                onPaste={(event) => {
                  if (composerComposingRef.current) return;
                  event.preventDefault();
                  const pastedFiles = clipboardAttachmentFiles(event.clipboardData);

                  if (pastedFiles.length > 0) {
                    addAttachments(pastedFiles);
                    rememberComposerSelection(event.currentTarget);
                    return;
                  }

                  const pastedText = event.clipboardData.getData("text/plain");
                  const selection = insertIntoComposer(
                    event.currentTarget,
                    pastedText,
                    selectionInsideComposer(event.currentTarget, composerSelectionRef.current)
                  );
                  commitComposerEditorState(event.currentTarget, selection);
                }}
                onKeyDown={sendPromptFromKeyboard}
              />
            )}
            <button
              className="send-button"
              type="button"
              onPointerDown={sendPromptFromPointer}
              onClick={sendPromptFromClick}
              disabled={!selectedChatId || composerComposing || dictationStarting || dictationRecording || dictationProcessing || sending || (!draft.trim() && !pendingAttachments.length)}
              aria-label="Send prompt"
              title="Send prompt"
            >
              {sending || dictationProcessing ? <Loader2 className="spin" size={18} /> : <Send size={18} />}
              Send
            </button>
            {sendFeedback?.chatId === selectedChatId && (
              <div className="composer-delivery" role="status">
                <span>{sendFeedback.message}</span>
                {selectedChatId && uncertainSendsRef.current.has(selectedChatId) &&
                  <button type="button" disabled={sending} onClick={() => void checkUnconfirmedSend(selectedChatId)}>Check job</button>}
              </div>
            )}
            {pendingAttachments.length ? (
              <div className="attachment-list" aria-label="Files to send">
                {pendingAttachments.map((attachment) => {
                  const uploadStatus = attachmentUploadStatuses[attachment.id] ?? { status: "idle", progress: 0 };
                  const statusText =
                    uploadStatus.status === "uploading"
                      ? uploadStatus.message ?? `Uploading ${uploadStatus.progress}%`
                      : uploadStatus.status === "uploaded"
                        ? "Uploaded"
                        : uploadStatus.status === "failed"
                          ? uploadStatus.message ?? "Upload failed"
                          : "";

                  return (
                    <span key={attachment.id} className={`attachment-chip is-${uploadStatus.status}`}>
                      <span className="attachment-copy">
                        <strong>{attachment.file?.name ?? attachment.uploadedFile?.originalName ?? "Attachment"}</strong>
                        <small>{formatBytes(attachment.file?.size ?? attachment.uploadedFile?.size ?? 0)}</small>
                        {uploadStatus.status !== "idle" ? (
                          <span className="attachment-upload-status">
                            <span className="attachment-progress" aria-hidden="true">
                              <span style={{ width: `${Math.max(0, Math.min(100, uploadStatus.progress))}%` }} />
                            </span>
                            <small>{statusText}</small>
                          </span>
                        ) : null}
                      </span>
                      {uploadStatus.status === "failed" ? (
                        <button
                          className="attachment-retry-button"
                          type="button"
                          onClick={() => void retryAttachmentUpload(attachment)}
                          disabled={sending}
                        >
                          Retry
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => removeAttachment(attachment.id)}
                        aria-label={`Remove ${attachment.file?.name ?? attachment.uploadedFile?.originalName ?? "attachment"}`}
                        disabled={sending && uploadStatus.status === "uploading"}
                      >
                        <X size={14} />
                      </button>
                    </span>
                  );
                })}
              </div>
            ) : null}
          </div>
        </div>

      </section>
      {selectedChat ? (
        <div className={`scroll-bottom-control ${scrollDistanceFromBottom < 100 ? "is-near-bottom" : ""}`} aria-live="off">
          <button
            className="scroll-to-bottom-button"
            type="button"
            onTouchStart={activateScrollButton}
            onPointerDown={activateScrollButton}
            onMouseDown={activateScrollButton}
            onClick={activateScrollButton}
            aria-label="Scroll to latest message"
            title="Scroll to latest message"
          >
            <ArrowDown size={21} strokeWidth={2.7} />
          </button>
        </div>
      ) : null}
      {workOpen && state?.access && !isControlRoomTile && (() => {
        const scope = state.access.mode === "single-chat" ? state.access : null;
        const jobs = [...new Map([...Object.values(chatJobs).flat(), ...activeRunJobs]
          .filter(job => !job.activityUnverified && (!scope || job.chatId === scope.chatId && (!scope.visibleAfter || job.createdAt >= scope.visibleAfter)))
          .map(job => [job.id, job])).values()]
          .sort((a,b) => (b.finishedAt ?? b.startedAt ?? b.createdAt).localeCompare(a.finishedAt ?? a.startedAt ?? a.createdAt));
        const openWorkChat = (id:string, jobId?:string) => {
          const alreadySelected = id === selectedChatIdRef.current;
          selectChat(id, { jobId, fromWork: true });
          setWorkOpen(false);
          if (alreadySelected) void loadChatDetail(id, true);
        };
        return <WorkSheet jobs={jobs} priorityParentChatId={!scope ? selectedChatId ?? undefined : undefined} pushStatus={job => {
          const push = workPush[job.id];
          if (push?.chatId !== job.chatId) return "Push status unavailable.";
          return push.accepted ? "Push accepted by a provider · device delivery unconfirmed." : "No push acceptance reported.";
        }} dispatch={!scope && selectedChatId && state.runner.settingsOptions
          ? onReceipts => <TaskInbox key={selectedChatId} api={apiFetch} parent={selectedChatId} chats={[...chatSummaryById.values()]}
              onReceipts={onReceipts}
              defaultSettings={state.runner.settings} capabilities={state.runner.settingsOptions.modelCapabilities ?? {}}
              onOpen={openWorkChat} download={async url => {
                const response=await fetch(url,{headers:authHeaders});
                if (!response.ok) throw Error("This task artifact is unavailable.");
                return response.blob();
              }} /> : undefined} inputs={scope
          ? selectedChat && selectedChat.id === scope.chatId && selectedChat.pendingConfirmation
            ? [{ ...selectedChat.pendingConfirmation, cid: selectedChat.id }] : []
          : workInputs} chats={chatSummaryById} recents={recentChatIds.filter(id => chatSummaryById.has(id) && (!scope || id === scope.chatId))}
          focusJob={workJob && jobs.some(job => job.id === workJob && job.chatId !== selectedChatId) ? null : workJob} freshness={workFreshness} onRefresh={() => void refreshWork()}
          label={id => jobStatusLabel(jobs.find(job => job.id === id)!)}
          onClose={() => setWorkOpen(false)} onOpen={openWorkChat}
          onReview={input => {
            openWorkChat(input.cid);
            setWorkReview(input);
          }} />;
      })()}
      <RunBoard open={runBoardOpen} jobs={activeRunJobs} chatById={chatSummaryById} nowMs={durationNow} onClose={closeRunBoard} />
    </main>
  );
}
