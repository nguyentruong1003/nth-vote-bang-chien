import 'dotenv/config';

// =====================================================================
//  CẤU HÌNH BOT  —  ID role được đọc từ file .env
// =====================================================================

// Múi giờ dùng khi nhập giờ sự kiện bằng lệnh /event (ICT = UTC+7).
// Người xem vẫn thấy giờ theo máy của họ vì bot dùng timestamp của Discord.
export const TZ_OFFSET_MINUTES = 7 * 60;
export const TZ_LABEL = 'ICT';
export const VOTE_CLOSE_BEFORE_START_SEC = 24 * 60 * 60;

// Ba nhóm lớn hiển thị ở hàng thống kê (thứ tự hiển thị: Tank, DPS, Healer).
export const GROUPS = {
  tank: { label: 'Tank', emoji: '🛡️' },
  dps: { label: 'DPS', emoji: '⚔️' },
  healer: { label: 'Healer', emoji: '💚' },
};

// Danh sách class. THỨ TỰ TRONG MẢNG = ĐỘ ƯU TIÊN khi một người có nhiều role:
// bot duyệt từ trên xuống và lấy role đầu tiên khớp.
// Thứ tự này cũng là thứ tự hiển thị các cột trong bảng sự kiện.
//
//   key     : mã nội bộ, viết thường, không trùng nhau, đừng đổi sau khi đã có dữ liệu
//   roleId  : ID role Discord (bật Developer Mode → chuột phải role → Copy Role ID)
//   name    : tên hiển thị
//   emoji   : emoji Unicode, hoặc emoji server dạng <:ten:123456789012345678>
//   group   : 'tank' | 'dps' | 'healer'
export const CLASSES = [
  { key: 'to-van', roleId: process.env.ROLE_TO_VAN?.trim() || 'ROLE_TO_VAN', name: 'Tố Vấn', emoji: process.env.EMOJI_TO_VAN?.trim() || '💚', group: 'healer' },
  { key: 'thiet-y', roleId: process.env.ROLE_THIET_Y?.trim() || 'ROLE_THIET_Y', name: 'Thiết Y', emoji: process.env.EMOJI_THIET_Y?.trim() || '🛡️', group: 'tank' },
  { key: 'than-tuong', roleId: process.env.ROLE_THAN_TUONG?.trim() || 'ROLE_THAN_TUONG', name: 'Thần Tương', emoji: process.env.EMOJI_THAN_TUONG?.trim() || '🎶', group: 'dps' },
  { key: 'cuu-linh', roleId: process.env.ROLE_CUU_LINH?.trim() || 'ROLE_CUU_LINH', name: 'Cửu Linh', emoji: process.env.EMOJI_CUU_LINH?.trim() || '🔮', group: 'dps' },
  { key: 'huyet-ha', roleId: process.env.ROLE_HUYET_HA?.trim() || 'ROLE_HUYET_HA', name: 'Huyết Hà', emoji: process.env.EMOJI_HUYET_HA?.trim() || '🩸', group: 'dps' },
  { key: 'toai-mong', roleId: process.env.ROLE_TOAI_MONG?.trim() || 'ROLE_TOAI_MONG', name: 'Toái Mộng', emoji: process.env.EMOJI_TOAI_MONG?.trim() || '🌊', group: 'dps' },
  { key: 'long-ngam', roleId: process.env.ROLE_LONG_NGAM?.trim() || 'ROLE_LONG_NGAM', name: 'Long Ngâm', emoji: process.env.EMOJI_LONG_NGAM?.trim() || '🐉', group: 'dps' },
  { key: 'huyen-co', roleId: process.env.ROLE_HUYEN_CO?.trim() || 'ROLE_HUYEN_CO', name: 'Huyền Cơ', emoji: process.env.EMOJI_HUYEN_CO?.trim() || '🪶', group: 'dps' },
];

// Người không có role nào ở trên sẽ vào nhóm này (không tính vào Tank/DPS/Healer).
export const UNKNOWN = { key: 'unknown', name: 'Lưu phái chưa xác định', emoji: '⁉️' };

// Các vị trí mong muốn khi đăng ký tham gia sự kiện.
export const POSITIONS = [
  { key: 'cong-tru', label: 'Công trụ', emoji: '🗼' },
  { key: 'cong-bao-tieu', label: 'Bảo tiêu', emoji: '🚩' },
  { key: 'thu', label: 'Thủ', emoji: '🛡️' },
  { key: 'tat-ca', label: 'Tất cả vị trí', emoji: '⚔️' },
];

// Kiểm tra cấu hình, trả về danh sách vấn đề (mảng rỗng = ổn).
export function validateConfig(classes = CLASSES) {
  const problems = [];
  const keys = new Set();
  const roleIds = new Set();
  for (const c of classes) {
    if (keys.has(c.key)) problems.push(`Trùng key class: ${c.key}`);
    keys.add(c.key);
    if (roleIds.has(c.roleId)) problems.push(`Trùng roleId: ${c.roleId}`);
    roleIds.add(c.roleId);
    if (!GROUPS[c.group]) problems.push(`Class "${c.name}" có group không hợp lệ: ${c.group}`);
    if (!/^\d{17,20}$/.test(c.roleId)) {
      problems.push(`Class "${c.name}" chưa có roleId thật (đang là "${c.roleId}")`);
    }
  }
  // 3 field thời gian + 3 field thống kê + N class + tối đa 4 field trạng thái <= 25
  if (classes.length > 15) problems.push('Tối đa 15 class (giới hạn 25 field của embed Discord).');
  return problems;
}
