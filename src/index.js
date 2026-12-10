import 'dotenv/config';
import { Client, Events, GatewayIntentBits, MessageFlags } from 'discord.js';
import { validateConfig } from '../config.js';
import * as eventCommand from './commands/event.js';
import * as helpCommand from './commands/help.js';
import { openDb } from './db.js';
import { startScheduler } from './scheduler.js';
import { handleButton, handlePositionSelect, handleSelect } from './vote.js';

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('Thiếu DISCORD_TOKEN. Hãy tạo file .env (xem .env.example).');
  process.exit(1);
}

for (const problem of validateConfig()) console.warn(`[config] ⚠️  ${problem}`);

const db = openDb(process.env.DB_PATH || './data/bot.db');

// Chỉ cần intent Guilds. Role của người bấm nút đã đi kèm trong mỗi lần bấm,
// nên KHÔNG cần bật "Server Members Intent".
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

let stopScheduler = () => {};

client.once(Events.ClientReady, (c) => {
  console.log(`Bot đã online: ${c.user.tag}`);
  stopScheduler = startScheduler(client, db);
});

async function safeReply(i, content) {
  const payload = { content, flags: MessageFlags.Ephemeral };
  try {
    if (i.deferred || i.replied) await i.followUp(payload);
    else await i.reply(payload);
  } catch {
    /* không làm gì thêm: tương tác có thể đã hết hạn */
  }
}

client.on(Events.InteractionCreate, async (i) => {
  try {
    if (i.isChatInputCommand() && i.commandName === 'event') {
      await eventCommand.execute(i, db);
    } else if (i.isChatInputCommand() && i.commandName === 'help') {
      await helpCommand.execute(i);
    } else if (i.isAutocomplete() && i.commandName === 'event') {
      await eventCommand.autocomplete(i, db);
    } else if (i.isButton() && i.customId.startsWith('ev:')) {
      await handleButton(i, db);
    } else if (i.isStringSelectMenu() && i.customId.startsWith('evsel:')) {
      await handleSelect(i, db);
    } else if (i.isStringSelectMenu() && i.customId.startsWith('evpos:')) {
      await handlePositionSelect(i, db);
    } else if (
      i.customId?.startsWith('evc:') &&
      (i.isStringSelectMenu() || i.isChannelSelectMenu() || i.isButton() || i.isModalSubmit())
    ) {
      await eventCommand.handleCreateInteraction(i, db);
    }
  } catch (err) {
    console.error('[interaction]', err);
    if (!i.isAutocomplete()) await safeReply(i, '❌ Có lỗi xảy ra, vui lòng thử lại sau.');
  }
});

process.on('unhandledRejection', (err) => console.error('[unhandledRejection]', err));

const shutdown = () => {
  console.log('Đang tắt bot...');
  stopScheduler();
  client.destroy();
  db.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

client.login(token);
