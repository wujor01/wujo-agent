# Nhật ký thay đổi

Mọi thay đổi đáng kể của WujoAgent được ghi ở đây. Bản tiếng Anh: `CHANGELOG.en.md`. Hai file phải đi cùng nhau; trang agent.wujo.dev/changelog được dựng từ chúng.

## [1.1.0] - 2026-12-25

### Thêm

- Gửi kèm ảnh và file: nút **+** cạnh ô nhập để chụp ảnh, chọn ảnh hoặc chọn file (tối đa 10 file, tổng 25 MB mỗi tin). File được lưu trên máy tính của bạn để Claude đọc.
- **Sửa** tin đã gửi và **Tạo lại** câu trả lời. Cuộc trò chuyện chạy lại từ tin đó; bản cũ vẫn xem lại được bằng nút Trước / Sau. File mà Claude đã sửa trên máy không được hoàn lại.
- Câu trả lời hiển thị đủ định dạng: bảng, danh sách, trích dẫn, liên kết, khối mã có tô màu và nút sao chép.
- **Xem trước** trang HTML, ảnh SVG và tài liệu Markdown mà Claude viết, ngay trong app.
- **Sao chép**, **Đọc to**, **Chia sẻ** từng câu trả lời; chia sẻ cả cuộc trò chuyện từ phần cài đặt.
- **Nói chuyện bằng giọng nói**: bấm **Nói** khi ô nhập trống. App nghe bạn nói, gửi cho Claude, đọc to câu trả lời rồi nghe tiếp; bấm vòng tròn để ngắt lời. Tiếng Việt và tiếng Anh, dùng bộ nhận giọng nói và giọng đọc của điện thoại. Không chạy trong Expo Go, và bản web chỉ chạy qua HTTPS hoặc localhost.
- **Chat gần đây**: mọi cuộc trò chuyện ở mọi thư mục, tìm theo tên và nội dung, gõ không dấu cũng ra. Nội dung chỉ tìm được trong các session đã mở qua app.
- Đổi tên và ghim cuộc trò chuyện: nút ⋯ hoặc nhấn giữ.
- Chọn mức suy nghĩ của Claude trong bảng chọn model.
- Giao diện sáng, tối hoặc theo máy.
- Gợi ý khi mở session mới, và nút xuống tin mới nhất.

### Thay đổi

- Chat mới tạo trong app mặc định ở chế độ **Tự động**: Claude tự duyệt các thao tác an toàn và chỉ hỏi khi không chắc. Đổi lại bằng dòng Chế độ phía trên ô nhập. Session có sẵn vẫn giữ chế độ cũ.
- App bản này cần server 1.1.0. Trên máy tính chạy `wa update`, rồi chạy lại `wa serve`.
- Nhấn giữ một session giờ mở bảng thao tác (có nút Gỡ khỏi app) thay vì hỏi gỡ ngay.

## [1.0.11] - 2026-11-21

### Thêm

- Nút **Sửa** trên từng máy chủ trong app: đổi tên hiển thị, địa chỉ, cổng hoặc token mà không phải xoá rồi thêm lại. Thư mục gốc đã chọn và cài đặt thông báo được giữ nguyên. Khi lưu, app nối thử bằng thông tin mới; không nối được thì báo lỗi và cho chọn **Vẫn lưu** (hữu ích khi bạn đang ở ngoài mạng của máy chủ). Ô token để trống nghĩa là giữ token cũ.

## [1.0.10] - 2026-11-19

### Thêm

- Lệnh `wa restart`: dừng server WujoAgent và VS Code web đang chạy, kể cả bản bị treo còn giữ cổng, rồi chạy lại ở nền. `wa restart serve` hoặc `wa restart code` để chỉ chạy lại một thứ. VS Code web được chạy lại với đúng thư mục và cổng của lần `wa code` gần nhất. Lệnh không dừng tiến trình lạ đang giữ cổng, và không đổi cấu hình Tailscale.

### Thay đổi

- Khi `wa code` báo cổng đang bị dùng, thông báo chỉ luôn cách xử lý: `wa restart code`.

## [1.0.9] - 2026-11-18

