# Biểu mẫu GPQ trên Google Apps Script

Thư mục này chứa một bản làm sạch của biểu mẫu GPQ. Dữ liệu hồ sơ nhúng trong file gốc đã được loại bỏ; bản triển khai bắt đầu với Google Sheet trống. GitHub chỉ lưu mã nguồn, không lưu dữ liệu nhập.

## Cách triển khai

1. Tạo một Google Sheet mới bằng tài khoản quản lý dữ liệu. Sao chép ID nằm giữa `/d/` và `/edit` trong URL.
2. Tạo dự án tại [script.google.com](https://script.google.com). Tạo hai tệp `Code.gs` và `index.html`, sao chép nội dung tương ứng từ thư mục này. Trong **Project Settings**, bật hiển thị tệp manifest rồi thay nội dung `appsscript.json` bằng manifest trong thư mục này.
3. Trong **Project Settings → Script Properties**, thêm `SPREADSHEET_ID` với giá trị ID của Google Sheet. Chọn hàm `initializeSheet` trong trình soạn thảo Apps Script rồi bấm **Run**; chấp thuận quyền Google. Hàm này kiểm tra kết nối và tạo hai tab cần dùng.
4. Chia sẻ Google Sheet cho từng người dùng bằng đúng địa chỉ Gmail của họ với quyền **Editor**. Mỗi người cần quyền chỉnh sửa Sheet vì web app chạy bằng tài khoản của người đang sử dụng.
5. Chọn **Deploy → New deployment → Web app**. Đặt **Execute as** thành **User accessing the web app** và quyền truy cập thành **Anyone with Google account**. Hoàn tất bước cấp quyền, sau đó gửi URL `/exec` cho người dùng.
6. Người dùng mở URL bằng đúng Gmail đã được chia sẻ Sheet, đăng nhập và chấp thuận quyền Google khi được hỏi.

Hai tab `GPQ_DATA` và `GPQ_HISTORY` được tạo bởi `initializeSheet` (hoặc tự tạo khi ứng dụng mở). Nhật ký ghi email và thời điểm tạo, sửa, xóa. Ứng dụng kiểm tra phiên bản để cảnh báo khi có người khác cập nhật cùng hồ sơ.

## Quyền truy cập và lưu ý dữ liệu

- Mỗi Gmail được chia sẻ Sheet có thể xem và sửa toàn bộ hồ sơ; quyền này đúng với cấu hình hiện tại và cũng cho phép sửa trực tiếp dữ liệu/nhật ký trong Sheet. Nhật ký không chống giả mạo hoặc chống xóa.
- Không đặt dữ liệu hồ sơ thật, mật khẩu, khóa truy cập hay ID riêng tư vào GitHub. Google Sheet chứa thông tin sức khỏe cần được giới hạn chia sẻ theo chính sách của đơn vị.
- Nếu cần nhật ký không thể bị người dùng sửa, không chia sẻ quyền Editor trên Sheet cho mọi người; cần một backend trung gian chạy dưới tài khoản quản trị và cơ chế phân quyền khác.
- Google Apps Script là nơi phục vụ ứng dụng. GitHub Pages không thể giữ bí mật quyền truy cập Google Sheet.
