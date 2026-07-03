import { existsSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";

/** Runtime configuration, resolved once from the environment. */
export interface Config {
  port: number;
  dataDir: string;
  dbPath: string;
  model: string;
  effort: "low" | "medium" | "high" | "xhigh" | "max";
  ollamaHost: string;
  ollamaEmbedModel: string;
  codexBin: string;
  claudeCodeBin: string;
  slack?: { botToken: string; appToken: string };
  discord?: { botToken: string };
  /** True when an Anthropic credential is available (env or ant profile). */
  hasAnthropicCreds: boolean;
}

function env(name: string, fallback = ""): string {
  return process.env[name]?.trim() || fallback;
}

export function loadConfig(): Config {
  const dataDir = resolve(env("SYNCCLAW_DATA_DIR", "./data"));
  if (!existsSync(dataDir)) mkdirSync(dataDir, { recursive: true });

  const slackBot = env("SLACK_BOT_TOKEN");
  const slackApp = env("SLACK_APP_TOKEN");
  const discordBot = env("DISCORD_BOT_TOKEN");

  const effort = env("SYNCCLAW_EFFORT", "high") as Config["effort"];

  return {
    port: Number(env("SYNCCLAW_PORT", "4310")),
    dataDir,
    dbPath: resolve(dataDir, "syncclaw.sqlite"),
    model: env("SYNCCLAW_MODEL", "claude-opus-4-8"),
    effort,
    ollamaHost: env("OLLAMA_HOST", "http://127.0.0.1:11434"),
    ollamaEmbedModel: env("OLLAMA_EMBED_MODEL", "nomic-embed-text"),
    codexBin: env("CODEX_BIN", "codex"),
    claudeCodeBin: env("CLAUDE_CODE_BIN", "claude"),
    slack: slackBot && slackApp ? { botToken: slackBot, appToken: slackApp } : undefined,
    discord: discordBot ? { botToken: discordBot } : undefined,
    // The SDK also resolves `ant auth login` profiles, but detecting that
    // reliably requires a probe; the env var is the common local case.
    hasAnthropicCreds: Boolean(env("ANTHROPIC_API_KEY") || env("ANTHROPIC_AUTH_TOKEN")),
  };
}
