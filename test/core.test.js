import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLASSES, validateConfig } from '../config.js';
import { openDb } from '../src/db.js';
import { findClasses, getRoleIds, parseEmoji } from '../src/roles.js';
import { formatClock, formatEventTime, nextWeekdayInput, parseEventTime } from '../src/time.js';

// ---------- thời gian ----------
test('parseEventTime: 20:15 ICT = 13:15 UTC', () => {
  assert.equal(parseEventTime('03/12/2026 20:15'), Date.UTC(2026, 11, 3, 13, 15) / 1000);
});

test('parseEventTime: chấp nhận dấu . và -, một chữ số', () => {
  const expected = Date.UTC(2026, 0, 5, 12, 5) / 1000; // 19:05 ICT
  assert.equal(parseEventTime('5.1.2026 19:05'), expected);
  assert.equal(parseEventTime('05-01-2026 19:05'), expected);
});

test('parseEventTime: từ chối định dạng sai và ngày không có thật', () => {
  for (const bad of ['', 'abc', '31/02/2026 10:00', '03/13/2026 10:00', '03/12/2026 24:00', '03/12/2026 10:60', '03/12/26 10:00']) {
    assert.equal(parseEventTime(bad), null, bad);
  }
});

test('formatClock / formatEventTime theo ICT', () => {
  const ts = parseEventTime('03/12/2026 20:15');
  assert.equal(formatClock(ts), '20:15');
  assert.equal(formatEventTime(ts), '03/12/2026 20:15 ICT');
});

test('nextWeekdayInput: tính thứ 5 / thứ 7 gần nhất trong tương lai theo ICT', () => {
  // Thứ 5 10/12/2026 15:00 ICT -> thứ 5 tới là hôm nay 20:30, thứ 7 tới là 12/12 20:00
  const thuBefore = Date.UTC(2026, 11, 10, 8, 0); // 15:00 ICT
  assert.equal(nextWeekdayInput(4, 20, 30, thuBefore), '10/12/2026 20:30');
  assert.equal(nextWeekdayInput(6, 20, 0, thuBefore), '12/12/2026 20:00');

  // Thứ 5 10/12/2026 21:00 ICT -> đã qua 20:30 nên nhảy sang thứ 5 tuần sau 17/12
  const thuAfter = Date.UTC(2026, 11, 10, 14, 0); // 21:00 ICT
  assert.equal(nextWeekdayInput(4, 20, 30, thuAfter), '17/12/2026 20:30');
});

// ---------- role ----------
test('findClasses: trả về theo thứ tự config, không theo thứ tự role người dùng', () => {
  const classes = [
    { key: 'a', roleId: '1' },
    { key: 'b', roleId: '2' },
    { key: 'c', roleId: '3' },
  ];
  assert.deepEqual(
    findClasses(['3', '2', '999'], classes).map((c) => c.key),
    ['b', 'c'],
  );
  assert.deepEqual(findClasses(['999'], classes), []);
});

test('getRoleIds: hỗ trợ GuildMember (cache) và mảng thô', () => {
  assert.deepEqual(getRoleIds({ roles: ['1', '2'] }), ['1', '2']);
  assert.deepEqual(getRoleIds({ roles: { cache: new Map([['5', {}], ['6', {}]]) } }), ['5', '6']);
  assert.deepEqual(getRoleIds(null), []);
});

test('parseEmoji: unicode và emoji tùy chỉnh', () => {
  assert.equal(parseEmoji('💚'), '💚');
  assert.deepEqual(parseEmoji('<:abc:123456789012345678>'), {
    animated: false,
    name: 'abc',
    id: '123456789012345678',
  });
  assert.deepEqual(parseEmoji('<a:x:111111111111111111>'), {
    animated: true,
    name: 'x',
    id: '111111111111111111',
  });
});

test('validateConfig: báo class chưa có roleId thật, trùng key, group sai', () => {
  const problems = validateConfig([
    { key: 'a', roleId: 'abc', name: 'A', group: 'dps' },
    { key: 'a', roleId: '123456789012345678', name: 'B', group: 'xxx' },
  ]);
  assert.ok(problems.some((p) => p.includes('Trùng key')));
  assert.ok(problems.some((p) => p.includes('group không hợp lệ')));
  assert.ok(problems.some((p) => p.includes('chưa có roleId thật')));
  assert.deepEqual(validateConfig([{ key: 'a', roleId: '123456789012345678', name: 'A', group: 'tank' }]), []);
});

test('config mặc định: 8 class, đủ nhóm hợp lệ', () => {
  assert.equal(CLASSES.length, 8);
  assert.equal(CLASSES.find((c) => c.key === 'thiet-y').group, 'tank');
  assert.equal(CLASSES.find((c) => c.key === 'to-van').group, 'healer');
  assert.equal(CLASSES.filter((c) => c.group === 'dps').length, 6);
});

// ---------- cơ sở dữ liệu ----------
test('db: mỗi người một trạng thái, đổi thì bản ghi cũ mất', () => {
  const db = openDb(':memory:');
  const id = db.createEvent({ guildId: 'g', channelId: 'c', title: 'T', startTs: 1000 });
  db.upsertVote({ eventId: id, userId: 'u1', status: 'join', classKey: 'cuu-linh', name: 'A' });
  db.upsertVote({ eventId: id, userId: 'u1', status: 'absent', classKey: 'cuu-linh', name: 'A' });
  const votes = db.getVotes(id);
  assert.equal(votes.length, 1);
  assert.equal(votes[0].status, 'absent');
});

