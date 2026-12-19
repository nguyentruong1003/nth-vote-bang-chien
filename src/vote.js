import {
  ActionRowBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
} from 'discord.js';
import { CLASSES, UNKNOWN } from '../config.js';
import { refreshEventMessage } from './refresh.js';
import { buildEventMessage, shouldShowNotVoted } from './render.js';
import { getRoleIds, findClasses, getDisplayName, parseEmoji } from './roles.js';
import {
  fetchMemberMap,
  hasFreshMemberCache,
  hasGoogleSheetConfig,
  scheduleSheetSync,
} from './sheets.js';

const EPHEMERAL = MessageFlags.Ephemeral;
const ACTIONS = new Set(['join', 'tentative', 'absent']);

const ACTION_TEXT = {
  join: 'Tham gia',
  tentative: 'Chưa biết',
  absent: 'Vắng mặt',
};

function parseId(customId) {
  const [, idStr, action, extra] = customId.split(':');
  const id = Number(idStr);
  if (!Number.isInteger(id) || !ACTIONS.has(action)) return null;
  return { id, action, extra };
}

function usableEvent(i, db, id) {
  const event = db.getEvent(id);
  if (!event) return { error: '❌ Sự kiện này không còn tồn tại.' };
  if (event.closed) return { error: '🔒 Sự kiện đã đóng, không thể thay đổi nữa.' };
  if (event.guild_id !== i.guildId) return { error: '❌ Sự kiện không thuộc server này.' };
  return { event };
}

async function recordJoinVote(i, db, id, classKey, fromClassMenu = false) {
  const cls = CLASSES.find((c) => c.key === classKey);
  const classText = cls
    ? ` với lưu phái ${cls.emoji} **${cls.name}**`
    : ` với **${UNKNOWN.name}**`;
  const content = `✅ Đã ghi nhận **${ACTION_TEXT.join}**${classText}.`;

  if (!fromClassMenu) await i.deferReply({ flags: EPHEMERAL });

  db.upsertVote({
    eventId: id,
    userId: i.user.id,
    status: 'join',
    classKey,
    position: null,
    name: getDisplayName(i),
  });
  scheduleSheetSync(db, id);

  if (fromClassMenu) await i.update({ content, components: [] });
  await refreshEventMessage(i.client, db, id);
  if (!fromClassMenu) return i.editReply(content);
}

/** Xử lý khi ai đó bấm một trong 3 nút Tham gia / Chưa biết / Vắng mặt. */
export async function handleButton(i, db) {
  const parsed = parseId(i.customId);
  if (!parsed) return;
  const { id, action } = parsed;

  const { error, event } = usableEvent(i, db, id);
  if (error) return i.reply({ content: error, flags: EPHEMERAL });

  const matches = findClasses(getRoleIds(i.member));

  // Chưa biết và Vắng mặt thì không cần hỏi lưu phái, lưu luôn.
  if (action !== 'join') {
    const needFetch = shouldShowNotVoted(event) && hasGoogleSheetConfig();
    const shouldDefer = needFetch && !hasFreshMemberCache();
    if (shouldDefer) await i.deferUpdate();

    const classKey = matches[0]?.key ?? null;
    db.upsertVote({
      eventId: id,
      userId: i.user.id,
      status: action,
      classKey,
      position: null,
      name: getDisplayName(i),
    });
    scheduleSheetSync(db, id);
    const memberMap = needFetch ? await fetchMemberMap() : null;
    const payload = buildEventMessage(db.getEvent(id), db.getVotes(id), { memberMap });
    return shouldDefer ? i.editReply(payload) : i.update(payload);
  }

  // Chỉ hỏi chọn phái khi người dùng có nhiều role phái phù hợp.
  if (matches.length > 1) {
    const menu = new StringSelectMenuBuilder()
      .setCustomId(`evsel:${id}:${action}`)
      .setPlaceholder('Chọn lưu phái của bạn')
      .addOptions(
        matches.map((c) => ({
          label: c.name,
          value: c.key,
          emoji: parseEmoji(c.emoji),
        })),
      );
    return i.reply({
      content: `Bạn đang mang nhiều role lưu phái. Chọn lưu phái bạn muốn đăng ký **${ACTION_TEXT[action]}**:`,
      components: [new ActionRowBuilder().addComponents(menu)],
      flags: EPHEMERAL,
    });
  }

  return recordJoinVote(i, db, id, matches[0]?.key ?? UNKNOWN.key);
}

/** Chọn phái xong là ghi nhận vote, không yêu cầu chọn vị trí. */
export async function handleSelect(i, db) {
  const parsed = parseId(i.customId);
  if (!parsed) return;
  const { id } = parsed;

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

  return recordJoinVote(i, db, id, chosen, true);
}

/** Kết thúc an toàn menu chọn vị trí cũ còn tồn tại sau khi bot được cập nhật. */
export async function handlePositionSelect(i) {
  return i.update({
    content: 'Luồng vote đã được cập nhật. Hãy bấm lại nút trên sự kiện để đăng ký.',
    components: [],
  });
}
