import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  escapeMarkdown,
} from 'discord.js';
import { CLASSES, GROUPS, UNKNOWN, VOTE_CLOSE_BEFORE_START_SEC } from '../config.js';

const COLOR_OPEN = 0xe74c3c;
const COLOR_CLOSED = 0x7f8c8d;
const EMBED_BUDGET = 5900; // giới hạn thật của Discord là 6000 ký tự cho cả embed

/** Rút gọn và escape markdown để tên lạ không làm vỡ bảng. */
function cleanName(name, max = 24) {
  const chars = [...String(name ?? '').replace(/\s+/g, ' ').trim()];
  const cut = chars.length > max ? `${chars.slice(0, max - 1).join('')}…` : chars.join('');
  return escapeMarkdown(cut) || '?';
}

/** Ghép các dòng thành giá trị field, cắt bớt kèm "…và N người nữa" nếu vượt giới hạn. */
function fit(lines, maxLen, sep) {
  if (!lines.length) return '—';
  const tail = (n) => `${sep}*…và ${n} người nữa*`;
  let out = '';
  for (let i = 0; i < lines.length; i++) {
    const candidate = out ? out + sep + lines[i] : lines[i];
    const rest = lines.length - i - 1;
    const need = candidate.length + (rest ? tail(rest).length : 0);
    if (need > maxLen) {
      const hidden = lines.length - i;
      return out ? out + tail(hidden) : `*…${hidden} người*`;
    }
    out = candidate;
  }
  return out;
}

function embedSize(json) {
  let n = (json.title?.length ?? 0) + (json.description?.length ?? 0);
  n += json.footer?.text?.length ?? 0;
  for (const f of json.fields ?? []) n += f.name.length + f.value.length;
  return n;
}

export function shouldShowNotVoted(event) {
  const title = String(event?.title ?? '').trim();
  return (
    event?.event_type === 'bang-chien' ||
    event?.event_type === 'scrim' ||
    title === 'ĐĂNG KÍ BANG CHIẾN CUỐI TUẦN' ||
    title === 'Scrim 60v60 cố định tối thứ 5 hàng tuần'
  );
}

