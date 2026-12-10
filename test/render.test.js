import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLASSES } from '../config.js';
import { buildEventMessage, embedSize } from '../src/render.js';

const event = (extra = {}) => ({
  id: 7,
  title: 'Bang chiến',
  note: 'Tập trung lúc 19:45',
  start_ts: Date.UTC(2026, 11, 3, 13, 15) / 1000,
  closed: 0,
  ...extra,
});

let n = 0;
const vote = (status, classKey, name = `Người ${++n}`) => ({
  status,
  class_key: classKey,
  name,
});

const field = (json, startsWith) => json.fields.find((f) => f.name.startsWith(startsWith));

test('render: thống kê Tank/DPS/Healer chỉ tính người có class, "Chưa xác định" tách riêng', () => {
  const votes = [
    vote('join', 'thiet-y'),
    vote('join', 'thiet-y'),
    vote('join', 'to-van'),
    vote('join', 'cuu-linh'),
    vote('join', 'huyen-co'),
    vote('join', 'unknown'),
    vote('tentative', 'unknown'),
    vote('absent', null),
  ];
  const json = buildEventMessage(event(), votes).embeds[0].toJSON();

  assert.equal(field(json, '🛡️ Tank').value, '**2**');
  assert.equal(field(json, '⚔️ DPS').value, '**2**');
  assert.equal(field(json, '💚 Healer').value, '**1**');
  assert.equal(field(json, '👥 Tham gia').name, '👥 Tham gia (6)');
  assert.ok(field(json, '❔ Chưa xác định (1)'));
  assert.ok(field(json, '❔ Chưa biết (1)'));
  assert.ok(field(json, '❌ Vắng mặt (1)'));
});

test('render: hiển thị đủ 8 class kể cả class 0 người, giữ thứ tự config', () => {
  const json = buildEventMessage(event(), [vote('join', 'to-van')]).embeds[0].toJSON();
  const names = json.fields
    .filter((f) => CLASSES.some((c) => f.name.startsWith(`${c.emoji} ${c.name}`)))
    .map((f) => f.name);
  assert.deepEqual(
    names,
    CLASSES.map((c) => `${c.emoji} ${c.name} (${c.key === 'to-van' ? 1 : 0})`),
  );
});

test('render: 3 field mỗi hàng (2 thời gian + 3 thống kê + 8 class = 13 inline)', () => {
  const json = buildEventMessage(event(), []).embeds[0].toJSON();
  assert.equal(json.fields.filter((f) => f.inline).length, 13);
  assert.ok(json.fields.length <= 25);
});

test('render: tên chứa markdown/ký tự lạ không làm vỡ bảng', () => {
  const votes = [
    vote('join', 'to-van', '**đậm** _nghiêng_ ||ab||'),
    vote('join', 'to-van', '土・LongJin'),
    vote('join', 'to-van', 'Tên rất dài vượt quá hai mươi bốn ký tự chắc chắn bị cắt'),
  ];
  const json = buildEventMessage(event(), votes).embeds[0].toJSON();
  const v = field(json, '💚 Tố Vấn').value;
  assert.ok(v.includes('\\*\\*đậm\\*\\*'), 'markdown phải được escape');
  assert.ok(v.includes('\\|\\|ab\\|\\|'), 'spoiler phải được escape');
  assert.ok(v.includes('土・LongJin'), 'ký tự CJK giữ nguyên');
  assert.ok(v.includes('…'), 'tên quá dài phải bị cắt');
  assert.ok(!v.includes('chắc chắn bị cắt'));
});

