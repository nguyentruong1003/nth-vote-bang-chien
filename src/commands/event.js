import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelSelectMenuBuilder,
  ChannelType,
  EmbedBuilder,
  InteractionContextType,
  MessageFlags,
  ModalBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from 'discord.js';
import { refreshEventMessage } from '../refresh.js';
import { buildReminderMessage } from '../reminder-message.js';
import { buildEventMessage, shouldShowNotVoted } from '../render.js';
import { fetchMemberMap, sanitizeSheetTitle, scheduleSheetSync } from '../sheets.js';
import { formatEventTime, nextWeekdayInput, parseEventTime } from '../time.js';

const EPHEMERAL = MessageFlags.Ephemeral;
const TIME_HELP = 'Giờ sai định dạng. Dùng: `dd/mm/yyyy HH:mm`, ví dụ `03/12/2026 19:45`.';

const eventOption = (o) =>
  o.setName('event').setDescription('Chọn sự kiện').setRequired(true).setAutocomplete(true);

const builder = new SlashCommandBuilder()
  .setName('event')
  .setDescription('Quản lý sự kiện đăng ký')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((s) => s.setName('create').setDescription('Tạo sự kiện mới'))
  .addSubcommand((s) =>
    s
      .setName('test-reminder')
      .setDescription('Gửi thử nội dung nhắc vote qua DM')
      .addStringOption((o) =>
        o.setName('discord_id').setDescription('Discord ID người nhận DM thử').setRequired(true),
      )
      .addIntegerOption(eventOption),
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
  )
  .addSubcommand((s) =>
    s
      .setName('delete')
      .setDescription('Xóa hoàn toàn sự kiện và dữ liệu vote')
      .addIntegerOption((o) =>
        o.setName('event').setDescription('Chọn sự kiện').setAutocomplete(true),
      )
      .addBooleanOption((o) =>
        o.setName('all').setDescription('Xóa toàn bộ sự kiện và đặt lại ID về 1'),
      ),
  );

// Chỉ người có quyền Manage Server mới thấy và dùng được lệnh /event.
builder.setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild);

export const data = builder;

function canManage(i) {
  return Boolean(i.memberPermissions?.has(PermissionFlagsBits.ManageGuild));
}

export async function execute(i, db) {
  if (!i.inGuild()) return;
  if (!canManage(i)) {
    return i.reply({ content: '⛔ Bạn không có quyền dùng lệnh này.', flags: EPHEMERAL });
  }
  const sub = i.options.getSubcommand();
  if (sub === 'create') return create(i, db);
  if (sub === 'test-reminder') return testReminder(i, db);
  if (sub === 'edit') return edit(i, db);
  if (sub === 'close') return close(i, db);
  if (sub === 'delete') return remove(i, db);
}

const drafts = new Map();
const draftKey = (i) => `${i.guildId}:${i.user.id}`;

const EVENT_PRESETS = {
  'bang-chien': {
    label: 'ĐĂNG KÍ BANG CHIẾN CUỐI TUẦN',
    description: 'Thứ 7 tiếp theo lúc 20:00',
    emoji: '⚔️',
    defaults: () => ({
      title: 'ĐĂNG KÍ BANG CHIẾN CUỐI TUẦN',
      timeStr: nextWeekdayInput(6, 20, 0),
      note: '',
    }),
  },
  scrim: {
    label: 'Scrim 60v60 cố định tối thứ 5 hàng tuần',
    description: 'Thứ 5 tiếp theo lúc 20:30',
    emoji: '🛡️',
    defaults: () => ({
      title: 'Scrim 60v60 cố định tối thứ 5 hàng tuần',
      timeStr: nextWeekdayInput(4, 20, 30),
      note: '',
    }),
  },
  custom: {
    label: 'Sự kiện khác',
    description: 'Tiêu đề và thời gian tùy chọn',
    emoji: '✏️',
    defaults: () => ({ title: '', timeStr: '', note: '' }),
  },
};

const TYPE_CONFLICT_MESSAGE =
  '⚠️ Loại sự kiện này đang có một vote chưa đóng. Hãy đóng sự kiện trước đó hoặc chọn loại **Sự kiện khác**.';

function buildEventTypeMenu() {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('evc:type')
    .setPlaceholder('Chọn loại sự kiện muốn tạo')
    .addOptions(
      Object.entries(EVENT_PRESETS).map(([value, p]) => ({
        label: p.label,
        description: p.description,
        value,
        emoji: p.emoji,
      })),
    );
  return new ActionRowBuilder().addComponents(menu);
}

