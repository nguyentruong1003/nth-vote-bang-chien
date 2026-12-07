import {
  ActionRowBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
} from 'discord.js';
import { UNKNOWN } from '../config.js';
import { refreshEventMessage } from './refresh.js';
import { buildEventMessage } from './render.js';
import { findClasses, getDisplayName, getRoleIds, parseEmoji } from './roles.js';

const EPHEMERAL = MessageFlags.Ephemeral;
const ACTIONS = new Set(['join', 'late', 'tentative', 'absent']);

const ACTION_TEXT = {
  join: 'Tham gia',
  late: 'Late',
  tentative: 'Tentative',
  absent: 'Absence',
};

function parseId(customId) {
  const [, idStr, action] = customId.split(':');
  const id = Number(idStr);
  if (!Number.isInteger(id) || !ACTIONS.has(action)) return null;
  return { id, action };
}

function usableEvent(i, db, id) {
  const event = db.getEvent(id);
  if (!event) return { error: '❌ Sự kiện này không còn tồn tại.' };
  if (event.closed) return { error: '🔒 Sự kiện đã đóng, không thể thay đổi nữa.' };
  if (event.guild_id !== i.guildId) return { error: '❌ Sự kiện không thuộc server này.' };
  return { event };
}

/** Xử lý khi ai đó bấm một trong 4 nút Tham gia / Late / Tentative / Absence. */
export async function handleButton(i, db) {
  const parsed = parseId(i.customId);
  if (!parsed) return;
  const { id, action } = parsed;

  const { error } = usableEvent(i, db, id);
  if (error) return i.reply({ content: error, flags: EPHEMERAL });

  const matches = findClasses(getRoleIds(i.member));

  // Có từ 2 class trở lên: cho người dùng chọn (chỉ liệt kê class họ đang mang).
  // Riêng Absence thì không cần hỏi, lấy class ưu tiên cao nhất để hiển thị.
  if (action !== 'absent' && matches.length > 1) {
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`evsel:${id}:${action}`)
      .setPlaceholder('Chọn class của bạn')
      .addOptions(
        matches.map((c) => ({
          label: c.name,
          value: c.key,
          emoji: parseEmoji(c.emoji),
        })),
      );
    return i.reply({
      content: `Bạn đang mang nhiều class. Chọn class để đăng ký **${ACTION_TEXT[action]}**:`,
      components: [new ActionRowBuilder().addComponents(menu)],
      flags: EPHEMERAL,
    });
  }

  const classKey = matches[0]?.key ?? (action === 'absent' ? null : UNKNOWN.key);
  db.upsertVote({
    eventId: id,
    userId: i.user.id,
    status: action,
    classKey,
    name: getDisplayName(i),
  });

  // Trả lời bằng cách cập nhật luôn tin nhắn sự kiện (nhanh, trong giới hạn 3 giây của Discord)
  return i.update(buildEventMessage(db.getEvent(id), db.getVotes(id)));
}

/** Xử lý khi người dùng chọn class trong menu (trường hợp có nhiều class). */
export async function handleSelect(i, db) {
  const parsed = parseId(i.customId);
  if (!parsed) return;
  const { id, action } = parsed;

  const { error } = usableEvent(i, db, id);
  if (error) return i.update({ content: error, components: [] });

  const chosen = i.values[0];
  const matches = findClasses(getRoleIds(i.member));
  if (!matches.some((c) => c.key === chosen)) {
    return i.update({
      content: '❌ Role của bạn đã thay đổi, hãy bấm lại nút trên sự kiện.',
      components: [],
    });
  }

  db.upsertVote({
    eventId: id,
    userId: i.user.id,
    status: action,
    classKey: chosen,
    name: getDisplayName(i),
  });

  const cls = matches.find((c) => c.key === chosen);
  await i.update({
    content: `✅ Đã ghi nhận **${ACTION_TEXT[action]}** với class ${cls.emoji} **${cls.name}**.`,
    components: [],
  });
  await refreshEventMessage(i.client, db, id);
}
