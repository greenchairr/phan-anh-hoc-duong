// ==========================================
// 1. CẤU HÌNH FIREBASE (THAY BẰNG KEY CỦA BẠN)
// ==========================================
const firebaseConfig = {
  apiKey: "AIzaSyCFooXElyDGVkWwPKwDqjYZLfhu7ypm6JM",
  authDomain: "phan-anh-hoc-duong.firebaseapp.com",
  projectId: "phan-anh-hoc-duong",
  storageBucket: "phan-anh-hoc-duong.firebasestorage.app",
  messagingSenderId: "55325273431",
  appId: "1:55325273431:web:51c953cb39b3483fd96212",
  measurementId: "G-HZG40QLPBC"
};

firebase.initializeApp(firebaseConfig);
const auth = firebase.auth();
const db = firebase.firestore();

// ==========================================
// 2. BIẾN TOÀN CỤC & HÀM HỖ TRỢ
// ==========================================
let allReports = [];
let unsubscribeReports = null;
let expectedCaptchaAnswer = 0;

function generateCaptcha() {
  const num1 = Math.floor(Math.random() * 10) + 1; // 1 đến 10
  const num2 = Math.floor(Math.random() * 10) + 1; // 1 đến 10
  expectedCaptchaAnswer = num1 + num2;

  const questionEl = document.getElementById("captcha-question");
  const inputEl = document.getElementById("captcha-input");
  if (questionEl) questionEl.textContent = `${num1} + ${num2} = ?`;
  if (inputEl) inputEl.value = "";
}

// Tạo phép tính ngay khi tải trang
document.addEventListener("DOMContentLoaded", generateCaptcha);

const CATEGORY_MAP = {
  bully: { label: "🚨 Bạo lực / Bắt nạt", badge: "badge-bully" },
  complaint: { label: "📢 Khiếu nại / Phản ánh", badge: "badge-complaint" },
  suggestion: { label: "💡 Đề xuất / Góp ý", badge: "badge-suggestion" },
  other: { label: "📝 Vấn đề khác", badge: "badge-other" }
};

const STATUS_MAP = {
  new: "🆕 Mới tiếp nhận",
  reviewing: "⏳ Đang xử lý",
  resolved: "✅ Đã giải quyết"
};

