import { TZ_OFFSET_MINUTES, TZ_LABEL } from '../config.js';

const pad = (n) => String(n).padStart(2, '0');

/**
 * Đọc giờ người dùng nhập, theo múi giờ trong config (mặc định ICT).
 * Định dạng: dd/mm/yyyy HH:mm  (cho phép dấu / . - giữa ngày tháng năm).
 * Trả về unix timestamp (giây) hoặc null nếu sai.
 */
export function parseEventTime(input, offsetMinutes = TZ_OFFSET_MINUTES) {
  const m = /^\s*(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})[\sT]+(\d{1,2}):(\d{2})\s*$/.exec(
    String(input ?? ''),
  );
  if (!m) return null;
  const [d, mo, y, h, mi] = m.slice(1).map(Number);
  if (y < 2000 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) {
    return null;
  }
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  const check = new Date(asUtc);
  // Loại ngày không có thật (vd 31/02)
  if (check.getUTCDate() !== d || check.getUTCMonth() !== mo - 1) return null;
  return Math.floor((asUtc - offsetMinutes * 60_000) / 1000);
}

/** Giờ:phút theo múi giờ config, ví dụ "20:15". */
export function formatClock(ts, offsetMinutes = TZ_OFFSET_MINUTES) {
  const d = new Date((ts + offsetMinutes * 60) * 1000);
  return `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

/** "03/12/2026 20:15 ICT" */
export function formatEventTime(ts, offsetMinutes = TZ_OFFSET_MINUTES) {
  const d = new Date((ts + offsetMinutes * 60) * 1000);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${formatClock(
    ts,
    offsetMinutes,
  )} ${TZ_LABEL}`;
}

/**
 * Tìm ngày thứ `weekday` (0=CN .. 6=T7) gần nhất trong tương lai ở giờ `hour:minute` theo múi giờ config.
 * Trả về chuỗi "dd/mm/yyyy HH:mm" để điền sẵn vào form.
 */
export function nextWeekdayInput(
  weekday,
  hour,
  minute,
  nowMs = Date.now(),
  offsetMinutes = TZ_OFFSET_MINUTES,
) {
  const ictNow = new Date(nowMs + offsetMinutes * 60_000);
  let diffDays = (weekday - ictNow.getUTCDay() + 7) % 7;
  let targetUtc = Date.UTC(
    ictNow.getUTCFullYear(),
    ictNow.getUTCMonth(),
    ictNow.getUTCDate() + diffDays,
    hour,
    minute,
  );
  if (targetUtc - offsetMinutes * 60_000 <= nowMs) {
    diffDays += 7;
    targetUtc = Date.UTC(
      ictNow.getUTCFullYear(),
      ictNow.getUTCMonth(),
      ictNow.getUTCDate() + diffDays,
      hour,
      minute,
    );
  }
  const d = new Date(targetUtc);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(hour)}:${pad(minute)}`;
}
