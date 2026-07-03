import type { Store } from "../db/store.js";
import type { Orchestrator } from "../core/orchestrator.js";
import { attribution, conversationKey } from "./attribution.js";

/**
 * Discord adapter. Each Discord channel maps to a persistent SyncClaw session.
 * `discord.js` is an optional dependency, imported dynamically so the core runs
 * without it installed.
 */
export async function startDiscord(opts: {
  botToken: string;
  store: Store;
  orchestrator: Orchestrator;
}): Promise<void> {
  let discord: typeof import("discord.js");
  try {
    discord = await import("discord.js");
  } catch {
    console.warn("[discord] discord.js not installed — skipping Discord.");
    return;
  }

  const { Client, GatewayIntentBits, Events } = discord;
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.DirectMessages,
    ],
  });
  const channelToSession = new Map<string, string>();

  client.on(Events.MessageCreate, async (message) => {
    if (message.author.bot || !message.content) return;

    const source = attribution.discord({
      userId: message.author.id,
      channelId: message.channelId,
    });
    const key = conversationKey(source);

    let sessionId = channelToSession.get(key);
    if (!sessionId) {
      const session = await opts.orchestrator.createDashboardSession(source);
      opts.store.updateSession(session.id, { title: `Discord: ${message.content.slice(0, 50)}` });
      sessionId = session.id;
      channelToSession.set(key, sessionId);
    }

    const reply = await opts.orchestrator.sendMessage(sessionId, message.content, source);
    await message.reply(stripWidgets(reply).slice(0, 1900));
  });

  client.once(Events.ClientReady, (c) => console.log(`[discord] connected as ${c.user.tag}`));
  await client.login(opts.botToken);
}

function stripWidgets(text: string): string {
  return text.replace(/<mcwidget[^>]*>([\s\S]*?)<\/mcwidget>/gi, "$1").trim();
}