test('render: 80 người vote + 100 người vắng vẫn nằm trong giới hạn Discord', () => {
  const votes = [];
  for (let i = 0; i < 80; i++) {
    const c = CLASSES[i % CLASSES.length];
    votes.push(vote('join', c.key, `Tên khá dài của người số ${i} aaaaaaaaaaaa`));
  }
  for (let i = 0; i < 100; i++) votes.push(vote('absent', 'cuu-linh', `Vắng người số ${i} bbbbbbbbbbbbbbbbbb`));
  const msg = buildEventMessage(event(), votes);
  const json = msg.embeds[0].toJSON();
  assert.ok(embedSize(json) <= 6000, `embed ${embedSize(json)} ký tự`);
  assert.ok(json.fields.length <= 25);
  for (const f of json.fields) {
    assert.ok(f.value.length <= 1024, `${f.name}: ${f.value.length}`);
    assert.ok(f.value.length > 0 && f.name.length > 0 && f.name.length <= 256);
  }
});

test('render: embed quá lớn được thu hẹp, có "…và N người nữa"', () => {
  const votes = [];
  for (let i = 0; i < 400; i++) votes.push(vote('absent', 'cuu-linh', `Người vắng số ${i} cccccccccccc`));
  const json = buildEventMessage(event(), votes).embeds[0].toJSON();
  assert.ok(embedSize(json) <= 6000);
  assert.ok(field(json, '❌ Vắng mặt (400)').value.includes('người nữa'));
});

test('render: sự kiện đóng -> nút bị khóa, tiêu đề ghi đã đóng', () => {
  const msg = buildEventMessage(event({ closed: 1 }), []);
  const row = msg.components[0].toJSON();
  assert.equal(row.components.length, 3);
  assert.ok(row.components.every((b) => b.disabled === true));
  assert.ok(msg.embeds[0].toJSON().title.includes('đã đóng'));
});

test('render: nút mở có customId đúng định dạng ev:<id>:<hành động>', () => {
  const row = buildEventMessage(event(), []).components[0].toJSON();
  assert.deepEqual(
    row.components.map((b) => b.custom_id),
    ['ev:7:join', 'ev:7:tentative', 'ev:7:absent'],
  );
  assert.ok(row.components.every((b) => !b.disabled));
});

test('render: ghi chú rỗng thì không có description; nhắc role ở cuối embed; sự kiện đóng hiện kênh báo đột xuất', () => {
  const openJson = buildEventMessage(event({ note: null }), [vote('join', 'class-da-xoa')], {
    roleChannelId: '111222333444555666',
  }).embeds[0].toJSON();
  assert.equal(openJson.description, undefined);
  assert.ok(openJson.fields.at(-1).value.includes('<#111222333444555666>'));
  assert.ok(field(openJson, '❔ Chưa xác định (1)'));

  const closedJson = buildEventMessage(event({ closed: 1 }), [], {
    reportChannelId: '999888777666555444',
  }).embeds[0].toJSON();
  assert.ok(closedJson.description.includes('<#999888777666555444>'));
  assert.ok(closedJson.fields.at(-1).value.includes('Vui lòng cập nhật role'));
});

test('render: sự kiện Bang chiến và Scrim hiện danh sách IGN những người chưa vote trước dòng nhắc role', () => {
  const memberMap = new Map([
    ['u1', { discordName: 'A', ign: 'IGN_A', className: 'Tố Vấn' }],
    ['u2', { discordName: 'B', ign: 'IGN_B', className: 'Thiết Y' }],
    ['u3', { discordName: 'C', ign: 'IGN_C', className: 'Cửu Linh' }],
  ]);
  const votes = [{ user_id: 'u1', status: 'join', class_key: 'to-van', name: 'A' }];
  for (const preset of [
    { event_type: 'bang-chien', title: 'ĐĂNG KÍ BANG CHIẾN CUỐI TUẦN' },
    { event_type: 'scrim', title: 'Scrim 60v60 cố định tối thứ 5 hàng tuần' },
  ]) {
    const json = buildEventMessage(event(preset), votes, { memberMap }).embeds[0].toJSON();
    const notVotedField = field(json, 'Những người chưa vote (2)');
    assert.ok(notVotedField);
    assert.equal(notVotedField.value, 'IGN_B, IGN_C');
    assert.equal(json.fields.at(-2).name, 'Những người chưa vote (2)');
  }
});
