import Anthropic from "@anthropic-ai/sdk";
import type { Settings } from "../core/settings.js";
import type { AgentContext, AgentDriver, AgentTurn } from "./types.js";

/**
 * Claude driver — the default dashboard agent. Uses the Anthropic SDK with
 * adaptive thinking and streaming so the dashboard shows tokens as they arrive.
 *
 * Model, effort, and API key are read live from {@link Settings}, so changes
 * from the settings page take effect on the next turn with no restart. When the
 * key is blank, the zero-arg client resolves an ambient credential (env var or
 * an `ant auth login` profile).
 */
export class ClaudeDriver implements AgentDriver {
  readonly name = "claude";
  private client?: Anthropic;
  private clientKey?: string;

  constructor(private settings: Settings) {}

  available(): boolean {
    return this.settings.hasAnthropicCreds();
  }

  /** Rebuild the client only when the configured key changes. */
  private getClient(): Anthropic {
    const key = this.settings.get().apiKey;
    if (!this.client || this.clientKey !== key) {
      this.client = key ? new Anthropic({ apiKey: key }) : new Anthropic();
      this.clientKey = key;
    }
    return this.client;
  }

  async run(ctx: AgentContext): Promise<AgentTurn> {
    const { model, effort } = this.settings.get();
    const stream = this.getClient().messages.stream({
      model,
      max_tokens: 16000,
      system: ctx.system,
      // Adaptive thinking is the recommended mode for Opus 4.8; `summarized`
      // display lets us stream a readable reasoning summary to the dashboard.
      thinking: { type: "adaptive", display: "summarized" },
      output_config: { effort },
      messages: ctx.messages,
    });

    for await (const event of stream) {
      if (event.type === "content_block_delta") {
        if (event.delta.type === "thinking_delta") {
          ctx.onEvent({ type: "thinking", text: event.delta.thinking });
        } else if (event.delta.type === "text_delta") {
          ctx.onEvent({ type: "text", text: event.delta.text });
        }
      }
    }

    const final = await stream.finalMessage();
    const text = final.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("");
    const stopReason = final.stop_reason ?? "end_turn";
    ctx.onEvent({ type: "done", stopReason });
    return { text, stopReason };
  }
}
