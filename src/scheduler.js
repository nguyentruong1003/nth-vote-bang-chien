import { refreshEventMessage } from './refresh.js';
import { scheduleSheetSync } from './sheets.js';

export const AUTO_DELETE_AFTER_SEC = 60 * 60; // 1 giờ sau giờ bắt đầu sự kiện
export const AUTO_PURGE_CLOSED_AFTER_SEC = 14 * 24 * 60 * 60; // 14 ngày sau khi đóng sự kiện
const CHECK_INTERVAL_MS = 30_000; // kiểm tra mỗi 30 giây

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