function buildCreateModal({ title = '', timeStr = '', note = '' } = {}) {
  const titleInput = new TextInputBuilder()
    .setCustomId('title')
    .setLabel('Tiêu đề sự kiện')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(100)
    .setRequired(true);
  if (title) titleInput.setValue(title);

  const timeInput = new TextInputBuilder()
    .setCustomId('time')
    .setLabel('Thời gian (dd/mm/yyyy HH:mm theo giờ VN)')
    .setPlaceholder('vd: 13/12/2026 20:00')
    .setStyle(TextInputStyle.Short)
    .setMaxLength(20)
    .setRequired(true);
  if (timeStr) timeInput.setValue(timeStr);

  const noteInput = new TextInputBuilder()
    .setCustomId('note')
    .setLabel('Ghi chú (không bắt buộc)')
    .setStyle(TextInputStyle.Paragraph)
    .setMaxLength(500)
    .setRequired(false);
  if (note) noteInput.setValue(note);

  return new ModalBuilder()
    .setCustomId('evc:modal')
    .setTitle('Thông tin sự kiện')
    .addComponents(
      new ActionRowBuilder().addComponents(titleInput),
      new ActionRowBuilder().addComponents(timeInput),
      new ActionRowBuilder().addComponents(noteInput),
    );
}

function buildPreviewPayload(draft) {
  const embed = new EmbedBuilder()
    .setTitle(`📋 Xem trước: ${draft.title}`)
    .setColor(0xe74c3c)
    .addFields(
      { name: '📅 Thời gian', value: `<t:${draft.startTs}:F> (<t:${draft.startTs}:R>)`, inline: false },
      { name: '📢 Kênh sẽ đăng', value: `<#${draft.channelId}>`, inline: false },
    );
  if (draft.note) embed.setDescription(draft.note);

  const channelMenu = new ChannelSelectMenuBuilder()
    .setCustomId('evc:channel')
    .setPlaceholder('Đổi kênh đăng sự kiện (mặc định là kênh hiện tại)')
    .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);

  const buttons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('evc:publish')
      .setLabel('Đăng sự kiện')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('evc:edit')
      .setLabel('Sửa thông tin')
      .setEmoji('✏️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('evc:cancel')
      .setLabel('Hủy')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger),
  );

  return {
    content: 'Kiểm tra lại thông tin rồi chọn kênh (nếu cần) và bấm **Đăng sự kiện**:',
    embeds: [embed],
    components: [new ActionRowBuilder().addComponents(channelMenu), buttons],
  };
}

async function create(i) {
  return i.reply({
    content: 'Chọn loại sự kiện để bắt đầu:',
    components: [buildEventTypeMenu()],
    flags: EPHEMERAL,
  });
}

