import { refreshEventMessage } from './refresh.js';
import { fetchMemberMap, hasGoogleSheetConfig, scheduleSheetSync } from './sheets.js';
import { buildReminderMessage } from './reminder-message.js';
import { TZ_OFFSET_MINUTES, VOTE_CLOSE_BEFORE_START_SEC } from '../config.js';

export const AUTO_PURGE_CLOSED_AFTER_SEC = 14 * 24 * 60 * 60; // 14 ngày sau khi đóng sự kiện
const CHECK_INTERVAL_MS = 30_000; // kiểm tra mỗi 30 giây
const REMINDER_CUTOFF_SEC = 24 * 60 * 60; // ngừng nhắc từ 1 ngày trước giờ sự kiện

function getReminderDate(nowSec) {
  const local = new Date((nowSec + TZ_OFFSET_MINUTES * 60) * 1000);
  return {
    day: `${local.getUTCFullYear()}-${String(local.getUTCMonth() + 1).padStart(2, '0')}-${String(local.getUTCDate()).padStart(2, '0')}`,
    weekday: local.getUTCDay(),
    hour: local.getUTCHours(),
    minute: local.getUTCMinutes(),
  };
}

function canRemindToday(event, nowSec, date) {
  const allowedWeekdays = event.event_type === 'bang-chien'
    ? [1, 2, 3, 4, 5]
    : event.event_type === 'scrim'
      ? [1, 2, 3]
      : [];
  return !event.closed &&
    allowedWeekdays.includes(date.weekday) &&
    date.hour === 19 && date.minute <= 10 &&
    nowSec <= event.start_ts - REMINDER_CUTOFF_SEC;
}

async function remindUnvotedMembers(client, db, nowSec) {
  if (!hasGoogleSheetConfig()) return;
  const date = getReminderDate(nowSec);
  const events = db.listReminderEvents().filter((event) => canRemindToday(event, nowSec, date));
  if (!events.length) return;

  const memberMap = await fetchMemberMap();
  if (!memberMap.size) return;

  for (const event of events) {
    const votedIds = new Set(db.getVotes(event.id).map((vote) => vote.user_id));
    const content = buildReminderMessage(event);

    for (const userId of memberMap.keys()) {
      if (votedIds.has(userId) || db.hasReminderAttempt(event.id, date.day, userId)) continue;

      try {
        const user = await client.users.fetch(userId);
        await user.send({ content });
      } catch (err) {
        console.warn(`[scheduler] Không gửi được nhắc vote sự kiện #${event.id} tới ${userId}: ${err.message}`);
      } finally {
        // Ghi nhận lần thử theo từng sự kiện để tránh lặp lại trong ngày.
        db.markReminderAttempt(event.id, date.day, userId, nowSec);
      }
    }
  }
}

export async function runScheduledTasks(client, db, nowSec = Math.floor(Date.now() / 1000)) {
  await remindUnvotedMembers(client, db, nowSec);

  const earlyCloseTypes = new Set(['bang-chien', 'scrim']);
  const dueEvents = [
    ...db.listDueToClose(nowSec + VOTE_CLOSE_BEFORE_START_SEC)
      .filter((event) => earlyCloseTypes.has(event.event_type)),
    ...db.listDueToClose(nowSec)
      .filter((event) => !earlyCloseTypes.has(event.event_type)),
  ];

  for (const event of dueEvents) {
    db.closeEvent(event.id);
    scheduleSheetSync(db, event.id);
    await refreshEventMessage(client, db, event.id);
  }

  db.deleteExpiredClosed(nowSec, AUTO_PURGE_CLOSED_AFTER_SEC);
}

/**
 * Đóng Bang chiến/Scrim trước giờ sự kiện 24 giờ, loại tự do đúng giờ bắt đầu,
 * rồi dọn dữ liệu cũ.
 * Trả về hàm dừng timer khi tắt bot.
 */
export function startScheduler(client, db) {
  let running = false;
  let refreshOpenMessagesAtStartup = true;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runScheduledTasks(client, db);
      if (refreshOpenMessagesAtStartup) {
        refreshOpenMessagesAtStartup = false;
        for (const event of db.listOpenEventMessages()) {
          await refreshEventMessage(client, db, event.id);
        }
      }
    } catch (err) {
      console.error('[scheduler]', err);
    } finally {
      running = false;
    }
  };

  tick();
  const timer = setInterval(tick, CHECK_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
}
