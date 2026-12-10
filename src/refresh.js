import { buildEventMessage, shouldShowNotVoted } from './render.js';
import { fetchMemberMap } from './sheets.js';

/**
 * Dựng lại tin nhắn sự kiện từ DB và sửa tin nhắn đó trên Discord.
 * Trả về true nếu sửa được, false nếu không tìm thấy tin nhắn (bị xóa, bot mất quyền...).
 */
export async function refreshEventMessage(client, db, eventId) {
  const event = db.getEvent(eventId);
  if (!event?.message_id) return false;
  try {
    const memberMap = shouldShowNotVoted(event) ? await fetchMemberMap() : null;
    const channel = await client.channels.fetch(event.channel_id);
    const message = await channel.messages.fetch(event.message_id);
    await message.edit(buildEventMessage(event, db.getVotes(eventId), { memberMap }));
    return true;
  } catch (err) {
    console.warn(`[refresh] Không sửa được tin nhắn của sự kiện #${eventId}: ${err.message}`);
    return false;
  }
}