export async function handleCreateInteraction(i, db) {
  if (!i.inGuild()) return;
  if (!canManage(i)) {
    return i.reply({ content: '⛔ Bạn không có quyền dùng lệnh này.', flags: EPHEMERAL });
  }

  const key = draftKey(i);

  if (i.isStringSelectMenu() && i.customId === 'evc:type') {
    const eventType = i.values[0];
    const preset = EVENT_PRESETS[eventType];
    if (!preset) return;
    if (eventType !== 'custom' && db.hasOpenEventType(i.guildId, eventType)) {
      return i.update({
        content: TYPE_CONFLICT_MESSAGE,
        components: [buildEventTypeMenu()],
      });
    }
    const defaults = preset.defaults();
    drafts.set(key, { ...defaults, eventType, channelId: i.channelId });
    return i.showModal(buildCreateModal(defaults));
  }

  if (i.isButton() && i.customId === 'evc:edit') {
    const draft = drafts.get(key);
    if (!draft) {
      return i.reply({
        content: '⚠️ Phiên tạo sự kiện đã hết hạn, hãy gõ lại `/event create`.',
        flags: EPHEMERAL,
      });
    }
    return i.showModal(buildCreateModal(draft));
  }

  if (i.isModalSubmit() && i.customId === 'evc:modal') {
    const prev = drafts.get(key);
    const title = i.fields.getTextInputValue('title').trim();
    const timeStr = i.fields.getTextInputValue('time').trim();
    const note = i.fields.getTextInputValue('note').trim() || null;
    const channelId = prev?.channelId ?? i.channelId;
    const eventType = prev?.eventType ?? 'custom';

    const startTs = parseEventTime(timeStr);
    if (startTs == null) {
      drafts.set(key, { title, timeStr, note: note ?? '', eventType, channelId });
      const retryRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('evc:edit')
          .setLabel('Sửa lại')
          .setEmoji('✏️')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId('evc:cancel')
          .setLabel('Hủy')
          .setEmoji('❌')
          .setStyle(ButtonStyle.Secondary),
      );
      const errPayload = {
        content: `❌ ${TIME_HELP}\nBấm **Sửa lại** để chỉnh tiếp mà không bị mất dữ liệu vừa nhập.`,
        embeds: [],
        components: [retryRow],
      };
      return i.isFromMessage()
        ? i.update(errPayload)
        : i.reply({ ...errPayload, flags: EPHEMERAL });
    }

    const draft = { title, timeStr, note, startTs, eventType, channelId };
    drafts.set(key, draft);
    const payload = buildPreviewPayload(draft);
    return i.isFromMessage() ? i.update(payload) : i.reply({ ...payload, flags: EPHEMERAL });
  }

  if (i.isChannelSelectMenu() && i.customId === 'evc:channel') {
    const draft = drafts.get(key);
    if (!draft) {
      return i.update({
        content: '⚠️ Phiên tạo sự kiện đã hết hạn, hãy gõ lại `/event create`.',
        embeds: [],
        components: [],
      });
    }
    draft.channelId = i.values[0];
    return i.update(buildPreviewPayload(draft));
  }

  if (i.isButton() && i.customId === 'evc:cancel') {
    drafts.delete(key);
    return i.update({ content: 'Đã hủy tạo sự kiện.', embeds: [], components: [] });
  }

  if (i.isButton() && i.customId === 'evc:publish') {
    const draft = drafts.get(key);
    if (!draft?.startTs) {
      return i.update({
        content: '⚠️ Phiên tạo sự kiện đã hết hạn, hãy gõ lại `/event create`.',
        embeds: [],
        components: [],
      });
    }

    await i.deferUpdate();
    if (draft.eventType !== 'custom' && db.hasOpenEventType(i.guildId, draft.eventType)) {
      drafts.delete(key);
      return i.editReply({
        content: TYPE_CONFLICT_MESSAGE,
        embeds: [],
        components: [buildEventTypeMenu()],
      });
    }

    let sheetName = null;
    if (draft.eventType === 'bang-chien') {
      sheetName = sanitizeSheetTitle(process.env.SHEET_BANG_CHIEN, 'Bang Chiến');
    } else if (draft.eventType === 'scrim') {
      sheetName = sanitizeSheetTitle(process.env.SHEET_SCRIM, 'Scrim 60v60');
    }

    const id = db.createEvent({
      guildId: i.guildId,
      channelId: draft.channelId,
      title: draft.title,
      note: draft.note || null,
      startTs: draft.startTs,
      eventType: draft.eventType ?? 'custom',
      sheetName,
      createdBy: i.user.id,
    });
    if (!sheetName) {
      db.setSheetName(id, sanitizeSheetTitle(`#${id} ${draft.title}`));
    }

    try {
      const createdEvent = db.getEvent(id);
      const memberMap = shouldShowNotVoted(createdEvent) ? await fetchMemberMap() : null;
      const target = await i.guild.channels.fetch(draft.channelId);
      const message = await target.send(buildEventMessage(createdEvent, db.getVotes(id), { memberMap }));
      db.setMessage(id, message.id);
      scheduleSheetSync(db, id);
      drafts.delete(key);
      return i.editReply({
        content: `✅ Đã tạo sự kiện **#${id}** lúc ${formatEventTime(draft.startTs)}: ${message.url}`,
        embeds: [],
        components: [],
      });
    } catch (err) {
      db.deleteEvent(id);
      console.error('[event create]', err);
      return i.editReply({
        content:
          '❌ Bot không đăng được tin nhắn vào kênh đó. Kiểm tra bot có quyền **Xem kênh**, ' +
          '**Gửi tin nhắn** và **Nhúng liên kết** trong kênh đó chưa (bạn có thể chọn kênh khác rồi bấm Đăng lại).',
      });
    }
  }
}

function findOwnedEvent(i, db) {
  const id = i.options.getInteger('event', true);
  const event = db.getEvent(id);
  return event && event.guild_id === i.guildId ? event : null;
}