function build(
  event,
  votes,
  classes,
  fieldLimit,
  { reportChannelId, roleChannelId, memberMap } = {},
) {
  const byKey = new Map(classes.map((c) => [c.key, c]));
  const closed = !!event.closed;

  const label = (v) => {
    const c = byKey.get(v.class_key);
    const emoji = c ? c.emoji : v.class_key ? UNKNOWN.emoji : '';
    return `${emoji} ${cleanName(v.name)}`.trim();
  };

  const joined = votes.filter((v) => v.status === 'join');
  const tentative = votes.filter((v) => v.status === 'tentative');
  const absent = votes.filter((v) => v.status === 'absent');

  // Phân người tham gia theo class; ai không khớp class nào vào "Chưa xác định"
  const perClass = new Map(classes.map((c) => [c.key, []]));
  const unknown = [];
  for (const v of joined) {
    const list = perClass.get(v.class_key);
    if (list) list.push(v);
    else unknown.push(v);
  }

  // Thống kê Tank/DPS/Healer chỉ tính người đã có class (không tính "Chưa xác định")
  const groupCount = Object.fromEntries(Object.keys(GROUPS).map((g) => [g, 0]));
  for (const c of classes) groupCount[c.group] += perClass.get(c.key).length;

  const spacer = () => ({ name: '\u200b', value: '\u200b', inline: false });

  const ts = event.start_ts;
  const closeLeadSec = ['bang-chien', 'scrim'].includes(event.event_type)
    ? VOTE_CLOSE_BEFORE_START_SEC
    : 0;
  const voteCloseTs = ts - closeLeadSec;
  const fields = [
    {
      name: '📅 Thời gian',
      value: `<t:${ts}:D>\n<t:${ts}:t>`,
      inline: true,
    },
    {
      name: '⏳ Còn lại',
      value: closed ? '🔒 Vote đã đóng' : `<t:${voteCloseTs}:R>`,
      inline: true,
    },
    spacer(),
    {
      name: `👥 Tham gia (${joined.length})`,
      value: '\u200b',
      inline: false,
    },
  ];

  for (const g of ['tank', 'dps', 'healer']) {
    fields.push({
      name: `${GROUPS[g].emoji} ${GROUPS[g].label}`,
      value: `**${groupCount[g]}**`,
      inline: true,
    });
  }

  fields.push(spacer());

  for (const c of classes) {
    const list = perClass.get(c.key);
    fields.push({
      name: `${c.emoji} ${c.name} (${list.length})`,
      value: fit(
        list.map((v) => cleanName(v.name)),
        fieldLimit,
        '\n',
      ),
      inline: true,
    });
  }

  fields.push(spacer());

  const extraField = (name, list, sep, { always = false, withIcon = true } = {}) => {
    if (always || list.length) {
      fields.push({
        name: `${name} (${list.length})`,
        value: fit(
          list.map((v) => (withIcon ? label(v) : cleanName(v.name))),
          fieldLimit,
          sep,
        ),
        inline: false,
      });
    }
  };
  extraField(`${UNKNOWN.emoji} ${UNKNOWN.name}`, unknown, ', ', { always: false, withIcon: false });
  if (unknown.length) fields.push(spacer());
  extraField('❔ Chưa biết', tentative, ', ', { always: true, withIcon: false });
  extraField('❌ Vắng mặt', absent, ', ', { always: true, withIcon: false });

  fields.push(spacer());

  if (shouldShowNotVoted(event) && memberMap?.size) {
    const votedIds = new Set(votes.map((v) => v.user_id));
    const notVoted = [];
    for (const [discordId, m] of memberMap.entries()) {
      if (!votedIds.has(discordId)) {
        notVoted.push(cleanName(m.ign || m.discordName || discordId));
      }
    }
    fields.push({
      name: `Những người chưa vote (${notVoted.length})`,
      value: fit(notVoted, fieldLimit, ', '),
      inline: false,
    });
  }

  const channelMention = (id, fallback) => (id?.trim() ? `<#${id.trim()}>` : fallback);
  const roleReminder = `📌 *Vui lòng cập nhật role lưu phái tại ${channelMention(roleChannelId, '#chọn-role')}. Sau khi thay đổi hãy vote lại để bot cập nhật đúng lưu phái cho bạn.*`;
  fields.push({
    name: '\u200b',
    value: roleReminder,
    inline: false,
  });

  const embed = new EmbedBuilder()
    .setTitle(`${event.title}${closed ? '  🔒 (đã đóng)' : ''}`.slice(0, 256))
    .setColor(closed ? COLOR_CLOSED : COLOR_OPEN)
    .addFields(fields)
    .setFooter({
      text: `#${event.id} ${event.title}`.slice(0, 2048),
    });
  const descParts = [];
  if (closed) {
    descParts.push(
      `🔒 *Thay đổi vui lòng nhắn tin tại ${channelMention(reportChannelId, '#bao-dot-xuat')}.*`,
    );
  }
  if (event.note) descParts.push(event.note.slice(0, 1000));
  if (descParts.length) embed.setDescription(descParts.join('\n\n'));

  const id = event.id;
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`ev:${id}:join`)
      .setLabel('Tham gia')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success)
      .setDisabled(closed),
    new ButtonBuilder()
      .setCustomId(`ev:${id}:tentative`)
      .setLabel('Chưa biết')
      .setEmoji('❔')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(closed),
    new ButtonBuilder()
      .setCustomId(`ev:${id}:absent`)
      .setLabel('Vắng mặt')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(closed),
  );

  return { embeds: [embed], components: [row] };
}

/**
 * Dựng nội dung tin nhắn sự kiện (embed + nút) từ dữ liệu trong DB.
 * Nếu embed vượt giới hạn 6000 ký tự của Discord thì thu hẹp dần độ dài mỗi field.
 */
export function buildEventMessage(
  event,
  votes,
  {
    classes = CLASSES,
    reportChannelId = process.env.REPORT_CHANNEL_ID,
    roleChannelId = process.env.ROLE_CHANNEL_ID,
    memberMap = null,
  } = {},
) {
  const opts = { reportChannelId, roleChannelId, memberMap };
  for (const limit of [1000, 500, 250, 120]) {
    const msg = build(event, votes, classes, limit, opts);
    if (embedSize(msg.embeds[0].toJSON()) <= EMBED_BUDGET) return msg;
  }
  return build(event, votes, classes, 60, opts);
}

export { embedSize };
