import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { loadConfig } from "./config.js";
import { Store } from "./db/store.js";
import { Settings } from "./core/settings.js";
import { OllamaEmbeddings } from "./memory/ollama.js";
import { Memory } from "./memory/memory.js";
import { AgentRegistry } from "./agents/registry.js";
import { Orchestrator } from "./core/orchestrator.js";
import { startDashboard } from "./dashboard/server.js";
import { startSlack } from "./integrations/slack.js";
import { startDiscord } from "./integrations/discord.js";

/** Tiny .env loader so we don't pull in a dependency for it. */
function loadDotenv(): void {
  const path = resolve(process.cwd(), ".env");
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    const key = m[1]!;
    if (process.env[key] !== undefined) continue;
    let val = m[2]!.trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    process.env[key] = val;
  }
}

async function main(): Promise<void> {
  loadDotenv();
  const cfg = loadConfig();

  const store = new Store(cfg.dbPath);
  const settings = new Settings(store, cfg);
  const embeddings = new OllamaEmbeddings(settings);
  const memory = new Memory(store, embeddings);
  const agents = new AgentRegistry(cfg, settings);
  const orchestrator = new Orchestrator({ store, memory, agents });

  const s = settings.get();
  console.log("SyncClaw — local-first AI agent for enterprise teamwork");
  console.log(`  data:    ${cfg.dbPath}`);
  console.log(`  agent:   ${await agents.defaultAgent()} (model ${s.model})`);
  console.log(`  memory:  Ollama ${s.ollamaEmbedModel} @ ${s.ollamaHost}`);
  if (!settings.hasAnthropicCreds()) {
    console.log("  note:    no Anthropic credential — running the echo agent.");
    console.log("           Configure a provider key on the dashboard settings page (⚙).");
  }

  startDashboard({ port: cfg.port, store, orchestrator, agents, settings });

  if (cfg.slack) {
    startSlack({ ...cfg.slack, store, orchestrator }).catch((e) =>
      console.error("[slack]", e instanceof Error ? e.message : e),
    );
  }
  if (cfg.discord) {
    startDiscord({ ...cfg.discord, store, orchestrator }).catch((e) =>
      console.error("[discord]", e instanceof Error ? e.message : e),
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