async function testReminder(i, db) {
  const discordId = i.options.getString('discord_id', true).trim();
  const eventId = i.options.getInteger('event', true);
  if (!/^\d{17,20}$/.test(discordId)) {
    return i.reply({
      content: '❌ Discord ID không hợp lệ. Hãy nhập ID gồm 17–20 chữ số.',
      flags: EPHEMERAL,
    });
  }

  const event = db.getEvent(eventId);
  if (!event || event.guild_id !== i.guildId) {
    return i.reply({ content: '❌ Không tìm thấy vote trong server này.', flags: EPHEMERAL });
  }
  if (event.closed) {
    return i.reply({ content: '❌ Chỉ chọn được vote đang mở.', flags: EPHEMERAL });
  }
  if (!['bang-chien', 'scrim'].includes(event.event_type)) {
    return i.reply({
      content: '❌ Chỉ có thể thử nội dung nhắc của vote Bang chiến hoặc Scrim.',
      flags: EPHEMERAL,
    });
  }

  await i.deferReply({ flags: EPHEMERAL });
  try {
    const user = await i.client.users.fetch(discordId);
    await user.send({ content: buildReminderMessage(event) });
    return i.editReply(`✅ Đã gửi DM thử cho Discord ID **${discordId}** với vote **#${event.id} ${event.title}**.`);
  } catch (err) {
    console.warn(`[event test-reminder] Không gửi được DM tới ${discordId}: ${err.message}`);
    return i.editReply(`❌ Không gửi được DM thử tới Discord ID **${discordId}**. Lý do: ${err.message}`);
  }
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
  scheduleSheetSync(db, event.id);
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
  scheduleSheetSync(db, event.id);
  const ok = await refreshEventMessage(i.client, db, event.id);
  return i.editReply(
    ok
      ? `🔒 Đã đóng sự kiện **#${event.id}**.`
      : `⚠️ Đã đóng **#${event.id}** nhưng không sửa được tin nhắn (có thể bị xóa hoặc bot thiếu quyền).`,
  );
}

async function remove(i, db) {
  const deleteAll = i.options.getBoolean('all') ?? false;
  if (deleteAll) {
    await i.deferReply({ flags: EPHEMERAL });
    const events = db.listEvents(i.guildId, { limit: 1000 });
    for (const ev of events) {
      if (!ev.message_id) continue;
      try {
        const channel = await i.guild.channels.fetch(ev.channel_id);
        const message = await channel.messages.fetch(ev.message_id);
        await message.delete();
      } catch {
        /* bỏ qua nếu tin nhắn/kênh đã bị xóa hoặc bot thiếu quyền */
      }
    }
    const { deleted, resetId } = db.deleteAllEvents(i.guildId);
    const idNote = resetId ? ' và đã đặt lại ID về **#1**' : '';
    return i.editReply(`🗑️ Đã xóa toàn bộ **${deleted}** sự kiện${idNote}.`);
  }

  const id = i.options.getInteger('event');
  if (id == null) {
    return i.reply({
      content: '❌ Hãy chọn một sự kiện để xóa, hoặc bật `all: True` để xóa tất cả.',
      flags: EPHEMERAL,
    });
  }
  const event = db.getEvent(id);
  if (!event || event.guild_id !== i.guildId) {
    return i.reply({ content: '❌ Không tìm thấy sự kiện.', flags: EPHEMERAL });
  }

  await i.deferReply({ flags: EPHEMERAL });

  let msgNote = '';
  if (event.message_id) {
    try {
      const channel = await i.guild.channels.fetch(event.channel_id);
      const message = await channel.messages.fetch(event.message_id);
      await message.delete();
    } catch {
      msgNote = ' (tin nhắn trên Discord đã bị xóa trước đó hoặc bot không xóa được)';
    }
  }

  db.deleteEvent(event.id);
  return i.editReply(`🗑️ Đã xóa hoàn toàn sự kiện **#${event.id}** (**${event.title}**)${msgNote}.`);
}

/** Gợi ý danh sách sự kiện khi gõ vào ô "event". */
export async function autocomplete(i, db) {
  const typed = i.options.getFocused().toString().toLowerCase();
  const subcommand = i.options.getSubcommand();
  const onlyOpen = subcommand === 'close' || subcommand === 'test-reminder';
  const choices = db
    .listEvents(i.guildId, { onlyOpen, limit: 100 })
    .filter((e) => subcommand !== 'test-reminder' || ['bang-chien', 'scrim'].includes(e.event_type))
    .map((e) => ({
      name: `#${e.id} · ${subcommand === 'test-reminder' ? (e.event_type === 'scrim' ? 'Scrim' : 'Bang chiến') + ' · ' : ''}${e.title} · ${formatEventTime(e.start_ts)}${e.closed ? ' · đã đóng' : ''}`.slice(
        0,
        100,
      ),
      value: e.id,
    }))
    .filter((c) => c.name.toLowerCase().includes(typed))
    .slice(0, 25);
  return i.respond(choices);
}
