import { EmbedBuilder, InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { TZ_LABEL } from '../../config.js';

export const data = new SlashCommandBuilder()
  .setName('help')
  .setDescription('Hướng dẫn sử dụng bot đăng ký sự kiện')
  .setContexts(InteractionContextType.Guild);

export async function execute(i) {
  const roleChannel = process.env.ROLE_CHANNEL_ID?.trim()
    ? `<#${process.env.ROLE_CHANNEL_ID.trim()}>`
    : '#chọn-role';
  const reportChannel = process.env.REPORT_CHANNEL_ID?.trim()
    ? `<#${process.env.REPORT_CHANNEL_ID.trim()}>`
    : '#bao-dot-xuat';

  const embed = new EmbedBuilder()
    .setTitle('📖 Hướng dẫn sử dụng Guild Event Bot')
    .setColor(0x3498db)
    .addFields(
      {
        name: '🙋 Dành cho thành viên (Đăng ký sự kiện)',
        value: [
          '• Bấm **✅ Tham gia**, **❔ Chưa biết** hoặc **❌ Vắng mặt** dưới bảng sự kiện.',
          '• Có thể bấm đổi trạng thái bất cứ lúc nào trước khi sự kiện đóng.',
          `• Nếu mang từ 2 role phái trở lên, bot sẽ hiện menu để chọn phái muốn đăng ký.`,
          `• Nhớ cập nhật role phái tại ${roleChannel} trước khi bấm.`,
          `• Nếu sự kiện đã đóng mà có thay đổi đột xuất, vui lòng nhắn tại ${reportChannel}.`,
        ].join('\n'),
      },
      {
        name: '🛠️ Lệnh quản lý `/event` (dành cho Quản lý server)',
        value: [
          '• `/event create` — Mở form tạo sự kiện (chọn loại Bang chiến / Scrim / Tự nhập, chọn kênh và xem trước).',
          '• `/event test-reminder` — Gửi thử DM nhắc vote đến Discord ID bạn nhập, theo một vote Bang chiến/Scrim đang mở.',
          '• `/event edit` — Sửa tiêu đề, giờ hoặc ghi chú (nhập `-` ở `note` để xóa ghi chú).',
          '• `/event close` — Đóng sự kiện thủ công và khóa các nút bấm.',
          '• `/event delete` — Xóa 1 sự kiện hoặc bật `all: True` để xóa tất cả và đặt lại ID về `#1`.',
        ].join('\n'),
      },
      {
        name: '⏱️ Tự động & Google Sheets:',
        value: [
          '• Kết quả đăng ký tự động đồng bộ real-time lên Google Sheet (gom sau 2–3 giây).',
          '• Bang chiến và Scrim: vote tự động đóng trước giờ bắt đầu **24 tiếng**.',
          '• Sự kiện khác (opt3): vote tự động đóng đúng giờ bắt đầu.',
          '• Khi đóng, bot khóa nút và cập nhật tin nhắn.',
          '• Sau khi đóng **14 ngày**: dữ liệu sự kiện tự động xóa khỏi hệ thống.',
        ].join('\n'),
      },
    );

  return i.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
}
