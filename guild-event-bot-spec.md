# Guild Event Bot — Tài liệu đặc tả (SPEC)

Phiên bản: 1.0 · Ngày: 07/12/2026
Trạng thái: đã cài đặt, 33 test tự động đạt, chưa chạy thử với Discord thật.

---

## 1. Mục đích

Bot Discord để đăng ký tham gia sự kiện của bang hội, kiểu Raid-Helper. Mỗi sự kiện là một tin nhắn có nút bấm. Bot tự xếp người tham gia vào class theo **role Discord** của họ, bỏ qua các role không liên quan, và thống kê Tank / DPS / Healer.

Tài liệu tham khảo ban đầu: ảnh bảng đăng ký sự kiện có phần ghi chú, ngày giờ, tổng số người, thống kê Tank/DPS/Healer, danh sách theo class chia 3 cột, và các mục Late / Tentative / Absence.

## 2. Các quyết định đã chốt

| # | Nội dung | Quyết định |
|---|---|---|
| 1 | Loại vote | Chọn **một** trạng thái; chọn cái khác thì cái cũ mất |
| 2 | Tính công khai | Công khai: ai xem được kênh đăng sự kiện thì xem được danh sách |
| 3 | Người có nhiều role | Lấy role **đầu tiên khớp** theo thứ tự trong `config.js`. Nếu có từ 2 class trở lên thì hiện menu cho người dùng chọn (chỉ liệt kê class họ đang mang) |
| 4 | Người không có role nào khớp | Vào nhóm **"Chưa xác định"**, không tính vào Tank/DPS/Healer |
| 5 | Nhóm Tank/DPS/Healer | Gán theo class: Thiết Y = Tank, Tố Vấn = Healer, các class còn lại = DPS |
| 6 | Nhiều sự kiện cùng lúc | Có. Mỗi sự kiện là một lệnh và một tin nhắn riêng |
| 7 | Sửa sự kiện sau khi đăng | Có (`/event edit`) |
| 8 | Đổi trạng thái sau khi vote | Có, tới khi sự kiện bị đóng |
| 9 | Khóa vote trước giờ sự kiện | **Không** (đã bỏ quy tắc "khóa 1 giờ trước") |
| 10 | Nhắc trước giờ | Không cần |
| 11 | Số thứ tự đứng trước tên (như trong ảnh) | Không cần |
| 12 | Người chưa phản hồi | Không quản lý |
| 13 | Múi giờ nhập giờ sự kiện | ICT (UTC+7), đổi được trong `config.js` |
| 14 | Công nghệ | Node.js 20+, discord.js v14, SQLite |

## 3. Ngoài phạm vi (chưa làm)

- Mở lại sự kiện đã đóng.
- Hạn chót vote tự động, nhắc giờ, tự đóng khi tới giờ.
- Danh sách thành viên cố định (roster) và số thứ tự.
- Xuất danh sách ra file, thống kê lịch sử tham gia.
- Tự cập nhật class khi người dùng đổi role (cần Server Members Intent).
- Giao diện web quản trị.
- Chạy nhiều tiến trình bot cùng lúc trên một cơ sở dữ liệu.

## 4. Kiến trúc

- Một tiến trình Node.js kết nối Discord qua gateway, chỉ dùng intent `Guilds`. **Không cần** Server Members Intent vì role của người bấm đã đi kèm trong mỗi lần tương tác.
- Dữ liệu lưu trong một file SQLite (`better-sqlite3`, chế độ WAL).
- Trạng thái nằm hoàn toàn trong DB và trong `customId` của nút, nên khởi động lại bot thì các nút cũ vẫn hoạt động.
- Tin nhắn sự kiện luôn được dựng lại từ DB mỗi lần có thay đổi, không chắp vá nội dung cũ.

### Cấu trúc thư mục

```
guild-bot/
├─ config.js              Cấu hình: múi giờ, nhóm, danh sách class (role → class → nhóm), role quản lý
├─ .env / .env.example    DISCORD_TOKEN, CLIENT_ID, GUILD_ID, DB_PATH
├─ package.json
├─ README.md              Hướng dẫn cài đặt và dùng
├─ src/
│  ├─ index.js            Khởi động bot, điều hướng interaction, xử lý lỗi, tắt an toàn
│  ├─ deploy-commands.js  Đăng ký lệnh /event với Discord
│  ├─ db.js               Schema SQLite và các hàm truy vấn
│  ├─ roles.js            Lấy role ID, tìm class khớp, tên hiển thị, đổi emoji
│  ├─ time.js             Đọc giờ nhập vào, định dạng giờ theo múi giờ cấu hình
│  ├─ render.js           Dựng embed và nút bấm của sự kiện
│  ├─ refresh.js          Sửa lại tin nhắn sự kiện trên Discord từ dữ liệu trong DB
│  ├─ vote.js             Xử lý nút bấm và menu chọn class
│  └─ commands/event.js   Định nghĩa và xử lý /event create | edit | close
└─ test/                  33 test tự động (node --test)
```

