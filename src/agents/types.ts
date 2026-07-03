import type { AgentEvent } from "../types.js";

/** Conversation the driver should respond to. */
export interface AgentContext {
  system: string;
  messages: { role: "user" | "assistant"; content: string }[];
  /** Called for each streaming delta so the dashboard can render live. */
  onEvent: (event: AgentEvent) => void;
  /** Working directory for delegated tools (Codex / Claude Code). */
  cwd?: string;
}

export interface AgentTurn {
  text: string;
  stopReason: string;
}

/**
 * A pluggable agent runtime. The orchestrator picks one per session, feeds it
 * the conversation (with memory + attribution already woven into the system
 * prompt), and streams back the result.
 */
export interface AgentDriver {
  readonly name: string;
  /** Whether this driver can run right now (creds present, CLI installed). */
  available(): boolean | Promise<boolean>;
  run(ctx: AgentContext): Promise<AgentTurn>;
}
