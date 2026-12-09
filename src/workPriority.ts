import type { WorkChat, WorkInput, WorkJob, WorkTaskReceipt } from "./WorkSheet";

const lanes = {
  needs: "Needs Diego",
  agent: "Agent can draft",
  blocked: "Blocked or waiting",
  routine: "Routine scheduled",
} as const;

type Lane = keyof typeof lanes;
type Entry = {
  key: string;
  chat: WorkChat;
  title: string;
  reason: string;
  since?: string;
  jobId?: string;
  taskId?: string;
  input?: WorkInput;
};

export function rankWorkPriority(
  chats: ReadonlyMap<string, WorkChat>,
  inputs: WorkInput[],
  tracked: { job: WorkJob; receipt?: WorkTaskReceipt; awaiting: boolean }[],
  receipts: WorkTaskReceipt[],
  parentChatId?: string,
  now = Date.now(),
) {
  const entries: Record<Lane, Entry[]> = { needs: [], agent: [], blocked: [], routine: [] };
  const authorizedInputs = inputs.filter(input => chats.has(input.cid));
  for (const input of authorizedInputs) {
    entries.needs.push({
      key: `approval:${input.id}`, chat: chats.get(input.cid)!, title: input.summary,
      reason: "An approval is waiting for your decision.", since: input.createdAt, input,
    });
  }

  for (const { job, receipt, awaiting } of tracked) {
    const chat = chats.get(job.chatId);
    if (!chat) continue;
    const entry = {
      key: `job:${job.id}`, chat, title: job.promptPreview || chat.title,
      since: job.createdAt, jobId: job.id, taskId: receipt?.id,
    };
    if (receipt?.status === "needs-input" && !receipt.brief &&
        authorizedInputs.some(input => input.cid === job.chatId)) continue;

    if (awaiting || receipt?.status === "unknown" || receipt?.status === "needs-input" ||
        (receipt?.status === "failed" && receipt.brief?.blocker)) {
      entries.blocked.push({ ...entry,
        reason: awaiting ? "The runner finished. A matching worker brief is still needed."
          : receipt?.status === "unknown" ? "The dispatcher could not confirm this attempt."
          : receipt?.brief?.blocker || "The worker reported that input is needed.",
      });
    } else if (job.status === "queued" && job.notBefore && Date.parse(job.notBefore) > now) {
      entries.blocked.push({ ...entry, reason: "The runner is holding this job until its next eligible time." });
    } else if (job.status === "queued" || job.status === "running") {
      entries.agent.push({ ...entry, reason: job.status === "running"
        ? "The runner reports that this job is in progress." : "The runner has accepted this job into its queue." });
    }
  }

  // Without a job to correlate, only include receipts already shown in the
  // dispatcher panel for the selected parent and an indexed worker chat.
  const waiting = receipts.filter(receipt => receipt.status === "waiting" && receipt.jobId === null &&
    Boolean(parentChatId && receipt.parent === parentChatId && chats.has(receipt.chatId)));
  for (const receipt of waiting) {
    entries.blocked.push({
      key: `task:${receipt.id}`, chat: chats.get(receipt.chatId)!, title: "Task awaiting admission",
      taskId: receipt.id, reason: receipt.reason || "The dispatcher has not admitted this task yet.",
    });
  }

  const dependents = new Map<string, Set<string>>();
  for (const task of waiting) {
    for (const dependency of task.dependsOn ?? []) {
      const tasks = dependents.get(dependency) ?? new Set<string>();
      tasks.add(task.id);
      dependents.set(dependency, tasks);
    }
  }

  const queuedSince = (entry: Entry) => {
    const time = Date.parse(entry.since ?? "");
    return Number.isFinite(time) ? time : Infinity;
  };
  return (Object.keys(lanes) as Lane[]).map(lane => ({
    lane,
    title: lanes[lane],
    rows: entries[lane].map(entry => ({
      ...entry, dependencyCount: entry.taskId ? dependents.get(entry.taskId)?.size ?? 0 : 0,
    })).sort((a, b) => b.dependencyCount - a.dependencyCount ||
      queuedSince(a) - queuedSince(b) || a.key.localeCompare(b.key)),
  }));
}