## 5. Cấu hình

### 5.1 `config.js`

- `TZ_OFFSET_MINUTES`, `TZ_LABEL`: múi giờ dùng khi nhập giờ và khi hiển thị giờ kèm nhãn (mặc định 420, "ICT").
- `GROUPS`: ba nhóm `tank`, `dps`, `healer` kèm emoji và nhãn.
- `CLASSES`: mảng các class. **Thứ tự trong mảng vừa là độ ưu tiên khi xếp class vừa là thứ tự hiển thị các cột.** Mỗi phần tử gồm:
  - `key`: mã nội bộ, không trùng, không đổi sau khi đã có dữ liệu.
  - `roleId`: ID role Discord.
  - `name`: tên hiển thị.
  - `emoji`: emoji Unicode hoặc emoji server dạng `<:ten:ID>`.
  - `group`: `tank`, `dps` hoặc `healer`.
- `UNKNOWN`: nhóm "Chưa xác định" (key `unknown`).
- `MANAGER_ROLE_IDS`: role được phép dùng `/event` ngoài những người có quyền Manage Server.
- `validateConfig()`: kiểm tra trùng key, trùng role, group sai, role ID chưa thay, tối đa 15 class. Bot in cảnh báo khi khởi động.

Tám class mặc định (theo ảnh mẫu): Tố Vấn (healer), Thiết Y (tank), Thần Tương, Cửu Linh, Huyết Hà, Toái Mộng, Long Ngâm, Huyền Cơ (dps). Role ID là giá trị giữ chỗ, người dùng phải thay bằng ID thật.

### 5.2 `.env`

| Biến | Ý nghĩa |
|---|---|
| `DISCORD_TOKEN` | Token bot (bắt buộc) |
| `CLIENT_ID` | Application ID (bắt buộc khi đăng ký lệnh) |
| `GUILD_ID` | ID server; có thì lệnh hiện ngay, để trống thì đăng ký toàn cục (có thể mất tới ~1 giờ) |
| `DB_PATH` | Đường dẫn file SQLite, mặc định `./data/bot.db` |

## 6. Mô hình dữ liệu

```
events
  id INTEGER PK AUTOINCREMENT
  guild_id TEXT, channel_id TEXT, message_id TEXT (null cho tới khi gửi được tin nhắn)
  title TEXT, note TEXT (null = không có ghi chú)
  start_ts INTEGER   -- unix timestamp, giây
  closed INTEGER     -- 0 / 1
  created_by TEXT, created_at INTEGER

votes
  event_id INTEGER  -> events.id  (ON DELETE CASCADE)
  user_id TEXT
  status TEXT       -- join | late | tentative | absent
  class_key TEXT    -- key class, 'unknown', hoặc null
  name TEXT         -- tên hiển thị tại lúc bấm
  voted_at INTEGER  -- mili giây
  PRIMARY KEY (event_id, user_id)
```

Quy tắc:

- Khóa chính `(event_id, user_id)` kết hợp `INSERT ... ON CONFLICT DO UPDATE` bảo đảm mỗi người một trạng thái; đổi trạng thái là thay bản ghi cũ.
- `voted_at` chỉ đổi khi trạng thái hoặc class thay đổi. Bấm lại đúng nút cũ không làm đổi thứ tự trong danh sách. Danh sách trong mỗi class xếp theo thứ tự đăng ký.
- `class_key = null` chỉ xảy ra với Absence khi người đó không có role nào khớp.
- Vote có `class_key` không còn trong config được coi như "Chưa xác định".

## 7. Lệnh

Chỉ dùng được trong server. Người dùng được phép: có quyền **Manage Server**, hoặc mang một role trong `MANAGER_ROLE_IDS`. Khi `MANAGER_ROLE_IDS` để trống, lệnh bị ẩn với người không có quyền Manage Server.

### `/event create`

| Tham số | Bắt buộc | Mô tả |
|---|---|---|
| `title` | có | Tối đa 100 ký tự |
| `time` | có | `dd/mm/yyyy HH:mm` theo ICT, ví dụ `03/12/2026 19:45`. Chấp nhận dấu `/`, `.`, `-`. Từ chối ngày không có thật (31/02), năm ngoài 2000–2100 |
| `note` | không | Tối đa 500 ký tự, hiện phía trên bảng |
| `channel` | không | Kênh văn bản hoặc kênh thông báo; mặc định là kênh đang gõ lệnh |

