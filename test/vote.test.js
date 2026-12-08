import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CLASSES } from '../config.js';
import { data as eventCommand } from '../src/commands/event.js';
import { openDb } from '../src/db.js';
import { handleButton, handlePositionSelect, handleSelect } from '../src/vote.js';

const roleOf = (key) => CLASSES.find((c) => c.key === key).roleId;

/** Giả lập một interaction của discord.js để kiểm tra luồng xử lý. */
function fakeInteraction({ customId, roles = [], userId = 'u1', name = 'Tester', values, edits = [] }) {
  const calls = [];
  return {
    calls,
    customId,
    values,
    guildId: 'g',
    user: { id: userId, username: name },
    member: { displayName: name, roles },
    client: {
      channels: {
        fetch: async () => ({
          messages: { fetch: async () => ({ edit: async (o) => edits.push(o) }) },
        }),
      },
    },
    reply: async (o) => calls.push(['reply', o]),
    update: async (o) => calls.push(['update', o]),
  };
}

function setup() {
  const db = openDb(':memory:');
  const id = db.createEvent({ guildId: 'g', channelId: 'c', title: 'T', startTs: 1000 });
  db.setMessage(id, 'm1');
  return { db, id };
}

test('không có role nào khớp -> hiện menu vị trí; chọn xong mới lưu vào "Chưa xác định"', async () => {
  const { db, id } = setup();
  const edits = [];
  const i = fakeInteraction({ customId: `ev:${id}:join`, roles: ['role-khong-lien-quan'], edits });
  await handleButton(i, db);
  assert.equal(i.calls[0][0], 'reply');
  assert.equal(db.getVote(id, 'u1'), undefined);

  const posMenu = i.calls[0][1].components[0].toJSON().components[0];
  const pickPos = fakeInteraction({
    customId: posMenu.custom_id,
    roles: ['role-khong-lien-quan'],
    values: ['cong-tru'],
    edits,
  });
  await handlePositionSelect(pickPos, db);
  assert.equal(db.getVote(id, 'u1').class_key, 'unknown');
  assert.equal(db.getVote(id, 'u1').position, 'cong-tru');
  assert.equal(edits.length, 1);
});

test('đúng một role khớp -> hiện menu vị trí; chọn xong mới lưu class + vị trí', async () => {
  const { db, id } = setup();
  const roles = ['x', roleOf('huyet-ha'), 'y'];
  const edits = [];
  const i = fakeInteraction({ customId: `ev:${id}:join`, roles, edits });
  await handleButton(i, db);
  assert.equal(i.calls[0][0], 'reply');
  assert.equal(db.getVote(id, 'u1'), undefined);

  const posMenu = i.calls[0][1].components[0].toJSON().components[0];
  const pickPos = fakeInteraction({
    customId: posMenu.custom_id,
    roles,
    values: ['thu'],
    edits,
  });
  await handlePositionSelect(pickPos, db);
  const v = db.getVote(id, 'u1');
  assert.equal(v.class_key, 'huyet-ha');
  assert.equal(v.status, 'join');
  assert.equal(v.position, 'thu');
  assert.equal(v.name, 'Tester');
});

test('nhiều role khớp -> chọn class -> chuyển sang chọn vị trí -> lưu và sửa tin nhắn sự kiện', async () => {
  const { db, id } = setup();
  const roles = [roleOf('cuu-linh'), roleOf('thiet-y')];

  const click = fakeInteraction({ customId: `ev:${id}:join`, roles });
  await handleButton(click, db);
  assert.equal(click.calls[0][0], 'reply');
  const menu = click.calls[0][1].components[0].toJSON().components[0];
  // chỉ liệt kê đúng các class người dùng đang mang, theo thứ tự ưu tiên trong config
  assert.deepEqual(
    menu.options.map((o) => o.value),
    ['thiet-y', 'cuu-linh'],
  );
  assert.equal(db.getVote(id, 'u1'), undefined);

  const edits = [];
  const pickClass = fakeInteraction({ customId: menu.custom_id, roles, values: ['cuu-linh'], edits });
  await handleSelect(pickClass, db);
  assert.equal(db.getVote(id, 'u1'), undefined);
  assert.equal(pickClass.calls[0][0], 'update');

  const posMenu = pickClass.calls[0][1].components[0].toJSON().components[0];
  const pickPos = fakeInteraction({ customId: posMenu.custom_id, roles, values: ['tat-ca'], edits });
  await handlePositionSelect(pickPos, db);
  assert.equal(db.getVote(id, 'u1').class_key, 'cuu-linh');
  assert.equal(db.getVote(id, 'u1').position, 'tat-ca');
  assert.equal(edits.length, 1, 'tin nhắn sự kiện phải được cập nhật');
});

