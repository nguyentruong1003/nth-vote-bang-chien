import {
  ActionRowBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
} from 'discord.js';
import { CLASSES, POSITIONS, UNKNOWN } from '../config.js';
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

const POSITION_NOTE =
  '✨ *Nguyện vọng của bạn sẽ được đội ngũ Leader trân trọng ghi nhận. Tuy nhiên, tùy theo thế trận thực tế và sự điều phối chung của toàn bang, có thể bạn sẽ được sắp xếp sang một trọng trách khác phù hợp hơn — mong bạn luôn sẵn sàng đồng hành cùng anh em!*';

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

function buildPositionPayload(id, action, classKey) {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`evpos:${id}:${action}:${classKey}`)
    .setPlaceholder('Chọn vị trí mong muốn')
    .addOptions(
      POSITIONS.map((p) => ({
        label: p.label,
        value: p.key,
        emoji: parseEmoji(p.emoji),
      })),
    );
  const cls = CLASSES.find((c) => c.key === classKey);
  const classText = cls ? ` với lưu phái ${cls.emoji} **${cls.name}**` : ` (**${UNKNOWN.name}**)`;
  return {
    content: `Chọn vị trí mong muốn để đăng ký **${ACTION_TEXT[action]}**${classText}:\n${POSITION_NOTE}`,
    components: [new ActionRowBuilder().addComponents(menu)],
  };
}

/** Xử lý khi ai đó bấm một trong 3 nút Tham gia / Chưa biết / Vắng mặt. */
export async function handleButton(i, db) {
  const parsed = parseId(i.customId);
  if (!parsed) return;
  const { id, action } = parsed;

  const { error, event } = usableEvent(i, db, id);
  if (error) return i.reply({ content: error, flags: EPHEMERAL });

  const matches = findClasses(getRoleIds(i.member));

  // Chưa biết và Vắng mặt thì không cần hỏi lưu phái hay vị trí, lưu luôn.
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

  // Có từ 2 class trở lên: hỏi chọn class trước, rồi sang bước chọn vị trí.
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

  const classKey = matches[0]?.key ?? UNKNOWN.key;
  return i.reply({ ...buildPositionPayload(id, action, classKey), flags: EPHEMERAL });
}

/** Xử lý khi người dùng chọn class trong menu (trường hợp có nhiều class) -> chuyển sang chọn vị trí. */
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

  return i.update(buildPositionPayload(id, action, chosen));
}

/** Xử lý khi người dùng chọn vị trí mong muốn -> lưu DB và cập nhật bảng sự kiện. */
export async function handlePositionSelect(i, db) {
  const parsed = parseId(i.customId);
  if (!parsed || !parsed.extra) return;
  const { id, action, extra: classKey } = parsed;

  const { error } = usableEvent(i, db, id);
  if (error) return i.update({ content: error, components: [] });

  const posKey = i.values[0];
  const pos = POSITIONS.find((p) => p.key === posKey);
  if (!pos) return i.update({ content: '❌ Vị trí không hợp lệ.', components: [] });

  if (classKey !== UNKNOWN.key) {
    const matches = findClasses(getRoleIds(i.member));
    if (!matches.some((c) => c.key === classKey)) {
      return i.update({
        content: '❌ Role của bạn đã thay đổi, hãy bấm lại nút trên sự kiện.',
        components: [],
      });
    }
  }

  db.upsertVote({
    eventId: id,
    userId: i.user.id,
    status: action,
    classKey,
    position: pos.key,
    name: getDisplayName(i),
  });
  scheduleSheetSync(db, id);

  const cls = CLASSES.find((c) => c.key === classKey);
  const classText = cls ? ` với class ${cls.emoji} **${cls.name}**` : '';
  await i.update({
    content: `✅ Đã ghi nhận **${ACTION_TEXT[action]}**${classText} — vị trí ${pos.emoji} **${pos.label}**.\n${POSITION_NOTE}`,
    components: [],
  });
  await refreshEventMessage(i.client, db, id);
}