test('db: nhiều sự kiện song song không lẫn nhau', () => {
  const db = openDb(':memory:');
  const e1 = db.createEvent({ guildId: 'g', channelId: 'c', title: '1', startTs: 1 });
  const e2 = db.createEvent({ guildId: 'g', channelId: 'c', title: '2', startTs: 2 });
  db.upsertVote({ eventId: e1, userId: 'u', status: 'join', classKey: 'x', name: 'A' });
  db.upsertVote({ eventId: e2, userId: 'u', status: 'absent', classKey: null, name: 'A' });
  assert.equal(db.getVote(e1, 'u').status, 'join');
  assert.equal(db.getVote(e2, 'u').status, 'absent');
});

test('db: bấm lại cùng trạng thái không đổi thứ tự đăng ký', async () => {
  const db = openDb(':memory:');
  const id = db.createEvent({ guildId: 'g', channelId: 'c', title: 'T', startTs: 1 });
  db.upsertVote({ eventId: id, userId: 'a', status: 'join', classKey: 'k', name: 'A' });
  await new Promise((r) => setTimeout(r, 5));
  db.upsertVote({ eventId: id, userId: 'b', status: 'join', classKey: 'k', name: 'B' });
  await new Promise((r) => setTimeout(r, 5));
  db.upsertVote({ eventId: id, userId: 'a', status: 'join', classKey: 'k', name: 'A' });
  assert.deepEqual(db.getVotes(id).map((v) => v.user_id), ['a', 'b']);
});

test('db: updateEvent chỉ đổi trường được truyền, note=null xóa ghi chú', () => {
  const db = openDb(':memory:');
  const id = db.createEvent({ guildId: 'g', channelId: 'c', title: 'T', note: 'n', startTs: 5 });
  db.updateEvent(id, { title: 'T2' });
  let e = db.getEvent(id);
  assert.equal(e.title, 'T2');
  assert.equal(e.note, 'n');
  assert.equal(e.start_ts, 5);
  db.updateEvent(id, { note: null, startTs: 9 });
  e = db.getEvent(id);
  assert.equal(e.note, null);
  assert.equal(e.start_ts, 9);
  assert.equal(e.title, 'T2');
});

test('db: trạng thái không hợp lệ bị từ chối; xóa sự kiện xóa luôn vote', () => {
  const db = openDb(':memory:');
  const id = db.createEvent({ guildId: 'g', channelId: 'c', title: 'T', startTs: 1 });
  assert.throws(() => db.upsertVote({ eventId: id, userId: 'u', status: 'zzz', name: 'A' }));
  db.upsertVote({ eventId: id, userId: 'u', status: 'join', name: 'A' });
  db.deleteEvent(id);
  assert.equal(db.getVotes(id).length, 0);
});

test('db: listEvents lọc theo server và trạng thái', () => {
  const db = openDb(':memory:');
  const a = db.createEvent({ guildId: 'g1', channelId: 'c', title: 'A', startTs: 1 });
  db.createEvent({ guildId: 'g1', channelId: 'c', title: 'B', startTs: 2 });
  db.createEvent({ guildId: 'g2', channelId: 'c', title: 'C', startTs: 3 });
  db.closeEvent(a);
  assert.equal(db.listEvents('g1').length, 2);
  assert.deepEqual(db.listEvents('g1', { onlyOpen: true }).map((e) => e.title), ['B']);
});

test('db: deleteAllEvents xóa sạch và đặt lại ID về 1 khi bảng rỗng', () => {
  const db = openDb(':memory:');
  db.createEvent({ guildId: 'g1', channelId: 'c', title: 'A', startTs: 1 });
  db.createEvent({ guildId: 'g1', channelId: 'c', title: 'B', startTs: 2 });
  const res = db.deleteAllEvents('g1');
  assert.deepEqual(res, { deleted: 2, resetId: true });
  const nextId = db.createEvent({ guildId: 'g1', channelId: 'c', title: 'C', startTs: 3 });
  assert.equal(nextId, 1);
});

test('db: deleteExpiredClosed xóa sự kiện đã đóng quá 14 ngày', () => {
  const db = openDb(':memory:');
  const oldId = db.createEvent({ guildId: 'g1', channelId: 'c', title: 'Old', startTs: 100 });
  const newId = db.createEvent({ guildId: 'g1', channelId: 'c', title: 'New', startTs: 100 });
  const openId = db.createEvent({ guildId: 'g1', channelId: 'c', title: 'Open', startTs: 100 });
  const retention = 14 * 24 * 60 * 60;
  db.closeEvent(oldId, 1000);
  db.closeEvent(newId, 1000 + retention);
  const purged = db.deleteExpiredClosed(1000 + retention, retention);
  assert.equal(purged, 1);
  assert.equal(db.getEvent(oldId), undefined);
  assert.ok(db.getEvent(newId));
  assert.ok(db.getEvent(openId));
});
