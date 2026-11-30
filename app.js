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

db.enablePersistence({ synchronizeTabs: true }).catch((err) => {
  console.warn("Firestore persistence info:", err.code);
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch((err) => {
      console.warn("Service Worker registration skipped:", err);
    });
  });
}

// ==========================================
// 2. HẰNG SỐ, BỘ NHỚ LOCAL & ĐỒNG BỘ
// ==========================================
const SUBMIT_COOLDOWN_MS = 30 * 1000;
const PAGE_SIZE = 15;
const INITIAL_FETCH_LIMIT = 200;
const LOCAL_CACHE_TTL_MS = 5 * 60 * 1000;
const DELETE_DELAY_SECONDS = 3;

const STORAGE_KEYS = {
  DRAFT: "scare_form_draft_v6",
  PENDING_QUEUE: "scare_pending_reports_v6",
  ADMIN_CACHE: "scare_admin_reports_cache_v6",
  ADMIN_CACHE_TIME: "scare_admin_cache_time_v6",
  TRACK_CACHE: "scare_track_cache_v6",
  LAST_SUBMIT: "scare_last_submit"
};

let allReports = [];
let currentFetchLimit = INITIAL_FETCH_LIMIT;
let currentPage = 1;
let activeDetailId = null;
let pendingDeleteId = null;
let expectedCaptchaAnswer = 0;
let deleteDelayTimer = null;

const CATEGORY_MAP = {
  bully: { label: "Bạo lực / Bắt nạt", tagCls: "cat-bully" },
  complaint: { label: "Khiếu nại / Phản ánh", tagCls: "cat-complaint" },
  suggestion: { label: "Đề xuất / Góp ý", tagCls: "cat-suggestion" },
  other: { label: "Vấn đề khác", tagCls: "cat-other" }
};

const STATUS_MAP = {
  new: { label: "Mới tiếp nhận", cls: "status-new" },
  reviewing: { label: "Đang xử lý", cls: "status-reviewing" },
  resolved: { label: "Đã giải quyết", cls: "status-resolved" }
};

function escapeHTML(str) {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

function generateTrackingCode() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let code = "HS-";
  for (let i = 0; i < 4; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

function toMillis(ts) {
  if (!ts) return Date.now();
  if (typeof ts === "number") return ts;
  if (ts.toDate) return ts.toDate().getTime();
  if (ts.seconds) return ts.seconds * 1000;
  return Date.now();
}

function formatTimestamp(ts) {
  if (!ts) return "Vừa xong";
  const date = new Date(toMillis(ts));
  return date.toLocaleString("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    day: "2-digit",
    month: "2-digit",
    year: "numeric"
  });
}

function inferSeverityFromCategory(category) {
  if (category === "bully") return "urgent";
  if (category === "complaint") return "medium";
  return "normal";
}

function syncBodyModalLock() {
  const detailOpen = !document.getElementById("detail-modal-backdrop").classList.contains("hidden");
  const deleteOpen = !document.getElementById("delete-modal-backdrop").classList.contains("hidden");
  document.body.classList.toggle("modal-open", detailOpen || deleteOpen);
}

// ==========================================
// 3. TRẠNG THÁI ĐỒNG BỘ (CHỈ 1 CHẤM XANH / ĐỎ) & LOCAL QUEUE
// ==========================================
function updateSyncIndicator(state = null) {
  const btn = document.getElementById("sync-status-btn");
  const dot = document.getElementById("sync-dot");
  if (!btn || !dot) return;

  btn.classList.remove("is-syncing");

  if (!navigator.onLine) {
    dot.className = "sync-dot dot-offline";
    btn.title = "Ngoại tuyến - Dữ liệu lưu cục bộ, bấm để kiểm tra";
    return;
  }

  dot.className = "sync-dot dot-online";
  btn.title = state === "syncing" ? "Đang đồng bộ..." : "Trực tuyến - Bấm để đồng bộ";
  if (state === "syncing") {
    btn.classList.add("is-syncing");
  }
}

function getPendingQueue() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.PENDING_QUEUE) || "[]");
  } catch {
    return [];
  }
}

