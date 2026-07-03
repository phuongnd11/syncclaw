import type { Store } from "../db/store.js";
import type { Orchestrator } from "../core/orchestrator.js";
import { attribution, conversationKey } from "./attribution.js";

/**
 * Slack adapter (Socket Mode). Each Slack thread maps to a persistent SyncClaw
 * session, so context and memory carry across messages. Requires a bot token
 * and an app-level token; started only when both are configured.
 *
 * `@slack/*` are optional dependencies, imported dynamically so the core runs
 * without them installed.
 */
export async function startSlack(opts: {
  botToken: string;
  appToken: string;
  store: Store;
  orchestrator: Orchestrator;
}): Promise<void> {
  let SocketModeClient: typeof import("@slack/socket-mode").SocketModeClient;
  let WebClient: typeof import("@slack/web-api").WebClient;
  try {
    ({ SocketModeClient } = await import("@slack/socket-mode"));
    ({ WebClient } = await import("@slack/web-api"));
  } catch {
    console.warn("[slack] @slack/socket-mode / @slack/web-api not installed — skipping Slack.");
    return;
  }

  const web = new WebClient(opts.botToken);
  const socket = new SocketModeClient({ appToken: opts.appToken });
  const auth = await web.auth.test();
  const selfId = auth.user_id;
  const threadToSession = new Map<string, string>();

  socket.on("message", async ({ event, ack }: { event: SlackMessage; ack: () => Promise<void> }) => {
    await ack();
    if (!event || event.bot_id || event.user === selfId || !event.text) return;

    const threadTs = event.thread_ts ?? event.ts;
    const source = attribution.slack({
      userId: event.user,
      channelId: event.channel,
      threadId: threadTs,
    });
    const key = conversationKey(source);

    let sessionId = threadToSession.get(key);
    if (!sessionId) {
      const session = await opts.orchestrator.createDashboardSession(source);
      opts.store.updateSession(session.id, { title: `Slack: ${event.text.slice(0, 50)}` });
      sessionId = session.id;
      threadToSession.set(key, sessionId);
    }

    const reply = await opts.orchestrator.sendMessage(sessionId, event.text, source);
    await web.chat.postMessage({
      channel: event.channel,
      thread_ts: threadTs,
      text: stripWidgets(reply),
    });
  });

  await socket.start();
  console.log(`[slack] connected as ${auth.user}`);
}

interface SlackMessage {
  type: string;
  user: string;
  text?: string;
  channel: string;
  ts: string;
  thread_ts?: string;
  bot_id?: string;
}

/** Slack doesn't render <mcwidget> tags — flatten them to plain text. */
function stripWidgets(text: string): string {
  return text.replace(/<mcwidget[^>]*>([\s\S]*?)<\/mcwidget>/gi, "$1").trim();
}
