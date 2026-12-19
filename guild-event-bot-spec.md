# Guild Event Bot — Tài liệu đặc tả (SPEC)

Phiên bản: 1.1 · Ngày: 08/12/2026
Trạng thái: đã cập nhật tính năng vote vị trí, đồng bộ Google Sheets, nhắc DM người chưa vote, tự động đóng vote và lệnh `/help`.

---

## 1. Mục đích

Bot Discord để đăng ký tham gia sự kiện của bang hội, kiểu Raid-Helper. Mỗi sự kiện là một tin nhắn có nút bấm. Bot tự xếp người tham gia vào lưu phái (class) theo **role Discord** của họ, cho phép chọn **vị trí mong muốn**, thống kê Tank / DPS / Healer, tự động đóng vote trước giờ sự kiện và đồng bộ Google Sheets.

## 2. Các quyết định đã chốt

| # | Nội dung | Quyết định |
|---|---|---|
| 1 | Loại vote | Chọn **một** trạng thái (`Tham gia`, `Chưa biết`, `Vắng mặt`); chọn cái khác thì cái cũ mất |
| 2 | Tính công khai | Công khai: ai xem được kênh đăng sự kiện thì xem được danh sách |
| 3 | Người có nhiều role | Lấy role **đầu tiên khớp** theo thứ tự trong `config.js`. Nếu có từ 2 class trở lên (khi bấm **Tham gia**) thì hiện menu cho người dùng chọn |
| 4 | Chọn vị trí mong muốn | Khi bấm **Tham gia**, người dùng chọn 1 trong 4 vị trí (`Công Trụ`, `Công bảo tiêu`, `Thủ`, `Tất cả vị trí`) kèm lời nhắc điều phối |
| 5 | Chưa biết & Vắng mặt | Lưu thẳng không hỏi lưu phái hay vị trí; không hiển thị icon lưu phái trên embed |
| 6 | Người không có role nào khớp | Vào nhóm **"Lưu phái chưa xác định"**, không tính vào Tank/DPS/Healer |
| 7 | Nhóm Tank/DPS/Healer | Gán theo class: Thiết Y = Tank, Tố Vấn = Healer, các class còn lại = DPS |
| 8 | Nhiều sự kiện cùng lúc | Có. Mỗi sự kiện là một lệnh và một tin nhắn riêng |
| 9 | Sửa & Xóa sự kiện | Có (`/event edit`, `/event delete` hỗ trợ xóa 1 hoặc xóa tất cả + reset ID về `#1`) |
| 10 | Tự động đóng & dọn | Tự đóng vote tại `start_ts - 24 giờ`; giữ tin nhắn vote trên Discord; tự xóa bản ghi DB sau khi đóng 14 ngày |
| 11 | Đồng bộ danh sách | Đồng bộ kết quả vote real-time lên Google Sheets; danh sách thành viên đọc từ tab `Data` |
| 12 | Nhắc người chưa vote | Bang chiến được nhắc thứ 2–6, Scrim thứ 2–4 lúc 19:00 giờ Việt Nam; tối đa một DM/người/sự kiện/ngày và dừng từ 24 giờ trước giờ sự kiện |
| 13 | Sự kiện định kỳ | Mỗi server chỉ có một Bang chiến và một Scrim chưa đóng; muốn tạo trùng loại phải đóng event trước hoặc chọn sự kiện khác |
| 14 | Phân quyền lệnh `/event` | Chỉ người có quyền **Manage Server** (đã bỏ `MANAGER_ROLE_IDS`); `/help` mở cho mọi thành viên |
| 15 | Múi giờ nhập giờ sự kiện | ICT (UTC+7), đổi được trong `config.js` |
| 16 | Công nghệ | Node.js 20+, discord.js v14, SQLite (`better-sqlite3`) |

## 3. Ngoài phạm vi (chưa làm)

- Mở lại sự kiện đã đóng.
- Nhắc giờ chung trước khi sự kiện bắt đầu (hiện chỉ có nhắc vote cho Bang chiến và Scrim).
- Tự cập nhật class khi người dùng đổi role (cần Server Members Intent — người dùng bấm lại để cập nhật).
- Giao diện web quản trị.
- Chạy nhiều tiến trình bot cùng lúc trên một cơ sở dữ liệu.

