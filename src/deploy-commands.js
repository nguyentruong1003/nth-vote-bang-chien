import 'dotenv/config';
import { REST, Routes } from 'discord.js';
import * as eventCommand from './commands/event.js';
import * as helpCommand from './commands/help.js';

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = process.env;
if (!DISCORD_TOKEN || !CLIENT_ID) {
  console.error('Thiếu DISCORD_TOKEN hoặc CLIENT_ID trong file .env');
  process.exit(1);
}

const rest = new REST({ version: '10' }).setToken(DISCORD_TOKEN);
const body = [eventCommand.data.toJSON(), helpCommand.data.toJSON()];

try {
  if (GUILD_ID) {
    await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body });
    console.log(`Đã đăng ký ${body.length} lệnh cho server ${GUILD_ID} (có hiệu lực ngay).`);
  } else {
    await rest.put(Routes.applicationCommands(CLIENT_ID), { body });
    console.log(`Đã đăng ký ${body.length} lệnh toàn cục (có thể mất tới ~1 giờ mới hiện).`);
  }
} catch (err) {
  console.error('Đăng ký lệnh thất bại:', err);
  process.exit(1);
}
