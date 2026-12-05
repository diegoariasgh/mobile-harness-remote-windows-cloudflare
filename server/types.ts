export type BridgeMode = "simulation" | "window-control";

export type BridgeEventType = "action" | "error" | "status";

export type BridgeEvent = {
  id: string;
  type: BridgeEventType;
  createdAt: string;
  message: string;
  detail?: Record<string, unknown>;
};

export type BridgeState = {
  access: {
    mode: "full" | "single-chat";
    chatId?: string;
    chatTitle?: string;
    projectName?: string;
    projectPath?: string;
    settings?: CodexRunSettings;
    visibleAfter?: string;
  };
  bridge: {
    mode: BridgeMode;
    targetTitle: string;
    controlEnabled: boolean;
    promptDelivery: PromptDeliveryMode;
    tokenConfigured: boolean;
    tokenRequired: boolean;
    platform: NodeJS.Platform;
  };
  server: {
    name: string;
    uptimeSeconds: number;
    port: number;
    clients: number;
  };
  runner: {
    mode: CodexRunMode;
    skill?: { name: string; path: string };
    cliPath: string;
    bypassSandbox: boolean;
    skipGitRepoCheck: boolean;
    settings: CodexRunSettings;
    settingsOptions: CodexRunSettingsOptions;
    activeJobs: number;
    queuedJobs: number;
    queueReordering?: boolean;
    recentJobs: CodexRunJob[];
    usage: CodexUsage | null;
  };
  recentEvents: BridgeEvent[];
};

export type CodexRunMode = "codex-cli" | "codex-app-server" | "simulation";
export type PromptDeliveryMode = "cli";

export type CodexRunStatus = "queued" | "running" | "steered" | "completed" | "failed" | "stopped";

export type CodexReasoningEffort = "none" | "minimal" | "low" | "medium" | "high" | "xhigh" | "max" | "ultra";
export type CodexRunSpeed = "default" | "priority";

export type CodexRunSettings = {
  model: string;
  reasoningEffort: CodexReasoningEffort;
  speed: CodexRunSpeed;
  updatedAt: string;
};

export type CodexUsageWindow = {
  usedPercent: number;
  resetsAt?: number;
};

export type CodexUsage = {
  updatedAt: string;
  fiveHour?: CodexUsageWindow;
  weekly?: CodexUsageWindow;
  resetCreditsAvailable?: number;
};

export type CodexModelCapability = {
  model: string;
  label: string;
  description?: string;
  reasoningEfforts: CodexReasoningEffort[];
  defaultReasoningEffort: CodexReasoningEffort;
  speeds: CodexRunSpeed[];
};

export type CodexRunSettingsOptions = {
  models: string[];
  reasoningEfforts: CodexRunSettings["reasoningEffort"][];
  speeds: CodexRunSettings["speed"][];
  modelCapabilities: Record<string, CodexModelCapability>;
};

export type CodexRunJob = {
  taskManaged?: boolean;
  taskRecoveryUnknown?: boolean;
  id: string;
  /** Whether this run was launched by this Remote or another Codex client. */
  source?: "remote" | "external";
  clientRequestId?: string;
  inputSource?: "typed" | "voice" | "mixed";
  notificationSummary?: string;
  chatId: string;
  projectPath: string;
  status: CodexRunStatus;
  kind?: "prompt" | "steer";
  nativeTurnId?: string;
  steeredIntoJobId?: string;
  steeringState?: "sending" | "accepted" | "confirmed" | "uncertain";
  recoveredAfterRestart?: boolean;
  /** Persistent delay for a resume after a model-capacity failure. */
  notBefore?: string;
  capacityRetryOfJobId?: string;
  capacityRetryFailedAt?: string;
  /** Eight-minute resend of the original prompt after exhausted HTTP 429 retries. */
  rateLimitRetryOfJobId?: string;
  retryFailedAt?: string;
  queuePosition?: number;
  createdAt: string;
  promptPreview: string;
  promptHash: string;
  textLength: number;
  /** Original editable composer text, before the attachment path block is appended. */
  composerText?: string;
  /** Uploaded files restored as attachment chips when a queued prompt returns for editing. */
  attachments?: UploadedPromptFile[];
  command: string[];
  settings?: CodexRunSettings;
  logPaths: {
    stdout: string;
    stderr: string;
    lastMessage: string;
  };
  startedAt?: string;
  finishedAt?: string;
  exitCode?: number | null;
  signal?: string | null;
  message?: string;
  heartbeat?: string;
  heartbeatAt?: string;
  heartbeatHistory?: string[];
  codexTranscript?: CodexTranscriptStatus;
};

export type CodexTranscriptStatus = {
  checkedAt: string;
  promptVisible: boolean;
  responseVisible: boolean;
  sessionPath?: string;
  message: string;
};

export type ControlResult = {
  ok: boolean;
  simulated: boolean;
  message: string;
  diagnostics?: ControlDiagnostics;
};

export type ControlDiagnostics = {
  label: string;
  elapsedMs: number;
  targetTitle: string;
  platform: NodeJS.Platform;
  enabled: boolean;
  stdout?: string;
  stderr?: string;
  errorName?: string;
  exitCode?: number | string;
  signal?: string;
};

export type ChatMessageExcerpt = {
  text: string;
  createdAt: string;
};

export type ChatTranscriptMessage = ChatMessageExcerpt & {
  confirmationHint?: { reply: string; summary: string };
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
    | "forked_from";
  isFinal?: boolean;
  label?: string;
  toolName?: string;
  callId?: string;
  status?: string;
  durationMs?: number;
  model?: string;
  reasoningEffort?: CodexReasoningEffort;
  speed?: CodexRunSpeed;
};

export type ChatMessageViewMode = "final" | "codex";

export type ChatAgent = "codex" | "claude";

export type ChatSummary = {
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

export type ChatDetail = {
  pendingConfirmation?: import("../shared/confirmation.js").PendingConfirmation;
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
  messagePage: {
    visibleTurns: number;
    totalTurns: number;
    hasMore: boolean;
  };
  hasResponse: boolean;
};

export type ChatProjectGroup = {
  projectName: string;
  projectPath: string;
  updatedAt: string;
  chats: ChatSummary[];
};

export type UploadedPromptFile = {
  name: string;
  originalName: string;
  type: string;
  size: number;
  path: string;
  relativePath: string;
  uploadedAt: string;
};

export type ShortcutInstructionFile = {
  name: string;
  path: string;
  relativePath: string;
  mediaUrl: string;
  size: number;
  updatedAt: string;
  content: string;
};