function savePendingQueue(queue) {
  localStorage.setItem(STORAGE_KEYS.PENDING_QUEUE, JSON.stringify(queue));
  const noteEl = document.getElementById("pending-queue-note");
  if (noteEl) {
    if (queue.length > 0) {
      noteEl.textContent = `${queue.length} phản ánh chờ đồng bộ`;
      noteEl.classList.remove("hidden");
    } else {
      noteEl.classList.add("hidden");
    }
  }
  updateSyncIndicator();
}

async function flushPendingQueue() {
  if (!navigator.onLine) return 0;
  const queue = getPendingQueue();
  if (queue.length === 0) return 0;

  updateSyncIndicator("syncing");
  const remaining = [];
  let syncedCount = 0;

  for (const item of queue) {
    try {
      await db.collection("reports").doc(item.trackingCode).set({
        trackingCode: item.trackingCode,
        category: item.category,
        severity: item.severity,
        message: item.message,
        studentName: item.studentName || "",
        studentClass: item.studentClass || "",
        studentPhone: item.studentPhone || "",
        status: "new",
        adminReply: "",
        resolvedAt: null,
        createdAt: firebase.firestore.FieldValue.serverTimestamp()
      });
      syncedCount++;
    } catch (err) {
      console.error("Chưa thể đồng bộ mục:", item.trackingCode, err);
      remaining.push(item);
    }
  }

  savePendingQueue(remaining);
  updateSyncIndicator();
  return syncedCount;
}

async function manualSyncData() {
  if (!navigator.onLine) {
    updateSyncIndicator();
    return;
  }

  updateSyncIndicator("syncing");
  try {
    await flushPendingQueue();
    if (auth.currentUser) {
      await fetchReportsFromServer(true);
    }
  } finally {
    updateSyncIndicator();
  }
}

window.addEventListener("online", async () => {
  updateSyncIndicator("syncing");
  await flushPendingQueue();
  if (auth.currentUser) {
    await fetchReportsFromServer(true);
  }
  updateSyncIndicator();
});

window.addEventListener("offline", () => {
  updateSyncIndicator();
});

// ==========================================
// 4. CAPTCHA & BẢN NHÁP LOCAL CHO HỌC SINH
// ==========================================
function generateCaptcha() {
  const num1 = Math.floor(Math.random() * 10) + 1;
  const num2 = Math.floor(Math.random() * 10) + 1;
  expectedCaptchaAnswer = num1 + num2;

  const questionEl = document.getElementById("captcha-question");
  const inputEl = document.getElementById("captcha-input");
  if (questionEl) questionEl.textContent = `${num1} + ${num2} = ?`;
  if (inputEl) inputEl.value = "";
}

function saveFormDraft() {
  const draft = {
    category: document.getElementById("category").value,
    message: document.getElementById("message").value,
    studentName: document.getElementById("student-name").value,
    studentClass: document.getElementById("student-class").value,
    studentPhone: document.getElementById("student-phone").value
  };
  localStorage.setItem(STORAGE_KEYS.DRAFT, JSON.stringify(draft));
}

function restoreFormDraft() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DRAFT);
    if (!raw) return;
    const draft = JSON.parse(raw);
    if (draft.category) document.getElementById("category").value = draft.category;
    if (draft.message) document.getElementById("message").value = draft.message;
    if (draft.studentName) document.getElementById("student-name").value = draft.studentName;
    if (draft.studentClass) document.getElementById("student-class").value = draft.studentClass;
    if (draft.studentPhone) document.getElementById("student-phone").value = draft.studentPhone;
  } catch {
    // Bỏ qua lỗi đọc nháp
  }
}

function clearFormDraft() {
  localStorage.removeItem(STORAGE_KEYS.DRAFT);
}

