import type { AgentContext, AgentDriver, AgentTurn } from "./types.js";

/**
 * Echo driver — the always-available fallback. When no Anthropic credentials
 * are configured, SyncClaw still runs so you can explore the dashboard,
 * session model, memory, and cross-session events. It streams a short canned
 * reply that includes a demo mcwidget so rich rendering is visible out of the box.
 */
export class EchoDriver implements AgentDriver {
  readonly name = "echo";

  available(): boolean {
    return true;
  }

  async run(ctx: AgentContext): Promise<AgentTurn> {
    const user = ctx.messages.at(-1)?.content ?? "";
    const reply =
      `**SyncClaw (echo mode)** — no Anthropic credentials configured, so I can't reach Claude yet. ` +
      `Set \`ANTHROPIC_API_KEY\` (or run \`ant auth login\`) to enable the real agent.\n\n` +
      `You said: "${user.slice(0, 200)}"\n\n` +
      `<mcwidget type="note" title="Demo widget">This card is rendered from an ` +
      `&lt;mcwidget&gt; tag in the reply — that's how SyncClaw does rich rendering.</mcwidget>`;

    for (const chunk of reply.match(/.{1,24}/gs) ?? [reply]) {
      ctx.onEvent({ type: "text", text: chunk });
      await new Promise((r) => setTimeout(r, 8));
    }
    ctx.onEvent({ type: "done", stopReason: "end_turn" });
    return { text: reply, stopReason: "end_turn" };
  }
}
