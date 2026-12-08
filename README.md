# Guild Event Bot

Bot Discord đăng ký sự kiện kiểu Raid-Helper: mỗi sự kiện là một tin nhắn có nút bấm, bot tự xếp người tham gia vào lưu phái theo **role Discord**, cho phép chọn **vị trí mong muốn**, thống kê Tank / DPS / Healer và xuất danh sách ra CSV đối chiếu Google Sheets.

## Tính năng

- `/event create` tạo sự kiện (nhiều sự kiện cùng lúc, mỗi sự kiện một tin nhắn riêng).
- `/event edit` sửa tiêu đề, giờ, ghi chú sau khi đã đăng. Tin nhắn tự cập nhật.
- `/event close` đóng sự kiện, khóa các nút và hiện kênh báo đột xuất (`REPORT_CHANNEL_ID`).
- `/event export` xuất danh sách người **Tham gia** ra file `.csv` (6 cột: `STT`, `Tên Discord`, `IGN`, `Lưu phái đăng ký`, `Vị trí mong muốn`, `Lưu phái khớp`), tự động đối chiếu IGN & lưu phái từ Google Sheet (`MEMBER_SHEET_URL`).
- `/event delete` xóa hoàn toàn 1 sự kiện hoặc bật `all: True` để xóa toàn bộ sự kiện và đặt lại ID về `#1`.
- `/help` hiển thị hướng dẫn sử dụng bot cho mọi thành viên.
- 3 nút: **Tham gia**, **Chưa biết**, **Vắng mặt**. Mỗi người chỉ có một trạng thái, bấm nút khác thì trạng thái cũ mất.
  - **Tham gia**: nếu có từ 2 role lưu phái trở lên, bot hiện menu chọn lưu phái; sau đó hiện menu chọn **vị trí mong muốn** (`Công Trụ`, `Công bảo tiêu`, `Thủ`, `Tất cả vị trí`).
  - **Chưa biết** và **Vắng mặt**: lưu thẳng không hỏi menu.
- Phân class theo role: duyệt danh sách trong `config.js` từ trên xuống, lấy role đầu tiên khớp. Role không liên quan bị bỏ qua.
- Người không có role nào trong danh sách: vào nhóm **Lưu phái chưa xác định**, không tính vào Tank/DPS/Healer.
- Tự động hóa:
  - Đến giờ bắt đầu: sự kiện **tự động đóng**.
  - Sau giờ bắt đầu **1 tiếng**: bot tự xóa tin nhắn trên kênh (dữ liệu vẫn giữ trong DB để `/event export`).
  - Sau khi đóng **14 ngày**: dữ liệu sự kiện tự động xóa khỏi DB.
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
- **Channel ID**: chuột phải kênh (`#bao-dot-xuat`, `#chọn-role`) → Copy Channel ID.

### 4. Cấu hình

1. Sao chép `.env.example` thành `.env`, điền:
   - `DISCORD_TOKEN`, `CLIENT_ID`, `GUILD_ID`
   - `REPORT_CHANNEL_ID` (kênh `#bao-dot-xuat`), `ROLE_CHANNEL_ID` (kênh `#chọn-role`)
   - `MEMBER_SHEET_URL` (link Google Sheet danh sách member bật chế độ chia sẻ *"Bất kỳ ai có đường liên kết đều xem được"*; đọc từ row 5 với row 4 là header: `B` = Tên Discord, `C` = IGN, `D` = Lưu phái, `E` = Discord ID)
   - `ROLE_TO_VAN` … `ROLE_HUYEN_CO`: ID role Discord của 8 lưu phái
   - `EMOJI_TO_VAN` … `EMOJI_HUYEN_CO`: emoji tùy chỉnh dạng `<:ten_emoji:ID>` (để trống dùng emoji mặc định)
2. Trong `config.js` có thể chỉnh thêm múi giờ (`TZ_OFFSET_MINUTES`), tên/thứ tự `CLASSES`, `POSITIONS`, `UNKNOWN`.
   - **Thứ tự trong mảng `CLASSES` = độ ưu tiên** khi một người có nhiều role, cũng là thứ tự hiển thị và thứ tự sắp xếp khi xuất CSV.
   - `group` quyết định class thuộc Tank, DPS hay Healer. Mặc định: Thiết Y = tank, Tố Vấn = healer, còn lại = dps.

Khi khởi động, bot in cảnh báo nếu còn role ID chưa điền hợp lệ.

### 5. Chạy

```bash
npm install
npm run deploy   # đăng ký lệnh /event và /help (chỉ cần chạy lại khi sửa định nghĩa lệnh)
npm start
```

Có `GUILD_ID` thì lệnh hiện ngay. Để trống thì lệnh toàn cục có thể mất tới khoảng 1 giờ.

Chạy nền và tự bật lại khi máy khởi động lại (nên dùng khi đưa lên server EC2/Ubuntu):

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
- `/event export`: xuất file `.csv` danh sách người Tham gia kèm IGN, vị trí mong muốn và kiểm tra khớp lưu phái.
- `/event delete`: xóa 1 sự kiện hoặc bật `all: True` để xóa tất cả và đặt lại ID về `#1`.
- `/help`: xem hướng dẫn nhanh ngay trên Discord.

## Lưu ý

- Class được xác định **tại thời điểm bấm nút**. Nếu ai đó đổi role sau khi đăng ký, họ chỉ cần bấm lại để bảng cập nhật.
- Tên hiển thị là nickname trong server, tối đa 24 ký tự mỗi tên.
- Mỗi cột class hiện tối đa khoảng 1000 ký tự. Nếu vượt, bot cắt bớt và ghi "…và N người nữa". Khi embed gần chạm giới hạn 6000 ký tự của Discord, bot tự rút ngắn dần.
- Dữ liệu nằm ở `data/bot.db`. Muốn sao lưu thì copy file này (và các file `.db-wal`, `.db-shm` nếu có) khi bot đang tắt.
- Chạy test: `npm test`.

## Xử lý sự cố

| Hiện tượng | Cách xử lý |
|---|---|
| Không thấy lệnh `/event` | Chạy lại `npm run deploy`, kiểm tra `GUILD_ID`, và bạn có quyền **Manage Server**. |
| "Bot không đăng được tin nhắn" | Cấp cho bot quyền Xem kênh, Gửi tin nhắn, Nhúng liên kết ở kênh đó. |
| Mọi người đều vào "Lưu phái chưa xác định" | Role ID trong `.env` sai hoặc chưa điền. Xem cảnh báo `[config]` lúc khởi động. |
| Xuất CSV báo không đọc được Google Sheet | Kiểm tra `MEMBER_SHEET_URL` và đảm bảo Sheet đã bật chia sẻ *"Bất kỳ ai có đường liên kết đều xem được"*. |
| Lỗi khi `npm install` ở `better-sqlite3` | Dùng Node.js LTS để tải được bản biên dịch sẵn. Trên Ubuntu cài `build-essential` và `python3`; trên Windows cài "Desktop development with C++" của Visual Studio Build Tools. |