document.addEventListener("DOMContentLoaded", () => {
  generateCaptcha();
  restoreFormDraft();
  savePendingQueue(getPendingQueue());
  updateSyncIndicator();
  if (navigator.onLine) {
    flushPendingQueue();
  }
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    const deleteOpen = !document.getElementById("delete-modal-backdrop").classList.contains("hidden");
    if (deleteOpen) {
      closeDeleteConfirmModal();
      return;
    }
    const detailOpen = !document.getElementById("detail-modal-backdrop").classList.contains("hidden");
    if (detailOpen) {
      closeDetailModal();
    }
  }
});

// ==========================================
// 5. ĐIỀU HƯỚNG GIAO DIỆN
// ==========================================
function showView(viewId) {
  document.querySelectorAll(".view").forEach((v) => v.classList.remove("active"));
  document.getElementById(viewId).classList.add("active");
  window.scrollTo({ top: 0, behavior: "smooth" });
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
    btnSubmit.setAttribute("aria-selected", "true");
    btnTrack.classList.remove("active");
    btnTrack.setAttribute("aria-selected", "false");
  } else {
    submitTab.classList.add("hidden");
    trackTab.classList.remove("hidden");
    btnSubmit.classList.remove("active");
    btnSubmit.setAttribute("aria-selected", "false");
    btnTrack.classList.add("active");
    btnTrack.setAttribute("aria-selected", "true");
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
// 6. CHỨC NĂNG HỌC SINH (GỬI & TRA CỨU)
// ==========================================
document.getElementById("report-form").addEventListener("submit", async (e) => {
  e.preventDefault();

  const lastSubmitTime = Number(localStorage.getItem(STORAGE_KEYS.LAST_SUBMIT) || 0);
  const waitSec = Math.ceil((SUBMIT_COOLDOWN_MS - (Date.now() - lastSubmitTime)) / 1000);
  if (waitSec > 0) {
    alert(`Bạn vừa gửi một phản ánh. Vui lòng đợi ${waitSec} giây trước khi gửi tiếp.`);
    return;
  }

  const submitBtn = document.getElementById("submit-btn");
  const category = document.getElementById("category").value;
  const severity = inferSeverityFromCategory(category);
  const message = document.getElementById("message").value.trim();
  const studentName = document.getElementById("student-name").value.trim();
  const studentClass = document.getElementById("student-class").value.trim();
  const studentPhone = document.getElementById("student-phone").value.trim();
  const userCaptcha = parseInt(document.getElementById("captcha-input").value, 10);

  if (!message) {
    alert("Vui lòng nhập nội dung phản ánh.");
    document.getElementById("message").focus();
    return;
  }

  if (Number.isNaN(userCaptcha) || userCaptcha !== expectedCaptchaAnswer) {
    alert("Kết quả phép tính xác nhận chưa đúng. Vui lòng thử lại.");
    generateCaptcha();
    document.getElementById("captcha-input").focus();
    return;
  }

  const trackingCode = generateTrackingCode();
  const payload = {
    trackingCode,
    category,
    severity,
    message,
    studentName: studentName || "",
    studentClass: studentClass || "",
    studentPhone: studentPhone || "",
    status: "new",
    adminReply: "",
    resolvedAt: null,
    createdAtMs: Date.now()
  };

  if (!navigator.onLine) {
    const queue = getPendingQueue();
    queue.push(payload);
    savePendingQueue(queue);
    localStorage.setItem(STORAGE_KEYS.LAST_SUBMIT, String(Date.now()));
    clearFormDraft();

    document.getElementById("report-form").classList.add("hidden");
    document.getElementById("receipt-title").textContent = "Đã lưu phản ánh trên thiết bị";
    document.getElementById("receipt-desc").textContent = "Thiết bị đang ngoại tuyến. Hệ thống sẽ tự động gửi khi có kết nối mạng.";
    document.getElementById("generated-code").textContent = trackingCode;
    document.getElementById("receipt-box").classList.remove("hidden");
    return;
  }

  submitBtn.disabled = true;
  submitBtn.textContent = "Đang gửi...";
  updateSyncIndicator("syncing");

  try {
    await db.collection("reports").doc(trackingCode).set({
      trackingCode: payload.trackingCode,
      category: payload.category,
      severity: payload.severity,
      message: payload.message,
      studentName: payload.studentName,
      studentClass: payload.studentClass,
      studentPhone: payload.studentPhone,
      status: "new",
      adminReply: "",
      resolvedAt: null,
      createdAt: firebase.firestore.FieldValue.serverTimestamp()
    });

    localStorage.setItem(STORAGE_KEYS.LAST_SUBMIT, String(Date.now()));
    clearFormDraft();
    updateSyncIndicator();

    document.getElementById("report-form").classList.add("hidden");
    document.getElementById("receipt-title").textContent = "Đã gửi phản ánh thành công";
    document.getElementById("receipt-desc").textContent = "Cảm ơn bạn đã lên tiếng. Ban Giám Hiệu sẽ xem xét thông tin này sớm nhất.";
    document.getElementById("generated-code").textContent = trackingCode;
    document.getElementById("receipt-box").classList.remove("hidden");
  } catch (error) {
    console.error("Lỗi khi gửi trực tiếp, lưu cục bộ:", error);
    const queue = getPendingQueue();
    queue.push(payload);
    savePendingQueue(queue);
    clearFormDraft();

    document.getElementById("report-form").classList.add("hidden");
    document.getElementById("receipt-title").textContent = "Đã lưu phản ánh cục bộ";
    document.getElementById("receipt-desc").textContent = "Kết nối tạm gián đoạn. Phản ánh đã được lưu an toàn trên thiết bị.";
    document.getElementById("generated-code").textContent = trackingCode;
    document.getElementById("receipt-box").classList.remove("hidden");
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Gửi phản ánh ngay";
  }
});

function copyTrackingCode() {
  const code = document.getElementById("generated-code").textContent;
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(code).then(() => {
      alert("Đã sao chép mã: " + code);
    });
  } else {
    alert("Mã tra cứu của bạn là: " + code);
  }
}

