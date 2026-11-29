# Biểu mẫu GPQ trên Google Apps Script

Thư mục này chứa mã nguồn biểu mẫu GPQ, lưu dữ liệu vào Google Sheet. GitHub chỉ lưu mã nguồn, không lưu dữ liệu nhập.

## Cách triển khai

1. Tạo một Google Sheet mới bằng tài khoản quản lý dữ liệu. Sao chép ID nằm giữa `/d/` và `/edit` trong URL.
2. Tạo dự án tại [script.google.com](https://script.google.com). Tạo hai tệp `Code.gs` và `index.html`, sao chép nội dung tương ứng từ thư mục này. Trong **Project Settings**, bật hiển thị tệp manifest rồi thay nội dung `appsscript.json` bằng manifest trong thư mục này.
3. Trong **Project Settings → Script Properties**, thêm `SPREADSHEET_ID` với giá trị ID của Google Sheet. Chọn hàm `initializeSheet` trong trình soạn thảo Apps Script rồi bấm **Run**; chấp thuận quyền Google. Hàm này kiểm tra kết nối và tạo hai tab cần dùng.
4. Chia sẻ Google Sheet cho từng người dùng bằng đúng địa chỉ Gmail của họ với quyền **Editor**. Mỗi người cần quyền chỉnh sửa Sheet vì web app chạy bằng tài khoản của người đang sử dụng.
5. Chọn **Deploy → New deployment → Web app**. Đặt **Execute as** thành **User accessing the web app** và quyền truy cập thành **Anyone with Google account**. Hoàn tất bước cấp quyền, sau đó gửi URL `/exec` cho người dùng.
6. Người dùng mở URL bằng đúng Gmail đã được chia sẻ Sheet, đăng nhập và chấp thuận quyền Google khi được hỏi.

## Cập nhật mã cho bản đã triển khai

1. Dán `Code.gs` và `index.html` mới vào dự án Apps Script.
2. Chạy lại `initializeSheet` một lần. Nếu Sheet được tạo bằng phiên bản trước, hàm tự thêm các cột mới (`VERSION`, `DELETED_AT`, `DELETED_BY` ở `GPQ_DATA`; `CHANGES_JSON` ở `GPQ_HISTORY`). Dữ liệu đã có được giữ nguyên.
3. Chọn **Deploy → Manage deployments → Edit → Version: New version → Deploy** để URL `/exec` cũ dùng mã mới.

## Chuyển dữ liệu từ bản HTML cũ (lưu trong trình duyệt)

Bản cũ (`GPQ_nhap_phieu.html`) lưu dữ liệu trong bộ nhớ của trình duyệt đã dùng để nhập. Dữ liệu chỉ có trên máy và trình duyệt đó.

1. Trên **đúng máy và trình duyệt** đã nhập liệu, mở file HTML cũ, kiểm tra danh sách ca rồi bấm **Sao lưu JSON**. Bạn sẽ nhận được file `GPQ_du_lieu.json`. Không mở bản cũ ở trình duyệt khác: ở đó bạn chỉ thấy dữ liệu gốc nhúng sẵn trong file, không có các chỉnh sửa sau này.
2. Mở web app mới, bấm **Nhập JSON từ bản cũ** và chọn file trên. Ứng dụng báo số ca sẽ tải lên, số ca trùng mã (đã có trong Sheet, sẽ bỏ qua) và số ca sai định dạng, rồi tải lên theo từng đợt 20 ca.
3. Mỗi ca nhập vào được ghi nhật ký với thao tác `NHẬP TỪ BẢN CŨ` kèm toàn bộ nội dung. STT, ghi chú và cả các giá trị dạng chữ trong ô đánh dấu của bản cũ (ví dụ mục "Vi khuẩn đã phân lập trước đó") đều được giữ nguyên. Các giá trị đó hiển thị thành một ô chữ màu cam dưới mục tương ứng.
4. Có thể nhập lại cùng một file mà không tạo bản trùng, vì các mã đã có trong Sheet sẽ bị bỏ qua.
5. Sau khi đối chiếu đủ dữ liệu trên Sheet, xóa file JSON và file HTML cũ khỏi các máy dùng chung, vì chúng chứa thông tin định danh bệnh nhân.

## Chức năng bảo đảm chất lượng dữ liệu

- **Kiểm tra số liệu:** các ô số (tuổi, sinh hiệu, xét nghiệm, khí máu…) phải là số. Có thể dùng dấu phẩy hoặc dấu chấm thập phân, hoặc dạng `<0.05`. Ô có viền đỏ thì không lưu được. Ô có viền cam nghĩa là giá trị nằm ngoài khoảng thường gặp, ví dụ chiều cao nhập bằng cm hoặc Hb nhập bằng g/dL; ứng dụng sẽ hỏi xác nhận trước khi lưu. Khi lưu, dấu phẩy thập phân được đổi thành dấu chấm. Khoảng hợp lý được khai báo trong hằng `NUM` của `index.html`.
- **Kiểm tra logic** khi lưu, ví dụ: có "Nguyên nhân khác" nhưng chưa tick "Khác"; có số gói-năm nhưng hút thuốc = Không; huyết áp tâm trương ≥ tâm thu. Ở mục chọn nhiều, "Không có" loại trừ các lựa chọn còn lại.
- **Xuất Excel phân tích:** mỗi biến một cột. Số liệu xuất dạng số. Mục chọn một xuất dạng chữ. Mục chọn nhiều tách thành từng cột 1/0, và để trống nếu cả mục không được ghi nhận.
- **Nhật ký thay đổi:** ghi giá trị cũ → mới của từng mục khi tạo, sửa hoặc xóa. Xem bằng nút **Nhật ký**.
- **Xóa mềm:** ca bị xóa vẫn nằm trong `GPQ_DATA`, có thời điểm và người xóa ở cột `DELETED_AT`/`DELETED_BY`. Muốn khôi phục, quản trị viên xóa nội dung hai ô này trong Sheet. Mã của ca đã xóa không bị cấp lại tự động.
- **Chống ghi đè:** mỗi ca có số phiên bản (`VERSION`). Nếu người khác vừa lưu cùng ca, ứng dụng báo lỗi thay vì ghi đè.
- **Cấp mã tự động:** nếu hai người cùng tạo ca mới với mã gợi ý giống nhau, người lưu sau được cấp mã kế tiếp.
- **Bản nháp:** khi đang sửa, nội dung được lưu tạm trong trình duyệt và đề nghị khôi phục nếu trang bị đóng đột ngột. Bản nháp bị xóa khi bấm Lưu hoặc Hủy. Trên máy dùng chung, nhớ bấm Lưu hoặc Hủy trước khi rời máy.
- **Dòng lỗi:** nếu một ô JSON trong Sheet bị sửa tay sai định dạng, chỉ dòng đó bị ẩn và có cảnh báo, các ca khác vẫn dùng bình thường.

## Quyền truy cập và lưu ý dữ liệu

- Mỗi Gmail được chia sẻ Sheet có thể xem và sửa toàn bộ hồ sơ. Đây là hệ quả của cấu hình hiện tại, và cũng có nghĩa là họ sửa được trực tiếp dữ liệu và nhật ký trong Sheet. Nhật ký không chống giả mạo hay chống xóa.
- Không đặt dữ liệu hồ sơ thật, file sao lưu JSON, file HTML cũ có dữ liệu nhúng, mật khẩu, khóa truy cập hay ID riêng tư vào GitHub. Google Sheet chứa thông tin sức khỏe, cần giới hạn chia sẻ theo chính sách của đơn vị và đề cương đã được hội đồng đạo đức duyệt.
- File Excel phân tích, Word và JSON tải về đều chứa họ tên và mã bệnh án. Cần quy định rõ ai được tải và lưu ở đâu.
- Nếu cần nhật ký mà người dùng không sửa được, không chia sẻ quyền Editor trên Sheet cho mọi người; khi đó cần một backend trung gian chạy dưới tài khoản quản trị và một cơ chế phân quyền khác.
- Google Apps Script là nơi phục vụ ứng dụng. GitHub Pages không thể giữ bí mật quyền truy cập Google Sheet.