// Chống mã độc XSS khi hiển thị dữ liệu người dùng nhập
function escapeHTML(str) {
  if (!str) return "";
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

// Tạo mã tra cứu ngẫu nhiên dạng HS-XXXX (tránh ký tự dễ nhầm như O/0, I/1)
function generateTrackingCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "HS-";
  for (let i = 0; i < 4; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function formatTimestamp(ts) {
  if (!ts) return "Vừa xong";
  const date = ts.toDate ? ts.toDate() : new Date(ts);
  return date.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

// ==========================================
// 3. ĐIỀU HƯỚNG GIAO DIỆN (VIEWS & TABS)
// ==========================================
function showView(viewId) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  document.getElementById(viewId).classList.add("active");
}

function switchStudentTab(tab) {
  const submitTab = document.getElementById("student-submit-tab");
  const trackTab = document.getElementById("student-track-tab");
  const btnSubmit = document.getElementById("tab-btn-submit");
  const btnTrack = document.getElementById("tab-btn-track");

  if (tab === "submit") {
    submitTab.classList.remove("hidden");
    trackTab.classList.add("hidden");
    btnSubmit.classList.add("active");
    btnTrack.classList.remove("active");
  } else {
    submitTab.classList.add("hidden");
    trackTab.classList.remove("hidden");
    btnSubmit.classList.remove("active");
    btnTrack.classList.add("active");
  }
}

function handleTeacherEntry() {
  if (auth.currentUser) {
    showView("admin-view");
  } else {
    showView("login-view");
  }
}

// ==========================================
// 4. CHỨC NĂNG HỌC SINH (GỬI & TRA CỨU)
// ==========================================
document.getElementById("report-form").addEventListener("submit", async (e) => {
  e.preventDefault();

  const submitBtn = document.getElementById("submit-btn");
  const category = document.getElementById("category").value;
  const message = document.getElementById("message").value.trim();
  const studentName = document.getElementById("student-name").value.trim();
  const studentClass = document.getElementById("student-class").value.trim();
  const studentPhone = document.getElementById("student-phone").value.trim();

  if (!message) {
    alert("Vui lòng nhập nội dung phản ánh.");
    return;
  }
  const userCaptcha = parseInt(document.getElementById("captcha-input").value, 10);
  if (userCaptcha !== expectedCaptchaAnswer) {
    alert("Kết quả phép tính xác nhận chưa đúng. Vui lòng thử lại!");
    generateCaptcha(); // Đổi phép tính mới nếu nhập sai
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = "Đang gửi...";

  try {
    const trackingCode = generateTrackingCode();

    // Dùng chính trackingCode làm Document ID để học sinh có thể tra cứu trực tiếp
    await db.collection("reports").doc(trackingCode).set({
      trackingCode: trackingCode,
      category: category,
      message: message,
      studentName: studentName || "",
      studentClass: studentClass || "",
      studentPhone: studentPhone || "",
      status: "new",
      adminReply: "",
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    // Hiển thị biên nhận thành công
    document.getElementById("report-form").classList.add("hidden");
    document.getElementById("generated-code").textContent = trackingCode;
    document.getElementById("receipt-box").classList.remove("hidden");
  } catch (error) {
    console.error("Lỗi khi gửi báo cáo:", error);
    alert("Có lỗi xảy ra khi gửi. Vui lòng kiểm tra kết nối mạng và thử lại!");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Gửi phản ánh ngay";
  }
});

function copyTrackingCode() {
  const code = document.getElementById("generated-code").textContent;
  navigator.clipboard.writeText(code).then(() => {
    alert("Đã sao chép mã: " + code);
  });
}

function resetStudentForm() {
  document.getElementById("report-form").reset();
  generateCaptcha();
  document.getElementById("receipt-box").classList.add("hidden");
  document.getElementById("report-form").classList.remove("hidden");
}

async function lookupReport() {
  const input = document.getElementById("track-code-input").value.trim().toUpperCase();
  const resultBox = document.getElementById("track-result");

  if (!input) {
    alert("Vui lòng nhập mã tra cứu.");
    return;
  }

  resultBox.classList.remove("hidden");
  resultBox.innerHTML = "<p>Đang tìm kiếm...</p>";

  try {
    const doc = await db.collection("reports").doc(input).get();

    if (!doc.exists) {
      resultBox.innerHTML = `<p class="error-text">❌ Không tìm thấy phản ánh nào với mã <strong>${escapeHTML(input)}</strong>. Vui lòng kiểm tra lại.</p>`;
      return;
    }

    const data = doc.data();
    const catInfo = CATEGORY_MAP[data.category] || CATEGORY_MAP.other;
    const statusText = STATUS_MAP[data.status] || STATUS_MAP.new;
    const replyHTML = data.adminReply
      ? `<div style="margin-top:12px; padding:12px; background:#ecfdf5; border-left:4px solid #059669; border-radius:6px;">
           <strong>💬 Phản hồi từ Ban Giám Hiệu:</strong>
           <p style="margin-top:4px; white-space:pre-wrap;">${escapeHTML(data.adminReply)}</p>
         </div>`
      : `<p class="hint-text" style="margin-top:10px;"><em>Ban Giám Hiệu chưa để lại lời nhắn phản hồi cho mục này.</em></p>`;

    resultBox.innerHTML = `
      <div style="display:flex; justify-content:space-between; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
        <span class="badge ${catInfo.badge}">${catInfo.label}</span>
        <strong>Trạng thái: ${statusText}</strong>
      </div>
      <p style="font-size:0.85rem; color:#64748b; margin-bottom:8px;">Gửi lúc: ${formatTimestamp(data.createdAt)}</p>
      <p style="background:#fff; padding:10px; border-radius:6px; border:1px solid #e2e8f0; white-space:pre-wrap;">${escapeHTML(data.message)}</p>
      ${replyHTML}
    `;
  } catch (error) {
    console.error("Lỗi tra cứu:", error);
    resultBox.innerHTML = `<p class="error-text">Không thể tra cứu lúc này. Vui lòng thử lại sau.</p>`;
  }
}

// ==========================================
// 5. ĐĂNG NHẬP & QUẢN TRỊ (GIÁO VIÊN / ADMIN)
// ==========================================
document.getElementById("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("admin-email").value.trim();
  const password = document.getElementById("admin-password").value;
  const errorEl = document.getElementById("login-error");
  const loginBtn = document.getElementById("login-btn");

  errorEl.classList.add("hidden");
  loginBtn.disabled = true;
  loginBtn.textContent = "Đang đăng nhập...";

  try {
    await auth.signInWithEmailAndPassword(email, password);
    document.getElementById("login-form").reset();
  } catch (error) {
    console.error("Lỗi đăng nhập:", error);
    errorEl.textContent = "Email hoặc mật khẩu không chính xác.";
    errorEl.classList.remove("hidden");
  } finally {
    loginBtn.disabled = false;
    loginBtn.textContent = "Đăng nhập";
  }
});

function logoutAdmin() {
  auth.signOut();
}

// Theo dõi trạng thái đăng nhập
auth.onAuthStateChanged((user) => {
  if (user) {
    document.getElementById("admin-user-label").textContent = `Đang đăng nhập: ${user.email}`;
    listenToReports();
    // Nếu đang ở màn hình login thì chuyển thẳng vào trang quản trị
    if (document.getElementById("login-view").classList.contains("active")) {
      showView("admin-view");
    }
  } else {
    if (unsubscribeReports) {
      unsubscribeReports();
      unsubscribeReports = null;
    }
    allReports = [];
    if (document.getElementById("admin-view").classList.contains("active")) {
      showView("home-view");
    }
  }
});

// Lắng nghe dữ liệu thời gian thực từ Firestore
function listenToReports() {
  if (unsubscribeReports) unsubscribeReports();

  unsubscribeReports = db
    .collection("reports")
    .orderBy("createdAt", "desc")
    .onSnapshot(
      (snapshot) => {
        allReports = snapshot.docs.map((doc) => ({
          id: doc.id,
          ...doc.data()
        }));
        renderAdminReports();
      },
      (error) => {
        console.error("Lỗi tải danh sách:", error);
        document.getElementById("reports-list").innerHTML =
          `<div class="card"><p class="error-text">Không có quyền truy cập hoặc lỗi tải dữ liệu.</p></div>`;
      }
    );
}

function renderAdminReports() {
  const statusFilter = document.getElementById("filter-status").value;
  const categoryFilter = document.getElementById("filter-category").value;
  const listEl = document.getElementById("reports-list");
  const countEl = document.getElementById("report-count");

  const filtered = allReports.filter((item) => {
    const matchStatus = statusFilter === "all" || item.status === statusFilter;
    const matchCategory = categoryFilter === "all" || item.category === categoryFilter;
    return matchStatus && matchCategory;
  });

  countEl.textContent = `Hiển thị: ${filtered.length} / ${allReports.length} phản ánh`;

  if (filtered.length === 0) {
    listEl.innerHTML = `<div class="card" style="text-align:center; color:#64748b;">Không có phản ánh nào phù hợp với bộ lọc hiện tại.</div>`;
    return;
  }

  listEl.innerHTML = filtered
    .map((item) => {
      const catInfo = CATEGORY_MAP[item.category] || CATEGORY_MAP.other;
      const hasIdentity = item.studentName || item.studentClass || item.studentPhone;
      const identityText = hasIdentity
        ? `👤 <strong>${escapeHTML(item.studentName || "Không ghi tên")}</strong> | Lớp: <strong>${escapeHTML(item.studentClass || "Trống")}</strong> | SĐT: <strong>${escapeHTML(item.studentPhone || "Trống")}</strong>`
        : `🕵️ <strong>Học sinh ẩn danh</strong> (Không để lại thông tin cá nhân)`;

      return `
        <div class="report-item cat-${escapeHTML(item.category)}">
          <div class="report-meta">
            <div>
              <span class="badge ${catInfo.badge}">${catInfo.label}</span>
              <span style="margin-left:8px; font-weight:600; color:#475569;">Mã: ${escapeHTML(item.id)}</span>
            </div>
            <span style="color:#64748b;">${formatTimestamp(item.createdAt)}</span>
          </div>

          <div class="student-info-bar">${identityText}</div>

          <div class="report-body">${escapeHTML(item.message)}</div>

          <div class="admin-actions">
            <div class="action-row">
              <label style="margin:0;">Trạng thái:</label>
              <select onchange="updateReportStatus('${escapeHTML(item.id)}', this.value)">
                <option value="new" ${item.status === "new" ? "selected" : ""}>🆕 Mới tiếp nhận</option>
                <option value="reviewing" ${item.status === "reviewing" ? "selected" : ""}>⏳ Đang xử lý</option>
                <option value="resolved" ${item.status === "resolved" ? "selected" : ""}>✅ Đã giải quyết</option>
              </select>
            </div>

            <div class="reply-box">
              <input type="text" id="reply-input-${escapeHTML(item.id)}" value="${escapeHTML(item.adminReply || "")}" placeholder="Nhập phản hồi để học sinh tra cứu bằng mã ${escapeHTML(item.id)}..." />
              <button type="button" class="btn-small" onclick="saveAdminReply('${escapeHTML(item.id)}')">Lưu phản hồi</button>
            </div>
          </div>
        </div>
      `;
    })
    .join("");
}

async function updateReportStatus(reportId, newStatus) {
  try {
    await db.collection("reports").doc(reportId).update({
      status: newStatus
    });
  } catch (error) {
    console.error("Lỗi cập nhật trạng thái:", error);
    alert("Không thể cập nhật trạng thái!");
  }
}

async function saveAdminReply(reportId) {
  const input = document.getElementById(`reply-input-${reportId}`);
  const replyText = input.value.trim();

  try {
    await db.collection("reports").doc(reportId).update({
      adminReply: replyText
    });
    alert("Đã lưu phản hồi cho mã " + reportId);
  } catch (error) {
    console.error("Lỗi lưu phản hồi:", error);
    alert("Không thể lưu phản hồi!");
  }
}