function resetStudentForm() {
  document.getElementById("report-form").reset();
  clearFormDraft();
  generateCaptcha();
  document.getElementById("receipt-box").classList.add("hidden");
  document.getElementById("report-form").classList.remove("hidden");
}

function renderTrackResult(data, isCached = false) {
  const resultBox = document.getElementById("track-result");
  const catInfo = CATEGORY_MAP[data.category] || CATEGORY_MAP.other;
  const statusInfo = STATUS_MAP[data.status] || STATUS_MAP.new;
  const cacheNote = isCached ? " (Bản lưu cục bộ)" : "";

  const replyHTML = data.adminReply
    ? `<div class="reply-callout">
         <strong>Phản hồi từ Ban Giám Hiệu:</strong>
         <p style="margin-top:4px; white-space:pre-wrap;">${escapeHTML(data.adminReply)}</p>
       </div>`
    : `<p class="hint-text" style="margin-top:10px;">Ban Giám Hiệu chưa để lại lời nhắn phản hồi cho mục này.</p>`;

  resultBox.innerHTML = `
    <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:8px; margin-bottom:8px;">
      <span class="cat-tag ${catInfo.tagCls}">${escapeHTML(catInfo.label)}</span>
      <strong style="font-size:0.86rem;">Trạng thái: ${statusInfo.label}${cacheNote}</strong>
    </div>
    <p style="font-size:0.82rem; color:#64748b; margin-bottom:8px;">Gửi lúc: ${formatTimestamp(data.createdAtMs || data.createdAt)}</p>
    <p style="background:#ffffff; padding:12px; border-radius:8px; border:1px solid #e2e8f0; white-space:pre-wrap;">${escapeHTML(data.message)}</p>
    ${replyHTML}
  `;
}

