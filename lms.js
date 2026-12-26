(function () {
  const LMS_VIEWS = [
    "overview",
    "schedule",
    "tasks",
    "lectures",
    "virtual_class",
    "tests",
    "exams",
    "gradebook",
    "online_hub",
    "materials",
    "curriculum",
    "meetings",
    "student_qr",
    "student_classes"
  ];

  let studentQrInstance = null;
  let activeQuizTimer = null;
  let activeMediaStreams = [];
  let activeTabSwitchHandler = null;
  let ytPlayerInstance = null;
  let ytPollTimer = null;
  let jitsiApiInstance = null;
  let activeGradebookSem = "hk1"; // hk1 | hk2 | year

  function ctx() {
    return window.AppCtx;
  }

  function getLmsMap(collection) {
    const c = ctx();
    return (c.state.db.lms && c.state.db.lms[collection]) || {};
  }

  function getStudentClassIds() {
    const c = ctx();
    const auth = c.state.auth || {};
    if (Array.isArray(auth.classIds) && auth.classIds.length) return auth.classIds;
    if (auth.classId) return [auth.classId];
    return [];
  }

  function getLmsList(collection) {
    const c = ctx();
    const list = Object.values(getLmsMap(collection)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (c.isStudent()) {
      const cids = getStudentClassIds();
      if (cids.length) {
        return list.filter(item => !item.classId || cids.includes(item.classId));
      }
    }
    return list;
  }

  function classNameOf(classId) {
    if (!classId) return "Tất cả lớp";
    const cls = ctx().state.db.classes?.[classId];
    return cls ? cls.name : "Lớp học";
  }

  function stopStudentScanner() {
    if (studentQrInstance) {
      const inst = studentQrInstance;
      studentQrInstance = null;
      inst.stop().then(() => inst.clear()).catch(() => {});
    }
  }

  function cleanupExamResources() {
    if (activeQuizTimer) {
      clearInterval(activeQuizTimer);
      activeQuizTimer = null;
    }
    if (activeTabSwitchHandler) {
      document.removeEventListener("visibilitychange", activeTabSwitchHandler);
      activeTabSwitchHandler = null;
    }
    activeMediaStreams.forEach(stream => {
      try {
        stream.getTracks().forEach(t => t.stop());
      } catch {}
    });
    activeMediaStreams = [];
  }

  function cleanupVideoPlayer() {
    if (ytPollTimer) {
      clearInterval(ytPollTimer);
      ytPollTimer = null;
    }
    if (ytPlayerInstance && ytPlayerInstance.destroy) {
      try { ytPlayerInstance.destroy(); } catch {}
    }
    ytPlayerInstance = null;
  }

  function extractYoutubeId(url) {
    const s = String(url || "").trim();
    const m = s.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/);
    return m ? m[1] : "";
  }

  function formatSecToMMSS(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const r = s % 60;
    return `${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}`;
  }

  function parseMMSS(val) {
    const s = String(val || "").trim();
    if (!s) return 0;
    if (/^\d+$/.test(s)) return Number(s);
    const parts = s.split(":").map(Number);
    if (parts.length === 2 && !isNaN(parts[0]) && !isNaN(parts[1])) {
      return parts[0] * 60 + parts[1];
    }
    return 0;
  }

  const FEATURE_TILES = [
    {
      view: "lectures",
      title: "Bài giảng",
      desc: "Bài giảng trực tuyến (Text, Nhúng, File & Câu hỏi theo giây)",
      accent: "#D97706",
      bg: "#FFFBEB",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/><line x1="6" y1="8" x2="8" y2="8" stroke="#F59E0B"/></svg>`
    },
    {
      view: "tests",
      title: "Bài kiểm tra",
      desc: "Ôn luyện, kiểm tra, tự chấm & chống gian lận",
      accent: "#D97706",
      bg: "#FFFBEB",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M9 15l2 2 4-4" stroke="#F59E0B"/><line x1="9" y1="9" x2="15" y2="9"/></svg>`
    },
    {
      view: "virtual_class",
      title: "Lớp học ảo",
      desc: "Phòng học trực tuyến qua nền tảng Jitsi Meet",
      accent: "#D97706",
      bg: "#FFFBEB",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><circle cx="8" cy="18" r="2" stroke="#F59E0B"/><path d="M4 22c0-1.5 1.8-2.5 4-2.5s4 1 4 2.5" stroke="#F59E0B"/></svg>`
    },
    {
      view: "exams",
      title: "Kì thi",
      desc: "Kỳ thi khảo thí trực tuyến có tính giờ & giám sát",
      accent: "#D97706",
      bg: "#FFFBEB",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 12l5-5" stroke="#F59E0B"/><path d="M15 7h2v2" stroke="#F59E0B"/></svg>`
    },
    {
      view: "schedule",
      title: "Thời khóa biểu",
      desc: "Xem thời khóa biểu học thi trực tuyến",
      accent: "#D97706",
      bg: "#FFFBEB",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M9 16l2 2 4-4" stroke="#F59E0B"/></svg>`
    },
    {
      view: "gradebook",
      title: "Bảng điểm",
      desc: "Bảng điểm ĐĐGtx, ĐĐGgk, ĐĐGck & xếp loại",
      accent: "#D97706",
      bg: "#FFFBEB",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/><path d="M4 20c3-2 13-2 16 0" stroke="#F59E0B"/></svg>`
    },
    {
      view: "online_hub",
      title: "Học thi trực tuyến",
      desc: "Các tính năng hỗ trợ dạy học, kiểm tra, đánh giá trực tuyến",
      accent: "#D97706",
      bg: "#FFFBEB",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M8 7h8" stroke="#F59E0B"/></svg>`
    },
    {
      view: "materials",
      title: "Kho học liệu",
      desc: "Kho học liệu dùng chung cho từng đơn vị",
      accent: "#D97706",
      bg: "#FFFBEB",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h14a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2H6a2 2 0 0 0-2 2v0a2 2 0 0 0 2 2h14"/><line x1="8" y1="8" x2="14" y2="8" stroke="#F59E0B"/></svg>`
    },
    {
      view: "curriculum",
      title: "Chương trình học",
      desc: "Các nội dung tham khảo, bổ trợ",
      accent: "#D97706",
      bg: "#FFFBEB",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5" stroke="#F59E0B"/></svg>`
    },
    {
      view: "meetings",
      title: "Họp trực tuyến",
      desc: "Họp trực tuyến",
      accent: "#D97706",
      bg: "#FFFBEB",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><polygon points="10 8 15 11 10 14 10 8" stroke="#F59E0B"/></svg>`
    }
  ];

  // =========================================================
  // 1. OVERVIEW VIEW
  // =========================================================
  function renderOverview() {
    const c = ctx();
    const esc = c.esc;
    const lecturesCount = getLmsList("lectures").length;
    const testsCount = getLmsList("tests").length + getLmsList("exams").length;
    const tasksCount = getLmsList("tasks").length;
    const classesCount = c.isStudent() ? getStudentClassIds().length : c.getClassesList().length;

    return `
      <section class="hero-banner">
        <div>
          <h1>Xin chào, ${esc(c.state.auth?.fullName || c.state.auth?.username)}!</h1>
          <p>${c.isStudent()
            ? "Khám phá bài giảng tương tác, làm bài kiểm tra trực tuyến, vào lớp Jitsi và tự quét mã QR để điểm danh."
            : "Quản lý bài giảng tương tác, bài kiểm tra đa dạng câu hỏi, lớp học ảo Jitsi, bảng điểm và điểm danh QR."}</p>
        </div>
        <div class="hero-stats">
          <div class="hero-stat-pill"><strong>${lecturesCount}</strong><span>Bài giảng</span></div>
          <div class="hero-stat-pill"><strong>${testsCount}</strong><span>Kiểm tra &amp; Thi</span></div>
          <div class="hero-stat-pill"><strong>${tasksCount}</strong><span>Nhiệm vụ</span></div>
          <div class="hero-stat-pill"><strong>${classesCount}</strong><span>Lớp học</span></div>
        </div>
      </section>

      ${c.isStudent() ? `
        <section class="card" style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;background:linear-gradient(135deg,var(--info-bg),var(--surface));border-color:var(--info-border);">
          <div>
            <h2 style="margin:0 0 4px;font-size:17px;font-weight:800;">Điểm danh bằng mã QR</h2>
            <p style="margin:0;font-size:13px;color:var(--on-surface-muted);">Quét mã QR phiên điểm danh do giáo viên / phụ trách trình chiếu để tự ghi nhận có mặt.</p>
          </div>
          <button class="btn btn-primary" id="btnQuickStudentQr" type="button">Quét QR điểm danh ngay</button>
        </section>
      ` : `
        <section class="card" style="display:flex;align-items:center;justify-content:space-between;gap:14px;flex-wrap:wrap;background:linear-gradient(135deg,var(--info-bg),var(--surface));border-color:var(--info-border);">
          <div>
            <h2 style="margin:0 0 4px;font-size:17px;font-weight:800;">Phiên điểm danh QR</h2>
            <p style="margin:0;font-size:13px;color:var(--on-surface-muted);">Mở phiên điểm danh để quét mã học sinh hoặc chiếu mã QR cho học sinh tự quét.</p>
          </div>
          <button class="btn btn-primary" id="btnQuickTeacherSessions" type="button">Mở Phiên điểm danh</button>
        </section>
      `}

      <div class="section-head" style="margin-top:8px;">
        <h2 class="section-title" style="font-size:18px;font-weight:800;margin:0 0 12px;">Chức năng học tập &amp; giảng dạy trực tuyến</h2>
      </div>

      <div class="feature-grid">
        ${FEATURE_TILES.map(tile => `
          <button class="feature-tile" data-goto="${tile.view}" type="button" style="--tile-accent:${tile.accent};--tile-bg:${tile.bg};">
            <div class="feature-tile-icon">${tile.icon}</div>
            <h3 class="feature-tile-title">${esc(tile.title)}</h3>
            <p class="feature-tile-desc">${esc(tile.desc)}</p>
          </button>
        `).join("")}
      </div>
    `;
  }

  function bindOverview() {
    const c = ctx();
    document.querySelectorAll(".feature-tile[data-goto]").forEach(btn => {
      btn.onclick = () => c.setView(btn.dataset.goto);
    });
    const qStu = document.getElementById("btnQuickStudentQr");
    if (qStu) qStu.onclick = () => c.setView("student_qr");
    const qTea = document.getElementById("btnQuickTeacherSessions");
    if (qTea) qTea.onclick = () => c.setView("sessions");
  }

  // =========================================================
  // 2. STUDENT SELF QR CHECK-IN VIEW
  // =========================================================
  function findMatchingStudentRecord(classId) {
    const c = ctx();
    const students = c.getStudentsForClass(classId);
    const auth = c.state.auth || {};
    const code = String(auth.studentCode || "").trim().toLowerCase();
    const name = String(auth.fullName || "").trim().toLowerCase();
    const uname = String(auth.username || "").trim().toLowerCase();
    return students.find(s =>
      (uname && String(s.accountUsername || "").trim().toLowerCase() === uname) ||
      (code && String(s.studentCode || "").trim().toLowerCase() === code) ||
      (name && String(s.fullName || "").trim().toLowerCase() === name)
    ) || null;
  }

  function renderStudentQrView() {
    const c = ctx();
    const esc = c.esc;
    const classes = c.getClassesList();
    const myClassIds = getStudentClassIds();
    const myClasses = myClassIds.length ? classes.filter(cl => myClassIds.includes(cl.id)) : classes;
    const openSessions = [];
    classes.forEach(cls => {
      c.getSessionsForClass(cls.id).forEach(ses => {
        if (ses.status === "open") {
          openSessions.push({ cls, ses });
        }
      });
    });

    // Build personal attendance report rows for this student
    let totalPresent = 0;
    let totalLate = 0;
    let totalExcused = 0;
    let totalUnexcused = 0;
    const myReportRows = [];
    myClasses.forEach(cls => {
      const stu = findMatchingStudentRecord(cls.id);
      c.getSessionsForClass(cls.id).forEach(ses => {
        const attMap = c.getAttendanceMap(cls.id, ses.id);
        const rec = stu ? attMap[stu.id] : null;
        let statusText = ses.status === "open" ? "Chưa điểm danh" : "Vắng không phép";
        let pillCls = ses.status === "open" ? "pill-muted" : "pill-red";
        if (rec) {
          if (rec.status === "present") {
            statusText = "Có mặt";
            pillCls = "pill-green";
            totalPresent++;
          } else if (rec.status === "late") {
            statusText = "Đi muộn";
            pillCls = "pill-orange";
            totalLate++;
          } else if (rec.status === "excused") {
            statusText = "Vắng có phép";
            pillCls = "pill-muted";
            totalExcused++;
          } else if (rec.status === "unexcused") {
            statusText = "Vắng không phép";
            pillCls = "pill-red";
            totalUnexcused++;
          }
        } else if (ses.status !== "open") {
          totalUnexcused++;
        }
        myReportRows.push({
          clsName: cls.name,
          sesTitle: ses.title,
          date: c.formatDateVN(ses.date),
          shift: ses.shift || "Sáng",
          statusText,
          pillCls,
          scannedAt: rec?.scannedAt ? c.formatTime(rec.scannedAt) : "—"
        });
      });
    });

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Điểm danh &amp; Báo cáo cá nhân</h1>
          <p class="page-subtitle">Quét mã QR (đổi mỗi 10 giây) của giáo viên để điểm danh và xem thống kê điểm danh của riêng bạn.</p>
        </div>
      </div>

      <div class="session-split" style="margin-bottom:20px;">
        <section class="card scanner-panel">
          <div class="scanner-eyebrow">CAMERA QUÉT MÃ PHIÊN</div>
          <div class="qr-reader-frame" id="studentQrReaderBox" style="margin-top:10px;">
            <div class="qr-reader-placeholder">
              <div style="font-weight:700;margin-bottom:6px;">Camera chưa bật</div>
              <div>Bấm <strong>Bật Camera quét QR</strong> bên dưới để quét mã phiên điểm danh.</div>
            </div>
          </div>

          <div style="display:flex;flex-direction:column;gap:8px;margin-top:12px;">
            <button class="btn btn-primary" id="btnStuStartCam" type="button">Bật Camera quét QR</button>
            <button class="btn btn-outline btn-sm" id="btnStuStopCam" type="button" style="display:none;">Tắt Camera</button>
            <label class="btn btn-outline btn-sm" style="cursor:pointer;">
              Quét từ ảnh QR
              <input id="stuQrFileInput" type="file" accept="image/*" hidden />
            </label>
          </div>
        </section>

        <section class="card">
          <h2 class="card-title" style="margin-bottom:8px;">Nhập mã phiên thủ công</h2>
          <p style="font-size:13px;color:var(--on-surface-muted);margin:0 0 12px;">
            Nhập mã phiên 6 ký tự đang hiển thị trên màn hình giáo viên (tự động đổi sau mỗi 10 giây).
          </p>
          <form id="stuPinForm" class="manual-input-row" style="margin-bottom:18px;">
            <input class="input-control mono" id="stuPinInput" type="text" placeholder="Nhập mã phiên (VD: A1B2C3)..." required />
            <button class="btn btn-primary" type="submit">Điểm danh</button>
          </form>

          <h3 style="font-size:15px;font-weight:800;margin:0 0 10px;">Phiên đang mở (${openSessions.length})</h3>
          ${openSessions.length ? `
            <div style="display:flex;flex-direction:column;gap:8px;">
              ${openSessions.map(({ cls, ses }) => {
                const attMap = c.getAttendanceMap(cls.id, ses.id);
                const myStu = findMatchingStudentRecord(cls.id);
                const myRec = myStu ? attMap[myStu.id] : null;
                return `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border:1px solid var(--outline);border-radius:12px;background:var(--surface-subtle);">
                    <div>
                      <strong>${esc(cls.name)} · ${esc(ses.title)}</strong>
                      <div style="font-size:12px;color:var(--on-surface-muted);">${c.formatDateVN(ses.date)} · ${esc(ses.shift || "Sáng")}</div>
                    </div>
                    <span class="pill ${myRec ? "pill-green" : "pill-orange"}">
                      ${myRec ? "Đã điểm danh" : "Chưa điểm danh"}
                    </span>
                  </div>
                `;
              }).join("")}
            </div>
          ` : `<p style="font-size:13px;color:var(--on-surface-muted);">Hiện chưa có phiên điểm danh nào đang mở.</p>`}
        </section>
      </div>

      <section class="card">
        <div class="card-header-row">
          <div class="card-title-group">
            <h2 class="card-title">Báo cáo điểm danh cá nhân của bạn</h2>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <span class="pill pill-green">Có mặt: ${totalPresent}</span>
            <span class="pill pill-orange">Đi muộn: ${totalLate}</span>
            <span class="pill pill-muted">Vắng (P): ${totalExcused}</span>
            <span class="pill pill-red">Vắng (KP): ${totalUnexcused}</span>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>STT</th>
                <th>LỚP HỌC</th>
                <th>BUỔI HỌC</th>
                <th>NGÀY · CA</th>
                <th>TRẠNG THÁI</th>
                <th>GIỜ ĐIỂM DANH</th>
              </tr>
            </thead>
            <tbody>
              ${myReportRows.length ? myReportRows.map((r, i) => `
                <tr>
                  <td>${i + 1}</td>
                  <td><strong>${esc(r.clsName)}</strong></td>
                  <td>${esc(r.sesTitle)}</td>
                  <td>${esc(r.date)} · ${esc(r.shift)}</td>
                  <td><span class="pill ${r.pillCls}">${esc(r.statusText)}</span></td>
                  <td class="mono">${esc(r.scannedAt)}</td>
                </tr>
              `).join("") : `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--on-surface-muted);">Bạn chưa có dữ liệu buổi điểm danh nào.</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  async function processStudentSelfCheckin(rawInput) {
    const c = ctx();
    const text = String(rawInput || "").trim();
    if (!text) return;

    let targetClassId = "";
    let targetSessionId = "";
    let scannedPin = "";

    if (text.startsWith("SESSION_QR|")) {
      const parts = text.split("|");
      targetClassId = parts[1] || "";
      targetSessionId = parts[2] || "";
      scannedPin = parts[3] || "";
      const sesCheck = c.state.db.sessions?.[targetClassId]?.[targetSessionId];
      if (sesCheck && scannedPin && !c.verifySessionQrPin(sesCheck, scannedPin)) {
        c.playBeep(false);
        c.showToast("Mã QR đã hết hạn (quá 10 giây). Vui lòng quét mã mới trên màn hình giáo viên!", "warning");
        return;
      }
    } else {
      const pinUpper = text.toUpperCase();
      for (const cls of c.getClassesList()) {
        for (const ses of c.getSessionsForClass(cls.id)) {
          if (ses.status === "open" && c.verifySessionQrPin(ses, pinUpper)) {
            targetClassId = cls.id;
            targetSessionId = ses.id;
            break;
          }
        }
        if (targetSessionId) break;
      }
    }

    const cls = c.state.db.classes?.[targetClassId];
    const ses = c.state.db.sessions?.[targetClassId]?.[targetSessionId];
    if (!cls || !ses) {
      c.playBeep(false);
      c.showToast("Mã QR / Mã phiên không hợp lệ.", "error");
      return;
    }
    if (ses.status !== "open") {
      c.playBeep(false);
      c.showToast("Phiên điểm danh này đã chốt, không thể tự điểm danh.", "warning");
      return;
    }

    let stu = findMatchingStudentRecord(cls.id);
    if (!stu) {
      const stuId = c.uid("stu");
      const code = c.state.auth.studentCode || ("HS" + c.state.auth.username.toUpperCase().slice(0, 6));
      stu = {
        id: stuId,
        classId: cls.id,
        studentCode: code,
        fullName: c.state.auth.fullName || c.state.auth.username,
        accountUsername: c.state.auth.username,
        qrToken: `DD-${code}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        createdAt: Date.now()
      };
      await c.DB.saveStudent(cls.id, stuId, stu);
      if (!c.state.db.students[cls.id]) c.state.db.students[cls.id] = {};
      c.state.db.students[cls.id][stuId] = stu;
    }

    const record = {
      status: "present",
      scannedAt: Date.now(),
      scannedBy: c.state.auth.username,
      scannedByName: c.state.auth.fullName || c.state.auth.username,
      method: "student_qr"
    };
    try {
      await c.DB.saveAttendance(cls.id, ses.id, stu.id, record);
      if (!c.state.db.attendance[cls.id]) c.state.db.attendance[cls.id] = {};
      if (!c.state.db.attendance[cls.id][ses.id]) c.state.db.attendance[cls.id][ses.id] = {};
      c.state.db.attendance[cls.id][ses.id][stu.id] = record;
      c.DB.writeCache(c.state.db);
      c.playBeep(true);
      c.showToast(`Điểm danh thành công: ${cls.name} · ${ses.title}!`, "success");
      stopStudentScanner();
      c.render();
    } catch (err) {
      c.showToast("Lỗi lưu điểm danh: " + err.message, "error");
    }
  }

  function bindStudentQrView() {
    const c = ctx();
    const btnStart = document.getElementById("btnStuStartCam");
    const btnStop = document.getElementById("btnStuStopCam");
    if (btnStart) {
      btnStart.onclick = async () => {
        if (!window.Html5Qrcode) {
          c.showToast("Thư viện quét QR chưa tải xong.", "warning");
          return;
        }
        try {
          studentQrInstance = new window.Html5Qrcode("studentQrReaderBox");
          btnStart.style.display = "none";
          if (btnStop) btnStop.style.display = "";
          await studentQrInstance.start(
            { facingMode: "environment" },
            { fps: 12, qrbox: { width: 220, height: 220 } },
            (decoded) => processStudentSelfCheckin(decoded),
            () => {}
          );
        } catch {
          c.showToast("Không mở được camera (hãy cấp quyền camera hoặc dùng HTTPS).", "error");
          btnStart.style.display = "";
          if (btnStop) btnStop.style.display = "none";
        }
      };
    }
    if (btnStop) {
      btnStop.onclick = () => {
        stopStudentScanner();
        c.render();
      };
    }
    const fileInp = document.getElementById("stuQrFileInput");
    if (fileInp) {
      fileInp.onchange = async (e) => {
        const file = e.target.files?.[0];
        if (!file || !window.Html5Qrcode) return;
        try {
          const temp = new window.Html5Qrcode("studentQrReaderBox");
          const decoded = await temp.scanFile(file, false);
          await processStudentSelfCheckin(decoded);
        } catch {
          c.showToast("Không đọc được mã QR từ ảnh này.", "error");
        }
      };
    }
    const pinForm = document.getElementById("stuPinForm");
    if (pinForm) {
      pinForm.onsubmit = async (e) => {
        e.preventDefault();
        await processStudentSelfCheckin(document.getElementById("stuPinInput").value);
      };
    }
  }

  // =========================================================
  // 3. LECTURES (TEXT, EMBED/YOUTUBE, FILE + TIMESTAMPED QUESTIONS)
  // =========================================================
  function renderLecturesView() {
    const c = ctx();
    const esc = c.esc;
    const items = getLmsList("lectures");
    const canEdit = c.isTeacherOrAdmin();

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Bài giảng trực tuyến</h1>
          <p class="page-subtitle">Hỗ trợ bài giảng dạng Text, Nhúng (YouTube / Link nhúng), File tải lên và chèn câu hỏi tương tác theo phút:giây của video.</p>
        </div>
        <div class="page-actions">
          ${canEdit ? `<button class="btn btn-primary" id="btnAddLecture" type="button">+ Tạo bài giảng</button>` : ""}
        </div>
      </div>

      ${items.length ? `
        <div class="lms-grid">
          ${items.map(item => {
            const typeLabel = item.lectureType === "embed" ? "Video / Nhúng" : item.lectureType === "file" ? "Tệp đính kèm" : "Văn bản";
            const qCount = (item.videoQuestions || []).length;
            return `
              <article class="lms-card" style="--card-accent:#2563EB;">
                <div class="lms-card-head">
                  <h3 class="lms-card-title">${esc(item.title)}</h3>
                  <span class="pill pill-blue">${esc(typeLabel)}</span>
                </div>
                <div class="lms-card-meta">
                  <span>Lớp: <strong>${esc(classNameOf(item.classId))}</strong></span>
                  ${item.subject ? `<span>Môn: <strong>${esc(item.subject)}</strong></span>` : ""}
                  ${qCount ? `<span>Câu hỏi video: <strong>${qCount}</strong></span>` : ""}
                </div>
                ${item.description ? `<p style="margin:0;font-size:13px;color:var(--on-surface-muted);">${esc(item.description)}</p>` : ""}
                <div class="lms-card-actions">
                  <button class="btn btn-primary btn-xs btn-open-lecture" data-id="${esc(item.id)}" type="button">Học bài giảng</button>
                  ${canEdit ? `<button class="btn btn-danger-outline btn-xs btn-del-lecture" data-id="${esc(item.id)}" type="button">Xóa</button>` : ""}
                </div>
              </article>
            `;
          }).join("")}
        </div>
      ` : `
        <section class="card" style="text-align:center;padding:38px;">
          <p style="margin:0 0 12px;color:var(--on-surface-muted);">Chưa có bài giảng nào.</p>
          ${canEdit ? `<button class="btn btn-primary" id="btnAddLectureEmpty" type="button">+ Tạo bài giảng đầu tiên</button>` : ""}
        </section>
      `}
    `;
  }

  function bindLecturesView() {
    const c = ctx();
    const btnAdd = document.getElementById("btnAddLecture") || document.getElementById("btnAddLectureEmpty");
    if (btnAdd) btnAdd.onclick = () => openLectureBuilderModal();

    document.querySelectorAll(".btn-open-lecture").forEach(btn => {
      btn.onclick = () => {
        const item = getLmsMap("lectures")[btn.dataset.id];
        if (item) openLecturePlayerModal(item);
      };
    });

    document.querySelectorAll(".btn-del-lecture").forEach(btn => {
      btn.onclick = async () => {
        if (!confirm("Xóa bài giảng này?")) return;
        const id = btn.dataset.id;
        try {
          await c.DB.deleteLmsItem("lectures", id);
          delete c.state.db.lms.lectures[id];
          c.DB.writeCache(c.state.db);
          c.showToast("Đã xóa bài giảng.", "success");
          c.render();
        } catch (err) {
          c.showToast("Lỗi xóa: " + err.message, "error");
        }
      };
    });
  }

  function openLectureBuilderModal() {
    const c = ctx();
    const esc = c.esc;
    const classes = c.getClassesList();
    const videoQuestions = [];

    c.openModal(`
      <div class="modal-head">
        <h3 class="modal-title">Tạo bài giảng mới</h3>
        <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
      </div>
      <form id="lectureBuilderForm">
        <div class="form-group">
          <label class="form-label" for="lecTitle">Tiêu đề bài giảng *</label>
          <input class="input-control" id="lecTitle" type="text" required placeholder="VD: Bài 1 - Phương trình bậc hai" />
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="lecClassId">Lớp học</label>
            <select class="select-control" id="lecClassId">
              <option value="">Tất cả lớp</option>
              ${classes.map(cl => `<option value="${esc(cl.id)}">${esc(cl.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="lecSubject">Môn học</label>
            <input class="input-control" id="lecSubject" type="text" placeholder="VD: Toán, Tin học..." />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="lecType">Hình thức bài giảng *</label>
          <select class="select-control" id="lecType">
            <option value="embed">Dạng Nhúng (Video YouTube / Link nhúng bài giảng)</option>
            <option value="text">Dạng Văn bản (Text)</option>
            <option value="file">Dạng File (Video MP4, PDF, Tài liệu tải lên)</option>
          </select>
        </div>

        <div class="form-group" id="lecEmbedGroup">
          <label class="form-label" for="lecUrl">Link YouTube hoặc Link nhúng (Embed URL)</label>
          <input class="input-control" id="lecUrl" type="url" placeholder="https://www.youtube.com/watch?v=... hoặc https://..." />
        </div>

        <div class="form-group" id="lecFileGroup" style="display:none;">
          <label class="form-label" for="lecFileInput">Chọn File bài giảng (tối đa 3MB hoặc dán link file bên dưới)</label>
          <input class="input-control" id="lecFileInput" type="file" accept=".pdf,.mp4,.webm,.png,.jpg,.jpeg,.doc,.docx,.ppt,.pptx" />
          <div id="lecFileStatus" style="font-size:12px;color:var(--on-surface-muted);margin-top:4px;"></div>
        </div>

        <div class="form-group">
          <label class="form-label" for="lecDesc">Mô tả ngắn</label>
          <input class="input-control" id="lecDesc" type="text" placeholder="Tóm tắt nội dung bài giảng..." />
        </div>

        <div class="form-group">
          <label class="form-label" for="lecContent">Nội dung văn bản / Ghi chú bài giảng</label>
          <textarea class="input-control" id="lecContent" rows="4" placeholder="Nhập nội dung bài giảng dạng text..."></textarea>
        </div>

        <div style="border:1px solid var(--outline);border-radius:14px;padding:12px;background:var(--surface-subtle);margin-bottom:14px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px;">
            <strong style="font-size:13.5px;">Chèn câu hỏi tương tác tại phút:giây thứ n của video</strong>
            <span class="pill pill-orange" id="vqCountBadge">0 câu</span>
          </div>
          <div class="form-grid-2">
            <div class="form-group" style="margin-bottom:8px;">
              <label class="form-label" for="vqTime">Mốc thời gian (phút:giây hoặc giây)</label>
              <input class="input-control mono" id="vqTime" type="text" placeholder="VD: 01:30 hoặc 90" />
            </div>
            <div class="form-group" style="margin-bottom:8px;">
              <label class="form-label" for="vqType">Loại câu hỏi</label>
              <select class="select-control" id="vqType">
                <option value="mcq">Trắc nghiệm nhiều phương án (A, B, C, D)</option>
                <option value="tf">Trắc nghiệm Đúng / Sai (a, b, c, d)</option>
                <option value="short">Trắc nghiệm trả lời ngắn</option>
                <option value="essay">Tự luận (GV chấm)</option>
              </select>
            </div>
          </div>
          <div id="vqVisualFields"></div>
          <button class="btn btn-outline btn-xs" id="btnAddVideoQuestion" type="button" style="margin-top:8px;">+ Chèn câu hỏi vào mốc thời gian</button>
          <div id="vqListPreview" style="margin-top:10px;display:flex;flex-direction:column;gap:6px;"></div>
        </div>

        <div class="modal-footer">
          <button class="btn btn-outline" id="btnCancelModal" type="button">Hủy</button>
          <button class="btn btn-primary" type="submit">Lưu bài giảng</button>
        </div>
      </form>
    `, true);

    let uploadedFileData = "";
    let uploadedFileName = "";
    let uploadedFileType = "";

    const typeSel = document.getElementById("lecType");
    const embedGrp = document.getElementById("lecEmbedGroup");
    const fileGrp = document.getElementById("lecFileGroup");
    typeSel.onchange = () => {
      embedGrp.style.display = typeSel.value === "embed" ? "" : "none";
      fileGrp.style.display = typeSel.value === "file" ? "" : "none";
    };

    document.getElementById("lecFileInput").onchange = (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (f.size > 3.2 * 1024 * 1024) {
        c.showToast("File vượt quá 3MB, vui lòng chọn file nhỏ hơn hoặc dùng link nhúng.", "warning");
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        uploadedFileData = reader.result;
        uploadedFileName = f.name;
        uploadedFileType = f.type || "";
        document.getElementById("lecFileStatus").textContent = `Đã tải: ${f.name}`;
      };
      reader.readAsDataURL(f);
    };

    const vqTypeSel = document.getElementById("vqType");
    const vqFieldsBox = document.getElementById("vqVisualFields");
    const renderVisualFields = (container, qType, prefix) => {
      if (qType === "mcq") {
        container.innerHTML = `
          <div class="form-group" style="margin-bottom:8px;">
            <input class="input-control" id="${prefix}Prompt" type="text" placeholder="Nhập nội dung câu hỏi..." />
          </div>
          <div class="form-grid-2" style="gap:8px;">
            ${["A", "B", "C", "D"].map((lbl, idx) => `
              <div style="display:flex;align-items:center;gap:6px;">
                <input type="radio" name="${prefix}Correct" value="${idx}" ${idx === 0 ? "checked" : ""} title="Đáp án đúng" />
                <input class="input-control" id="${prefix}Opt${lbl}" type="text" placeholder="${lbl}. Nhập đáp án ${lbl}" style="height:36px;" />
              </div>
            `).join("")}
          </div>
        `;
      } else if (qType === "tf") {
        container.innerHTML = `
          <div class="form-group" style="margin-bottom:8px;">
            <input class="input-control" id="${prefix}Prompt" type="text" placeholder="Nhập nội dung câu hỏi Đúng/Sai..." />
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${["a", "b", "c", "d"].map(lbl => `
              <div style="display:flex;align-items:center;gap:8px;">
                <strong style="width:22px;">${lbl})</strong>
                <input class="input-control" id="${prefix}TfText_${lbl}" type="text" placeholder="Nội dung ý ${lbl})..." style="height:34px;flex:1;" />
                <select class="select-control" id="${prefix}TfVal_${lbl}" style="width:74px;height:34px;padding:0 8px;">
                  <option value="Đ">Đ</option>
                  <option value="S">S</option>
                </select>
              </div>
            `).join("")}
          </div>
        `;
      } else if (qType === "short") {
        container.innerHTML = `
          <div class="form-group" style="margin-bottom:8px;">
            <input class="input-control" id="${prefix}Prompt" type="text" placeholder="Nhập nội dung câu hỏi trả lời ngắn..." />
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <input class="input-control" id="${prefix}ShortAns" type="text" placeholder="Đáp án đúng (VD: 10)" />
          </div>
        `;
      } else {
        container.innerHTML = `
          <div class="form-group" style="margin-bottom:8px;">
            <input class="input-control" id="${prefix}Prompt" type="text" placeholder="Nhập nội dung câu hỏi tự luận..." />
          </div>
          <div class="form-group" style="margin-bottom:0;">
            <input class="input-control" id="${prefix}EssayGuide" type="text" placeholder="Đáp án / Hướng dẫn chấm (Riêng tự luận GV chấm)" />
          </div>
        `;
      }
    };

    const readVisualQuestion = (qType, prefix) => {
      const prompt = (document.getElementById(`${prefix}Prompt`)?.value || "").trim();
      if (!prompt) return null;
      if (qType === "mcq") {
        const opts = ["A", "B", "C", "D"].map(lbl => (document.getElementById(`${prefix}Opt${lbl}`)?.value || "").trim() || `Phương án ${lbl}`);
        const cIdx = Number(document.querySelector(`input[name="${prefix}Correct"]:checked`)?.value || 0);
        return { type: "mcq", prompt, options: opts, correctIndex: cIdx, correctAnswer: opts[cIdx] };
      }
      if (qType === "tf") {
        const statements = ["a", "b", "c", "d"].map(lbl => ({
          label: lbl,
          text: (document.getElementById(`${prefix}TfText_${lbl}`)?.value || "").trim() || `Ý ${lbl})`,
          answer: document.getElementById(`${prefix}TfVal_${lbl}`)?.value || "Đ"
        }));
        return { type: "tf", prompt, statements };
      }
      if (qType === "short") {
        const ans = (document.getElementById(`${prefix}ShortAns`)?.value || "").trim();
        return { type: "short", prompt, options: [], correctAnswer: ans };
      }
      const guide = (document.getElementById(`${prefix}EssayGuide`)?.value || "").trim();
      return { type: "essay", prompt, options: [], correctAnswer: guide };
    };

    renderVisualFields(vqFieldsBox, vqTypeSel.value, "vq");
    vqTypeSel.onchange = () => renderVisualFields(vqFieldsBox, vqTypeSel.value, "vq");

    const renderVqList = () => {
      document.getElementById("vqCountBadge").textContent = `${videoQuestions.length} câu`;
      document.getElementById("vqListPreview").innerHTML = videoQuestions.map((vq, idx) => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;background:var(--surface);border:1px solid var(--outline);border-radius:8px;font-size:12.5px;">
          <span><strong class="mono">${formatSecToMMSS(vq.timestampSec)}</strong> · [${vq.type.toUpperCase()}] ${esc(vq.prompt)}</span>
          <button class="btn btn-danger-outline btn-xs btn-rm-vq" data-idx="${idx}" type="button">Xóa</button>
        </div>
      `).join("");
      document.querySelectorAll(".btn-rm-vq").forEach(b => {
        b.onclick = () => {
          videoQuestions.splice(Number(b.dataset.idx), 1);
          renderVqList();
        };
      });
    };

    document.getElementById("btnAddVideoQuestion").onclick = () => {
      const qObj = readVisualQuestion(vqTypeSel.value, "vq");
      if (!qObj) {
        c.showToast("Vui lòng nhập nội dung câu hỏi.", "warning");
        return;
      }
      qObj.id = c.uid("vq");
      qObj.timestampSec = parseMMSS(document.getElementById("vqTime").value);
      videoQuestions.push(qObj);
      videoQuestions.sort((a, b) => a.timestampSec - b.timestampSec);
      renderVisualFields(vqFieldsBox, vqTypeSel.value, "vq");
      renderVqList();
    };

    document.getElementById("btnCloseModal").onclick = c.closeModal;
    document.getElementById("btnCancelModal").onclick = c.closeModal;
    document.getElementById("lectureBuilderForm").onsubmit = async (e) => {
      e.preventDefault();
      const id = c.uid("lec");
      const payload = {
        id,
        title: document.getElementById("lecTitle").value.trim(),
        classId: document.getElementById("lecClassId").value,
        subject: document.getElementById("lecSubject").value.trim(),
        lectureType: typeSel.value,
        url: document.getElementById("lecUrl").value.trim(),
        fileData: uploadedFileData,
        fileName: uploadedFileName,
        fileType: uploadedFileType,
        description: document.getElementById("lecDesc").value.trim(),
        content: document.getElementById("lecContent").value.trim(),
        videoQuestions,
        createdAt: Date.now(),
        createdBy: c.state.auth?.username || "admin"
      };
      try {
        await c.DB.saveLmsItem("lectures", id, payload);
        if (!c.state.db.lms.lectures) c.state.db.lms.lectures = {};
        c.state.db.lms.lectures[id] = payload;
        c.DB.writeCache(c.state.db);
        if (c.pushAutoNotification) {
          c.pushAutoNotification(
            `Bài giảng mới: ${payload.title}`,
            `Giáo viên vừa đăng bài giảng <strong>${esc(payload.title)}</strong> (${esc(classNameOf(payload.classId))}). Học sinh vào mục <strong>Bài giảng</strong> để học ngay.`,
            payload.classId
          );
        }
        c.closeModal();
        c.showToast("Đã lưu bài giảng.", "success");
        c.render();
      } catch (err) {
        c.showToast("Lỗi lưu bài giảng: " + err.message, "error");
      }
    };
  }

  function openLecturePlayerModal(item) {
    const c = ctx();
    const esc = c.esc;
    cleanupVideoPlayer();

    const ytId = item.lectureType === "embed" ? extractYoutubeId(item.url) : "";
    const isVideoFile = item.lectureType === "file" && item.fileData && item.fileType.startsWith("video/");
    const vqs = item.videoQuestions || [];

    let mediaHtml = "";
    if (ytId) {
      mediaHtml = `<div style="position:relative;padding-top:56.25%;border-radius:14px;overflow:hidden;background:#000;margin-bottom:14px;">
        <div id="ytPlayerMount" style="position:absolute;inset:0;width:100%;height:100%;"></div>
      </div>`;
    } else if (item.lectureType === "embed" && item.url) {
      mediaHtml = `<div style="position:relative;padding-top:56.25%;border-radius:14px;overflow:hidden;border:1px solid var(--outline);margin-bottom:14px;">
        <iframe src="${esc(item.url)}" style="position:absolute;inset:0;width:100%;height:100%;border:0;" allowfullscreen></iframe>
      </div>`;
    } else if (isVideoFile) {
      mediaHtml = `<video id="html5LectureVideo" controls style="width:100%;max-height:420px;border-radius:14px;background:#000;margin-bottom:14px;" src="${item.fileData}"></video>`;
    } else if (item.lectureType === "file" && item.fileData) {
      mediaHtml = `<div style="margin-bottom:14px;padding:12px;border:1px solid var(--outline);border-radius:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;">
        <span>Tệp bài giảng: <strong>${esc(item.fileName || "Tài liệu")}</strong></span>
        <a class="btn btn-primary btn-xs" href="${item.fileData}" download="${esc(item.fileName || "baigiang")}">Tải xuống / Xem</a>
      </div>`;
    }

    c.openModal(`
      <div class="modal-head">
        <h3 class="modal-title">${esc(item.title)}</h3>
        <button class="btn btn-outline btn-xs" id="btnCloseLectureModal" type="button">Đóng</button>
      </div>
      ${mediaHtml}
      <div id="videoQuestionPopup" style="display:none;padding:14px;border:2px solid var(--primary);border-radius:14px;background:var(--info-bg);margin-bottom:14px;"></div>
      ${item.content ? `<div style="white-space:pre-wrap;font-size:14px;line-height:1.6;padding:12px;background:var(--surface-subtle);border-radius:12px;border:1px solid var(--outline);margin-bottom:14px;">${esc(item.content)}</div>` : ""}
      ${vqs.length ? `
        <div>
          <h4 style="margin:0 0 8px;font-size:14px;font-weight:800;">Câu hỏi tương tác trong bài (${vqs.length})</h4>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${vqs.map((vq, idx) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 12px;border:1px solid var(--outline);border-radius:10px;">
                <span><strong class="mono">${formatSecToMMSS(vq.timestampSec)}</strong> · ${esc(vq.prompt)}</span>
                <button class="btn btn-outline btn-xs btn-trigger-vq" data-idx="${idx}" type="button">Trả lời</button>
              </div>
            `).join("")}
          </div>
        </div>
      ` : ""}
    `, true);

    const closeAll = () => {
      cleanupVideoPlayer();
      c.closeModal();
    };
    document.getElementById("btnCloseLectureModal").onclick = closeAll;

    const triggeredIds = new Set();
    const showQuestionOverlay = (vq, resumeFn) => {
      const box = document.getElementById("videoQuestionPopup");
      if (!box) return;
      box.style.display = "block";
      let inputHtml = "";
      if (vq.type === "tf" && Array.isArray(vq.statements) && vq.statements.length) {
        inputHtml = vq.statements.map((st, si) => `
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border:1px solid var(--outline);border-radius:10px;background:var(--surface);margin-top:6px;">
            <span><strong>${esc(st.label)})</strong> ${esc(st.text)}</span>
            <div style="display:flex;gap:8px;">
              <label><input type="radio" name="vq_tf_${si}" value="Đ" checked /> Đ</label>
              <label><input type="radio" name="vq_tf_${si}" value="S" /> S</label>
            </div>
          </div>
        `).join("");
      } else if (vq.type === "mcq" || vq.type === "tf") {
        const opts = vq.options?.length ? vq.options : ["Đúng", "Sai"];
        inputHtml = opts.map((opt, i) => `
          <label class="quiz-option"><input type="radio" name="vq_ans" value="${esc(opt)}" ${i === 0 ? "checked" : ""} /> <span>${esc(opt)}</span></label>
        `).join("");
      } else if (vq.type === "short") {
        inputHtml = `<input class="input-control" id="vqShortInput" type="text" placeholder="Nhập câu trả lời ngắn..." style="margin-top:8px;" />`;
      } else {
        inputHtml = `<textarea class="input-control" id="vqEssayInput" rows="3" placeholder="Nhập bài tự luận của bạn..." style="margin-top:8px;"></textarea>`;
      }
      box.innerHTML = `
        <div style="font-size:12px;font-weight:700;color:var(--primary);margin-bottom:4px;">CÂU HỎI TẠI MỐC ${formatSecToMMSS(vq.timestampSec)}</div>
        <div style="font-weight:700;margin-bottom:8px;">${esc(vq.prompt)}</div>
        ${inputHtml}
        <div style="margin-top:10px;display:flex;gap:8px;">
          <button class="btn btn-primary btn-xs" id="btnSubmitVq" type="button">Xác nhận &amp; Tiếp tục</button>
        </div>
      `;
      document.getElementById("btnSubmitVq").onclick = () => {
        if (vq.type === "tf" && Array.isArray(vq.statements) && vq.statements.length) {
          let okCount = 0;
          vq.statements.forEach((st, si) => {
            const picked = box.querySelector(`input[name="vq_tf_${si}"]:checked`)?.value || "";
            if (picked === st.answer) okCount++;
          });
          c.showToast(`Bạn trả lời đúng ${okCount}/${vq.statements.length} ý!`, okCount === vq.statements.length ? "success" : "info");
        } else if (vq.type === "mcq" || vq.type === "tf") {
          const picked = box.querySelector('input[name="vq_ans"]:checked')?.value || "";
          const ok = picked.trim().toLowerCase() === String(vq.correctAnswer || "").trim().toLowerCase();
          c.showToast(ok ? "Chính xác!" : `Chưa đúng. Đáp án: ${vq.correctAnswer}`, ok ? "success" : "warning");
        } else if (vq.type === "short") {
          const ans = (document.getElementById("vqShortInput")?.value || "").trim().toLowerCase();
          const ok = ans === String(vq.correctAnswer || "").trim().toLowerCase();
          c.showToast(ok ? "Chính xác!" : `Đáp án gợi ý: ${vq.correctAnswer}`, ok ? "success" : "info");
        } else {
          c.showToast("Đã ghi nhận câu trả lời tự luận.", "success");
        }
        box.style.display = "none";
        if (resumeFn) resumeFn();
      };
    };

    document.querySelectorAll(".btn-trigger-vq").forEach(btn => {
      btn.onclick = () => showQuestionOverlay(vqs[Number(btn.dataset.idx)], null);
    });

    const html5Vid = document.getElementById("html5LectureVideo");
    if (html5Vid && vqs.length) {
      html5Vid.ontimeupdate = () => {
        const cur = Math.floor(html5Vid.currentTime);
        const match = vqs.find(q => !triggeredIds.has(q.id) && cur >= q.timestampSec && cur <= q.timestampSec + 2);
        if (match) {
          triggeredIds.add(match.id);
          html5Vid.pause();
          showQuestionOverlay(match, () => html5Vid.play());
        }
      };
    }

    if (ytId) {
      const mountYt = () => {
        if (!window.YT || !window.YT.Player) return;
        ytPlayerInstance = new window.YT.Player("ytPlayerMount", {
          videoId: ytId,
          events: {
            onReady: () => {
              if (!vqs.length) return;
              ytPollTimer = setInterval(() => {
                if (!ytPlayerInstance || !ytPlayerInstance.getCurrentTime) return;
                const cur = Math.floor(ytPlayerInstance.getCurrentTime());
                const match = vqs.find(q => !triggeredIds.has(q.id) && cur >= q.timestampSec && cur <= q.timestampSec + 2);
                if (match) {
                  triggeredIds.add(match.id);
                  ytPlayerInstance.pauseVideo();
                  showQuestionOverlay(match, () => ytPlayerInstance.playVideo());
                }
              }, 500);
            }
          }
        });
      };
      if (window.YT && window.YT.Player) {
        mountYt();
      } else {
        const tag = document.createElement("script");
        tag.src = "https://www.youtube.com/iframe_api";
        document.head.appendChild(tag);
        window.onYouTubeIframeAPIReady = mountYt;
      }
    }
  }

  // =========================================================
  // 4. VIRTUAL CLASS (JITSI MEET)
  // =========================================================
  function renderVirtualClassView() {
    const c = ctx();
    const esc = c.esc;
    const items = getLmsList("virtual_classes");
    const canEdit = c.isTeacherOrAdmin();

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Lớp học ảo (Jitsi Meet)</h1>
          <p class="page-subtitle">Tạo và tham gia phòng học trực tuyến tương tác 1-nhiều qua nền tảng Jitsi.</p>
        </div>
        <div class="page-actions">
          ${canEdit ? `<button class="btn btn-primary" id="btnAddJitsi" type="button">+ Tạo phòng Jitsi</button>` : ""}
        </div>
      </div>

      ${items.length ? `
        <div class="lms-grid">
          ${items.map(item => `
            <article class="lms-card" style="--card-accent:#7C3AED;">
              <div class="lms-card-head">
                <h3 class="lms-card-title">${esc(item.title)}</h3>
                <span class="pill pill-purple">Jitsi Meet</span>
              </div>
              <div class="lms-card-meta">
                <span>Lớp: <strong>${esc(classNameOf(item.classId))}</strong></span>
                <span>Phòng: <strong class="mono">${esc(item.roomName || item.id)}</strong></span>
                ${item.startTime ? `<span>Giờ: <strong>${esc(item.startTime)}</strong></span>` : ""}
              </div>
              ${item.description ? `<p style="margin:0;font-size:13px;color:var(--on-surface-muted);">${esc(item.description)}</p>` : ""}
              <div class="lms-card-actions">
                <button class="btn btn-primary btn-xs btn-join-jitsi" data-id="${esc(item.id)}" type="button">${canEdit ? "Mở phòng (Quản trị viên)" : "Vào lớp học ảo"}</button>
                <a class="btn btn-outline btn-xs" href="https://meet.ffmuc.net/${esc(item.roomName || item.id)}" target="_blank" rel="noopener noreferrer">Mở tab mới</a>
                ${canEdit ? `<button class="btn btn-danger-outline btn-xs btn-del-jitsi" data-id="${esc(item.id)}" type="button">Xóa</button>` : ""}
              </div>
            </article>
          `).join("")}
        </div>
      ` : `
        <section class="card" style="text-align:center;padding:38px;">
          <p style="margin:0 0 12px;color:var(--on-surface-muted);">Chưa có phòng học ảo Jitsi nào.</p>
          ${canEdit ? `<button class="btn btn-primary" id="btnAddJitsiEmpty" type="button">+ Tạo phòng Jitsi đầu tiên</button>` : ""}
        </section>
      `}
    `;
  }

  function bindVirtualClassView() {
    const c = ctx();
    const esc = c.esc;
    const openCreate = () => {
      const classes = c.getClassesList();
      const defaultRoom = `LopHocONha-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      c.openModal(`
        <div class="modal-head">
          <h3 class="modal-title">Tạo phòng học ảo Jitsi</h3>
          <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
        </div>
        <form id="jitsiForm">
          <div class="form-group">
            <label class="form-label" for="jitTitle">Tên buổi học *</label>
            <input class="input-control" id="jitTitle" type="text" required placeholder="VD: Ôn tập Tin học buổi 1" />
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label" for="jitClassId">Lớp học</label>
              <select class="select-control" id="jitClassId">
                <option value="">Tất cả lớp</option>
                ${classes.map(cl => `<option value="${esc(cl.id)}">${esc(cl.name)}</option>`).join("")}
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="jitTime">Thời gian</label>
              <input class="input-control" id="jitTime" type="text" placeholder="VD: 19:30 hôm nay" />
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="jitRoom">Mã phòng Jitsi *</label>
            <input class="input-control mono" id="jitRoom" type="text" required value="${esc(defaultRoom)}" />
          </div>
          <div class="form-group">
            <label class="form-label" for="jitDesc">Ghi chú</label>
            <input class="input-control" id="jitDesc" type="text" placeholder="Nội dung buổi học..." />
          </div>
          <div class="modal-footer">
            <button class="btn btn-outline" id="btnCancelModal" type="button">Hủy</button>
            <button class="btn btn-primary" type="submit">Tạo phòng</button>
          </div>
        </form>
      `);
      document.getElementById("btnCloseModal").onclick = c.closeModal;
      document.getElementById("btnCancelModal").onclick = c.closeModal;
      document.getElementById("jitsiForm").onsubmit = async (e) => {
        e.preventDefault();
        const id = c.uid("jit");
        const roomName = document.getElementById("jitRoom").value.trim().replace(/[^A-Za-z0-9_-]/g, "") || defaultRoom;
        const payload = {
          id,
          title: document.getElementById("jitTitle").value.trim(),
          classId: document.getElementById("jitClassId").value,
          startTime: document.getElementById("jitTime").value.trim(),
          roomName,
          url: `https://meet.ffmuc.net/${roomName}`,
          description: document.getElementById("jitDesc").value.trim(),
          createdAt: Date.now(),
          createdBy: c.state.auth?.username || "admin"
        };
        try {
          await c.DB.saveLmsItem("virtual_classes", id, payload);
          if (!c.state.db.lms.virtual_classes) c.state.db.lms.virtual_classes = {};
          c.state.db.lms.virtual_classes[id] = payload;
          c.DB.writeCache(c.state.db);
          if (c.pushAutoNotification) {
            c.pushAutoNotification(
              `Lớp học ảo mới: ${payload.title}`,
              `Giáo viên vừa tạo phòng học ảo <strong>${esc(payload.title)}</strong> (${esc(classNameOf(payload.classId))}). Học sinh vào mục <strong>Lớp học ảo</strong> để tham gia.`,
              payload.classId
            );
          }
          c.closeModal();
          c.showToast("Đã tạo phòng học ảo Jitsi.", "success");
          c.render();
        } catch (err) {
          c.showToast("Lỗi lưu: " + err.message, "error");
        }
      };
    };

    const btnAdd = document.getElementById("btnAddJitsi") || document.getElementById("btnAddJitsiEmpty");
    if (btnAdd) btnAdd.onclick = openCreate;

    document.querySelectorAll(".btn-join-jitsi").forEach(btn => {
      btn.onclick = () => {
        const item = getLmsMap("virtual_classes")[btn.dataset.id];
        if (!item) return;
        const room = item.roomName || item.id;
        const isHost = c.isTeacherOrAdmin();
        const displayName = c.state.auth?.fullName || c.state.auth?.username || "HocVien";
        const domain = "meet.ffmuc.net";

        c.openModal(`
          <div class="modal-head">
            <div>
              <h3 class="modal-title">Phòng Jitsi: ${esc(item.title)}</h3>
              <div style="font-size:12px;color:var(--on-surface-muted);">
                ${isHost ? `<span class="pill pill-green">Bạn đang vào với quyền Quản trị viên phòng (Moderator)</span>` : `<span class="pill pill-muted">Thành viên lớp học</span>`}
              </div>
            </div>
            <div style="display:flex;gap:8px;">
              <a class="btn btn-outline btn-xs" href="https://${domain}/${esc(room)}" target="_blank" rel="noopener noreferrer">Mở tab mới</a>
              <button class="btn btn-outline btn-xs" id="btnCloseJitsiModal" type="button">Rời phòng</button>
            </div>
          </div>
          <div id="jitsiMountBox" style="height:70vh;min-height:420px;border-radius:14px;overflow:hidden;border:1px solid var(--outline);background:#111;"></div>
        `, true);

        const closeJitsi = () => {
          if (jitsiApiInstance && jitsiApiInstance.dispose) {
            try { jitsiApiInstance.dispose(); } catch {}
          }
          jitsiApiInstance = null;
          c.closeModal();
        };
        document.getElementById("btnCloseJitsiModal").onclick = closeJitsi;

        const mountJitsi = () => {
          const parentNode = document.getElementById("jitsiMountBox");
          if (!parentNode) return;
          if (window.JitsiMeetExternalAPI) {
            jitsiApiInstance = new window.JitsiMeetExternalAPI(domain, {
              roomName: room,
              parentNode,
              width: "100%",
              height: "100%",
              userInfo: {
                displayName: isHost ? `${displayName} (GV)` : displayName
              },
              configOverwrite: {
                prejoinPageEnabled: false,
                disableDeepLinking: true,
                startWithAudioMuted: !isHost,
                startWithVideoMuted: false
              },
              interfaceConfigOverwrite: {
                SHOW_JITSI_WATERMARK: false,
                TOOLBAR_BUTTONS: isHost
                  ? ["microphone", "camera", "desktop", "chat", "raisehand", "participants-pane", "tileview", "mute-everyone", "security", "fullscreen", "hangup"]
                  : ["microphone", "camera", "chat", "raisehand", "tileview", "fullscreen", "hangup"]
              }
            });
          } else {
            parentNode.innerHTML = `<iframe src="https://${domain}/${esc(room)}#config.prejoinPageEnabled=false&userInfo.displayName=%22${encodeURIComponent(displayName)}%22" allow="camera; microphone; fullscreen; display-capture; autoplay" style="width:100%;height:100%;border:0;"></iframe>`;
          }
        };

        if (window.JitsiMeetExternalAPI) {
          mountJitsi();
        } else {
          const sc = document.createElement("script");
          sc.src = `https://${domain}/external_api.js`;
          sc.onload = mountJitsi;
          sc.onerror = mountJitsi;
          document.head.appendChild(sc);
        }
      };
    });

    document.querySelectorAll(".btn-del-jitsi").forEach(btn => {
      btn.onclick = async () => {
        if (!confirm("Xóa phòng học ảo này?")) return;
        const id = btn.dataset.id;
        try {
          await c.DB.deleteLmsItem("virtual_classes", id);
          delete c.state.db.lms.virtual_classes[id];
          c.DB.writeCache(c.state.db);
          c.showToast("Đã xóa phòng học ảo.", "success");
          c.render();
        } catch (err) {
          c.showToast("Lỗi xóa: " + err.message, "error");
        }
      };
    });
  }

  function renderStudentClassesView() {
    const c = ctx();
    const esc = c.esc;
    const myClassIds = getStudentClassIds();
    const myClasses = myClassIds.length
      ? c.getClassesList().filter(cl => myClassIds.includes(cl.id))
      : [];

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Lớp học của bạn</h1>
          <p class="page-subtitle">Danh sách các lớp học bạn đang tham gia do Admin / Phụ trách phân công.</p>
        </div>
      </div>

      ${myClasses.length ? `
        <div class="lms-grid">
          ${myClasses.map(cls => {
            const sessionsCount = c.getSessionsForClass(cls.id).length;
            const studentsCount = c.getStudentsForClass(cls.id).length;
            return `
              <article class="lms-card" style="--card-accent:var(--primary);">
                <div class="lms-card-head">
                  <h3 class="lms-card-title">${esc(cls.name)}</h3>
                  ${cls.code ? `<span class="pill pill-orange mono">${esc(cls.code)}</span>` : ""}
                </div>
                <div class="lms-card-meta">
                  ${cls.teacher ? `<span>Giáo viên: <strong>${esc(cls.teacher)}</strong></span>` : ""}
                  <span>Sĩ số: <strong>${studentsCount}</strong></span>
                  <span>Số buổi: <strong>${sessionsCount}</strong></span>
                </div>
                ${cls.schedule ? `<div style="font-size:12.5px;color:var(--on-surface-muted);">Lịch học: ${esc(cls.schedule)}</div>` : ""}
                <div class="lms-card-actions">
                  <button class="btn btn-primary btn-xs btn-stu-cls-goto" data-cid="${esc(cls.id)}" data-view="lectures" type="button">Bài giảng</button>
                  <button class="btn btn-outline btn-xs btn-stu-cls-goto" data-cid="${esc(cls.id)}" data-view="student_qr" type="button">Điểm danh</button>
                  <button class="btn btn-outline btn-xs btn-stu-cls-goto" data-cid="${esc(cls.id)}" data-view="gradebook" type="button">Bảng điểm</button>
                </div>
              </article>
            `;
          }).join("")}
        </div>
      ` : `
        <section class="card" style="text-align:center;padding:38px;">
          <p style="margin:0;color:var(--on-surface-muted);">Tài khoản của bạn chưa được gán vào lớp học nào. Vui lòng liên hệ Giáo viên / Admin.</p>
        </section>
      `}
    `;
  }

  function bindStudentClassesView() {
    const c = ctx();
    document.querySelectorAll(".btn-stu-cls-goto").forEach(btn => {
      btn.onclick = () => {
        c.state.selectedClassId = btn.dataset.cid;
        c.setView(btn.dataset.view);
      };
    });
  }

  // =========================================================
  // 5. GRADEBOOK (ĐĐGtx HS1, ĐĐGgk HS2, ĐĐGck HS3 + CÁCH NHAU DẤU CÁCH)
  // =========================================================
  function parseSpaceScores(rawStr) {
    if (rawStr === null || rawStr === undefined || rawStr === "") return [];
    return String(rawStr)
      .trim()
      .split(/\s+/)
      .map(s => Number(s.replace(",", ".")))
      .filter(n => !isNaN(n) && n >= 0 && n <= 10);
  }

  function avgOfNums(nums) {
    if (!nums.length) return null;
    return nums.reduce((a, b) => a + b, 0) / nums.length;
  }

  function calcGradeRank(avg) {
    if (avg === null || isNaN(avg)) return { label: "—", cls: "pill-muted" };
    if (avg >= 8.0) return { label: "Tốt", cls: "pill-green" };
    if (avg >= 6.5) return { label: "Khá", cls: "pill-blue" };
    if (avg >= 5.0) return { label: "Đạt", cls: "pill-orange" };
    return { label: "Chưa đạt", cls: "pill-red" };
  }

  function calcOverallRewardRank(classAvgs) {
    if (!classAvgs.length) return { rank: "—", pillCls: "pill-muted", reward: "Không thưởng", overallAvg: null };
    const overallAvg = Math.round((classAvgs.reduce((a, b) => a + b, 0) / classAvgs.length) * 10) / 10;
    const minAvg = Math.min(...classAvgs);
    const countGe9 = classAvgs.filter(v => v >= 9.0).length;

    // Quy chế Thông tư 22/2021 THCS/THPT mới
    if ((overallAvg >= 9.0 && minAvg >= 6.5) || (overallAvg >= 8.0 && minAvg >= 6.5 && countGe9 >= 6)) {
      return { rank: "Học sinh Xuất sắc", pillCls: "pill-green", reward: "Quà 50.000đ (50k)", overallAvg };
    }
    if (overallAvg >= 8.0 && minAvg >= 6.5) {
      return { rank: "Học sinh Giỏi", pillCls: "pill-blue", reward: "Quà 25.000đ (25k)", overallAvg };
    }
    if (overallAvg >= 6.5 && minAvg >= 5.0) {
      return { rank: "Học sinh Khá", pillCls: "pill-orange", reward: "Quà 10.000đ (10k)", overallAvg };
    }
    if (overallAvg >= 5.0 && minAvg >= 3.5) {
      return { rank: "Đạt", pillCls: "pill-muted", reward: "Không thưởng", overallAvg };
    }
    return { rank: "Chưa đạt", pillCls: "pill-red", reward: "Không thưởng", overallAvg };
  }

  function computeStudentClassTermAvg(stu, cls, termKey, allSubs) {
    const classManualRoot = getLmsMap("gradebook_manual")[cls.id] || {};
    const termMap = classManualRoot[termKey] || (termKey === "hk1" && !classManualRoot.hk1 && !classManualRoot.hk2 ? classManualRoot : {});
    const key = stu.accountUsername || stu.studentCode || stu.id;
    const man = termMap[key] || {};
    const stuSubs = allSubs.filter(sub =>
      (!cls || !sub.classId || sub.classId === cls.id) &&
      ((stu.accountUsername && sub.studentUsername === stu.accountUsername) ||
       String(sub.studentName || "").toLowerCase() === String(stu.fullName || "").toLowerCase())
    );
    const testSubs = stuSubs.filter(s => s.targetType === "test");
    const examSubs = stuSubs.filter(s => s.targetType === "exam");
    const autoTxStr = termKey === "hk1" ? testSubs.map(s => s.score).join(" ") : "";
    const autoCkStr = termKey === "hk1" && examSubs.length ? String(examSubs[0].score) : "";

    const txRaw = man.tx !== undefined && man.tx !== "" ? String(man.tx) : autoTxStr;
    const gkRaw = man.gk !== undefined && man.gk !== "" ? String(man.gk) : "";
    const ckRaw = man.ck !== undefined && man.ck !== "" ? String(man.ck) : autoCkStr;

    const txAvg = avgOfNums(parseSpaceScores(txRaw));
    const gkAvg = avgOfNums(parseSpaceScores(gkRaw));
    const ckAvg = avgOfNums(parseSpaceScores(ckRaw));
    let wSum = 0;
    let wTot = 0;
    if (txAvg !== null) { wSum += txAvg * 1; wTot += 1; }
    if (gkAvg !== null) { wSum += gkAvg * 2; wTot += 2; }
    if (ckAvg !== null) { wSum += ckAvg * 3; wTot += 3; }
    const avg = wTot > 0 ? Math.round((wSum / wTot) * 10) / 10 : null;
    return { key, txRaw, gkRaw, ckRaw, avg };
  }

  function computeStudentClassFinalAvg(stu, cls, allSubs) {
    const sem = cls.semester || "Kỳ 1";
    if (sem === "Kỳ 1") return computeStudentClassTermAvg(stu, cls, "hk1", allSubs).avg;
    if (sem === "Kỳ 2") return computeStudentClassTermAvg(stu, cls, "hk2", allSubs).avg;
    const a1 = computeStudentClassTermAvg(stu, cls, "hk1", allSubs).avg;
    const a2 = computeStudentClassTermAvg(stu, cls, "hk2", allSubs).avg;
    if (a1 !== null && a2 !== null) return Math.round(((a1 + a2 * 2) / 3) * 10) / 10;
    return a2 !== null ? a2 : a1;
  }

  function renderGradebookView() {
    const c = ctx();
    const esc = c.esc;
    const cls = c.ensureSelectedClass();
    const canEdit = c.isTeacherOrAdmin();
    const classes = c.isStudent()
      ? c.getClassesList().filter(cl => getStudentClassIds().includes(cl.id))
      : c.getClassesList();
    const activeCls = classes.find(cl => cl.id === cls?.id) || classes[0] || null;
    if (activeCls && activeCls.id !== c.state.selectedClassId) {
      c.state.selectedClassId = activeCls.id;
    }

    const clsSem = activeCls?.semester || "Kỳ 1";
    if (clsSem === "Kỳ 1") activeGradebookSem = "hk1";
    else if (clsSem === "Kỳ 2") activeGradebookSem = "hk2";
    else if (!["hk1", "hk2", "year"].includes(activeGradebookSem)) activeGradebookSem = "hk1";

    const students = activeCls ? c.getStudentsForClass(activeCls.id) : [];
    const allSubs = Object.values(getLmsMap("submissions")).sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));

    let displayStudents = students;
    if (c.isStudent()) {
      const uname = String(c.state.auth?.username || "").toLowerCase();
      const scode = String(c.state.auth?.studentCode || "").toLowerCase();
      const sname = String(c.state.auth?.fullName || "").toLowerCase();
      displayStudents = students.filter(s =>
        (uname && String(s.accountUsername || "").toLowerCase() === uname) ||
        (scode && String(s.studentCode || "").toLowerCase() === scode) ||
        (sname && String(s.fullName || "").toLowerCase() === sname)
      );
    }

    const isYearTab = clsSem === "Cả 2 kỳ" && activeGradebookSem === "year";
    const rowsHtml = displayStudents.map((stu, idx) => {
      if (isYearTab) {
        const a1 = computeStudentClassTermAvg(stu, activeCls, "hk1", allSubs).avg;
        const a2 = computeStudentClassTermAvg(stu, activeCls, "hk2", allSubs).avg;
        const cn = computeStudentClassFinalAvg(stu, activeCls, allSubs);
        const rank = calcGradeRank(cn);
        return `
          <tr>
            <td>${idx + 1}</td>
            <td class="mono">${esc(stu.studentCode || "—")}</td>
            <td><strong>${esc(stu.fullName)}</strong></td>
            <td style="text-align:center;"><strong>${a1 !== null ? a1 : "—"}</strong></td>
            <td style="text-align:center;"><strong>${a2 !== null ? a2 : "—"}</strong></td>
            <td style="text-align:center;"><strong style="font-size:15px;color:var(--primary);">${cn !== null ? cn : "—"}</strong></td>
            <td style="text-align:center;"><span class="pill ${rank.cls}">${rank.label}</span></td>
          </tr>
        `;
      }

      const d = computeStudentClassTermAvg(stu, activeCls, activeGradebookSem, allSubs);
      const rank = calcGradeRank(d.avg);
      return `
        <tr>
          <td>${idx + 1}</td>
          <td class="mono">${esc(stu.studentCode || "—")}</td>
          <td><strong>${esc(stu.fullName)}</strong></td>
          <td style="text-align:center;">
            ${canEdit ? `<input class="input-control gb-inp mono" data-key="${esc(d.key)}" data-field="tx" type="text" placeholder="VD: 9 8.5 10" value="${esc(d.txRaw)}" style="min-width:120px;height:34px;text-align:center;margin:0 auto;" />` : `<strong class="mono">${esc(d.txRaw || "—")}</strong>`}
          </td>
          <td style="text-align:center;">
            ${canEdit ? `<input class="input-control gb-inp mono" data-key="${esc(d.key)}" data-field="gk" type="text" placeholder="VD: 8.5" value="${esc(d.gkRaw)}" style="min-width:100px;height:34px;text-align:center;margin:0 auto;" />` : `<strong class="mono">${esc(d.gkRaw || "—")}</strong>`}
          </td>
          <td style="text-align:center;">
            ${canEdit ? `<input class="input-control gb-inp mono" data-key="${esc(d.key)}" data-field="ck" type="text" placeholder="VD: 9" value="${esc(d.ckRaw)}" style="min-width:100px;height:34px;text-align:center;margin:0 auto;" />` : `<strong class="mono">${esc(d.ckRaw || "—")}</strong>`}
          </td>
          <td style="text-align:center;"><strong style="font-size:15px;color:var(--primary);">${d.avg !== null ? d.avg : "—"}</strong></td>
          <td style="text-align:center;"><span class="pill ${rank.cls}">${rank.label}</span></td>
        </tr>
      `;
    }).join("");

    // Multi-class overall average + ranking + reward across all classes
    const studentRosterMap = new Map();
    const allClasses = c.getClassesList();
    allClasses.forEach(cl => {
      c.getStudentsForClass(cl.id).forEach(stu => {
        if (c.isStudent()) {
          const uname = String(c.state.auth?.username || "").toLowerCase();
          const scode = String(c.state.auth?.studentCode || "").toLowerCase();
          const sname = String(c.state.auth?.fullName || "").toLowerCase();
          const match = (uname && String(stu.accountUsername || "").toLowerCase() === uname) ||
            (scode && String(stu.studentCode || "").toLowerCase() === scode) ||
            (sname && String(stu.fullName || "").toLowerCase() === sname);
          if (!match) return;
        }
        const identity = stu.accountUsername || stu.studentCode || stu.fullName.toLowerCase();
        if (!studentRosterMap.has(identity)) {
          studentRosterMap.set(identity, { fullName: stu.fullName, studentCode: stu.studentCode, avgs: [] });
        }
        const clAvg = computeStudentClassFinalAvg(stu, cl, allSubs);
        if (clAvg !== null) {
          studentRosterMap.get(identity).avgs.push(clAvg);
        }
      });
    });

    const summaryRowsHtml = Array.from(studentRosterMap.values()).map((entry, idx) => {
      const res = calcOverallRewardRank(entry.avgs);
      return `
        <tr>
          <td>${idx + 1}</td>
          <td class="mono">${esc(entry.studentCode || "—")}</td>
          <td><strong>${esc(entry.fullName)}</strong></td>
          <td style="text-align:center;">${entry.avgs.length}</td>
          <td style="text-align:center;"><strong style="font-size:15px;color:var(--primary);">${res.overallAvg !== null ? res.overallAvg : "—"}</strong></td>
          <td style="text-align:center;"><span class="pill ${res.pillCls}">${esc(res.rank)}</span></td>
          <td style="text-align:center;"><strong>${esc(res.reward)}</strong></td>
        </tr>
      `;
    }).join("");

    let subsToShow = allSubs;
    if (c.isStudent()) {
      subsToShow = allSubs.filter(s => s.studentUsername === c.state.auth?.username);
    }

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Bảng điểm &amp; Xếp loại</h1>
          <p class="page-subtitle">Điểm từng cột cách nhau bởi dấu cách (VD: 9 8.5 10). Tính theo quy chế THCS/THPT mới (Thông tư 22/2021).</p>
        </div>
        <div class="page-actions">
          ${canEdit && activeCls && !isYearTab ? `<button class="btn btn-primary" id="btnSaveGradebook" type="button">Lưu bảng điểm</button>` : ""}
        </div>
      </div>

      ${classes.length ? `
        <section class="card" style="margin-bottom:16px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
            <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
              <label class="form-label" for="gbClassSelect" style="margin:0;">Chọn lớp:</label>
              <select class="select-control" id="gbClassSelect" style="max-width:280px;">
                ${classes.map(cl => `<option value="${esc(cl.id)}" ${cl.id === activeCls?.id ? "selected" : ""}>${esc(cl.name)} (${esc(cl.semester || "Kỳ 1")})</option>`).join("")}
              </select>
            </div>
            ${clsSem === "Cả 2 kỳ" ? `
              <div class="tab-bar" style="margin:0;">
                <button class="tab-btn ${activeGradebookSem === "hk1" ? "active" : ""}" data-sem="hk1" type="button">Học kỳ 1</button>
                <button class="tab-btn ${activeGradebookSem === "hk2" ? "active" : ""}" data-sem="hk2" type="button">Học kỳ 2</button>
                <button class="tab-btn ${activeGradebookSem === "year" ? "active" : ""}" data-sem="year" type="button">Tổng kết cả năm</button>
              </div>
            ` : `<span class="pill pill-orange">Chế độ lớp: ${esc(clsSem)}</span>`}
          </div>
        </section>
      ` : ""}

      <section class="card" style="margin-bottom:20px;">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              ${isYearTab ? `
                <tr>
                  <th>STT</th>
                  <th>MÃ HS</th>
                  <th>HỌ VÀ TÊN</th>
                  <th style="text-align:center;">ĐTB HK1</th>
                  <th style="text-align:center;">ĐTB HK2 (HS 2)</th>
                  <th style="text-align:center;">ĐTB Cả năm</th>
                  <th style="text-align:center;">Xếp loại môn</th>
                </tr>
              ` : `
                <tr>
                  <th>STT</th>
                  <th>MÃ HS</th>
                  <th>HỌ VÀ TÊN</th>
                  <th style="text-align:center;">ĐĐGtx<div style="font-size:11px;font-weight:500;">Hệ số 1 · Chuyên cần</div></th>
                  <th style="text-align:center;">ĐĐGgk<div style="font-size:11px;font-weight:500;">Hệ số 2</div></th>
                  <th style="text-align:center;">ĐĐGck<div style="font-size:11px;font-weight:500;">Hệ số 3</div></th>
                  <th style="text-align:center;">Điểm tổng kết</th>
                  <th style="text-align:center;">Xếp loại</th>
                </tr>
              `}
            </thead>
            <tbody>
              ${rowsHtml || `<tr><td colspan="${isYearTab ? 7 : 8}" style="text-align:center;padding:24px;color:var(--on-surface-muted);">Chưa có học sinh trong lớp này.</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card" style="margin-bottom:20px;">
        <div class="card-header-row">
          <div>
            <h2 class="card-title">Tổng kết chung các lớp học, Xếp loại &amp; Phần thưởng</h2>
            <p style="margin:2px 0 0;font-size:12.5px;color:var(--on-surface-muted);">Xuất sắc: 50k · Giỏi: 25k · Khá: 10k · Đạt / Chưa đạt: Không thưởng</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>STT</th>
                <th>MÃ HS</th>
                <th>HỌ VÀ TÊN</th>
                <th style="text-align:center;">SỐ LỚP CÓ ĐIỂM</th>
                <th style="text-align:center;">ĐTB CÁC LỚP</th>
                <th style="text-align:center;">XẾP LOẠI</th>
                <th style="text-align:center;">PHẦN THƯỞNG</th>
              </tr>
            </thead>
            <tbody>
              ${summaryRowsHtml || `<tr><td colspan="7" style="text-align:center;padding:24px;color:var(--on-surface-muted);">Chưa có dữ liệu tổng kết.</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div class="card-header-row">
          <h2 class="card-title">Lịch sử bài kiểm tra &amp; kỳ thi đã nộp (${subsToShow.length})</h2>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>STT</th>
                <th>HỌC SINH</th>
                <th>BÀI LÀM</th>
                <th>LOẠI</th>
                <th>ĐIỂM</th>
                <th>CHỐNG GIAN LẬN</th>
                <th>THỜI GIAN NỘP</th>
                ${canEdit ? `<th>THAO TÁC</th>` : ""}
              </tr>
            </thead>
            <tbody>
              ${subsToShow.length ? subsToShow.map((s, idx) => `
                <tr>
                  <td>${idx + 1}</td>
                  <td><strong>${esc(s.studentName)}</strong></td>
                  <td>${esc(s.targetTitle)}</td>
                  <td><span class="pill ${s.targetType === "exam" ? "pill-rose" : "pill-orange"}">${s.targetType === "exam" ? "Kỳ thi" : "Kiểm tra"}</span></td>
                  <td><strong style="color:var(--emerald);">${s.score}/${s.maxScore}</strong></td>
                  <td>${s.tabSwitches ? `<span class="pill pill-red">Chuyển tab: ${s.tabSwitches} lần</span>` : `<span class="pill pill-green">Hợp lệ</span>`}</td>
                  <td style="font-size:12px;color:var(--on-surface-muted);">${new Date(s.submittedAt).toLocaleString("vi-VN")}</td>
                  ${canEdit ? `<td><button class="btn btn-outline btn-xs btn-grade-essay" data-subid="${esc(s.id)}" type="button">Xem / Chấm tự luận</button></td>` : ""}
                </tr>
              `).join("") : `<tr><td colspan="${canEdit ? 8 : 7}" style="text-align:center;padding:24px;color:var(--on-surface-muted);">Chưa có bài nộp trực tuyến.</td></tr>`}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function bindGradebookView() {
    const c = ctx();
    const esc = c.esc;
    const sel = document.getElementById("gbClassSelect");
    if (sel) {
      sel.onchange = () => {
        c.state.selectedClassId = sel.value;
        c.render();
      };
    }
    document.querySelectorAll(".tab-btn[data-sem]").forEach(btn => {
      btn.onclick = () => {
        activeGradebookSem = btn.dataset.sem;
        c.render();
      };
    });
    const btnSave = document.getElementById("btnSaveGradebook");
    if (btnSave) {
      btnSave.onclick = async () => {
        const classId = c.state.selectedClassId;
        if (!classId) return;
        const existingRoot = getLmsMap("gradebook_manual")[classId] || {};
        const nextRoot = {
          hk1: existingRoot.hk1 || {},
          hk2: existingRoot.hk2 || {}
        };
        const termMap = {};
        document.querySelectorAll(".gb-inp").forEach(inp => {
          const key = inp.dataset.key;
          const field = inp.dataset.field;
          if (!termMap[key]) termMap[key] = {};
          termMap[key][field] = inp.value.trim();
        });
        nextRoot[activeGradebookSem === "hk2" ? "hk2" : "hk1"] = termMap;
        try {
          await c.DB.saveLmsItem("gradebook_manual", classId, nextRoot);
          if (!c.state.db.lms.gradebook_manual) c.state.db.lms.gradebook_manual = {};
          c.state.db.lms.gradebook_manual[classId] = nextRoot;
          c.DB.writeCache(c.state.db);
          c.showToast("Đã lưu bảng điểm lớp.", "success");
          c.render();
        } catch (err) {
          c.showToast("Lỗi lưu bảng điểm: " + err.message, "error");
        }
      };
    }

    document.querySelectorAll(".btn-grade-essay").forEach(btn => {
      btn.onclick = () => {
        const sub = getLmsMap("submissions")[btn.dataset.subid];
        if (!sub) return;
        const answers = sub.answers || [];
        c.openModal(`
          <div class="modal-head">
            <h3 class="modal-title">Chi tiết &amp; Chấm điểm: ${esc(sub.studentName)}</h3>
            <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
          </div>
          <div style="max-height:48vh;overflow-y:auto;display:flex;flex-direction:column;gap:8px;margin-bottom:14px;">
            ${answers.length ? answers.map((a, i) => `
              <div style="padding:10px;border:1px solid var(--outline);border-radius:10px;background:var(--surface-subtle);">
                <div style="font-weight:700;font-size:13px;">Câu ${i + 1} [${esc(String(a.type || "").toUpperCase())}]: ${esc(a.prompt)}</div>
                <div style="font-size:13px;margin-top:4px;">Trả lời: <strong>${esc(typeof a.answer === "object" ? JSON.stringify(a.answer) : (a.answer || "—"))}</strong></div>
              </div>
            `).join("") : `<p style="color:var(--on-surface-muted);">Không có chi tiết câu trả lời.</p>`}
          </div>
          <form id="gradeSubForm">
            <div class="form-group">
              <label class="form-label" for="subFinalScore">Cập nhật điểm tổng bài làm (thang 10, bao gồm phần tự luận GV chấm)</label>
              <input class="input-control" id="subFinalScore" type="number" min="0" max="10" step="0.1" value="${sub.score}" required />
            </div>
            <div class="modal-footer">
              <button class="btn btn-outline" id="btnCancelModal" type="button">Hủy</button>
              <button class="btn btn-primary" type="submit">Lưu điểm mới</button>
            </div>
          </form>
        `, true);
        document.getElementById("btnCloseModal").onclick = c.closeModal;
        document.getElementById("btnCancelModal").onclick = c.closeModal;
        document.getElementById("gradeSubForm").onsubmit = async (e) => {
          e.preventDefault();
          const newScore = Number(document.getElementById("subFinalScore").value);
          const updated = { ...sub, score: newScore };
          try {
            await c.DB.saveLmsItem("submissions", sub.id, updated);
            c.state.db.lms.submissions[sub.id] = updated;
            c.DB.writeCache(c.state.db);
            c.closeModal();
            c.showToast("Đã cập nhật điểm bài làm.", "success");
            c.render();
          } catch (err) {
            c.showToast("Lỗi lưu điểm: " + err.message, "error");
          }
        };
      };
    });
  }

  // =========================================================
  // 6. TESTS & EXAMS (4 QUESTION TYPES, DOCX/PDF, TIMER, ANTI-CHEAT)
  // =========================================================
  const VIEW_META = {
    tasks: { col: "tasks", title: "Nhiệm vụ học tập", sub: "Bài tập và nhiệm vụ tự học được giao theo từng lớp.", addLabel: "+ Giao nhiệm vụ", accent: "#0D9488", pillClass: "pill-teal" },
    meetings: { col: "meetings", title: "Họp trực tuyến", sub: "Phòng họp trực tuyến cho giáo viên, phụ trách và học sinh.", addLabel: "+ Tạo cuộc họp", accent: "#4F46E5", pillClass: "pill-blue" },
    materials: { col: "materials", title: "Kho học liệu", sub: "Kho học liệu, tài liệu tham khảo dùng chung cho từng đơn vị.", addLabel: "+ Thêm học liệu", accent: "#0284C7", pillClass: "pill-blue" },
    curriculum: { col: "curriculum", title: "Chương trình học", sub: "Khung chương trình và các nội dung tham khảo, bổ trợ.", addLabel: "+ Thêm chương trình", accent: "#C026D3", pillClass: "pill-purple" },
    schedule: { col: "schedules", title: "Thời khóa biểu", sub: "Xem thời khóa biểu học và thi trực tuyến.", addLabel: "+ Thêm lịch học", accent: "#0D9488", pillClass: "pill-teal" },
    tests: { col: "tests", title: "Bài kiểm tra", sub: "Ôn luyện, kiểm tra đa dạng câu hỏi, tính giờ, tự chấm & chống gian lận.", addLabel: "+ Tạo bài kiểm tra", accent: "#EA580C", pillClass: "pill-orange" },
    exams: { col: "exams", title: "Kỳ thi", sub: "Kỳ thi khảo thí trực tuyến có tính giờ, tự chấm & giám sát chống gian lận.", addLabel: "+ Tạo kỳ thi", accent: "#E11D48", pillClass: "pill-rose" }
  };

  function renderQuizListView(viewName) {
    const c = ctx();
    const esc = c.esc;
    const meta = VIEW_META[viewName];
    const items = getLmsList(meta.col);
    const canEdit = c.isTeacherOrAdmin();
    const submissions = Object.values(getLmsMap("submissions"));

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">${esc(meta.title)}</h1>
          <p class="page-subtitle">${esc(meta.sub)}</p>
        </div>
        <div class="page-actions">
          ${canEdit ? `<button class="btn btn-primary" id="btnAddQuiz" type="button">${esc(meta.addLabel)}</button>` : ""}
        </div>
      </div>

      ${items.length ? `
        <div class="lms-grid">
          ${items.map(item => {
            const mySub = submissions.find(s => s.targetId === item.id && s.studentUsername === c.state.auth?.username);
            const qCount = (item.questions || []).length;
            const ac = item.antiCheat || {};
            const acFlags = [
              ac.requireScreenShare ? "Màn hình" : "",
              ac.requireCamera ? "Camera" : "",
              ac.requireMic ? "Mic" : "",
              ac.detectTabSwitch ? "Chống chuyển tab" : ""
            ].filter(Boolean);
            return `
              <article class="lms-card" style="--card-accent:${meta.accent};">
                <div class="lms-card-head">
                  <h3 class="lms-card-title">${esc(item.title)}</h3>
                  <span class="pill ${meta.pillClass}">${esc(item.subject || "Tổng hợp")}</span>
                </div>
                <div class="lms-card-meta">
                  <span>Lớp: <strong>${esc(classNameOf(item.classId))}</strong></span>
                  <span>Số câu: <strong>${qCount}</strong></span>
                  <span>Thời gian: <strong>${item.durationMinutes || 15} phút</strong></span>
                </div>
                ${acFlags.length ? `<div style="font-size:11.5px;color:var(--accent-rose);font-weight:600;">Giám sát: ${esc(acFlags.join(" · "))}</div>` : ""}
                ${mySub ? `<div class="pill pill-green" style="align-self:flex-start;">Đã làm · Điểm: ${mySub.score}/${mySub.maxScore}</div>` : ""}
                <div class="lms-card-actions">
                  <button class="btn btn-primary btn-xs btn-take-quiz" data-id="${esc(item.id)}" type="button">
                    ${c.isStudent() ? (mySub ? "Làm lại" : "Vào làm bài") : "Xem / Làm thử"}
                  </button>
                  ${canEdit ? `<button class="btn btn-danger-outline btn-xs btn-del-quiz" data-id="${esc(item.id)}" type="button">Xóa</button>` : ""}
                </div>
              </article>
            `;
          }).join("")}
        </div>
      ` : `
        <section class="card" style="text-align:center;padding:38px;">
          <p style="margin:0 0 12px;color:var(--on-surface-muted);">Chưa có ${esc(meta.title.toLowerCase())} nào.</p>
          ${canEdit ? `<button class="btn btn-primary" id="btnAddQuizEmpty" type="button">${esc(meta.addLabel)}</button>` : ""}
        </section>
      `}
    `;
  }

  function bindQuizListView(viewName) {
    const c = ctx();
    const meta = VIEW_META[viewName];
    const btnAdd = document.getElementById("btnAddQuiz") || document.getElementById("btnAddQuizEmpty");
    if (btnAdd) btnAdd.onclick = () => openQuizBuilderModal(viewName);

    document.querySelectorAll(".btn-take-quiz").forEach(btn => {
      btn.onclick = () => {
        const item = getLmsMap(meta.col)[btn.dataset.id];
        if (item) openQuizRunnerModal(viewName, item);
      };
    });

    document.querySelectorAll(".btn-del-quiz").forEach(btn => {
      btn.onclick = async () => {
        if (!confirm("Xóa bài này?")) return;
        const id = btn.dataset.id;
        try {
          await c.DB.deleteLmsItem(meta.col, id);
          delete c.state.db.lms[meta.col][id];
          c.DB.writeCache(c.state.db);
          c.showToast("Đã xóa thành công.", "success");
          c.render();
        } catch (err) {
          c.showToast("Lỗi xóa: " + err.message, "error");
        }
      };
    });
  }

  function parseQuestionsFromText(rawText) {
    const blocks = String(rawText || "").trim().split(/\n\s*\n/);
    const questions = [];
    for (const blk of blocks) {
      const lines = blk.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (!lines.length) continue;
      let first = lines[0];
      let type = "mcq";
      if (/^\[TF\]/i.test(first)) { type = "tf"; first = first.replace(/^\[TF\]\s*/i, ""); }
      else if (/^\[SHORT\]/i.test(first)) { type = "short"; first = first.replace(/^\[SHORT\]\s*/i, ""); }
      else if (/^\[ESSAY\]/i.test(first)) { type = "essay"; first = first.replace(/^\[ESSAY\]\s*/i, ""); }

      if (type === "essay") {
        questions.push({ type: "essay", prompt: first, options: [], correctAnswer: "" });
      } else if (type === "short") {
        questions.push({ type: "short", prompt: first, options: [], correctAnswer: (lines[1] || "").replace(/^\*/, "").trim() });
      } else if (type === "tf") {
        const ansLine = (lines.find(l => l.startsWith("*")) || lines[1] || "Đúng").replace(/^\*/, "").trim();
        questions.push({ type: "tf", prompt: first, options: ["Đúng", "Sai"], correctAnswer: ansLine });
      } else if (lines.length >= 2) {
        const options = [];
        let correctIdx = 0;
        lines.slice(1).forEach((opt, idx) => {
          if (opt.startsWith("*")) {
            correctIdx = idx;
            options.push(opt.slice(1).trim());
          } else {
            options.push(opt);
          }
        });
        questions.push({ type: "mcq", prompt: first, options, correctIndex: correctIdx, correctAnswer: options[correctIdx] || "" });
      }
    }
    return questions;
  }

  function openQuizBuilderModal(viewName) {
    const c = ctx();
    const esc = c.esc;
    const meta = VIEW_META[viewName];
    const classes = c.getClassesList();

    c.openModal(`
      <div class="modal-head">
        <h3 class="modal-title">${esc(meta.addLabel.replace(/^\+\s*/, ""))}</h3>
        <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
      </div>
      <form id="quizBuilderForm">
        <div class="form-group">
          <label class="form-label" for="qzTitle">Tên bài *</label>
          <input class="input-control" id="qzTitle" type="text" required placeholder="VD: Kiểm tra 15 phút Chương 1" />
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="qzClassId">Lớp học</label>
            <select class="select-control" id="qzClassId">
              <option value="">Tất cả lớp</option>
              ${classes.map(cl => `<option value="${esc(cl.id)}">${esc(cl.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="qzSubject">Môn học</label>
            <input class="input-control" id="qzSubject" type="text" placeholder="VD: Toán, Tin học..." />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="qzDuration">Thời gian làm bài (phút)</label>
          <input class="input-control" id="qzDuration" type="number" min="1" value="15" />
        </div>

        <div style="border:1px solid var(--outline);border-radius:12px;padding:12px;background:var(--surface-subtle);margin-bottom:12px;">
          <div style="font-weight:700;font-size:13px;margin-bottom:8px;">Cài đặt chống gian lận (tùy chọn Admin / Phụ trách)</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:8px;">
            <label class="checkbox-row" style="margin:0;font-size:13px;"><input type="checkbox" id="acScreen" /> <span>Yêu cầu chia sẻ màn hình</span></label>
            <label class="checkbox-row" style="margin:0;font-size:13px;"><input type="checkbox" id="acCam" /> <span>Yêu cầu bật Camera</span></label>
            <label class="checkbox-row" style="margin:0;font-size:13px;"><input type="checkbox" id="acMic" /> <span>Yêu cầu bật Micro</span></label>
            <label class="checkbox-row" style="margin:0;font-size:13px;"><input type="checkbox" id="acTab" checked /> <span>Phát hiện chuyển tab</span></label>
          </div>
        </div>

        <div style="border:1px solid var(--outline);border-radius:14px;padding:12px;background:var(--surface-subtle);margin-bottom:12px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <strong style="font-size:13.5px;">Nhập câu hỏi trực quan bằng tay</strong>
            <span class="pill pill-orange" id="qzManualCountBadge">0 câu</span>
          </div>
          <div class="form-group" style="margin-bottom:8px;">
            <select class="select-control" id="qzManualType">
              <option value="mcq">Trắc nghiệm nhiều phương án lựa chọn (A, B, C, D)</option>
              <option value="tf">Trắc nghiệm Đúng / Sai (a, b, c, d)</option>
              <option value="short">Trắc nghiệm trả lời ngắn</option>
              <option value="essay">Tự luận (Riêng phần tự luận GV chấm)</option>
            </select>
          </div>
          <div id="qzVisualFields"></div>
          <button class="btn btn-outline btn-xs" id="btnAddQzManual" type="button" style="margin-top:8px;">+ Thêm câu hỏi vào đề</button>
          <div id="qzManualPreview" style="margin-top:8px;display:flex;flex-direction:column;gap:6px;"></div>
        </div>

        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <button class="btn btn-outline btn-xs" id="btnDownloadSampleTemplate" type="button">↓ Tải file mẫu câu hỏi (.txt)</button>
          <label class="btn btn-outline btn-xs" style="cursor:pointer;">
            ↑ Tải lên file .docx / .pdf / .txt
            <input id="qzFileUpload" type="file" accept=".docx,.pdf,.txt" hidden />
          </label>
          <span id="qzUploadStatus" style="font-size:12px;color:var(--on-surface-muted);align-self:center;"></span>
        </div>

        <div class="form-group">
          <label class="form-label" for="qzRaw">Hoặc nhập / dán nhanh từ file (.docx / .pdf / .txt):</label>
          <textarea class="input-control mono" id="qzRaw" rows="4" placeholder="Nội dung từ file tải lên sẽ hiển thị ở đây..."></textarea>
        </div>

        <div class="modal-footer">
          <button class="btn btn-outline" id="btnCancelModal" type="button">Hủy</button>
          <button class="btn btn-primary" type="submit">Lưu bài</button>
        </div>
      </form>
    `, true);

    let attachedPdfData = "";
    let attachedPdfName = "";
    const manualQuestions = [];

    const qzTypeSel = document.getElementById("qzManualType");
    const qzFieldsBox = document.getElementById("qzVisualFields");
    const renderQzFields = (qType) => {
      if (qType === "mcq") {
        qzFieldsBox.innerHTML = `
          <div class="form-group" style="margin-bottom:8px;">
            <input class="input-control" id="qzPrompt" type="text" placeholder="Câu hỏi..." />
          </div>
          <div class="form-grid-2" style="gap:8px;">
            ${["A", "B", "C", "D"].map((lbl, idx) => `
              <div style="display:flex;align-items:center;gap:6px;">
                <input type="radio" name="qzCorrect" value="${idx}" ${idx === 0 ? "checked" : ""} title="Đáp án đúng" />
                <input class="input-control" id="qzOpt${lbl}" type="text" placeholder="${lbl}. Đáp án ${lbl}" style="height:36px;" />
              </div>
            `).join("")}
          </div>
        `;
      } else if (qType === "tf") {
        qzFieldsBox.innerHTML = `
          <div class="form-group" style="margin-bottom:8px;">
            <input class="input-control" id="qzPrompt" type="text" placeholder="Câu hỏi Đúng / Sai..." />
          </div>
          <div style="display:flex;flex-direction:column;gap:6px;">
            ${["a", "b", "c", "d"].map(lbl => `
              <div style="display:flex;align-items:center;gap:8px;">
                <strong style="width:22px;">${lbl})</strong>
                <input class="input-control" id="qzTfText_${lbl}" type="text" placeholder="Nội dung ý ${lbl})..." style="height:34px;flex:1;" />
                <select class="select-control" id="qzTfVal_${lbl}" style="width:74px;height:34px;padding:0 8px;">
                  <option value="Đ">Đ</option>
                  <option value="S">S</option>
                </select>
              </div>
            `).join("")}
          </div>
        `;
      } else if (qType === "short") {
        qzFieldsBox.innerHTML = `
          <div class="form-group" style="margin-bottom:8px;">
            <input class="input-control" id="qzPrompt" type="text" placeholder="Câu hỏi trả lời ngắn..." />
          </div>
          <input class="input-control" id="qzShortAns" type="text" placeholder="Đáp án: (VD: 10)" />
        `;
      } else {
        qzFieldsBox.innerHTML = `
          <div class="form-group" style="margin-bottom:8px;">
            <input class="input-control" id="qzPrompt" type="text" placeholder="Câu hỏi tự luận..." />
          </div>
          <input class="input-control" id="qzEssayGuide" type="text" placeholder="Đáp án / Hướng dẫn chấm (Riêng phần tự luận GV chấm)" />
        `;
      }
    };
    const renderQzPreview = () => {
      document.getElementById("qzManualCountBadge").textContent = `${manualQuestions.length} câu`;
      document.getElementById("qzManualPreview").innerHTML = manualQuestions.map((q, idx) => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 10px;background:var(--surface);border:1px solid var(--outline);border-radius:8px;font-size:12.5px;">
          <span><strong>Câu ${idx + 1}</strong> [${q.type.toUpperCase()}]: ${esc(q.prompt)}</span>
          <button class="btn btn-danger-outline btn-xs btn-rm-qzm" data-idx="${idx}" type="button">Xóa</button>
        </div>
      `).join("");
      document.querySelectorAll(".btn-rm-qzm").forEach(b => {
        b.onclick = () => {
          manualQuestions.splice(Number(b.dataset.idx), 1);
          renderQzPreview();
        };
      });
    };
    renderQzFields(qzTypeSel.value);
    qzTypeSel.onchange = () => renderQzFields(qzTypeSel.value);

    document.getElementById("btnAddQzManual").onclick = () => {
      const qType = qzTypeSel.value;
      const prompt = (document.getElementById("qzPrompt")?.value || "").trim();
      if (!prompt) {
        c.showToast("Vui lòng nhập nội dung câu hỏi.", "warning");
        return;
      }
      let qObj = null;
      if (qType === "mcq") {
        const opts = ["A", "B", "C", "D"].map(lbl => (document.getElementById(`qzOpt${lbl}`)?.value || "").trim() || `Phương án ${lbl}`);
        const cIdx = Number(document.querySelector('input[name="qzCorrect"]:checked')?.value || 0);
        qObj = { type: "mcq", prompt, options: opts, correctIndex: cIdx, correctAnswer: opts[cIdx] };
      } else if (qType === "tf") {
        const statements = ["a", "b", "c", "d"].map(lbl => ({
          label: lbl,
          text: (document.getElementById(`qzTfText_${lbl}`)?.value || "").trim() || `Ý ${lbl})`,
          answer: document.getElementById(`qzTfVal_${lbl}`)?.value || "Đ"
        }));
        qObj = { type: "tf", prompt, statements };
      } else if (qType === "short") {
        qObj = { type: "short", prompt, options: [], correctAnswer: (document.getElementById("qzShortAns")?.value || "").trim() };
      } else {
        qObj = { type: "essay", prompt, options: [], correctAnswer: (document.getElementById("qzEssayGuide")?.value || "").trim() };
      }
      manualQuestions.push(qObj);
      renderQzFields(qType);
      renderQzPreview();
    };

    document.getElementById("btnDownloadSampleTemplate").onclick = () => {
      const sample = [
        "Câu 1: 2 + 2 bằng mấy?",
        "3",
        "*4",
        "5",
        "6",
        "",
        "[TF] Trái Đất quay quanh Mặt Trời?",
        "*Đúng",
        "",
        "[SHORT] Thủ đô của Việt Nam là gì?",
        "Hà Nội",
        "",
        "[ESSAY] Trình bày ngắn gọn suy nghĩ của em về bài học."
      ].join("\n");
      const blob = new Blob([sample], { type: "text/plain;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "mau-cau-hoi.txt";
      a.click();
    };

    document.getElementById("qzFileUpload").onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      const statusEl = document.getElementById("qzUploadStatus");
      statusEl.textContent = "Đang đọc file...";
      const lower = file.name.toLowerCase();
      try {
        if (lower.endsWith(".txt")) {
          document.getElementById("qzRaw").value = await file.text();
          statusEl.textContent = `Đã nạp từ ${file.name}`;
        } else if (lower.endsWith(".docx") && window.mammoth) {
          const buf = await file.arrayBuffer();
          const res = await window.mammoth.extractRawText({ arrayBuffer: buf });
          document.getElementById("qzRaw").value = res.value || "";
          statusEl.textContent = `Đã trích xuất từ ${file.name}`;
        } else if (lower.endsWith(".pdf")) {
          if (file.size <= 3 * 1024 * 1024) {
            const reader = new FileReader();
            reader.onload = () => {
              attachedPdfData = reader.result;
              attachedPdfName = file.name;
            };
            reader.readAsDataURL(file);
          }
          if (window.pdfjsLib) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
            const buf = await file.arrayBuffer();
            const pdf = await window.pdfjsLib.getDocument({ data: buf }).promise;
            let fullText = "";
            for (let p = 1; p <= pdf.numPages; p++) {
              const page = await pdf.getPage(p);
              const content = await page.getTextContent();
              fullText += content.items.map(it => it.str).join(" ") + "\n\n";
            }
            if (fullText.trim()) {
              document.getElementById("qzRaw").value = fullText.trim();
            }
            statusEl.textContent = `Đã tải PDF: ${file.name}`;
          }
        }
      } catch (err) {
        statusEl.textContent = "Lỗi đọc file: " + err.message;
      }
    };

    document.getElementById("btnCloseModal").onclick = c.closeModal;
    document.getElementById("btnCancelModal").onclick = c.closeModal;
    document.getElementById("quizBuilderForm").onsubmit = async (e) => {
      e.preventDefault();
      const parsedFromText = parseQuestionsFromText(document.getElementById("qzRaw").value);
      const questions = [...manualQuestions, ...parsedFromText];
      if (!questions.length && !attachedPdfData) {
        c.showToast("Vui lòng thêm ít nhất 1 câu hỏi hoặc tải lên file PDF.", "warning");
        return;
      }
      const id = c.uid(meta.col.slice(0, 3));
      const payload = {
        id,
        title: document.getElementById("qzTitle").value.trim(),
        classId: document.getElementById("qzClassId").value,
        subject: document.getElementById("qzSubject").value.trim(),
        durationMinutes: Number(document.getElementById("qzDuration").value) || 15,
        antiCheat: {
          requireScreenShare: document.getElementById("acScreen").checked,
          requireCamera: document.getElementById("acCam").checked,
          requireMic: document.getElementById("acMic").checked,
          detectTabSwitch: document.getElementById("acTab").checked
        },
        attachedPdfData,
        attachedPdfName,
        questions,
        createdAt: Date.now(),
        createdBy: c.state.auth?.username || "admin"
      };
      try {
        await c.DB.saveLmsItem(meta.col, id, payload);
        if (!c.state.db.lms[meta.col]) c.state.db.lms[meta.col] = {};
        c.state.db.lms[meta.col][id] = payload;
        c.DB.writeCache(c.state.db);
        if (c.pushAutoNotification) {
          c.pushAutoNotification(
            `${viewName === "exams" ? "Kỳ thi mới" : "Bài kiểm tra mới"}: ${payload.title}`,
            `Giáo viên vừa giao <strong>${esc(payload.title)}</strong> (${esc(classNameOf(payload.classId))}, thời gian ${payload.durationMinutes} phút). Học sinh vào làm bài ngay.`,
            payload.classId
          );
        }
        c.closeModal();
        c.showToast(`Đã tạo bài với ${questions.length} câu hỏi.`, "success");
        c.render();
      } catch (err) {
        c.showToast("Lỗi lưu bài: " + err.message, "error");
      }
    };
  }

  async function openQuizRunnerModal(viewName, item) {
    const c = ctx();
    const esc = c.esc;
    cleanupExamResources();

    const ac = item.antiCheat || {};
    let tabSwitches = 0;

    // Anti-cheat permission checks before starting
    if (c.isStudent()) {
      try {
        if (ac.requireCamera || ac.requireMic) {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: Boolean(ac.requireCamera),
            audio: Boolean(ac.requireMic)
          });
          activeMediaStreams.push(stream);
        }
        if (ac.requireScreenShare) {
          const scr = await navigator.mediaDevices.getDisplayMedia({ video: true });
          activeMediaStreams.push(scr);
        }
      } catch {
        cleanupExamResources();
        c.showToast("Bài này yêu cầu cấp quyền Camera / Micro / Chia sẻ màn hình để chống gian lận!", "error");
        return;
      }
    }

    const questions = item.questions || [];
    let secondsLeft = (item.durationMinutes || 15) * 60;

    c.openModal(`
      <div class="modal-head">
        <div>
          <h3 class="modal-title">${esc(item.title)}</h3>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:4px;">
            <span class="pill pill-orange mono" id="quizTimerBadge">⏱ ${formatSecToMMSS(secondsLeft)}</span>
            ${ac.requireCamera ? `<span class="pill pill-purple">CAM ON</span>` : ""}
            ${ac.requireMic ? `<span class="pill pill-blue">MIC ON</span>` : ""}
            ${ac.requireScreenShare ? `<span class="pill pill-teal">SCREEN ON</span>` : ""}
            ${ac.detectTabSwitch ? `<span class="pill pill-green" id="tabSwitchBadge">Chuyển tab: 0</span>` : ""}
          </div>
        </div>
        <button class="btn btn-outline btn-xs" id="btnCloseQuizRunner" type="button">Đóng</button>
      </div>
      ${item.attachedPdfData ? `
        <div style="margin-bottom:12px;padding:10px;border:1px solid var(--outline);border-radius:12px;display:flex;justify-content:space-between;align-items:center;">
          <span>Đề thi PDF: <strong>${esc(item.attachedPdfName || "DeThi.pdf")}</strong></span>
          <a class="btn btn-outline btn-xs" href="${item.attachedPdfData}" download="${esc(item.attachedPdfName || "dethi.pdf")}">Tải đề PDF</a>
        </div>
      ` : ""}
      <form id="quizRunnerForm">
        ${questions.map((q, qi) => {
          const qType = q.type || "mcq";
          let bodyHtml = "";
          if (qType === "tf" && Array.isArray(q.statements) && q.statements.length) {
            bodyHtml = q.statements.map((st, si) => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border:1px solid var(--outline);border-radius:10px;background:var(--surface);margin-top:6px;">
                <span><strong>${esc(st.label)})</strong> ${esc(st.text)}</span>
                <div style="display:flex;gap:10px;">
                  <label><input type="radio" name="q_${qi}_tf_${si}" value="Đ" /> Đ</label>
                  <label><input type="radio" name="q_${qi}_tf_${si}" value="S" /> S</label>
                </div>
              </div>
            `).join("");
          } else if (qType === "mcq" || qType === "tf") {
            const opts = q.options?.length ? q.options : ["Đúng", "Sai"];
            bodyHtml = opts.map((opt, oi) => `
              <label class="quiz-option">
                <input type="radio" name="q_${qi}" value="${esc(opt)}" />
                <span>${esc(opt)}</span>
              </label>
            `).join("");
          } else if (qType === "short") {
            bodyHtml = `<input class="input-control" name="q_${qi}" type="text" placeholder="Nhập câu trả lời ngắn..." style="margin-top:8px;" />`;
          } else {
            bodyHtml = `<textarea class="input-control" name="q_${qi}" rows="3" placeholder="Nhập bài tự luận (giáo viên sẽ chấm)..." style="margin-top:8px;"></textarea>`;
          }
          return `
            <div class="quiz-question-box">
              <div style="font-weight:700;">Câu ${qi + 1} <span class="pill pill-muted" style="font-size:10.5px;">${qType.toUpperCase()}</span>: ${esc(q.prompt)}</div>
              ${bodyHtml}
            </div>
          `;
        }).join("")}
        <div class="modal-footer">
          <button class="btn btn-outline" id="btnCancelQuizRunner" type="button">Hủy</button>
          <button class="btn btn-primary" type="submit">Nộp bài &amp; Chấm điểm</button>
        </div>
      </form>
    `, true);

    const submitQuiz = async () => {
      let autoCorrect = 0;
      let autoGradableCount = 0;
      const answers = [];
      questions.forEach((q, qi) => {
        const qType = q.type || "mcq";
        let val = "";
        if (qType === "tf" && Array.isArray(q.statements) && q.statements.length) {
          const subVals = [];
          q.statements.forEach((st, si) => {
            const picked = document.querySelector(`input[name="q_${qi}_tf_${si}"]:checked`)?.value || "";
            autoGradableCount++;
            if (picked === st.answer) autoCorrect++;
            subVals.push(`${st.label}) ${picked || "—"}`);
          });
          val = subVals.join(" | ");
        } else if (qType === "mcq" || qType === "tf") {
          val = document.querySelector(`input[name="q_${qi}"]:checked`)?.value || "";
          autoGradableCount++;
          if (val.trim().toLowerCase() === String(q.correctAnswer || "").trim().toLowerCase()) {
            autoCorrect++;
          }
        } else if (qType === "short") {
          val = document.querySelector(`input[name="q_${qi}"]`)?.value || "";
          autoGradableCount++;
          if (val.trim().toLowerCase() === String(q.correctAnswer || "").trim().toLowerCase()) {
            autoCorrect++;
          }
        } else {
          val = document.querySelector(`textarea[name="q_${qi}"]`)?.value || "";
        }
        answers.push({ prompt: q.prompt, type: qType, answer: val });
      });

      const score10 = autoGradableCount ? Math.round((autoCorrect / autoGradableCount) * 100) / 10 : 0;
      const subId = c.uid("sub");
      const sub = {
        id: subId,
        targetType: viewName === "exams" ? "exam" : "test",
        targetId: item.id,
        targetTitle: item.title,
        classId: item.classId || "",
        studentUsername: c.state.auth?.username || "unknown",
        studentName: c.state.auth?.fullName || c.state.auth?.username || "Học sinh",
        score: score10,
        maxScore: 10,
        correctCount: autoCorrect,
        totalQuestions: questions.length,
        tabSwitches,
        answers,
        submittedAt: Date.now()
      };
      cleanupExamResources();
      try {
        await c.DB.saveLmsItem("submissions", subId, sub);
        if (!c.state.db.lms.submissions) c.state.db.lms.submissions = {};
        c.state.db.lms.submissions[subId] = sub;
        c.DB.writeCache(c.state.db);
        c.closeModal();
        c.playBeep(true);
        c.showToast(`Đã nộp bài! Tự chấm: ${autoCorrect}/${autoGradableCount} câu (${score10}/10 điểm).`, "success");
        c.render();
      } catch (err) {
        c.showToast("Lỗi lưu bài làm: " + err.message, "error");
      }
    };

    if (ac.detectTabSwitch) {
      activeTabSwitchHandler = () => {
        if (document.hidden) {
          tabSwitches++;
          const badge = document.getElementById("tabSwitchBadge");
          if (badge) {
            badge.textContent = `Chuyển tab: ${tabSwitches}`;
            badge.className = "pill pill-red";
          }
          c.showToast(`Cảnh báo: Phát hiện chuyển tab (${tabSwitches} lần)!`, "warning");
        }
      };
      document.addEventListener("visibilitychange", activeTabSwitchHandler);
    }

    activeQuizTimer = setInterval(() => {
      secondsLeft--;
      const tBadge = document.getElementById("quizTimerBadge");
      if (tBadge) tBadge.textContent = `⏱ ${formatSecToMMSS(secondsLeft)}`;
      if (secondsLeft <= 0) {
        submitQuiz();
      }
    }, 1000);

    document.getElementById("btnCloseQuizRunner").onclick = () => { cleanupExamResources(); c.closeModal(); };
    document.getElementById("btnCancelQuizRunner").onclick = () => { cleanupExamResources(); c.closeModal(); };
    document.getElementById("quizRunnerForm").onsubmit = (e) => {
      e.preventDefault();
      submitQuiz();
    };
  }

  // =========================================================
  // 7. SIMPLE COLLECTIONS & ONLINE HUB
  // =========================================================
  function renderSimpleCollectionView(viewName) {
    const c = ctx();
    const esc = c.esc;
    const meta = VIEW_META[viewName];
    const items = getLmsList(meta.col);
    const canEdit = c.isTeacherOrAdmin();

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">${esc(meta.title)}</h1>
          <p class="page-subtitle">${esc(meta.sub)}</p>
        </div>
        <div class="page-actions">
          ${canEdit ? `<button class="btn btn-primary" id="btnAddLmsItem" type="button">${esc(meta.addLabel)}</button>` : ""}
        </div>
      </div>

      ${items.length ? `
        <div class="lms-grid">
          ${items.map(item => `
            <article class="lms-card" style="--card-accent:${meta.accent};">
              <div class="lms-card-head">
                <h3 class="lms-card-title">${esc(item.title)}</h3>
                <span class="pill ${meta.pillClass}">${esc(item.subject || item.category || "Chung")}</span>
              </div>
              <div class="lms-card-meta">
                <span>Lớp: <strong>${esc(classNameOf(item.classId))}</strong></span>
                ${item.dueDate ? `<span>Hạn: <strong>${c.formatDateVN(item.dueDate)}</strong></span>` : ""}
                ${item.timeSlot ? `<span>Giờ: <strong>${esc(item.timeSlot)}</strong></span>` : ""}
                ${item.startTime ? `<span>Bắt đầu: <strong>${esc(item.startTime)}</strong></span>` : ""}
              </div>
              ${item.description ? `<p style="margin:0;font-size:13px;color:var(--on-surface-muted);">${esc(item.description)}</p>` : ""}
              <div class="lms-card-actions">
                ${item.url ? `<a class="btn btn-primary btn-xs" href="${esc(item.url)}" target="_blank" rel="noopener noreferrer">Mở liên kết / Vào phòng</a>` : ""}
                ${item.content ? `<button class="btn btn-outline btn-xs btn-view-lms" data-id="${esc(item.id)}" type="button">Xem nội dung</button>` : ""}
                ${canEdit ? `<button class="btn btn-danger-outline btn-xs btn-del-lms" data-id="${esc(item.id)}" type="button">Xóa</button>` : ""}
              </div>
            </article>
          `).join("")}
        </div>
      ` : `
        <section class="card" style="text-align:center;padding:38px;">
          <p style="margin:0 0 12px;color:var(--on-surface-muted);">Chưa có dữ liệu cho mục <strong>${esc(meta.title)}</strong>.</p>
          ${canEdit ? `<button class="btn btn-primary" id="btnAddLmsEmpty" type="button">${esc(meta.addLabel)}</button>` : ""}
        </section>
      `}
    `;
  }

  function bindSimpleCollectionView(viewName) {
    const c = ctx();
    const meta = VIEW_META[viewName];
    const openAdd = () => openSimpleLmsModal(viewName);
    const btnAdd = document.getElementById("btnAddLmsItem") || document.getElementById("btnAddLmsEmpty");
    if (btnAdd) btnAdd.onclick = openAdd;

    document.querySelectorAll(".btn-view-lms").forEach(btn => {
      btn.onclick = () => {
        const item = getLmsMap(meta.col)[btn.dataset.id];
        if (!item) return;
        c.openModal(`
          <div class="modal-head">
            <h3 class="modal-title">${c.esc(item.title)}</h3>
            <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
          </div>
          <div style="white-space:pre-wrap;font-size:14px;line-height:1.6;">${c.esc(item.content)}</div>
          <div class="modal-footer">
            <button class="btn btn-primary" id="btnDoneModal" type="button">Đóng</button>
          </div>
        `, true);
        document.getElementById("btnCloseModal").onclick = c.closeModal;
        document.getElementById("btnDoneModal").onclick = c.closeModal;
      };
    });

    document.querySelectorAll(".btn-del-lms").forEach(btn => {
      btn.onclick = async () => {
        if (!confirm("Xóa mục này?")) return;
        const id = btn.dataset.id;
        try {
          await c.DB.deleteLmsItem(meta.col, id);
          delete c.state.db.lms[meta.col][id];
          c.DB.writeCache(c.state.db);
          c.showToast("Đã xóa thành công.", "success");
          c.render();
        } catch (err) {
          c.showToast("Lỗi xóa: " + err.message, "error");
        }
      };
    });
  }

  function openSimpleLmsModal(viewName) {
    const c = ctx();
    const esc = c.esc;
    const meta = VIEW_META[viewName];
    const classes = c.getClassesList();
    const isSchedule = viewName === "schedule";
    const isTask = viewName === "tasks";
    const isRoom = viewName === "meetings";

    c.openModal(`
      <div class="modal-head">
        <h3 class="modal-title">${esc(meta.addLabel.replace(/^\+\s*/, ""))}</h3>
        <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
      </div>
      <form id="lmsSimpleForm">
        <div class="form-group">
          <label class="form-label" for="lmsTitle">Tiêu đề *</label>
          <input class="input-control" id="lmsTitle" type="text" required placeholder="Nhập tiêu đề..." />
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="lmsClassId">Lớp học</label>
            <select class="select-control" id="lmsClassId">
              <option value="">Tất cả lớp</option>
              ${classes.map(cl => `<option value="${esc(cl.id)}">${esc(cl.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="lmsSubject">${isSchedule ? "Thứ / Ngày" : "Môn học / Chủ đề"}</label>
            <input class="input-control" id="lmsSubject" type="text" placeholder="${isSchedule ? "VD: Thứ 2" : "VD: Toán, Tin học..."}" />
          </div>
        </div>
        ${isSchedule ? `<div class="form-group"><label class="form-label" for="lmsTimeSlot">Khung giờ</label><input class="input-control" id="lmsTimeSlot" type="text" placeholder="VD: 19:30 - 21:00" /></div>` : ""}
        ${isTask ? `<div class="form-group"><label class="form-label" for="lmsDueDate">Hạn hoàn thành</label><input class="input-control" id="lmsDueDate" type="date" /></div>` : ""}
        ${isRoom ? `<div class="form-group"><label class="form-label" for="lmsStartTime">Thời gian bắt đầu</label><input class="input-control" id="lmsStartTime" type="text" placeholder="VD: 20:00 tối nay" /></div>` : ""}
        <div class="form-group">
          <label class="form-label" for="lmsUrl">Đường dẫn (Meet / Tài liệu)</label>
          <input class="input-control" id="lmsUrl" type="url" placeholder="https://..." />
        </div>
        <div class="form-group">
          <label class="form-label" for="lmsDesc">Mô tả ngắn</label>
          <textarea class="input-control" id="lmsDesc" rows="2" placeholder="Mô tả tóm tắt..."></textarea>
        </div>
        <div class="form-group">
          <label class="form-label" for="lmsContent">Nội dung chi tiết (nếu có)</label>
          <textarea class="input-control" id="lmsContent" rows="4" placeholder="Nhập nội dung..."></textarea>
        </div>
        <div class="modal-footer">
          <button class="btn btn-outline" id="btnCancelModal" type="button">Hủy</button>
          <button class="btn btn-primary" type="submit">Lưu</button>
        </div>
      </form>
    `, true);
    document.getElementById("btnCloseModal").onclick = c.closeModal;
    document.getElementById("btnCancelModal").onclick = c.closeModal;
    document.getElementById("lmsSimpleForm").onsubmit = async (e) => {
      e.preventDefault();
      const id = c.uid(meta.col.slice(0, 3));
      const payload = {
        id,
        title: document.getElementById("lmsTitle").value.trim(),
        classId: document.getElementById("lmsClassId").value,
        subject: document.getElementById("lmsSubject").value.trim(),
        timeSlot: document.getElementById("lmsTimeSlot")?.value.trim() || "",
        dueDate: document.getElementById("lmsDueDate")?.value || "",
        startTime: document.getElementById("lmsStartTime")?.value.trim() || "",
        url: document.getElementById("lmsUrl").value.trim(),
        description: document.getElementById("lmsDesc").value.trim(),
        content: document.getElementById("lmsContent").value.trim(),
        createdAt: Date.now(),
        createdBy: c.state.auth?.username || "admin"
      };
      try {
        await c.DB.saveLmsItem(meta.col, id, payload);
        if (!c.state.db.lms[meta.col]) c.state.db.lms[meta.col] = {};
        c.state.db.lms[meta.col][id] = payload;
        c.DB.writeCache(c.state.db);
        c.closeModal();
        c.showToast("Đã lưu thành công.", "success");
        c.render();
      } catch (err) {
        c.showToast("Lỗi lưu: " + err.message, "error");
      }
    };
  }

  function renderOnlineHubView() {
    const c = ctx();
    const esc = c.esc;
    const hubTiles = FEATURE_TILES.filter(t => ["lectures", "tests", "virtual_class", "exams", "gradebook"].includes(t.view));
    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Học thi trực tuyến</h1>
          <p class="page-subtitle">Trung tâm tổng hợp các tính năng hỗ trợ dạy học, kiểm tra và đánh giá trực tuyến.</p>
        </div>
      </div>
      <div class="feature-grid" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr));">
        ${hubTiles.map(tile => `
          <button class="feature-tile" data-goto="${tile.view}" type="button" style="--tile-accent:${tile.accent};--tile-bg:${tile.bg};">
            <div class="feature-tile-icon">${tile.icon}</div>
            <h3 class="feature-tile-title">${esc(tile.title)}</h3>
            <p class="feature-tile-desc">${esc(tile.desc)}</p>
          </button>
        `).join("")}
      </div>
    `;
  }

  // =========================================================
  // DISPATCHER
  // =========================================================
  window.LmsModule = {
    handlesView(viewName) {
      return LMS_VIEWS.includes(viewName);
    },
    render(viewName) {
      if (viewName === "overview") return renderOverview();
      if (viewName === "student_qr") return renderStudentQrView();
      if (viewName === "student_classes") return renderStudentClassesView();
      if (viewName === "lectures") return renderLecturesView();
      if (viewName === "virtual_class") return renderVirtualClassView();
      if (viewName === "gradebook") return renderGradebookView();
      if (viewName === "online_hub") return renderOnlineHubView();
      if (viewName === "tests" || viewName === "exams") return renderQuizListView(viewName);
      if (VIEW_META[viewName]) return renderSimpleCollectionView(viewName);
      return renderOverview();
    },
    bind(viewName) {
      if (viewName === "overview") return bindOverview();
      if (viewName === "student_qr") return bindStudentQrView();
      if (viewName === "student_classes") return bindStudentClassesView();
      if (viewName === "lectures") return bindLecturesView();
      if (viewName === "virtual_class") return bindVirtualClassView();
      if (viewName === "gradebook") return bindGradebookView();
      if (viewName === "online_hub") return bindOverview();
      if (viewName === "tests" || viewName === "exams") return bindQuizListView(viewName);
      if (VIEW_META[viewName]) return bindSimpleCollectionView(viewName);
    }
  };
})();
