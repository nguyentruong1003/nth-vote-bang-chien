import assert from 'node:assert/strict';
import { test } from 'node:test';
import { POSITIONS, UNKNOWN } from '../config.js';
import {
  buildEventSheetValues,
  extractSpreadsheetId,
  parseMemberRows,
  resolveSheetTitle,
  sanitizeSheetTitle,
} from '../src/sheets.js';

test('extractSpreadsheetId: lấy ID từ link Google Sheets', () => {
  assert.equal(
    extractSpreadsheetId('https://docs.google.com/spreadsheets/d/abc123_XYZ/edit?gid=456#gid=456'),
    'abc123_XYZ',
  );
  assert.equal(extractSpreadsheetId(''), null);
});

test('sanitizeSheetTitle & resolveSheetTitle: không bao giờ ghi đè lên tab Data', () => {
  assert.equal(sanitizeSheetTitle('#5 Bang chiến 13/12: Tối [T7]'), '#5 Bang chiến 13-12- Tối -T7-');
  assert.equal(resolveSheetTitle({ id: 9, title: 'Data', sheet_name: 'Data' }), '#9 Data');
});

test('parseMemberRows: đọc từ vùng A5:E (IGN, lưu phái, Discord ID)', () => {
  const rows = [
    ['1', 'UserA', 'IngameA', 'Tố Vấn', '111'],
    ['2', 'User, B', 'IngameB', 'Thiết Y', '222'],
    ['3', 'NoId', 'IngameC', 'Cửu Linh', ''],
  ];

  const map = parseMemberRows(rows);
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

test('buildEventSheetValues: dựng bảng 7 cột, có Discord ID ở B và Lưu phái (Data) ở G', () => {
  const event = {
    id: 1,
    title: 'ĐĂNG KÍ BANG CHIẾN CUỐI TUẦN',
    closed: 0,
    start_ts: Date.UTC(2026, 11, 12, 13, 0) / 1000,
    note: 'Tập trung sớm',
  };
  const votes = [
    { user_id: '222', name: 'Bob', status: 'join', class_key: 'thiet-y', position: 'thu' },
    { user_id: '111', name: 'Alice', status: 'join', class_key: 'to-van', position: 'cong-tru' },
    { user_id: '333', name: 'Charlie', status: 'join', class_key: 'unknown', position: 'tat-ca' },
    { user_id: '444', name: 'Dave', status: 'absent', class_key: 'to-van', position: null },
  ];
  const memberMap = new Map([
    ['111', { discordName: 'Alice', ign: 'IGN_Alice', className: 'Tố Vấn' }],
    ['222', { discordName: 'Bob', ign: 'IGN_Bob', className: 'Cửu Linh' }],
  ]);

  const values = buildEventSheetValues(event, votes, memberMap);
  assert.equal(values[0][0], 'ĐĂNG KÍ BANG CHIẾN CUỐI TUẦN');
  assert.equal(values[0][1], 'Đang mở');
  assert.deepEqual(values[2], [
    'STT',
    'Discord ID',
    'Tên Discord',
    'IGN',
    'Lưu phái đăng ký',
    'Vị trí mong muốn',
    'Lưu phái (Data)',
  ]);
  assert.equal(values.length, 6);
  assert.deepEqual(values[3], [1, '111', 'Alice', 'IGN_Alice', 'Tố Vấn', POSITIONS[0].label, 'Tố Vấn']);
  assert.deepEqual(values[4], [2, '222', 'Bob', 'IGN_Bob', 'Thiết Y', POSITIONS[2].label, 'Cửu Linh']);
  assert.deepEqual(values[5], [3, '333', 'Charlie', '-', UNKNOWN.name, POSITIONS[3].label, '-']);
});
