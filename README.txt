S-CARE (v3) - Nơi gửi phản ánh và báo cáo học đường
====================================================

1. THAY ĐỔI LOGO BẰNG FILE .JPG BẤT KỲ:
   - Chép đè file ảnh của bạn vào thư mục dự án và đặt tên là: logo.jpg
   - Khung .brand-logo-frame sẽ tự động bo góc mượt mà và cân đối tỷ lệ cho mọi ảnh .jpg.

2. CẤU HÌNH FIREBASE:
   - Mở file app.js và thay thế object firebaseConfig ở đầu file bằng cấu hình từ Firebase Console của bạn.
   - Copy nội dung file firestore.rules dán vào mục Firestore Database -> Rules trên Firebase Console và nhấn Publish.

3. CÁC CẢI TIẾN UX & ĐỒNG BỘ TRONG BẢN v3:
   - Giản lược biểu mẫu Học sinh: chỉ cần chọn Chủ đề phản ánh (hệ thống tự động phân cấp mức độ Khẩn cấp / Cảnh báo / Cơ bản phía sau để Giáo viên tiếp nhận).
   - Nút báo trạng thái đồng bộ ở góc trên bên phải: chấm xanh lá khi trực tuyến/đã đồng bộ, chấm đỏ khi ngoại tuyến (Offline); bấm vào nút để chủ động đồng bộ dữ liệu ngay.
   - Chế độ lưu dữ liệu local thông minh: tự động lưu nháp và hàng đợi gửi ngoại tuyến cho Học sinh; lưu bộ nhớ đệm 5 phút cho Giáo viên để tránh đọc dữ liệu liên tục từ Firestore.
   - Loại bỏ các nút lọc hình viên thuốc dư thừa, giữ lại cụm bộ lọc dropdown và ô tìm kiếm đồng bộ, gọn gàng trên điện thoại.