## 4. Kiến trúc

- Một tiến trình Node.js kết nối Discord qua gateway, chỉ dùng intent `Guilds`. **Không cần** Server Members Intent vì role của người bấm đã đi kèm trong mỗi lần tương tác.
- Dữ liệu lưu trong một file SQLite (`better-sqlite3`, chế độ WAL).
- Trạng thái nằm hoàn toàn trong DB và trong `customId` của nút, nên khởi động lại bot thì các nút cũ vẫn hoạt động.
- Tin nhắn sự kiện luôn được dựng lại từ DB mỗi lần có thay đổi, không chắp vá nội dung cũ.
- Vòng lặp nền (`scheduler.js`) chạy mỗi 30 giây để nhắc vote lúc 19:00 giờ Việt Nam, đóng vote 24 giờ trước giờ bắt đầu và dọn dữ liệu sự kiện đã đóng quá 14 ngày. Khi bot khởi động, tin vote đang mở được dựng lại để áp dụng giao diện hiện tại. Tin nhắn vote được giữ lại trên Discord.

### Cấu trúc thư mục

```
guild-bot/
├─ config.js                Cấu hình: múi giờ, nhóm, danh sách class (đọc ID & emoji từ .env), vị trí
├─ .env / .env.example      Token, ID kênh, Google Sheet URL, Role ID & Emoji của các lưu phái
├─ package.json
├─ README.md                Hướng dẫn cài đặt, deploy EC2 và cách dùng
├─ src/
│  ├─ index.js              Khởi động bot, scheduler, điều hướng interaction, tắt an toàn
│  ├─ deploy-commands.js    Đăng ký lệnh /event và /help với Discord
│  ├─ db.js                 Schema SQLite, auto-migration và các hàm truy vấn
│  ├─ roles.js              Lấy role ID, tìm class khớp, tên hiển thị, đổi emoji
│  ├─ time.js               Đọc giờ nhập vào theo múi giờ cấu hình
│  ├─ render.js             Dựng embed và nút bấm của sự kiện
│  ├─ refresh.js            Sửa lại tin nhắn sự kiện trên Discord từ dữ liệu trong DB
│  ├─ reminder-message.js   Dựng nội dung DM nhắc vote theo loại Bang chiến / Scrim
│  ├─ vote.js               Xử lý nút bấm, menu chọn class và menu chọn vị trí
│  ├─ export.js             Tải Google Sheet CSV, parse và xuất CSV danh sách tham gia
│  ├─ scheduler.js          Nhắc vote, đóng vote trước giờ sự kiện 24h, tự xóa DB sau 14 ngày
│  └─ commands/
│     ├─ event.js           Định nghĩa và xử lý /event create | edit | close | export | delete
│     └─ help.js            Định nghĩa và xử lý /help
└─ test/                    Unit test tự động (node --test)
```

## 5. Cấu hình

### 5.1 `config.js`

- `TZ_OFFSET_MINUTES`, `TZ_LABEL`: múi giờ dùng khi nhập giờ (mặc định 420, `"ICT"`).
- `GROUPS`: ba nhóm `tank`, `dps`, `healer` kèm emoji và nhãn.
- `CLASSES`: mảng các class. **Thứ tự trong mảng là độ ưu tiên khi xếp class và thứ tự hiển thị các cột.** Các dòng vote trong Google Sheets được xếp theo `voted_at` tăng dần, không theo class. `roleId` và `emoji` đọc từ `.env` (`ROLE_*`, `EMOJI_*`).
- `UNKNOWN`: nhóm `"Lưu phái chưa xác định"` (key `unknown`).
- `POSITIONS`: danh sách 4 vị trí mong muốn (`Công Trụ`, `Công bảo tiêu`, `Thủ`, `Tất cả vị trí`).
- `validateConfig()`: kiểm tra trùng key, trùng role, group sai, role ID chưa hợp lệ, tối đa 15 class. Bot in cảnh báo khi khởi động.

### 5.2 `.env`

