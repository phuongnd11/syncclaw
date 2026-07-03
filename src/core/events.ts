import { EventEmitter } from "node:events";
import type { AgentEvent } from "../types.js";

/**
 * In-process event bus. Two jobs:
 *
 *  1. Fan out streaming agent deltas per session so the dashboard can render
 *     them live over SSE (`stream:<sessionId>`).
 *  2. Carry cross-session signals — most importantly `subagent:done`, which the
 *     orchestrator uses to auto-inject a completion message into the parent
 *     session's transcript.
 */
export interface SubagentDone {
  subagentId: string;
  parentId: string;
  title: string;
  summary: string;
}

class Bus extends EventEmitter {
  /** Emit a streaming delta for a session. */
  stream(sessionId: string, event: AgentEvent): void {
    this.emit(`stream:${sessionId}`, event);
  }

  onStream(sessionId: string, fn: (event: AgentEvent) => void): () => void {
    const channel = `stream:${sessionId}`;
    this.on(channel, fn);
    return () => this.off(channel, fn);
  }

  /** A subagent finished — notify whoever is waiting on it. */
  subagentDone(payload: SubagentDone): void {
    this.emit("subagent:done", payload);
    this.emit(`subagent:done:${payload.subagentId}`, payload);
  }

  onSubagentDone(fn: (payload: SubagentDone) => void): () => void {
    this.on("subagent:done", fn);
    return () => this.off("subagent:done", fn);
  }

  /** Resolve when a specific subagent completes (used by the `wait` tool). */
  waitForSubagent(subagentId: string): Promise<SubagentDone> {
    return new Promise((resolve) => {
      this.once(`subagent:done:${subagentId}`, resolve);
    });
  }
}

/** Singleton bus shared across the process. */
export const bus = new Bus();