### Thêm

- Lệnh `wa startup on`: máy tự chạy `wa serve` mỗi khi bạn đăng nhập, không phải mở terminal. Thêm `--code [thư-mục]` để tự chạy cả VS Code web. `wa startup off` gỡ, `wa startup` xem trạng thái. Chỉ dùng cơ chế tự khởi động của riêng tài khoản bạn (thư mục Startup trên Windows, LaunchAgent trên macOS, autostart trên Linux), không cần quyền quản trị.

## [1.0.8] - 2026-11-18

### Thêm

- Lệnh `wa code [thư-mục]`: chạy VS Code bản web trên máy tính kèm extension Claude Code, để mở đúng các session Claude như trên VS Code từ trình duyệt của máy khác. VS Code web chỉ nghe trên chính máy tính và có token riêng; thiết bị khác vào qua `tailscale serve` (HTTPS, chỉ trong tailnet, không ra internet), bật bằng `wa code --tailscale`. Cần đã cài VS Code. Lưu ý: ai vào được địa chỉ này thì có cả terminal và file trên máy, không chỉ khung chat.

### Sửa

- Đổi token hai lần liên tiếp trong cùng một phần nghìn giây không còn khiến server giữ token cũ.

## [1.0.7] - 2026-11-15

### Thay đổi

- Lệnh `wa` và những gì `wa serve` in ra (trợ giúp, thông báo, lỗi) giờ mặc định là tiếng Anh thay vì tiếng Việt. Thông báo lỗi server gửi về app vẫn theo ngôn ngữ của app; request không nói rõ ngôn ngữ thì theo ngôn ngữ của server.

### Thêm

- Chọn ngôn ngữ của server lúc cài: thêm `--wa-lang=vi` (hoặc `en`) vào lệnh `npm install -g`. Đổi sau đó bằng `wa lang vi` / `wa lang en`, hoặc đặt biến môi trường `WA_LANG`. `wa update` giữ nguyên lựa chọn đã có.

## [1.0.6] - 2026-11-15

### Thay đổi

- Tin gửi trong lúc Claude đang làm việc không còn phải chờ hết lượt: tin được đưa thẳng vào lượt đang chạy và Claude đọc nó ở bước kế tiếp (ngay sau khi tool đang chạy xong), nên đổi ý giữa chừng có hiệu lực liền. Tin nằm ở dòng chờ cho tới khi Claude thật sự nhận, rồi mới thành một dòng trong lịch sử. Nếu lượt bị dừng trước khi tin tới nơi, tin đó được gửi thành lượt kế tiếp.

### Thêm

- Đổi token: nút **Đổi token** trong ⚙ → Máy chủ, hoặc lệnh `wa token --reset`. Token cũ hết hiệu lực ngay, không phải khởi động lại server; máy vừa bấm nút được cập nhật token mới tự động, các thiết bị khác phải quét lại mã QR và thôi nhận thông báo đẩy.

## [1.0.5] - 2026-11-15

### Thêm

- Server báo khi có bản mới: `wa serve` in một dòng nhắc, `wa version` cho biết bản đang cài và bản mới nhất.
- Lệnh `wa update` cài bản mới nhất. Server không tự cập nhật và không tự khởi động lại; cập nhật xong bạn chạy lại `wa serve`.
- App hiện phiên bản server trong ⚙ và cảnh báo khi server trên máy tính cũ hơn mức app cần.
- Tắt việc hỏi bản mới bằng biến môi trường `WA_NO_UPDATE_CHECK=1`.

## [1.0.4] - 2026-11-15

### Thêm

- Xem được Claude đang nghĩ gì: bản tóm tắt suy nghĩ chạy ra dần trong lúc Claude làm việc, và nằm lại trong lịch sử dưới dạng dòng "Suy nghĩ" bấm để mở.

## [1.0.3] - 2026-11-15

### Thay đổi