async function lookupReport() {
  const input = document.getElementById("track-code-input").value.trim().toUpperCase();
  const resultBox = document.getElementById("track-result");

  if (!input) {
    alert("Vui lòng nhập mã tra cứu.");
    return;
  }

  resultBox.classList.remove("hidden");

  const pendingItem = getPendingQueue().find((q) => q.trackingCode === input);
  if (pendingItem) {
    renderTrackResult(pendingItem, true);
    return;
  }

  let trackCache = {};
  try {
    trackCache = JSON.parse(localStorage.getItem(STORAGE_KEYS.TRACK_CACHE) || "{}");
  } catch {
    trackCache = {};
  }

  if (!navigator.onLine) {
    if (trackCache[input]) {
      renderTrackResult(trackCache[input], true);
    } else {
      resultBox.innerHTML = `<p class="error-text">Thiết bị đang ngoại tuyến và chưa có dữ liệu lưu sẵn cho mã <strong>${escapeHTML(input)}</strong>.</p>`;
    }
    return;
  }

  resultBox.innerHTML = "<p class='hint-text'>Đang tìm kiếm dữ liệu...</p>";

  try {
    const doc = await db.collection("reports").doc(input).get();

    if (!doc.exists) {
      resultBox.innerHTML = `<p class="error-text">Không tìm thấy phản ánh nào với mã <strong>${escapeHTML(input)}</strong>. Vui lòng kiểm tra lại.</p>`;
      return;
    }

    const raw = doc.data();
    const normalized = {
      category: raw.category,
      status: raw.status,
      message: raw.message,
      adminReply: raw.adminReply || "",
      createdAtMs: toMillis(raw.createdAt)
    };

    trackCache[input] = normalized;
    localStorage.setItem(STORAGE_KEYS.TRACK_CACHE, JSON.stringify(trackCache));

    renderTrackResult(normalized, false);
  } catch (error) {
    console.error("Lỗi tra cứu:", error);
    if (trackCache[input]) {
      renderTrackResult(trackCache[input], true);
    } else {
      resultBox.innerHTML = `<p class="error-text">Không thể tra cứu lúc này. Vui lòng kiểm tra mạng và thử lại.</p>`;
    }
  }
}

// ==========================================
// 7. ĐĂNG NHẬP & QUẢN TRỊ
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
  closeDeleteConfirmModal();
  closeDetailModal();
  auth.signOut();
}

auth.onAuthStateChanged((user) => {
  if (user) {
    document.getElementById("admin-user-label").textContent = user.email;
    currentFetchLimit = INITIAL_FETCH_LIMIT;
    loadReportsSmart();
    if (document.getElementById("login-view").classList.contains("active")) {
      showView("admin-view");
    }
  } else {
    allReports = [];
    if (document.getElementById("admin-view").classList.contains("active")) {
      showView("home-view");
    }
  }
});

function saveAdminReportsToLocal(reports) {
  try {
    localStorage.setItem(STORAGE_KEYS.ADMIN_CACHE, JSON.stringify(reports));
    localStorage.setItem(STORAGE_KEYS.ADMIN_CACHE_TIME, String(Date.now()));
  } catch (err) {
    console.warn("Không thể lưu cache local:", err);
  }
}

function readAdminReportsFromLocal() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.ADMIN_CACHE);
    const time = Number(localStorage.getItem(STORAGE_KEYS.ADMIN_CACHE_TIME) || 0);
    if (!raw) return null;
    return { reports: JSON.parse(raw), cachedAt: time };
  } catch {
    return null;
  }
}

async function loadReportsSmart() {
  const cached = readAdminReportsFromLocal();

  if (cached && cached.reports) {
    allReports = cached.reports;
    updateSyncIndicator();
    renderAdminReports();

    const isFresh = Date.now() - cached.cachedAt < LOCAL_CACHE_TTL_MS;
    if (!navigator.onLine || isFresh) {
      return;
    }
  }

  await fetchReportsFromServer(false);
}

