S-CARE (v6) - Nơi gửi phản ánh và báo cáo học đường
====================================================

TỔNG KẾT CÁC THAY ĐỔI CHÍNH (v4 -> v6):
1. Thanh tiêu đề gọn: Gồm logo (160x160 tự động bo viền) + tên S-CARE + nút đồng bộ chỉ 1 chấm màu (xanh lá online / đỏ offline).
2. Tiêu đề & phụ đề chỉ hiện ở trang chủ: Vào mục Học Sinh / Giáo Viên thì tự ẩn đi.
3. Giao diện PC / Laptop & Mobile: Mở rộng khung lên 1040px trên màn hình rộng, dàn 3 bộ lọc ngang cân đối (Trạng thái, Chủ đề, Thời gian - bỏ Mức độ trùng lặp).
4. Thẻ phản ánh gọn & nổi chủ đề: Bỏ viền màu bên trái thẻ, bỏ nút/textbox/dropdown ngoài thẻ; phân màu rõ ở nhãn Chủ đề (Bạo lực đỏ, Khiếu nại cam, Góp ý xanh lá, Khác xám).
5. Popup chi tiết nổi: Nhấn vào phản ánh mở ngay popup giữa màn hình (làm mờ hậu cảnh đúng 1 lần), có dropdown Trạng thái xử lý và ô nhập phản hồi lớn.
6. Popup xác nhận xóa (Có / Không) + chờ 3 giây: Mở hộp xác nhận Có/Không, nút "Có" mở sau 3s, giữ rule Firestore cho phép xóa khi đã đăng nhập và báo rõ mã lỗi nếu có sự cố từ máy chủ/rule.

CẤU HÌNH FIREBASE:
- Điền firebaseConfig vào đầu file app.js.
- Dán nội dung firestore.rules vào Firestore Database -> Rules trên Firebase Console và nhấn Publish.
