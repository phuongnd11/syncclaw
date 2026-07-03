// Shared domain types for SyncClaw.
//
// Identity model (MVP): SyncClaw runs locally and does NOT manage user
// identity. The machine owner is the main user; local tools use their own
// existing sessions. We only track *source attribution* — where a message
// came from — so we can reply to the right place, link tasks to their source
// conversation, and separate private (local) memory from shared (team) memory.

/** Where a message/session originated. Used purely for attribution + routing. */
export type SourceKind = "dashboard" | "cli" | "slack" | "discord" | "cron" | "subagent";

export interface Source {
  kind: SourceKind;
  /** Platform user id (Slack/Discord). Absent for local sources. */
  userId?: string;
  /** Channel id (Slack/Discord). */
  channelId?: string;
  /** Thread id / ts, for replying into the right thread. */
  threadId?: string;
  /** Human-friendly label for the dashboard. */
  label?: string;
}

export type SessionType = "dashboard" | "cron" | "subagent";

export type SessionStatus = "idle" | "running" | "waiting" | "done" | "error";

export interface Session {
  id: string;
  type: SessionType;
  /** Which agent runtime handles this session (claude | codex | echo | ...). */
  agent: string;
  status: SessionStatus;
  title: string;
  source: Source;
  /** For subagent sessions: the session that spawned it. */
  parentId?: string;
  /** Remaining tool-call budget for subagent sessions (undefined = unbounded). */
  toolBudget?: number;
  createdAt: number;
  updatedAt: number;
}

export type Role = "user" | "assistant" | "system" | "tool" | "event";

export interface Message {
  id: string;
  sessionId: string;
  role: Role;
  /** Rendered content. May contain <mcwidget> tags for rich rendering. */
  content: string;
  /** Attribution for user messages arriving from a platform. */
  source?: Source;
  createdAt: number;
}

export type MemoryScope = "local" | "shared";

export interface MemoryItem {
  id: string;
  scope: MemoryScope;
  text: string;
  /** Optional link back to the source conversation. */
  source?: Source;
  /** Serialized embedding vector, or null if embeddings were unavailable. */
  embedding: number[] | null;
  createdAt: number;
}

export interface Task {
  id: string;
  title: string;
  status: "open" | "in_progress" | "done";
  /** Source conversation this task was extracted from. */
  source?: Source;
  sessionId?: string;
  createdAt: number;
  updatedAt: number;
}

/** A streaming delta emitted while an agent produces a turn. */
export type AgentEvent =
  | { type: "thinking"; text: string }
  | { type: "text"; text: string }
  | { type: "tool_use"; name: string; input: unknown }
  | { type: "tool_result"; name: string; output: string }
  | { type: "done"; stopReason: string }
  | { type: "error"; message: string };
