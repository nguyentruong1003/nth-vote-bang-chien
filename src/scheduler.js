import { refreshEventMessage } from './refresh.js';
import { fetchMemberMap, hasGoogleSheetConfig, scheduleSheetSync } from './sheets.js';
import { TZ_OFFSET_MINUTES } from '../config.js';

export const AUTO_DELETE_AFTER_SEC = 60 * 60; // 1 giờ sau giờ bắt đầu sự kiện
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
    const link = event.message_id
      ? `https://discord.com/channels/${event.guild_id}/${event.channel_id}/${event.message_id}`
      : `<#${event.channel_id}>`;
    const kind = event.event_type === 'bang-chien' ? 'Bang chiến' : 'Scrim';
    const content = [
      '📢 **NHẮC NHỞ ĐĂNG KÝ**',
      `Hệ thống ghi nhận bạn vẫn chưa đăng ký trạng thái tham gia **${kind}**. Hãy mở Discord để đăng ký trạng thái, giúp đội ngũ Leaders nắm bắt quân số và sắp xếp đội hình nhé!`,
      `🔗 ${link}`,
      '_Tin nhắn tự động gửi đến những người chưa vote. Nếu bạn vừa đăng ký, vui lòng bỏ qua._',
    ].join('\n\n');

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

async function deleteEventMessage(client, db, event) {
  try {
    const channel = await client.channels.fetch(event.channel_id);
    const message = await channel.messages.fetch(event.message_id);
    await message.delete();
    db.setMessage(event.id, null);
  } catch (err) {
    // 10008 = Unknown Message, 10003 = Unknown Channel -> coi như đã xóa
    if (err?.code === 10008 || err?.code === 10003) {
      db.setMessage(event.id, null);
      return;
    }
    console.warn(`[scheduler] Không xóa được tin nhắn sự kiện #${event.id}: ${err.message}`);
  }
}

export async function runScheduledTasks(client, db, nowSec = Math.floor(Date.now() / 1000)) {
  await remindUnvotedMembers(client, db, nowSec);

  for (const event of db.listDueToClose(nowSec)) {
    db.closeEvent(event.id);
    scheduleSheetSync(db, event.id);
    if (event.start_ts + AUTO_DELETE_AFTER_SEC > nowSec) {
      await refreshEventMessage(client, db, event.id);
    }
  }

  for (const event of db.listDueToDelete(nowSec, AUTO_DELETE_AFTER_SEC)) {
    await deleteEventMessage(client, db, event);
  }

  db.deleteExpiredClosed(nowSec, AUTO_PURGE_CLOSED_AFTER_SEC);
}

/**
 * Bắt đầu vòng lặp kiểm tra đóng sự kiện đúng giờ và xóa tin nhắn sau 1 giờ.
 * Trả về hàm dừng timer khi tắt bot.
 */
export function startScheduler(client, db) {
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      await runScheduledTasks(client, db);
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
