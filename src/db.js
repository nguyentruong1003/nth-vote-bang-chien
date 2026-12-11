import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

export const STATUSES = ['join', 'tentative', 'absent'];

/**
 * Mở (hoặc tạo) cơ sở dữ liệu SQLite và trả về các hàm truy vấn.
 * Dùng ':memory:' khi chạy test.
 */
export function openDb(file = './data/bot.db') {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id          INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id    TEXT    NOT NULL,
      channel_id  TEXT    NOT NULL,
      message_id  TEXT,
      title       TEXT    NOT NULL,
      note        TEXT,
      start_ts    INTEGER NOT NULL,
      closed      INTEGER NOT NULL DEFAULT 0,
      closed_at   INTEGER,
      event_type  TEXT,
      sheet_name  TEXT,
      created_by  TEXT,
      created_at  INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS votes (
      event_id  INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id   TEXT    NOT NULL,
      status    TEXT    NOT NULL,
      class_key TEXT,
      position  TEXT,
      name      TEXT    NOT NULL,
      voted_at  INTEGER NOT NULL,
      PRIMARY KEY (event_id, user_id)
    );
    CREATE TABLE IF NOT EXISTS reminder_recipients (
      event_id     INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      reminder_day TEXT    NOT NULL,
      user_id      TEXT    NOT NULL,
      attempted_at INTEGER NOT NULL,
      PRIMARY KEY (event_id, reminder_day, user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_events_guild ON events(guild_id, closed, start_ts);
  `);

  const eventCols = db.prepare('PRAGMA table_info(events)').all().map((c) => c.name);
  if (!eventCols.includes('closed_at')) {
    db.exec('ALTER TABLE events ADD COLUMN closed_at INTEGER');
  }
  if (!eventCols.includes('event_type')) {
    db.exec('ALTER TABLE events ADD COLUMN event_type TEXT');
  }
  if (!eventCols.includes('sheet_name')) {
    db.exec('ALTER TABLE events ADD COLUMN sheet_name TEXT');
  }
  const voteCols = db.prepare('PRAGMA table_info(votes)').all().map((c) => c.name);
  if (!voteCols.includes('position')) {
    db.exec('ALTER TABLE votes ADD COLUMN position TEXT');
  }
  const reminderCols = db.prepare('PRAGMA table_info(reminder_recipients)').all().map((c) => c.name);
  if (!reminderCols.includes('event_id')) {
    db.exec(`
      CREATE TABLE reminder_recipients_per_event (
        event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        reminder_day TEXT NOT NULL,
        user_id TEXT NOT NULL,
        attempted_at INTEGER NOT NULL,
        PRIMARY KEY (event_id, reminder_day, user_id)
      );
      INSERT OR IGNORE INTO reminder_recipients_per_event (event_id, reminder_day, user_id, attempted_at)
        SELECT e.id, r.reminder_day, r.user_id, r.attempted_at
        FROM reminder_recipients r CROSS JOIN events e
        WHERE e.closed = 0 AND e.event_type IN ('bang-chien', 'scrim');
      DROP TABLE reminder_recipients;
      ALTER TABLE reminder_recipients_per_event RENAME TO reminder_recipients;
    `);
  }

  const q = {
    insertEvent: db.prepare(`
      INSERT INTO events (guild_id, channel_id, title, note, start_ts, event_type, sheet_name, created_by, created_at)
      VALUES (@guildId, @channelId, @title, @note, @startTs, @eventType, @sheetName, @createdBy, @createdAt)`),
    setMessage: db.prepare('UPDATE events SET message_id = ? WHERE id = ?'),
    setSheetName: db.prepare('UPDATE events SET sheet_name = ? WHERE id = ?'),
    getEvent: db.prepare('SELECT * FROM events WHERE id = ?'),
    updateEvent: db.prepare(`
      UPDATE events SET
        title    = COALESCE(@title, title),
        note     = CASE WHEN @noteSet = 1 THEN @note ELSE note END,
        start_ts = COALESCE(@startTs, start_ts)
      WHERE id = @id`),
    closeEvent: db.prepare('UPDATE events SET closed = 1, closed_at = COALESCE(closed_at, ?) WHERE id = ?'),
    deleteEvent: db.prepare('DELETE FROM events WHERE id = ?'),
    deleteGuildEvents: db.prepare('DELETE FROM events WHERE guild_id = ?'),
    countAllEvents: db.prepare('SELECT COUNT(*) AS cnt FROM events'),
    resetEventSeq: db.prepare("DELETE FROM sqlite_sequence WHERE name = 'events'"),
    listAll: db.prepare(
      'SELECT * FROM events WHERE guild_id = ? ORDER BY closed ASC, start_ts DESC LIMIT ?',
    ),
    listOpen: db.prepare(
      'SELECT * FROM events WHERE guild_id = ? AND closed = 0 ORDER BY start_ts DESC LIMIT ?',
    ),
    listDueToClose: db.prepare('SELECT * FROM events WHERE closed = 0 AND start_ts <= ?'),
    listReminderEvents: db.prepare("SELECT * FROM events WHERE closed = 0 AND event_type IN ('bang-chien', 'scrim')"),
    hasOpenEventType: db.prepare('SELECT 1 FROM events WHERE guild_id = ? AND event_type = ? AND closed = 0 LIMIT 1'),
    listDueToDelete: db.prepare(
      'SELECT * FROM events WHERE message_id IS NOT NULL AND start_ts + ? <= ?',
    ),
    deleteExpiredClosed: db.prepare(
      'DELETE FROM events WHERE closed = 1 AND COALESCE(closed_at, start_ts) + ? <= ?',
    ),
    upsertVote: db.prepare(`
      INSERT INTO votes (event_id, user_id, status, class_key, position, name, voted_at)
      VALUES (@eventId, @userId, @status, @classKey, @position, @name, @votedAt)
      ON CONFLICT(event_id, user_id) DO UPDATE SET
        status    = excluded.status,
        class_key = excluded.class_key,
        position  = excluded.position,
        name      = excluded.name,
        voted_at  = CASE
          WHEN votes.status <> excluded.status
            OR IFNULL(votes.class_key, '') <> IFNULL(excluded.class_key, '')
            OR IFNULL(votes.position, '') <> IFNULL(excluded.position, '')
          THEN excluded.voted_at
          ELSE votes.voted_at
        END`),
    getVotes: db.prepare('SELECT * FROM votes WHERE event_id = ? ORDER BY voted_at ASC, rowid ASC'),
    getVote: db.prepare('SELECT * FROM votes WHERE event_id = ? AND user_id = ?'),
    hasReminderAttempt: db.prepare('SELECT 1 FROM reminder_recipients WHERE event_id = ? AND reminder_day = ? AND user_id = ?'),
    markReminderAttempt: db.prepare('INSERT OR IGNORE INTO reminder_recipients (event_id, reminder_day, user_id, attempted_at) VALUES (?, ?, ?, ?)'),
  };

  return {
    raw: db,
    close: () => db.close(),

    createEvent({
      guildId,
      channelId,
      title,
      note = null,
      startTs,
      eventType = 'custom',
      sheetName = null,
      createdBy = null,
    }) {
      const info = q.insertEvent.run({
        guildId,
        channelId,
        title,
        note,
        startTs,
        eventType,
        sheetName,
        createdBy,
        createdAt: Math.floor(Date.now() / 1000),
      });
      return Number(info.lastInsertRowid);
    },
    setMessage: (id, messageId) => q.setMessage.run(messageId, id),
    setSheetName: (id, sheetName) => q.setSheetName.run(sheetName, id),
    getEvent: (id) => q.getEvent.get(id),

    /** Chỉ các trường được truyền (khác undefined) mới bị thay đổi. note = null để xóa ghi chú. */
    updateEvent(id, { title, note, startTs } = {}) {
      q.updateEvent.run({
        id,
        title: title ?? null,
        noteSet: note === undefined ? 0 : 1,
        note: note ?? null,
        startTs: startTs ?? null,
      });
    },
    closeEvent: (id, nowSec = Math.floor(Date.now() / 1000)) => q.closeEvent.run(nowSec, id),
    deleteEvent: (id) => q.deleteEvent.run(id),
    deleteAllEvents: db.transaction((guildId) => {
      const info = q.deleteGuildEvents.run(guildId);
      const { cnt } = q.countAllEvents.get();
      let resetId = false;
      if (cnt === 0 && info.changes > 0) {
        q.resetEventSeq.run();
        resetId = true;
      }
      return { deleted: info.changes, resetId };
    }),
    listEvents(guildId, { onlyOpen = false, limit = 25 } = {}) {
      return (onlyOpen ? q.listOpen : q.listAll).all(guildId, limit);
    },
    listDueToClose: (nowSec) => q.listDueToClose.all(nowSec),
    listReminderEvents: () => q.listReminderEvents.all(),
    hasOpenEventType: (guildId, eventType) => Boolean(q.hasOpenEventType.get(guildId, eventType)),
    hasReminderAttempt: (eventId, day, userId) => Boolean(q.hasReminderAttempt.get(eventId, day, userId)),
    markReminderAttempt: (eventId, day, userId, at = Math.floor(Date.now() / 1000)) =>
      q.markReminderAttempt.run(eventId, day, userId, at),
    listDueToDelete: (nowSec, delaySec) => q.listDueToDelete.all(delaySec, nowSec),
    deleteExpiredClosed: (nowSec, retentionSec) => q.deleteExpiredClosed.run(retentionSec, nowSec).changes,

    upsertVote({ eventId, userId, status, classKey = null, position = null, name }) {
      if (!STATUSES.includes(status)) throw new Error(`Trạng thái không hợp lệ: ${status}`);
      q.upsertVote.run({ eventId, userId, status, classKey, position, name, votedAt: Date.now() });
    },
    getVotes: (eventId) => q.getVotes.all(eventId),
    getVote: (eventId, userId) => q.getVote.get(eventId, userId),
  };
}
