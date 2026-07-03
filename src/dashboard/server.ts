import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AgentRegistry } from "../agents/registry.js";
import type { Orchestrator } from "../core/orchestrator.js";
import { bus } from "../core/events.js";
import type { Store } from "../db/store.js";
import type { Effort, Settings } from "../core/settings.js";
import { attribution } from "../integrations/attribution.js";
import { INDEX_HTML } from "./ui.js";

interface DashboardDeps {
  port: number;
  store: Store;
  orchestrator: Orchestrator;
  agents: AgentRegistry;
  settings: Settings;
}

const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

/**
 * Dashboard HTTP server: serves the single-page UI and a small JSON + SSE API.
 *   GET  /                         -> UI
 *   GET  /api/agents               -> available agent runtimes
 *   GET  /api/sessions             -> session history browser
 *   POST /api/sessions             -> create a dashboard session
 *   GET  /api/sessions/:id         -> full transcript (replay)
 *   POST /api/sessions/:id/message -> send a user message (streams over SSE)
 *   GET  /api/stream/:id           -> SSE of live agent events
 *   GET  /api/tasks                -> extracted tasks
 */
export function startDashboard(deps: DashboardDeps): void {
  const server = createServer((req, res) => handle(req, res, deps).catch((err) => {
    sendJson(res, 500, { error: err instanceof Error ? err.message : String(err) });
  }));
  server.listen(deps.port, () => {
    console.log(`[dashboard] http://localhost:${deps.port}`);
  });
}

async function handle(req: IncomingMessage, res: ServerResponse, deps: DashboardDeps): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  const path = url.pathname;
  const method = req.method ?? "GET";

  if (method === "GET" && path === "/") {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(INDEX_HTML);
    return;
  }

  if (method === "GET" && path === "/api/agents") {
    return sendJson(res, 200, { agents: deps.agents.names(), default: await deps.agents.defaultAgent() });
  }

  if (method === "GET" && path === "/api/settings") {
    return sendJson(res, 200, { settings: deps.settings.publicView(), efforts: EFFORTS });
  }

  if (method === "POST" && path === "/api/settings") {
    const body = await readJson(req);
    const effort =
      typeof body.effort === "string" && EFFORTS.includes(body.effort as Effort)
        ? (body.effort as Effort)
        : undefined;
    deps.settings.update({
      // Only touch the key when the client explicitly sends a string (blank
      // clears it and falls back to the ambient credential).
      apiKey: typeof body.apiKey === "string" ? body.apiKey : undefined,
      model: typeof body.model === "string" ? body.model : undefined,
      effort,
      ollamaHost: typeof body.ollamaHost === "string" ? body.ollamaHost : undefined,
      ollamaEmbedModel: typeof body.ollamaEmbedModel === "string" ? body.ollamaEmbedModel : undefined,
    });
    return sendJson(res, 200, { settings: deps.settings.publicView() });
  }

  if (method === "GET" && path === "/api/sessions") {
    return sendJson(res, 200, { sessions: deps.store.listSessions() });
  }

  if (method === "POST" && path === "/api/sessions") {
    const body = await readJson(req);
    const session = await deps.orchestrator.createDashboardSession(
      attribution.dashboard(),
      typeof body.agent === "string" ? body.agent : undefined,
    );
    return sendJson(res, 201, { session });
  }

  const txMatch = path.match(/^\/api\/sessions\/([^/]+)$/);
  if (method === "GET" && txMatch) {
    const id = txMatch[1]!;
    const session = deps.store.getSession(id);
    if (!session) return sendJson(res, 404, { error: "not found" });
    return sendJson(res, 200, { session, messages: deps.store.listMessages(id) });
  }

  const agentMatch = path.match(/^\/api\/sessions\/([^/]+)\/agent$/);
  if (method === "POST" && agentMatch) {
    const id = agentMatch[1]!;
    const body = await readJson(req);
    const agent = String(body.agent ?? "");
    if (!deps.agents.names().includes(agent)) return sendJson(res, 400, { error: "unknown agent" });
    if (!deps.store.getSession(id)) return sendJson(res, 404, { error: "not found" });
    deps.store.setSessionAgent(id, agent);
    return sendJson(res, 200, { ok: true, agent });
  }

  const msgMatch = path.match(/^\/api\/sessions\/([^/]+)\/message$/);
  if (method === "POST" && msgMatch) {
    const id = msgMatch[1]!;
    const body = await readJson(req);
    const content = String(body.content ?? "").trim();
    if (!content) return sendJson(res, 400, { error: "empty message" });
    // Run in the background; the client watches /api/stream/:id for deltas.
    void deps.orchestrator.sendMessage(id, content, attribution.dashboard());
    return sendJson(res, 202, { ok: true });
  }

  const streamMatch = path.match(/^\/api\/stream\/([^/]+)$/);
  if (method === "GET" && streamMatch) {
    return streamSession(req, res, streamMatch[1]!);
  }

  if (method === "GET" && path === "/api/tasks") {
    return sendJson(res, 200, { tasks: deps.store.listTasks() });
  }

  sendJson(res, 404, { error: "not found" });
}

/** Server-Sent Events: live agent deltas for one session. */
function streamSession(req: IncomingMessage, res: ServerResponse, sessionId: string): void {
  res.writeHead(200, {
    "content-type": "text/event-stream",
    "cache-control": "no-cache",
    connection: "keep-alive",
  });
  res.write(`event: open\ndata: {}\n\n`);

  const unsubscribe = bus.onStream(sessionId, (event) => {
    res.write(`data: ${JSON.stringify(event)}\n\n`);
  });
  const keepalive = setInterval(() => res.write(`: ping\n\n`), 15_000);

  req.on("close", () => {
    clearInterval(keepalive);
    unsubscribe();
  });
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString()) as Record<string, unknown>;
  } catch {
    return {};
  }
}
