import { spawn } from "node:child_process";
import type { Config } from "../config.js";
import type { AgentContext, AgentDriver, AgentTurn } from "./types.js";

/**
 * Codex driver — delegated coding work. SyncClaw does not manage credentials;
 * it shells out to the user's existing local Codex CLI, which runs under
 * whatever session that CLI already holds.
 *
 * We run `codex exec <prompt>` non-interactively, stream stdout to the
 * dashboard, and return the captured output as the turn.
 */
export class CodexDriver implements AgentDriver {
  readonly name = "codex";
  private bin: string;

  constructor(cfg: Config) {
    this.bin = cfg.codexBin;
  }

  async available(): Promise<boolean> {
    return which(this.bin);
  }

  async run(ctx: AgentContext): Promise<AgentTurn> {
    const prompt = lastUser(ctx);
    ctx.onEvent({ type: "tool_use", name: "codex exec", input: { prompt } });

    return new Promise<AgentTurn>((resolve) => {
      const child = spawn(this.bin, ["exec", prompt], {
        cwd: ctx.cwd ?? process.cwd(),
        env: process.env,
      });
      let out = "";
      let err = "";
      child.stdout.on("data", (chunk: Buffer) => {
        const text = chunk.toString();
        out += text;
        ctx.onEvent({ type: "text", text });
      });
      child.stderr.on("data", (chunk: Buffer) => {
        err += chunk.toString();
      });
      child.on("error", (e) => {
        ctx.onEvent({ type: "error", message: e.message });
        resolve({ text: `Codex could not start: ${e.message}`, stopReason: "error" });
      });
      child.on("close", (code) => {
        const stopReason = code === 0 ? "end_turn" : "error";
        ctx.onEvent({ type: "tool_result", name: "codex exec", output: out || err });
        ctx.onEvent({ type: "done", stopReason });
        resolve({
          text: out.trim() || err.trim() || `Codex exited with code ${code}.`,
          stopReason,
        });
      });
    });
  }
}

function lastUser(ctx: AgentContext): string {
  for (let i = ctx.messages.length - 1; i >= 0; i--) {
    const m = ctx.messages[i];
    if (m && m.role === "user") return m.content;
  }
  return "";
}

/** Best-effort check that a binary is on PATH. */
function which(bin: string): Promise<boolean> {
  return new Promise((resolve) => {
    const probe = spawn(process.platform === "win32" ? "where" : "which", [bin]);
    probe.on("error", () => resolve(false));
    probe.on("close", (code) => resolve(code === 0));
  });
}