Kết quả: tạo bản ghi, gửi tin nhắn sự kiện vào kênh, lưu `message_id`, trả lời riêng cho người gõ lệnh kèm link. Nếu gửi tin nhắn thất bại (thiếu quyền) thì xóa bản ghi và báo lỗi.

### `/event edit`

Chọn `event` từ danh sách gợi ý (gồm cả sự kiện đã đóng), rồi nhập ít nhất một trong `title`, `time`, `note`. Gõ `-` ở `note` để xóa ghi chú. Chỉ trường được nhập mới thay đổi. Tin nhắn trên Discord được cập nhật lại.

### `/event close`

Chọn `event` từ danh sách gợi ý (chỉ sự kiện đang mở). Đóng sự kiện: các nút bị khóa, tiêu đề thêm "🔒 (đã đóng)", màu embed chuyển xám. Không có lệnh mở lại.

Danh sách gợi ý hiển thị tối đa 25 sự kiện của server hiện tại dạng `#id · tiêu đề · giờ`, lọc theo nội dung đang gõ.

## 8. Luồng người dùng bấm nút

Nút có `customId = ev:<eventId>:<hành động>` với hành động là `join`, `late`, `tentative` hoặc `absent`.

1. Kiểm tra sự kiện: không tồn tại / đã đóng / thuộc server khác thì trả lời riêng người bấm một thông báo và dừng.
2. Lấy role của người bấm từ chính tương tác, rồi tìm các class khớp theo thứ tự trong `config.js`.
3. **Absence**: không hỏi menu. Lưu class đầu tiên khớp, hoặc `null` nếu không khớp.
4. **Join / Late / Tentative**:
   - 0 class khớp: lưu `unknown`.
   - 1 class khớp: lưu class đó.
   - từ 2 class trở lên: hiện menu chọn (chỉ người bấm thấy), `customId = evsel:<eventId>:<hành động>`. Chưa lưu gì cho tới khi chọn xong.
5. Sau khi lưu, cập nhật tin nhắn sự kiện: với nút bấm thì phản hồi trực tiếp bằng nội dung mới; với menu thì sửa tin nhắn sự kiện qua kênh.
6. Khi xử lý menu, bot kiểm tra lại class đã chọn vẫn nằm trong các class người đó đang mang, và sự kiện vẫn còn mở.

## 9. Bố cục hiển thị (embed)

Từ trên xuống:

1. Tiêu đề sự kiện; mô tả là ghi chú (nếu có).
2. Hàng 1 (3 cột): Thời gian (ngày, giờ theo múi giờ người xem, và giờ theo ICT), Tham gia, Còn lại.
   - "Tham gia" = số người bấm Tham gia (gồm cả "Chưa xác định"), kèm `(+N)` với N = Late + Tentative.
   - Ngày giờ và đếm ngược dùng timestamp của Discord nên tự đổi múi giờ và tự cập nhật.
3. Hàng 2 (3 cột): Tank, DPS, Healer. Chỉ tính người đã có class, **không tính** "Chưa xác định".
4. Các class chia 3 cột, theo thứ tự trong `config.js`; class không có ai hiện `(0)` và dấu `—`.
5. Các mục sau chỉ hiện khi có ít nhất một người, mỗi mục một hàng riêng, tên ngăn bằng dấu phẩy và có emoji class:
   - ❔ Chưa xác định
   - ⏰ Late
   - ⚖️ Tentative
   - ❌ Absence
6. Chân embed: `Sự kiện #id`.
7. Hàng nút: ✅ Tham gia, ⏰ Late, ⚖️ Tentative, ❌ Absence (khóa hết khi sự kiện đóng).

Tổng số field: 3 + 3 + số class + tối đa 4, luôn ≤ 25 (tối đa 15 class).

## 10. Giới hạn Discord và cách xử lý

| Giới hạn | Cách xử lý |
|---|---|
| Một field tối đa 1024 ký tự | Cắt danh sách, thêm "…và N người nữa" |
| Cả embed tối đa 6000 ký tự | Dựng thử với độ dài field 1000 → 500 → 250 → 120 → 60 cho tới khi vừa ngân sách 5900 ký tự |
| Tối đa 25 field | Giới hạn 15 class trong cấu hình |
| Tên dài hoặc chứa markdown, ký tự lạ | Cắt ở 24 ký tự, escape markdown (đậm, nghiêng, spoiler...), giữ nguyên ký tự CJK |
| Phản hồi tương tác trong 3 giây | Nút bấm phản hồi ngay bằng cập nhật tin nhắn; lệnh có gọi Discord thì dùng `deferReply` |

