import { CLASSES } from '../config.js';

/**
 * Lấy danh sách ID role của người bấm nút, bất kể discord.js trả về dạng nào
 * (GuildMember có roles.cache, hoặc dữ liệu thô với mảng ID).
 */
export function getRoleIds(member) {
  if (!member?.roles) return [];
  if (Array.isArray(member.roles)) return member.roles;
  if (member.roles.cache) return [...member.roles.cache.keys()];
  return [];
}

/**
 * Trả về các class khớp với role của người dùng, THEO THỨ TỰ TRONG config.js.
 * Phần tử đầu tiên chính là "role đầu tiên khớp" (độ ưu tiên cao nhất).
 * Không dùng thứ tự role mà Discord trả về vì thứ tự đó không ổn định.
 */
export function findClasses(memberRoleIds, classes = CLASSES) {
  const owned = new Set(memberRoleIds);
  return classes.filter((c) => owned.has(c.roleId));
}

/** Tên hiển thị trong server: nickname → tên hiển thị → username. */
export function getDisplayName(i) {
  const m = i.member;
  return (
    m?.displayName ?? m?.nick ?? i.user?.globalName ?? i.user?.username ?? String(i.user?.id ?? '?')
  );
}

/** Đổi chuỗi emoji trong config thành dạng discord.js chấp nhận cho nút/menu. */
export function parseEmoji(str) {
  const m = /^<(a?):(\w+):(\d+)>$/.exec(str ?? '');
  if (m) return { animated: m[1] === 'a', name: m[2], id: m[3] };
  return str || undefined;
}
