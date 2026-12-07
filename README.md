# Guild Event Bot

Bot Discord đăng ký sự kiện kiểu Raid-Helper: mỗi sự kiện là một tin nhắn có nút bấm, bot tự xếp người tham gia vào class theo **role Discord** của họ, và thống kê Tank / DPS / Healer.

## Tính năng

- `/event create` tạo sự kiện (nhiều sự kiện cùng lúc, mỗi sự kiện một tin nhắn riêng).
- `/event edit` sửa tiêu đề, giờ, ghi chú sau khi đã đăng. Tin nhắn tự cập nhật.
- `/event close` đóng sự kiện, khóa các nút.
- 4 nút: **Tham gia**, **Late**, **Tentative**, **Absence**. Mỗi người chỉ có một trạng thái, bấm nút khác thì trạng thái cũ mất. Bấm lại được bất cứ lúc nào cho tới khi sự kiện đóng.
- Phân class theo role: duyệt danh sách trong `config.js` từ trên xuống, lấy role đầu tiên khớp. Role không liên quan bị bỏ qua.
- Người có từ 2 class trở lên: bot hiện menu chọn (chỉ liệt kê class họ đang mang).
- Người không có role nào trong danh sách: vào nhóm **Chưa xác định**, không tính vào Tank/DPS/Healer.
- Công khai: ai xem được kênh đăng sự kiện thì xem được danh sách.
- Dữ liệu lưu bằng SQLite, khởi động lại bot các nút cũ vẫn hoạt động.

## Yêu cầu

Node.js **20 trở lên** (khuyên dùng bản LTS mới nhất).

## Cài đặt

### 1. Tạo bot trên Discord

1. Vào https://discord.com/developers/applications → **New Application**.
2. Tab **Bot** → **Reset Token** → copy token (chỉ hiện một lần).
3. **Không cần bật** mục Privileged Gateway Intents nào cả.
4. Tab **General Information** → copy **Application ID**.

### 2. Mời bot vào server

Thay `CLIENT_ID` bằng Application ID rồi mở link:

```
https://discord.com/oauth2/authorize?client_id=CLIENT_ID&scope=bot%20applications.commands&permissions=84992
```

Quyền yêu cầu: Xem kênh, Gửi tin nhắn, Nhúng liên kết, Đọc lịch sử tin nhắn. Bot **không cần quyền admin**. Nếu kênh đăng sự kiện có chặn quyền riêng, hãy cấp lại 4 quyền trên cho bot ở kênh đó.

### 3. Lấy các ID cần thiết

Bật **Developer Mode**: User Settings → Advanced → Developer Mode.

- **Server ID**: chuột phải tên server → Copy Server ID.
- **Role ID**: Server Settings → Roles → chuột phải role → Copy Role ID.

### 4. Cấu hình

1. Sao chép `.env.example` thành `.env`, điền `DISCORD_TOKEN`, `CLIENT_ID`, `GUILD_ID`.
2. Mở `config.js`, thay các `THAY_ID_ROLE_...` bằng role ID thật của 8 class.
   - **Thứ tự trong mảng = độ ưu tiên** khi một người có nhiều role, cũng là thứ tự hiển thị.
   - `group` quyết định class thuộc Tank, DPS hay Healer. Mặc định: Thiết Y = tank, Tố Vấn = healer, còn lại = dps.
   - Muốn dùng emoji riêng của server: upload emoji, rồi điền `<:ten_emoji:ID>` vào trường `emoji`.
   - `MANAGER_ROLE_IDS`: để trống thì chỉ người có quyền **Manage Server** dùng được lệnh `/event`. Điền ID role để cho thêm nhóm khác.

Khi khởi động, bot in cảnh báo nếu còn role ID chưa thay.

### 5. Chạy

```bash
npm install
npm run deploy   # đăng ký lệnh /event (chỉ cần chạy lại khi sửa định nghĩa lệnh)
npm start
```

Có `GUILD_ID` thì lệnh hiện ngay. Để trống thì lệnh toàn cục có thể mất tới khoảng 1 giờ.

Chạy nền và tự bật lại khi máy khởi động lại (nên dùng khi đưa lên server):

```bash
npm install -g pm2
pm2 start src/index.js --name guild-bot
pm2 save && pm2 startup
```

## Cách dùng

```
/event create title:Bang chiến time:03/12/2026 19:45 note:Tập trung lúc 19:45
```

- `time` theo giờ **ICT** (đổi ở `TZ_OFFSET_MINUTES` trong `config.js`), định dạng `dd/mm/yyyy HH:mm`. Người xem vẫn thấy giờ theo máy của họ.
- `channel` (không bắt buộc): kênh đăng sự kiện, mặc định là kênh đang gõ lệnh.
- `/event edit`: chọn sự kiện từ danh sách gợi ý, chỉ nhập phần cần đổi. Gõ `-` ở `note` để xóa ghi chú.
- `/event close`: đóng sự kiện.

## Lưu ý

- Class được xác định **tại thời điểm bấm nút**. Nếu ai đó đổi role sau khi đăng ký, họ chỉ cần bấm lại để bảng cập nhật.
- Tên hiển thị là nickname trong server, tối đa 24 ký tự mỗi tên.
- Mỗi cột class hiện tối đa khoảng 1000 ký tự. Nếu vượt, bot cắt bớt và ghi "…và N người nữa". Khi embed gần chạm giới hạn 6000 ký tự của Discord, bot tự rút ngắn dần.
- Tối đa 15 class trong `config.js` (giới hạn 25 field của một embed).
- Dữ liệu nằm ở `data/bot.db`. Muốn sao lưu thì copy file này (và các file `.db-wal`, `.db-shm` nếu có) khi bot đang tắt.
- Chạy test: `npm test`.

## Xử lý sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| Không thấy lệnh `/event` | Chạy lại `npm run deploy`, kiểm tra `GUILD_ID`, và bạn có quyền **Manage Server** (hoặc role nằm trong `MANAGER_ROLE_IDS`). |
| "Bot không đăng được tin nhắn" | Cấp cho bot quyền Xem kênh, Gửi tin nhắn, Nhúng liên kết ở kênh đó. |
| Mọi người đều vào "Chưa xác định" | Role ID trong `config.js` sai hoặc chưa thay. Xem cảnh báo `[config]` lúc khởi động. |
| Lỗi khi `npm install` ở `better-sqlite3` | Dùng Node.js LTS để tải được bản biên dịch sẵn. Trên Windows, nếu vẫn lỗi thì cài "Desktop development with C++" của Visual Studio Build Tools. |