| Biến | Ý nghĩa |
|---|---|
| `DISCORD_TOKEN` | Token bot (bắt buộc) |
| `CLIENT_ID` | Application ID (bắt buộc khi đăng ký lệnh) |
| `GUILD_ID` | ID server; có thì lệnh hiện ngay, để trống thì đăng ký toàn cục (~1 giờ) |
| `DB_PATH` | Đường dẫn file SQLite, mặc định `./data/bot.db` |
| `REPORT_CHANNEL_ID` | ID kênh `#bao-dot-xuat` (hiện ở đầu mô tả khi sự kiện đóng) |
| `ROLE_CHANNEL_ID` | ID kênh `#chọn-role` (hiện ở dòng nhắc cuối embed) |
| `GOOGLE_SHEET_URL` | Link Google Sheet dùng chung, chứa tab `Data` và các tab kết quả |
| `SHEET_DATA` | Tên tab member, mặc định `Data`; đọc từ dòng 4, cột E là Discord ID |
| `SHEET_BANG_CHIEN`, `SHEET_SCRIM` | Tên tab kết quả tương ứng |
| `GOOGLE_CLIENT_EMAIL`, `GOOGLE_PRIVATE_KEY` | Service Account đã được cấp quyền Editor trên Google Sheet |
| `ROLE_TO_VAN` … `ROLE_HUYEN_CO` | Role ID Discord của từng lưu phái |
| `EMOJI_TO_VAN` … `EMOJI_HUYEN_CO` | Emoji tùy chỉnh của từng lưu phái (để trống dùng emoji mặc định) |

## 6. Mô hình dữ liệu

```
events
  id INTEGER PK AUTOINCREMENT
  guild_id TEXT, channel_id TEXT, message_id TEXT (null khi chưa đăng tin vote)
  title TEXT, note TEXT (null = không có ghi chú)
  start_ts INTEGER   -- unix timestamp, giây
  closed INTEGER     -- 0 / 1
  closed_at INTEGER  -- unix timestamp lúc đóng (null nếu đang mở)
  created_by TEXT, created_at INTEGER

votes
  event_id INTEGER  -> events.id  (ON DELETE CASCADE)
  user_id TEXT
  status TEXT       -- join | tentative | absent
  class_key TEXT    -- key class, 'unknown', hoặc null
  position TEXT     -- cong-tru | cong-bao-tieu | thu | tat-ca | null
  name TEXT         -- tên hiển thị tại lúc bấm
  voted_at INTEGER  -- mili giây
  PRIMARY KEY (event_id, user_id)

reminder_recipients
  event_id INTEGER -> events.id (ON DELETE CASCADE)
  reminder_day TEXT -- ngày theo giờ Việt Nam
  user_id TEXT
  attempted_at INTEGER
  PRIMARY KEY (event_id, reminder_day, user_id)
```

Quy tắc:
- Khóa chính `(event_id, user_id)` kết hợp `INSERT ... ON CONFLICT DO UPDATE` bảo đảm mỗi người một trạng thái.
- `voted_at` chỉ đổi khi `status`, `class_key` hoặc `position` thay đổi.

## 7. Lệnh

### `/event` (chỉ dùng trong server, yêu cầu quyền **Manage Server**)

- `/event create`: `title` (bắt buộc), `time` (`dd/mm/yyyy HH:mm` ICT, bắt buộc), `note`, `channel`.
- `/event test-reminder`: nhập `discord_id`, chọn vote Bang chiến/Scrim đang mở; bot gửi DM thử với đúng nội dung của scheduler. Chỉ người có quyền quản lý server mới dùng được.
- `/event edit`: chọn `event` (autocomplete) và nhập ít nhất một trong `title`, `time`, `note` (`-` để xóa ghi chú).
- `/event close`: chọn `event` (chỉ sự kiện đang mở). Khóa nút, thêm `"🔒 (đã đóng)"`, đổi màu xám, thêm ghi chú `#bao-dot-xuat`.
- `/event delete`: chọn `event` để xóa 1 sự kiện, hoặc bật `all: True` để xóa toàn bộ sự kiện của server (kèm tin nhắn Discord) và reset `sqlite_sequence` về `#1`.