- Gửi được tin nhắn trong lúc Claude đang làm việc: tin được xếp hàng và gửi thành lượt kế tiếp khi lượt hiện tại xong. Bấm Dừng thì tin đang chờ được gửi ngay. Hàng chờ huỷ được.
- Màn chat cho biết Claude đang làm gì (đang suy nghĩ, đang viết, đang chạy tool nào) và lượt đó đã chạy bao lâu.
- Mở bàn phím không còn làm phần cuối cuộc trò chuyện bị hụt lên; đang kéo lên đọc tin cũ thì danh sách không tự giật về cuối.

## [1.0.2] - 2026-11-15

### Thay đổi

- Đang mở một session trên điện thoại mà chat tiếp trên máy tính (VS Code, terminal): điện thoại tự hiện nội dung mới sau vài giây, không phải ra vào lại. Chỉ thấy các tin đã hoàn tất, không thấy chữ đang gõ dở.
- Thẻ xin quyền hiện thành popup giữa màn hình thay vì nằm trong dòng chat; thu lại được để đọc cuộc trò chuyện trước khi quyết định.

### Sửa lỗi

- App đơ khi mở một file trong danh sách "file session đã sửa" trên iPhone.
- Danh sách gợi ý lệnh khi gõ `/` bị dòng "Chế độ" che mất.
- Bản Android không build được sau khi thêm lời xin quyền tiếng Việt cho iOS.

## [1.0.1] - 2026-11-15

### Thay đổi

- Mã QR giờ trỏ về `agent.wujo.dev/add`: quét bằng camera của iPhone sẽ mở thẳng app đã cài. Chưa cài app thì trang đó cho chọn mở app hoặc dùng bản web trên chính máy tính.
- Token và địa chỉ máy tính vẫn nằm sau dấu `#` trong link, nên không được gửi lên `agent.wujo.dev`.

### Thêm

- App tự chọn tiếng Việt hoặc tiếng Anh theo ngôn ngữ của máy; thông báo lỗi từ máy tính cũng theo ngôn ngữ đó.
- Dòng `..` ở đầu danh sách thư mục để đi ra thư mục cha.
- Thông báo đẩy (tuỳ chọn, tắt theo mặc định): báo khi Claude chạy xong hoặc cần duyệt trong lúc app không mở session đó. Thông báo chỉ ghi tên thư mục dự án. Cần bản app cài từ TestFlight hoặc file APK; hiện mới chạy trên iPhone.
- Chế độ quyền **Tự động**: Claude tự duyệt các thao tác an toàn và chỉ hỏi khi không chắc.

### Sửa lỗi

- Xem diff báo "file nằm ngoài repo" khi thư mục được viết theo tên ngắn 8.3 của Windows.

## [1.0.0] - 2026-11-15

Bản phát hành đầu tiên.

### Server trên máy tính

- Lệnh `wujoagent serve` chạy một server nhỏ trên máy có Claude Code; điện thoại nối thẳng tới qua mạng nội bộ hoặc Tailscale.
- Mỗi lượt chat chạy bằng Claude Agent SDK, hỏi quyền từng thao tác như trên VS Code: cho phép, luôn cho phép, từ chối.
- Đọc các session Claude Code có sẵn theo từng thư mục dự án, kể cả session tạo từ VS Code hay terminal, và chat tiếp được.
- Xem git: nhánh, số commit lệch, file thay đổi kèm số dòng thêm bớt, diff từng file; fetch, pull (chỉ fast-forward), push.
- In mã QR để thêm máy chủ vào app; lệnh `wujoagent qr` in lại.
- Mọi API cần token; đoán sai quá mười lần trong một phút thì địa chỉ đó bị chặn tạm.

### App điện thoại

- Thêm máy chủ bằng cách quét mã QR hoặc nhập IP, cổng, token.
- Chọn thư mục gốc, xem các dự án kèm số session, sắp xếp theo hoạt động, ngày sửa hoặc tên.
- Màn chat hiện câu trả lời từng chữ, thẻ xin quyền, nút Dừng.
- Chọn model và chế độ quyền cho từng session.
- Gõ `/` để xem lệnh và skill của dự án.
- Bảng cài đặt: phần trăm ngữ cảnh, giới hạn 5 giờ và 7 ngày, trạng thái MCP server.
- Xem các file mà session đã sửa và diff của từng file.
- Chạy được trên iOS, Android và trình duyệt.