Đã kiểm tra bằng test: 80 người tham gia + 100 người vắng, và 400 người vắng, đều nằm trong giới hạn.

## 11. Quyền và bảo mật

- Quyền Discord của bot (mã `permissions=84992`): Xem kênh, Gửi tin nhắn, Nhúng liên kết, Đọc lịch sử tin nhắn. Không cần quyền admin.
- Token chỉ nằm trong `.env` (đã loại khỏi git qua `.gitignore`).
- Mọi truy vấn dùng tham số hóa (không ghép chuỗi SQL).
- `customId` sai định dạng bị bỏ qua; sự kiện thuộc server khác bị từ chối.
- Lệnh quản lý kiểm tra quyền ở phía bot, không chỉ dựa vào việc ẩn lệnh.

## 12. Xử lý lỗi

- Lỗi trong một tương tác được ghi log và người dùng nhận thông báo lỗi riêng; bot không dừng.
- Tin nhắn sự kiện bị xóa hoặc bot mất quyền: dữ liệu vẫn lưu, bot ghi cảnh báo, lệnh `edit` và `close` báo "không sửa được tin nhắn".
- Bot nhận SIGINT/SIGTERM thì ngắt kết nối và đóng DB rồi thoát.
- Bot đang tắt thì bấm nút sẽ báo lỗi tương tác phía Discord; dữ liệu không bị mất.

## 13. Vận hành

- Chạy: `npm install`, `npm run deploy` (đăng ký lệnh, chỉ cần chạy lại khi đổi định nghĩa lệnh), `npm start`.
- Chạy nền khi đưa lên server: pm2 hoặc systemd.
- Tài nguyên: một tiến trình Node.js, ước tính khoảng 50–100MB RAM.
- Sao lưu: copy `data/bot.db` (cùng `.db-wal`, `.db-shm` nếu có) khi bot đang tắt.
- Nơi chạy: **chưa chốt** (đã cân nhắc máy cá nhân, Google Cloud e2-micro, Oracle Always Free, Vercel kiểu HTTP interactions). Code không phụ thuộc nơi chạy.

## 14. Kiểm thử

`npm test` chạy 33 test bằng `node --test`, gồm:

- Đọc giờ nhập (múi giờ, định dạng, ngày không hợp lệ) và định dạng giờ.
- Tìm class theo role (đúng thứ tự cấu hình), đọc role từ nhiều dạng dữ liệu, đổi emoji, kiểm tra cấu hình.
- DB: mỗi người một trạng thái, nhiều sự kiện độc lập, thứ tự đăng ký ổn định, cập nhật từng phần, xóa dây chuyền.
- Hiển thị: thống kê nhóm, "Chưa xác định" tách riêng, đủ 8 class đúng thứ tự, 3 cột mỗi hàng, escape markdown, giới hạn kích thước, sự kiện đóng, nút.
- Luồng bấm nút bằng interaction giả: 0 / 1 / nhiều class, Absence, đổi trạng thái, sự kiện đóng / không tồn tại / sai server, menu chọn class, customId sai.
- Định nghĩa lệnh `/event` hợp lệ.

**Chưa kiểm thử:** kết nối Discord thật (đăng ký lệnh, quyền kênh, hiển thị emoji tùy chỉnh, hiển thị trên di động).

## 15. Hạn chế đã biết

- Class được xác định tại lúc bấm nút. Đổi role sau đó thì người dùng phải bấm lại để bảng cập nhật.
- Tên hiển thị cũng lấy tại lúc bấm; đổi nickname sau đó không tự cập nhật.
- Chỉ một tiến trình bot cho mỗi file DB.
- Múi giờ nhập giờ là một giá trị cố định trong `config.js`, không chọn được theo từng sự kiện.
- Emoji server dùng được trong `config.js` nhưng bot cần ở cùng server (hoặc emoji ứng dụng) thì mới hiện.

## 16. Hướng mở rộng có thể làm sau

- `/event reopen` và `/event list`.
- Khóa vote hoặc tự đóng theo giờ, nhắc giờ.
- Bật Server Members Intent để tự đồng bộ class khi đổi role.
- Danh sách thành viên cố định và số thứ tự như ảnh mẫu.
- Trang web nội bộ đọc dữ liệu từ DB của bot.
