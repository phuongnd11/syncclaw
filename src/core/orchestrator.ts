import type { AgentRegistry } from "../agents/registry.js";
import type { AgentContext } from "../agents/types.js";
import type { Store } from "../db/store.js";
import type { Memory } from "../memory/memory.js";
import type { MemoryScope, Session, Source } from "../types.js";
import { bus } from "./events.js";

const BASE_SYSTEM = `You are SyncClaw, a local-first AI agent for enterprise teamwork.
You help summarize work conversations, extract tasks, sync context with teammates,
delegate coding work, and remember project context over time.

Rendering: your replies appear in a chat UI that renders Markdown as formatted
HTML — including Markdown tables (pipe syntax), bold, and fenced code — plus
interactive cards via <mcwidget type="..." title="...">...</mcwidget> tags
(types: note, tasks, code, table).

When the user asks to see, show, or display tabular data, reply with a Markdown
table (or an <mcwidget type="table">) — it renders as a real formatted table.
Do NOT output raw HTML like <table> tags, and do NOT wrap a table in a code
fence, unless the user explicitly asks for the HTML source. A phrase like
"show me a table in html" means "display a nicely formatted table", not "give me
HTML source code". Reserve code fences for code the user should copy.

Be concise and lead with the outcome.`;

export interface OrchestratorDeps {
  store: Store;
  memory: Memory;
  agents: AgentRegistry;
}

/**
 * Owns the three session types (dashboard / cron / subagent), runs turns, and
 * routes cross-session signals. A single instance is shared across the process.
 */
export class Orchestrator {
  constructor(private deps: OrchestratorDeps) {}

  async createDashboardSession(source: Source, agent?: string): Promise<Session> {
    const chosen = agent ?? (await this.deps.agents.defaultAgent());
    return this.deps.store.createSession({
      type: "dashboard",
      agent: chosen,
      title: "New session",
      source,
    });
  }

  /**
   * Handle an inbound user message on a session: persist it, recall memory,
   * run the agent, stream deltas, persist the reply, and extract any tasks.
   * Returns the assistant text.
   */
  async sendMessage(sessionId: string, content: string, source?: Source): Promise<string> {
    const session = this.deps.store.getSession(sessionId);
    if (!session) throw new Error(`Unknown session ${sessionId}`);

    this.deps.store.addMessage({ sessionId, role: "user", content, source });
    if (session.title === "New session") {
      this.deps.store.updateSession(sessionId, { title: content.slice(0, 60) });
    }
    return this.runTurn(session, content, memoryScopesFor(source ?? session.source));
  }

  private async runTurn(session: Session, latestUserText: string, scopes: MemoryScope[]): Promise<string> {
    this.deps.store.updateSession(session.id, { status: "running" });

    const memoryBlock = await this.deps.memory.contextBlock(latestUserText, scopes);
    const attribution = describeSource(session.source);
    const system = [BASE_SYSTEM, attribution, memoryBlock].filter(Boolean).join("\n\n");

    const history = this.deps.store
      .listMessages(session.id)
      .filter((m) => m.role === "user" || m.role === "assistant" || m.role === "event")
      .map((m) => ({
        role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
        content: m.role === "event" ? `[event] ${m.content}` : m.content,
      }));

    const driver = await this.deps.agents.resolve(session.agent);
    const ctx: AgentContext = {
      system,
      messages: history,
      onEvent: (event) => bus.stream(session.id, event),
    };

    try {
      const turn = await driver.run(ctx);
      this.deps.store.addMessage({ sessionId: session.id, role: "assistant", content: turn.text });
      this.deps.store.updateSession(session.id, { status: "idle" });
      this.extractTasks(session, turn.text);
      return turn.text;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      bus.stream(session.id, { type: "error", message });
      this.deps.store.addMessage({ sessionId: session.id, role: "system", content: `Error: ${message}` });
      this.deps.store.updateSession(session.id, { status: "error" });
      return `Error: ${message}`;
    }
  }

  // --- Subagent sessions: isolated context, own tool budget ---

