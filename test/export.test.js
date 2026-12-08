import assert from 'node:assert/strict';
import { test } from 'node:test';
import { UNKNOWN } from '../config.js';
import { buildEventCsv, parseCsv, parseMemberSheet, toCsvUrl } from '../src/export.js';

test('toCsvUrl: chuyển đổi các dạng link Google Sheets sang link CSV', () => {
  assert.equal(
    toCsvUrl('https://docs.google.com/spreadsheets/d/abc123_XYZ/edit?gid=456#gid=456'),
    'https://docs.google.com/spreadsheets/d/abc123_XYZ/export?format=csv&gid=456',
  );
  assert.equal(
    toCsvUrl('https://docs.google.com/spreadsheets/d/abc123_XYZ/edit?usp=sharing'),
    'https://docs.google.com/spreadsheets/d/abc123_XYZ/export?format=csv',
  );
  assert.equal(toCsvUrl(''), null);
});

test('parseMemberSheet: đọc từ row 5 (row 4 là header), lấy IGN, lưu phái, Discord ID', () => {
  const csv = [
    'Guild Member List,,,,',
    ',,,,',
    ',,,,',
    'STT,Tên Discord,Tên Ingame,Lưu phái,Discord ID',
    '1,UserA,IngameA,Tố Vấn,111',
    '2,"User, B",IngameB,Thiết Y,222',
    '3,NoId,IngameC,Cửu Linh,',
  ].join('\n');

  const map = parseMemberSheet(csv);
  assert.equal(map.size, 2);
  assert.deepEqual(map.get('111'), {
    discordName: 'UserA',
    ign: 'IngameA',
    className: 'Tố Vấn',
  });
  assert.deepEqual(map.get('222'), {
    discordName: 'User, B',
    ign: 'IngameB',
    className: 'Thiết Y',
  });
});

test('buildEventCsv: chỉ lấy join, sort theo lưu phái, đánh dấu Không khi không khớp sheet', () => {
  const votes = [
    { user_id: '2', name: 'Bob', status: 'join', class_key: 'thiet-y', position: 'thu' },
    { user_id: '1', name: 'Alice', status: 'join', class_key: 'to-van', position: 'cong-tru' },
    { user_id: '3', name: 'Charlie', status: 'join', class_key: 'unknown', position: 'tat-ca' },
    { user_id: '4', name: 'Dave', status: 'absent', class_key: 'to-van', position: null },
  ];
  const memberMap = new Map([
    ['1', { discordName: 'Alice', ign: 'IGN_Alice', className: 'tố vấn' }],
    ['2', { discordName: 'Bob', ign: 'IGN_Bob', className: 'Cửu Linh' }],
  ]);

  const csv = buildEventCsv(votes, memberMap);
  const rows = parseCsv(csv);
  assert.deepEqual(rows[0], ['STT', 'Tên Discord', 'IGN', 'Lưu phái đăng ký', 'Vị trí mong muốn', 'Lưu phái khớp']);
  // Thứ tự trong config: Tố Vấn -> Thiết Y -> Lưu phái chưa xác định; Dave (absent) bị loại
  assert.equal(rows.length, 4);
  assert.deepEqual(rows[1], ['1', 'Alice', 'IGN_Alice', 'Tố Vấn', 'Công Trụ', '']);
  assert.deepEqual(rows[2], ['2', 'Bob', 'IGN_Bob', 'Thiết Y', 'Thủ', 'Không']);
  assert.deepEqual(rows[3], ['3', 'Charlie', '-', UNKNOWN.name, 'Tất cả vị trí', '-']);
});
