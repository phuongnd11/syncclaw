# 🐾 SyncClaw

**A local-first AI agent for enterprise teamwork.**

SyncClaw helps teams summarize work conversations, extract tasks, sync context
with teammates, delegate coding work to **Claude Code** or **Codex**, and
remember important project context over time — all running on your own machine.

TypeScript · Node ≥ 22 · SQLite · local-first.

---

## Core features

| Feature | Where |
|---|---|
| **Dashboard** — chat UI with rich rendering, live streaming, session history + full transcript replay | `src/dashboard/` |
| **Interactive widgets** via `<mcwidget>` tags | `src/dashboard/ui.ts` |
| **Slack & Discord** adapters (source-attributed, thread-persistent) | `src/integrations/` |
| **Claude SDK** integration (Opus 4.8, adaptive thinking, streaming) | `src/agents/claude.ts` |
| **Codex** delegation (shells out to your local `codex` CLI) | `src/agents/codex.ts` |
| **Long-term memory** with Ollama embeddings (local vs shared scope) | `src/memory/` |
| **Task & context syncing** (auto-extracted from replies, linked to source) | `src/core/orchestrator.ts` |
| **Delegated execution** using your existing local credentials | agents shell out under your sessions |

### Agent orchestration

- **Multi-agent runtimes** with **per-session agent selection** (`claude` / `codex` / `echo`).
- **Session types:**
  - **Dashboard** — interactive, user-facing.
  - **Cron** — LLM / script / shell execution with no human watching (`orchestrator.runCron`).
  - **Subagent** — isolated context with its own tool budget (`orchestrator.spawnSubagent`).
- **Cross-session communication:** a subagent's completion is **auto-injected**
  as an event message into its parent session and broadcast live to the
  dashboard. Pause on a specific subagent with `orchestrator.waitForSubagent(id)`.
- **Parallel execution:** spawn multiple subagents in one turn — they run
  concurrently because `spawnSubagent` returns immediately.

### Identity model (MVP)

SyncClaw **does not manage user identity**. The machine owner is the main user;
local tools (Claude Code, Codex, git, browser) run under their **own existing
sessions**. SyncClaw only tracks **source attribution** — Slack/Discord
user·channel·thread, dashboard, or CLI — which it uses to:

- reply to the right place,
- link tasks to their source conversation,
- sync updates with teammates,
- separate **local/private** memory from **shared/team** memory.

There is no custom login, password auth, or credential storage.

---

## Quick start

```bash
npm install          # or: pnpm install
cp .env.example .env  # optional — SyncClaw runs without it
npm run dev           # starts the dashboard on http://localhost:4310
```

Open the dashboard, click **New**, and chat. With no `ANTHROPIC_API_KEY`, the
built-in **echo** agent runs so you can explore the UI, sessions, memory, and
cross-session events. Add credentials to enable the real Claude agent:

```bash
export ANTHROPIC_API_KEY=sk-ant-...   # or run `ant auth login`
```

### Enabling integrations

- **Claude:** click the **⚙ settings** button in the dashboard header to set the
  provider API key, model, and effort — stored locally and applied on the next
  message, no restart. (Or set `ANTHROPIC_API_KEY` / an `ant auth login` profile;
  a saved key overrides the environment, and clearing it falls back to the env.)
- **Codex / Claude Code:** have the `codex` / `claude` CLI on your `PATH`. They
  run under whatever session those CLIs already hold — SyncClaw stores no keys.
- **Memory:** run [Ollama](https://ollama.com) locally with an embedding model
  (`ollama pull nomic-embed-text`). If it's unreachable, memory transparently
  falls back to keyword search.
- **Slack:** set `SLACK_BOT_TOKEN` + `SLACK_APP_TOKEN` (Socket Mode).
- **Discord:** set `DISCORD_BOT_TOKEN`.

Slack/Discord SDKs are **optional dependencies**, imported dynamically — the
core runs fine without them installed.

---

## Architecture

```
┌────────────┐   ┌──────────────┐   ┌─────────────────────────────┐
│ Dashboard  │   │ Slack /      │   │ Cron / Subagent sessions    │
│ (HTTP+SSE) │   │ Discord      │   │                             │
└─────┬──────┘   └──────┬───────┘   └──────────────┬──────────────┘
      │  source attribution (who/where)            │
      └───────────────┬─────────────────────────────┘
                      ▼
              ┌────────────────┐      ┌─────────────────┐
              │  Orchestrator  │◄────►│ Event bus       │  cross-session
              │  (runs turns)  │      │ (SSE + subagent │  completion events
              └───┬────────┬───┘      │  done signals)  │
                  │        │          └─────────────────┘
      ┌───────────┘        └───────────┐
      ▼                                ▼
┌───────────┐  ┌──────────┐  ┌──────────────┐   ┌──────────────────┐
│ Agent     │  │ Memory   │  │ SQLite Store │   │ Agents:          │
│ registry  │  │ (Ollama) │  │ sessions,    │   │ claude · codex   │
│           │  │ local /  │  │ messages,    │   │ · echo           │
│           │  │ shared   │  │ tasks, memory│   │                  │
└───────────┘  └──────────┘  └──────────────┘   └──────────────────┘
```

### mcwidget tags

Agents can emit rich cards inline:

```html
<mcwidget type="tasks" title="Follow-ups">
- Write integration tests
- Ship the login fix
</mcwidget>
```

Supported `type`s: `note`, `tasks`, `code`, `table`. The dashboard renders them
as cards; Slack/Discord flatten them to plain text. Items inside a `tasks`
widget (and `- [ ]` / `TODO:` lines) are auto-extracted into the task list,
linked back to their source conversation.

---

## Scripts

| Command | Does |
|---|---|
| `npm run dev` | Run with hot reload (`tsx watch`) |
| `npm start` | Run once |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Compile to `dist/` |
| `npm test` | Run Vitest |

---

## Status

This is an MVP core. The seven core features and the orchestration model are
implemented end-to-end and runnable. Not yet built: a cron **scheduler** loop
(the cron *session type* runs; wiring it to a schedule is next), a persistent
subagent-budget enforcer, and richer teammate-sync push. Contributions welcome.