async function fetchReportsFromServer(forceNetwork = false) {
  if (!navigator.onLine) {
    updateSyncIndicator();
    return;
  }

  updateSyncIndicator("syncing");
  try {
    const query = db
      .collection("reports")
      .orderBy("createdAt", "desc")
      .limit(currentFetchLimit);

    const snapshot = await (forceNetwork ? query.get({ source: "server" }) : query.get());

    allReports = snapshot.docs.map((doc) => {
      const d = doc.data();
      return {
        id: doc.id,
        trackingCode: d.trackingCode || doc.id,
        category: d.category || "other",
        severity: d.severity || inferSeverityFromCategory(d.category),
        message: d.message || "",
        studentName: d.studentName || "",
        studentClass: d.studentClass || "",
        studentPhone: d.studentPhone || "",
        status: d.status || "new",
        adminReply: d.adminReply || "",
        createdAtMs: toMillis(d.createdAt)
      };
    });

    saveAdminReportsToLocal(allReports);
    updateSyncIndicator();
    renderAdminReports();
  } catch (error) {
    console.error("Lỗi tải danh sách từ máy chủ:", error);
    updateSyncIndicator();
    if (allReports.length === 0) {
      document.getElementById("reports-list").innerHTML =
        `<div class="card"><p class="error-text">Không có quyền truy cập hoặc lỗi tải dữ liệu. Hãy bấm nút đồng bộ ở góc trên để thử lại.</p></div>`;
    }
  }
}

async function loadMoreFromServer() {
  currentFetchLimit += 200;
  await fetchReportsFromServer(true);
}

function onFilterChange() {
  currentPage = 1;
  renderAdminReports();
}

function changePage(delta) {
  currentPage += delta;
  renderAdminReports();
  document.querySelector(".filter-bar").scrollIntoView({ behavior: "smooth" });
}

function renderAdminReports() {
  const statusFilter = document.getElementById("filter-status").value;
  const categoryFilter = document.getElementById("filter-category").value;
  const timeFilter = document.getElementById("filter-time").value;
  const searchQuery = document.getElementById("search-query").value.trim().toLowerCase();

  const listEl = document.getElementById("reports-list");
  const countEl = document.getElementById("report-count");
  const limitNoteEl = document.getElementById("load-limit-note");
  const paginationBar = document.getElementById("pagination-bar");
  const serverMoreWrap = document.getElementById("server-more-wrap");

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const sevenDaysMs = 7 * 24 * 60 * 60 * 1000;
  const thirtyDaysMs = 30 * 24 * 60 * 60 * 1000;

  const filtered = allReports.filter((item) => {
    if (statusFilter === "active_only" && item.status === "resolved") return false;
    if (statusFilter !== "all" && statusFilter !== "active_only" && item.status !== statusFilter) return false;

    if (categoryFilter !== "all" && item.category !== categoryFilter) return false;

    if (timeFilter !== "all" && item.createdAtMs) {
      if (timeFilter === "today" && item.createdAtMs < startOfToday) return false;
      if (timeFilter === "7d" && now.getTime() - item.createdAtMs > sevenDaysMs) return false;
      if (timeFilter === "30d" && now.getTime() - item.createdAtMs > thirtyDaysMs) return false;
    }

    if (searchQuery) {
      const haystack = `${item.id} ${item.studentName || ""} ${item.studentClass || ""} ${item.studentPhone || ""} ${item.message || ""}`.toLowerCase();
      if (!haystack.includes(searchQuery)) return false;
    }

    return true;
  });

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  if (currentPage > totalPages) currentPage = totalPages;
  if (currentPage < 1) currentPage = 1;

  const startIdx = (currentPage - 1) * PAGE_SIZE;
  const pageItems = filtered.slice(startIdx, startIdx + PAGE_SIZE);

  countEl.textContent = `Hiển thị ${filtered.length} phản ánh`;
  limitNoteEl.textContent = allReports.length >= currentFetchLimit
    ? `Local: ${allReports.length} bản mới nhất`
    : `Local: ${allReports.length} bản`;

  if (allReports.length >= currentFetchLimit) {
    serverMoreWrap.classList.remove("hidden");
  } else {
    serverMoreWrap.classList.add("hidden");
  }

  if (filtered.length > PAGE_SIZE) {
    paginationBar.classList.remove("hidden");
    document.getElementById("page-indicator").textContent = `Trang ${currentPage} / ${totalPages}`;
    document.getElementById("btn-prev-page").disabled = currentPage <= 1;
    document.getElementById("btn-next-page").disabled = currentPage >= totalPages;
  } else {
    paginationBar.classList.add("hidden");
  }

  if (pageItems.length === 0) {
    listEl.innerHTML = `<div class="card" style="text-align:center; color:#64748b;">Không có phản ánh nào phù hợp với bộ lọc hiện tại.</div>`;
    return;
  }

  listEl.innerHTML = pageItems
    .map((item) => {
      const catInfo = CATEGORY_MAP[item.category] || CATEGORY_MAP.other;
      const statusInfo = STATUS_MAP[item.status] || STATUS_MAP.new;

      const senderSummary = (item.studentName || item.studentClass)
        ? `${escapeHTML(item.studentName || "Ẩn tên")} · Lớp ${escapeHTML(item.studentClass || "Trống")}`
        : "Học sinh ẩn danh";

      return `
        <article class="report-item" onclick="openDetailModal('${escapeHTML(item.id)}')">
          <div class="report-meta">
            <div class="badge-group">
              <span class="report-code">${escapeHTML(item.id)}</span>
              <span class="cat-tag ${catInfo.tagCls}">${escapeHTML(catInfo.label)}</span>
              <span class="status-tag ${statusInfo.cls}">${statusInfo.label}</span>
            </div>
            <span style="color:#64748b;">${formatTimestamp(item.createdAtMs)}</span>
          </div>
          <div class="report-summary-sub">${senderSummary}</div>
          <p class="report-preview-body">${escapeHTML(item.message)}</p>
        </article>
      `;
    })
    .join("");
}