test('menu: chọn class mà người dùng không còn mang -> bị từ chối, không lưu', async () => {
  const { db, id } = setup();
  const i = fakeInteraction({
    customId: `evsel:${id}:join`,
    roles: [roleOf('cuu-linh')],
    values: ['thiet-y'],
  });
  await handleSelect(i, db);
  assert.equal(db.getVote(id, 'u1'), undefined);
});

test('Vắng mặt: không hỏi menu dù nhiều role, lấy class ưu tiên cao nhất; không role -> null', async () => {
  const { db, id } = setup();
  const many = fakeInteraction({
    customId: `ev:${id}:absent`,
    roles: [roleOf('cuu-linh'), roleOf('thiet-y')],
    userId: 'u1',
  });
  await handleButton(many, db);
  assert.equal(many.calls[0][0], 'update');
  assert.equal(db.getVote(id, 'u1').class_key, 'thiet-y');

  const none = fakeInteraction({ customId: `ev:${id}:absent`, roles: [], userId: 'u2' });
  await handleButton(none, db);
  assert.equal(db.getVote(id, 'u2').class_key, null);
});

test('đổi trạng thái: bản ghi cũ bị thay thế', async () => {
  const { db, id } = setup();
  const roles = [roleOf('toai-mong')];
  const p1 = fakeInteraction({ customId: `evpos:${id}:join:toai-mong`, roles, values: ['cong-tru'] });
  await handlePositionSelect(p1, db);
  await handleButton(fakeInteraction({ customId: `ev:${id}:tentative`, roles }), db);
  assert.equal(db.getVote(id, 'u1').status, 'tentative');
  assert.equal(db.getVote(id, 'u1').position, null);
  await handleButton(fakeInteraction({ customId: `ev:${id}:absent`, roles }), db);
  assert.equal(db.getVotes(id).length, 1);
  assert.equal(db.getVote(id, 'u1').status, 'absent');
});

test('sự kiện đã đóng / không tồn tại / sai server -> từ chối, không lưu', async () => {
  const { db, id } = setup();
  db.closeEvent(id);
  const closed = fakeInteraction({ customId: `ev:${id}:join`, roles: [] });
  await handleButton(closed, db);
  assert.equal(closed.calls[0][0], 'reply');
  assert.match(closed.calls[0][1].content, /đã đóng/);
  assert.equal(db.getVote(id, 'u1'), undefined);

  const missing = fakeInteraction({ customId: 'ev:9999:join', roles: [] });
  await handleButton(missing, db);
  assert.match(missing.calls[0][1].content, /không còn tồn tại/);

  const { db: db2, id: id2 } = setup();
  const other = fakeInteraction({ customId: `ev:${id2}:join`, roles: [] });
  other.guildId = 'server-khac';
  await handleButton(other, db2);
  assert.match(other.calls[0][1].content, /không thuộc server/);
});

test('customId sai định dạng bị bỏ qua, không văng lỗi', async () => {
  const { db } = setup();
  const i = fakeInteraction({ customId: 'ev:abc:hack', roles: [] });
  await handleButton(i, db);
  assert.equal(i.calls.length, 0);
});

test('định nghĩa lệnh /event hợp lệ (create, edit, close) và toJSON không lỗi', () => {
  const json = eventCommand.toJSON();
  assert.equal(json.name, 'event');
  assert.deepEqual(
    json.options.map((o) => o.name),
    ['create', 'edit', 'close'],
  );
  const create = json.options.find((o) => o.name === 'create');
  assert.deepEqual(
    create.options.map((o) => o.name),
    ['title', 'time', 'note', 'channel'],
  );
  assert.ok(json.options.find((o) => o.name === 'edit').options[0].autocomplete);
});
