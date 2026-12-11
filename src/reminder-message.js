/** Dựng đúng nội dung dùng chung cho nhắc tự động và lệnh test DM. */
export function buildReminderMessage(event) {
  const channelMention = `<#${event.channel_id}>`;

  if (event.event_type === 'scrim') {
    return [
      '📢 **NHẮC NHỞ ĐĂNG KÝ SCRIM**',
      'Thật sự mà nói, mong muốn được scrim lúc này đã trở thành một nỗi ám ảnh không hề nhẹ. Ngày nào cũng mong ngóng tin tìm được đối thủ để anh em có cơ hội vào sân giao lưu, cọ xát và thể hiện thực lực. Đến mức chưa có lịch scrim thì ăn không ngon, ngủ không yên, trong lòng cứ thấp thỏm chờ đợi từng thông báo. Người ta thì mong cơm ngon, canh ngọt, còn chúng tôi chỉ mong một kèo scrim để thỏa mãn đam mê. Chỉ cần được nghe hai chữ “có kèo” thôi là tinh thần lập tức phấn chấn, mọi mệt mỏi đều tan biến.',
      `Vậy mà, một trận scrim không thể diễn ra trọn vẹn chỉ vì bạn iu đây chưa vote, nhanh chóng ghé qua ${channelMention} để vote ngay nhé người anh em. Hẹn gặp lại trên chiến trường.`,
      '_Đây là tin nhắn tự động gửi đến những người chưa vote. Nếu bạn đã đăng ký, vui lòng bỏ qua._',
    ].join('\n\n');
  }

  return [
    '📢 **NHẮC NHỞ ĐĂNG KÝ BANG CHIẾN**',
    'Bạn biết không? Nỗi ám ảnh lớn nhất của leaders lúc này không phải là đối thủ mạnh cỡ nào, mà là danh sách bang chiến vẫn còn thiếu tên người anh em. Ngày nào cũng vào check kênh điểm danh với một niềm tin mãnh liệt, mong ngóng từng cái tên hiện lên để anh em có đủ đội hình để đồ sát thiên hạ. Đến mức chưa thấy bạn iu đăng ký thì ăn không ngon, ngủ không yên, nhìn bảng xếp team lủng lỗ mà lòng đau như cắt, nước mắt đầm đìa. Người ta thì mong lương về ting ting, còn leader chỉ mong thấy tên bạn iu hiện lên để yên tâm kê cao gối ngủ. Chỉ cần bạn click vào chữ “tham gia” thôi là mọi áp lực của các leaders lập tức tan biến, tinh thần phơi phới như vừa nổ thú thiên thưởng.',
    `Vậy mà, ngày bang chiến gần kề nhưng đội hình vẫn đang khuyết mất một mảnh ghép cực phẩm là bạn iu đây. Nhanh chóng ghé qua ${channelMention} để điểm danh ngay trước khi saka chích điện nhé người anh em. Hẹn gặp lại trên chiến trường!`,
    '_Tin nhắn tự động gửi đến những người chưa vote. Nếu bạn vừa đăng ký, vui lòng bỏ qua._',
  ].join('\n\n');
}