// ==========================================
// 8. POPUP CHI TIẾT & POPUP XÁC NHẬN XÓA (CÓ / KHÔNG, DELAY 3S)
// ==========================================
function openDetailModal(reportId) {
  const item = allReports.find((r) => r.id === reportId);
  if (!item) return;

  activeDetailId = reportId;
  const catInfo = CATEGORY_MAP[item.category] || CATEGORY_MAP.other;
  const statusInfo = STATUS_MAP[item.status] || STATUS_MAP.new;

  document.getElementById("detail-code").textContent = item.id;
  document.getElementById("detail-meta-line").innerHTML = `
    <span class="cat-tag ${catInfo.tagCls}">${escapeHTML(catInfo.label)}</span>
    <span class="status-tag ${statusInfo.cls}">${statusInfo.label}</span>
    <span>${formatTimestamp(item.createdAtMs)}</span>
  `;

  const hasIdentity = item.studentName || item.studentClass || item.studentPhone;
  document.getElementById("detail-student-box").innerHTML = hasIdentity
    ? `<strong>${escapeHTML(item.studentName || "Không ghi tên")}</strong> · Lớp: <strong>${escapeHTML(item.studentClass || "Trống")}</strong> · SĐT: <strong>${escapeHTML(item.studentPhone || "Trống")}</strong>`
    : `<strong>Học sinh ẩn danh</strong> (Không để lại thông tin liên hệ)`;

  document.getElementById("detail-message-body").textContent = item.message;
  document.getElementById("detail-status-select").value = item.status || "new";
  document.getElementById("detail-reply-textarea").value = item.adminReply || "";

  document.getElementById("detail-modal-backdrop").classList.remove("hidden");
  syncBodyModalLock();
}

function closeDetailModal() {
  closeDeleteConfirmModal();
  activeDetailId = null;
  document.getElementById("detail-modal-backdrop").classList.add("hidden");
  syncBodyModalLock();
}

function handleDetailBackdropClick(event) {
  if (event.target && event.target.id === "detail-modal-backdrop") {
    closeDetailModal();
  }
}

