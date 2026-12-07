import {
  ChannelType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { MANAGER_ROLE_IDS } from '../../config.js';
import { refreshEventMessage } from '../refresh.js';
import { buildEventMessage } from '../render.js';
import { getRoleIds } from '../roles.js';
import { formatEventTime, parseEventTime } from '../time.js';

const EPHEMERAL = MessageFlags.Ephemeral;
const TIME_HELP = 'Giờ sai định dạng. Dùng: `dd/mm/yyyy HH:mm`, ví dụ `03/12/2026 19:45`.';

const eventOption = (o) =>
  o.setName('event').setDescription('Chọn sự kiện').setRequired(true).setAutocomplete(true);

const builder = new SlashCommandBuilder()
  .setName('event')
  .setDescription('Quản lý sự kiện đăng ký')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((s) =>
    s
      .setName('create')
      .setDescription('Tạo sự kiện mới')
      .addStringOption((o) =>
        o.setName('title').setDescription('Tiêu đề').setRequired(true).setMaxLength(100),
      )
      .addStringOption((o) =>
        o
          .setName('time')
          .setDescription('Giờ sự kiện theo ICT: dd/mm/yyyy HH:mm (vd 03/12/2026 19:45)')
          .setRequired(true)
          .setMaxLength(20),
      )
      .addStringOption((o) =>
        o.setName('note').setDescription('Ghi chú hiển thị phía trên').setMaxLength(500),
      )
      .addChannelOption((o) =>
        o
          .setName('channel')
          .setDescription('Kênh đăng sự kiện (mặc định là kênh hiện tại)')
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement),
      ),
  )
  .addSubcommand((s) =>
    s
      .setName('edit')
      .setDescription('Sửa sự kiện đã đăng')
      .addIntegerOption(eventOption)
      .addStringOption((o) => o.setName('title').setDescription('Tiêu đề mới').setMaxLength(100))
      .addStringOption((o) =>
        o.setName('time').setDescription('Giờ mới: dd/mm/yyyy HH:mm').setMaxLength(20),
      )
      .addStringOption((o) =>
        o
          .setName('note')
          .setDescription('Ghi chú mới (gõ - để xóa ghi chú)')
          .setMaxLength(500),
      ),
  )
  .addSubcommand((s) =>
    s.setName('close').setDescription('Đóng sự kiện (khóa các nút)').addIntegerOption(eventOption),
  );

// Chưa cấu hình role quản lý thì ẩn lệnh với người không có quyền Manage Server.
if (MANAGER_ROLE_IDS.length === 0) {
  builder.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);
}

export const data = builder;

function canManage(i) {
  if (i.memberPermissions?.has(PermissionFlagsBits.ManageGuild)) return true;
  const roles = getRoleIds(i.member);
  return MANAGER_ROLE_IDS.some((id) => roles.includes(id));
}

export async function execute(i, db) {
  if (!i.inGuild()) return;
  if (!canManage(i)) {
    return i.reply({ content: '⛔ Bạn không có quyền dùng lệnh này.', flags: EPHEMERAL });
  }
  const sub = i.options.getSubcommand();
  if (sub === 'create') return create(i, db);
  if (sub === 'edit') return edit(i, db);
  if (sub === 'close') return close(i, db);
}

async function create(i, db) {
  const startTs = parseEventTime(i.options.getString('time', true));
  if (startTs == null) return i.reply({ content: `❌ ${TIME_HELP}`, flags: EPHEMERAL });

  const title = i.options.getString('title', true).trim();
  const note = i.options.getString('note')?.trim() || null;

  await i.deferReply({ flags: EPHEMERAL });

  const channel =
    i.options.getChannel('channel') ?? i.channel ?? (await i.guild.channels.fetch(i.channelId));
  const id = db.createEvent({
    guildId: i.guildId,
    channelId: channel.id,
    title,
    note,
    startTs,
    createdBy: i.user.id,
  });

  try {
    const target = await i.guild.channels.fetch(channel.id);
    const message = await target.send(buildEventMessage(db.getEvent(id), db.getVotes(id)));
    db.setMessage(id, message.id);
    return i.editReply(
      `✅ Đã tạo sự kiện **#${id}** lúc ${formatEventTime(startTs)}: ${message.url}`,
    );
  } catch (err) {
    db.deleteEvent(id);
    console.error('[event create]', err);
    return i.editReply(
      '❌ Bot không đăng được tin nhắn vào kênh đó. Kiểm tra bot có quyền **Xem kênh**, ' +
        '**Gửi tin nhắn** và **Nhúng liên kết** trong kênh đó chưa.',
    );
  }
}

function findOwnedEvent(i, db) {
  const id = i.options.getInteger('event', true);
  const event = db.getEvent(id);
  return event && event.guild_id === i.guildId ? event : null;
}

async function edit(i, db) {
  const event = findOwnedEvent(i, db);
  if (!event) return i.reply({ content: '❌ Không tìm thấy sự kiện.', flags: EPHEMERAL });

  const title = i.options.getString('title')?.trim() || undefined;
  const timeInput = i.options.getString('time');
  const noteInput = i.options.getString('note');

  let startTs;
  if (timeInput) {
    startTs = parseEventTime(timeInput);
    if (startTs == null) return i.reply({ content: `❌ ${TIME_HELP}`, flags: EPHEMERAL });
  }
  let note;
  if (noteInput !== null) note = noteInput.trim() === '-' ? null : noteInput.trim();

  if (title === undefined && startTs === undefined && note === undefined) {
    return i.reply({
      content: '❌ Hãy nhập ít nhất một thứ cần sửa: title, time hoặc note.',
      flags: EPHEMERAL,
    });
  }

  await i.deferReply({ flags: EPHEMERAL });
  db.updateEvent(event.id, { title, note, startTs });
  const ok = await refreshEventMessage(i.client, db, event.id);
  return i.editReply(
    ok
      ? `✅ Đã cập nhật sự kiện **#${event.id}**.`
      : `⚠️ Đã lưu thay đổi cho **#${event.id}** nhưng không sửa được tin nhắn (có thể bị xóa hoặc bot thiếu quyền).`,
  );
}

async function close(i, db) {
  const event = findOwnedEvent(i, db);
  if (!event) return i.reply({ content: '❌ Không tìm thấy sự kiện.', flags: EPHEMERAL });
  if (event.closed) {
    return i.reply({ content: 'Sự kiện này đã đóng từ trước.', flags: EPHEMERAL });
  }

  await i.deferReply({ flags: EPHEMERAL });
  db.closeEvent(event.id);
  const ok = await refreshEventMessage(i.client, db, event.id);
  return i.editReply(
    ok
      ? `🔒 Đã đóng sự kiện **#${event.id}**.`
      : `⚠️ Đã đóng **#${event.id}** nhưng không sửa được tin nhắn (có thể bị xóa hoặc bot thiếu quyền).`,
  );
}

/** Gợi ý danh sách sự kiện khi gõ vào ô "event". */
export async function autocomplete(i, db) {
  const typed = i.options.getFocused().toString().toLowerCase();
  const onlyOpen = i.options.getSubcommand() === 'close';
  const choices = db
    .listEvents(i.guildId, { onlyOpen, limit: 100 })
    .map((e) => ({
      name: `#${e.id} · ${e.title} · ${formatEventTime(e.start_ts)}${e.closed ? ' · đã đóng' : ''}`.slice(
        0,
        100,
      ),
      value: e.id,
    }))
    .filter((c) => c.name.toLowerCase().includes(typed))
    .slice(0, 25);
  return i.respond(choices);
}