  /**
   * Spawn a subagent to work in isolation. Returns immediately; the subagent
   * runs in the background. When it finishes, its summary is auto-injected as
   * an `event` message into the parent session and broadcast on the bus, so a
   * dashboard watching the parent sees the completion live.
   *
   * Multiple subagents can be spawned in the same turn to run in parallel.
   */
  spawnSubagent(input: {
    parentId: string;
    task: string;
    agent: string;
    toolBudget?: number;
  }): Session {
    const parent = this.deps.store.getSession(input.parentId);
    const sub = this.deps.store.createSession({
      type: "subagent",
      agent: input.agent,
      title: input.task.slice(0, 60),
      source: { kind: "subagent", label: `subagent of ${input.parentId}` },
      parentId: input.parentId,
      toolBudget: input.toolBudget,
    });
    this.deps.store.addMessage({ sessionId: sub.id, role: "user", content: input.task });

    // Fire-and-forget; parallelism comes from not awaiting here.
    void this.runTurn(sub, input.task, ["local", "shared"]).then((summary) => {
      this.deps.store.updateSession(sub.id, { status: "done" });
      const short = summary.slice(0, 500);
      if (parent) {
        this.deps.store.addMessage({
          sessionId: parent.id,
          role: "event",
          content: `Subagent "${sub.title}" finished: ${short}`,
        });
        bus.stream(parent.id, {
          type: "tool_result",
          name: `subagent:${sub.id}`,
          output: short,
        });
      }
      bus.subagentDone({ subagentId: sub.id, parentId: input.parentId, title: sub.title, summary: short });
    });

    return sub;
  }

  /** Pause until a spawned subagent completes. */
  waitForSubagent(subagentId: string) {
    return bus.waitForSubagent(subagentId);
  }

  // --- Cron sessions: LLM, script, or shell execution ---

  async runCron(input: { title: string; prompt: string; agent?: string }): Promise<string> {
    const agent = input.agent ?? (await this.deps.agents.defaultAgent());
    const session = this.deps.store.createSession({
      type: "cron",
      agent,
      title: input.title,
      source: { kind: "cron", label: input.title },
    });
    this.deps.store.addMessage({ sessionId: session.id, role: "user", content: input.prompt });
    return this.runTurn(session, input.prompt, ["local", "shared"]);
  }

  // --- Task & context syncing ---

  /**
   * Extract action items from an assistant reply and store them as tasks linked
   * to the source conversation. Recognizes `- [ ] item`, `TODO: item`, and
   * items inside an <mcwidget type="tasks"> card — no extra model call needed.
   */
  private extractTasks(session: Session, text: string): void {
    const tasks = new Set<string>();
    for (const m of text.matchAll(/^\s*-\s*\[\s?\]\s*(.+)$/gim)) tasks.add(m[1]!.trim());
    for (const m of text.matchAll(/^\s*TODO:\s*(.+)$/gim)) tasks.add(m[1]!.trim());
    const widget = text.match(/<mcwidget[^>]*type="tasks"[^>]*>([\s\S]*?)<\/mcwidget>/i);
    if (widget?.[1]) {
      for (const line of widget[1].split("\n")) {
        const t = line.replace(/^[-*\d.\s]+/, "").trim();
        if (t) tasks.add(t);
      }
    }
    for (const title of tasks) {
      this.deps.store.addTask({ title, source: session.source, sessionId: session.id });
    }
  }
}

/** Which memory scopes a message from this source should recall. */
function memoryScopesFor(source: Source): MemoryScope[] {
  // The machine owner is always the operator, so local memory is always in
  // reach; team sources also pull shared memory. (Both scopes today, but the
  // split is where per-workspace policy would live.)
  return source.kind === "slack" || source.kind === "discord"
    ? ["shared", "local"]
    : ["local", "shared"];
}

/** Tell the agent where this conversation is happening, for correct replies. */
function describeSource(source: Source): string {
  switch (source.kind) {
    case "slack":
      return `This conversation is on Slack (channel ${source.channelId ?? "?"}${
        source.threadId ? `, thread ${source.threadId}` : ""
      }). Keep replies chat-appropriate.`;
    case "discord":
      return `This conversation is on Discord (channel ${source.channelId ?? "?"}). Keep replies chat-appropriate.`;
    case "cron":
      return `This is an automated scheduled run: "${source.label ?? "cron"}". No human is watching live.`;
    case "subagent":
      return `You are a subagent working in isolation. Return a concise result your parent can act on.`;
    default:
      return `This is a local dashboard/CLI session with the machine owner.`;
  }
}