async function saveDetailChanges() {
  if (!activeDetailId) return;

  const reportId = activeDetailId;
  const newStatus = document.getElementById("detail-status-select").value;
  const newReply = document.getElementById("detail-reply-textarea").value.trim();
  const saveBtn = document.getElementById("btn-save-detail");

  saveBtn.disabled = true;
  saveBtn.textContent = "Đang lưu...";
  updateSyncIndicator("syncing");

  try {
    await db.collection("reports").doc(reportId).update({
      status: newStatus,
      adminReply: newReply
    });

    allReports = allReports.map((item) =>
      item.id === reportId ? { ...item, status: newStatus, adminReply: newReply } : item
    );
    saveAdminReportsToLocal(allReports);
    renderAdminReports();
    closeDetailModal();
  } catch (error) {
    console.error("Lỗi lưu cập nhật:", error);
    alert("Không thể lưu cập nhật. Hãy kiểm tra kết nối mạng.");
  } finally {
    saveBtn.disabled = false;
    saveBtn.textContent = "Lưu cập nhật & phản hồi";
    updateSyncIndicator();
  }
}

function clearDeleteDelayTimer() {
  if (deleteDelayTimer) {
    clearInterval(deleteDelayTimer);
    deleteDelayTimer = null;
  }
}

function openDeleteConfirmModal() {
  if (!activeDetailId) return;

  clearDeleteDelayTimer();
  pendingDeleteId = activeDetailId;

  document.getElementById("delete-target-code").textContent = pendingDeleteId;
  const yesBtn = document.getElementById("btn-confirm-delete-yes");
  let secondsLeft = DELETE_DELAY_SECONDS;

  yesBtn.disabled = true;
  yesBtn.textContent = `Có (${secondsLeft}s)`;

  document.getElementById("delete-modal-backdrop").classList.remove("hidden");
  syncBodyModalLock();

  deleteDelayTimer = setInterval(() => {
    secondsLeft -= 1;
    if (secondsLeft > 0) {
      yesBtn.textContent = `Có (${secondsLeft}s)`;
      return;
    }

    clearDeleteDelayTimer();
    yesBtn.disabled = false;
    yesBtn.textContent = "Có";
  }, 1000);
}

function closeDeleteConfirmModal() {
  clearDeleteDelayTimer();
  pendingDeleteId = null;
  const yesBtn = document.getElementById("btn-confirm-delete-yes");
  if (yesBtn) {
    yesBtn.disabled = true;
    yesBtn.textContent = `Có (${DELETE_DELAY_SECONDS}s)`;
  }
  document.getElementById("delete-modal-backdrop").classList.add("hidden");
  syncBodyModalLock();
}

function handleDeleteBackdropClick(event) {
  if (event.target && event.target.id === "delete-modal-backdrop") {
    closeDeleteConfirmModal();
  }
}

async function confirmDeleteReport() {
  const targetId = pendingDeleteId || activeDetailId;
  if (!targetId) return;

  const yesBtn = document.getElementById("btn-confirm-delete-yes");
  const noBtn = document.getElementById("btn-cancel-delete");

  yesBtn.disabled = true;
  noBtn.disabled = true;
  yesBtn.textContent = "Đang xóa...";
  updateSyncIndicator("syncing");

  try {
    await db.collection("reports").doc(targetId).delete();
    allReports = allReports.filter((item) => item.id !== targetId);
    saveAdminReportsToLocal(allReports);
    closeDeleteConfirmModal();
    closeDetailModal();
    renderAdminReports();
  } catch (error) {
    console.error("Lỗi khi xóa phản ánh:", error);
    const errCode = error && error.code ? ` [${error.code}]` : "";
    const errMsg = error && error.message ? `
${error.message}` : "";
    alert(`Không thể xóa phản ánh${errCode}.${errMsg}`);
    yesBtn.disabled = false;
    noBtn.disabled = false;
    yesBtn.textContent = "Có";
  } finally {
    noBtn.disabled = false;
    updateSyncIndicator();
  }
}
