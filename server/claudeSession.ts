import { randomUUID } from "node:crypto";
import type { ChildProcessWithoutNullStreams } from "node:child_process";
import { CodexRpcError } from "./codexAppServer.js";
import type { PromptInputSource } from "./remotePromptContext.js";

type JsonRecord = Record<string, any>;

type ClaudeSessionOptions = {
  child: ChildProcessWithoutNullStreams;
  sessionId: string;
  onTurnId: (turnId: string) => void;
  onMessage: (text: string, final: boolean) => void;
  onUserMessage: (clientId: string) => void;
  onComplete: (status: "completed" | "failed" | "stopped", message?: string) => void;
};

/**
 * One Claude Code run over its stream-json stdio protocol, shaped like
 * CodexAppServerSession so the runner can queue, steer and stop it the same way.
 *
 * - Each prompt is written to stdin with a fresh UUID. Claude echoes it back
 *   (--replay-user-messages) when it takes the message in, which confirms delivery.
 * - A message written while Claude is working is folded into the same task.
 * - Claude can keep background work running after a reply, so stdin is closed
 *   only once every written message has been taken in and answered, and the
 *   job finishes when the process exits.
 */
export class ClaudeSession {
  private readonly uuidToClientId = new Map<string, string>();
  private readonly unconfirmed = new Set<string>();
  private readonly confirmedInputs = new Set<string>();
  private readonly turnId: string;
  private inputClosed = false;
  private ended = false;
  private disposed = false;
  private interruptionRequested = false;
  private lastResult: JsonRecord | null = null;
  private lastAssistantText = "";

  constructor(private readonly options: ClaudeSessionOptions) {
    this.turnId = `claude-run-${randomUUID()}`;
    // Registered before the runner's own exit handler, so the job is settled
    // with Claude's real outcome rather than "exited before completion".
    options.child.on("exit", (code, signal) => this.finish(code, signal));
  }

  private write(message: JsonRecord) {
    const stdin = this.options.child.stdin;
    if (this.disposed || this.inputClosed || stdin.destroyed || !stdin.writable) {
      throw new CodexRpcError("The Claude run is finishing; the prompt is still queued");
    }
    stdin.write(`${JSON.stringify(message)}\n`);
  }

  private sendUser(text: string, clientId: string) {
    const uuid = randomUUID();
    this.uuidToClientId.set(uuid, clientId);
    this.unconfirmed.add(uuid);
    this.write({
      type: "user",
      message: { role: "user", content: text },
      parent_tool_use_id: null,
      session_id: this.options.sessionId,
      uuid
    });
  }

  async start(text: string, clientId: string): Promise<void> {
    this.sendUser(text, clientId);
    this.options.onTurnId(this.turnId);
  }

  async steer(text: string, clientId: string, _inputSource: PromptInputSource = "typed"): Promise<string> {
    if (this.ended || this.inputClosed) {
      throw new CodexRpcError("The active Claude run has already ended; the prompt is still queued");
    }
    this.sendUser(text, clientId);
    return this.turnId;
  }

  async interrupt() {
    this.interruptionRequested = true;
    if (this.ended) return;
    try {
      this.write({ type: "control_request", request_id: `interrupt-${randomUUID()}`, request: { subtype: "interrupt" } });
    } catch {
      // Input already closed: the runner's stop timer ends the process instead.
    }
  }

  hasConfirmedInput(clientId: string) {
    return this.confirmedInputs.has(clientId);
  }

  handleLine(line: string) {
    if (this.disposed) return;
    let message: JsonRecord;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    if (!message || typeof message !== "object") return;

    if (message.type === "user" && message.isReplay && typeof message.uuid === "string") {
      const clientId = this.uuidToClientId.get(message.uuid);
      if (clientId && this.unconfirmed.delete(message.uuid)) {
        this.confirmedInputs.add(clientId);
        this.options.onUserMessage(clientId);
      }
      return;
    }

    if (message.type === "assistant" && Array.isArray(message.message?.content)) {
      const text = message.message.content
        .filter((part: JsonRecord) => part?.type === "text" && typeof part.text === "string")
        .map((part: JsonRecord) => part.text)
        .join("\n")
        .trim();
      if (text) {
        this.lastAssistantText = text;
        this.options.onMessage(text, false);
      }
      return;
    }

    if (message.type === "result") {
      this.lastResult = message;
      if (!message.is_error && typeof message.result === "string" && message.result.trim()) {
        this.options.onMessage(message.result, true);
      }
      // Close input once nothing we sent is still waiting to be taken in.
      // Claude then finishes any background work and exits.
      if (this.unconfirmed.size === 0 || this.interruptionRequested) this.closeInput();
    }
  }

  private closeInput() {
    if (this.inputClosed) return;
    this.inputClosed = true;
    try {
      this.options.child.stdin.end();
    } catch {
      // Already closed.
    }
  }

  private finish(code: number | null, signal: NodeJS.Signals | null) {
    if (this.ended) return;
    this.ended = true;
    const result = this.lastResult;
    if (this.interruptionRequested) {
      this.options.onComplete("stopped");
    } else if (code === 0 && result && !result.is_error) {
      this.options.onComplete("completed");
    } else {
      const detail = Array.isArray(result?.errors) && result.errors.length
        ? result.errors.join("; ")
        : typeof result?.result === "string" && result.result.trim()
          ? result.result
          : this.lastAssistantText;
      const reason = detail || `Claude exited with ${code ?? signal ?? "an unknown status"}`;
      this.options.onComplete("failed", String(reason).slice(0, 2000));
    }
  }

  dispose() {
    this.disposed = true;
  }
}