### `/help` (mọi thành viên trong server)

- Trả lời ẩn (`ephemeral`) hướng dẫn cách vote, cập nhật role, các lệnh `/event` và lịch tự động.

## 8. Luồng người dùng bấm nút

Nút có `customId = ev:<eventId>:<hành động>` (`join`, `tentative`, `absent`).

1. Kiểm tra sự kiện: không tồn tại / đã đóng / thuộc server khác → báo lỗi ẩn và dừng.
2. **Chưa biết (`tentative`) & Vắng mặt (`absent`)**: không hỏi menu, lưu ngay (`position = null`) và cập nhật tin nhắn sự kiện.
3. **Tham gia (`join`)**:
   - Nếu có từ 2 class khớp trở lên: hiện menu chọn class (`evsel:<id>:join`), chọn xong chuyển tiếp sang menu chọn vị trí (`evpos:<id>:join:<classKey>`).
   - Nếu có 0 hoặc 1 class khớp: hiện thẳng menu chọn vị trí (`evpos:<id>:join:<classKey>`).
   - Kèm lời nhắc hoa mỹ về việc có thể được Ban Chỉ Huy điều phối sang vị trí khác.
   - Chọn vị trí xong mới lưu DB, xác nhận ẩn và gọi `refreshEventMessage`.

## 9. Bố cục hiển thị (embed)

1. Tiêu đề sự kiện (thêm `🔒 (đã đóng)` nếu đã đóng).
2. Mô tả (`description`): dòng `🔒 *Thay đổi vui lòng nhắn tin tại <#REPORT_CHANNEL_ID>.*` (khi đóng, ở trên cùng) + `event.note` (nếu có).
3. Hàng 1: `📅 Thời gian` (`<t:start_ts:D>\n<t:start_ts:t>`) | `⏳ Còn lại` đếm đến giờ đóng vote (`<t:start_ts - 24h:R>`); khi đã đóng hiện `🔒 Vote đã đóng`.
4. Khoảng trống.
5. `👥 Tham gia (N)` (`inline: false`).
6. Hàng thống kê: `🛡️ Tank` | `⚔️ DPS` | `💚 Healer`.
7. Khoảng trống.
8. Các class chia 3 cột/hàng, có khoảng trống giữa mỗi hàng class.
9. Khoảng trống.
10. Nhóm phụ:
    - `⁉️ Lưu phái chưa xác định (N)` (chỉ hiện khi có người, không icon), kèm khoảng trống phía dưới nếu có.
    - `❔ Chưa biết (N)` (luôn hiện, không icon).
    - `❌ Vắng mặt (N)` (luôn hiện, không icon).
11. Field cuối: `📌 *Vui lòng cập nhật role lưu phái tại <#ROLE_CHANNEL_ID>...*`.
12. Footer: `#id <tên sự kiện>`.
13. Hàng nút: `✅ Tham gia`, `❔ Chưa biết`, `❌ Vắng mặt` (khóa hết khi sự kiện đóng).

## 10. Tự động hóa (`scheduler.js`)

Kiểm tra mỗi **30 giây**:
1. Trong cửa sổ 19:00–19:10 giờ Việt Nam, gửi tối đa một DM mỗi người cho mỗi sự kiện mỗi ngày; Bang chiến vào thứ 2–6, Scrim vào thứ 2–4. Nếu có cả hai sự kiện, người chưa vote cả hai nhận một DM riêng cho từng sự kiện. Chỉ sự kiện còn ít nhất 24 giờ mới được nhắc. Danh sách Discord ID lấy từ `Data!E4:E`; người đã có bất kỳ trạng thái vote nào ở một sự kiện sẽ không nhận nhắc cho sự kiện đó. DM dẫn tới kênh vote.
2. Sự kiện đang mở có `start_ts - 24 giờ <= now`: tự đóng, khóa nút và cập nhật tin nhắn; tin nhắn vẫn còn trên Discord.
3. Sự kiện đã đóng có `COALESCE(closed_at, start_ts) + 14 ngày <= now`: xóa bản ghi khỏi DB.
