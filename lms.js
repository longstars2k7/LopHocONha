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
    "student_qr"
  ];

  let studentQrInstance = null;

  function ctx() {
    return window.AppCtx;
  }

  function getLmsMap(collection) {
    const c = ctx();
    return (c.state.db.lms && c.state.db.lms[collection]) || {};
  }

  function getLmsList(collection) {
    const c = ctx();
    const list = Object.values(getLmsMap(collection)).sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    if (c.isStudent() && c.state.auth.classId) {
      return list.filter(item => !item.classId || item.classId === c.state.auth.classId);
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

  const FEATURE_TILES = [
    {
      view: "lectures",
      title: "Bài giảng",
      desc: "Bài giảng trực tuyến để học sinh tự học",
      accent: "#2563EB",
      bg: "#EFF6FF",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/><line x1="6" y1="8" x2="8" y2="8" stroke="#F97316"/></svg>`
    },
    {
      view: "tests",
      title: "Bài kiểm tra",
      desc: "Ôn luyện, kiểm tra, đánh giá học sinh",
      accent: "#EA580C",
      bg: "#FFF7ED",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M9 15l2 2 4-4" stroke="#F97316"/><line x1="9" y1="9" x2="15" y2="9"/></svg>`
    },
    {
      view: "virtual_class",
      title: "Lớp học ảo",
      desc: "Lớp học ảo tương tác trực tuyến đồng thời 1-nhiều",
      accent: "#7C3AED",
      bg: "#F5F3FF",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="3" width="20" height="14" rx="2"/><circle cx="8" cy="18" r="2" stroke="#F97316"/><path d="M4 22c0-1.5 1.8-2.5 4-2.5s4 1 4 2.5" stroke="#F97316"/></svg>`
    },
    {
      view: "exams",
      title: "Kì thi",
      desc: "Kỳ thi khảo thí độc lập cấp đơn vị",
      accent: "#E11D48",
      bg: "#FFF1F2",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 12l5-5" stroke="#F97316"/><path d="M15 7h2v2" stroke="#F97316"/></svg>`
    },
    {
      view: "schedule",
      title: "Thời khóa biểu",
      desc: "Xem thời khóa biểu học thi trực tuyến",
      accent: "#0D9488",
      bg: "#F0FDFA",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M9 16l2 2 4-4" stroke="#F97316"/></svg>`
    },
    {
      view: "gradebook",
      title: "Bảng điểm",
      desc: "Xem bảng điểm làm bài trực tuyến",
      accent: "#059669",
      bg: "#ECFDF5",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/><path d="M4 20c3-2 13-2 16 0" stroke="#F97316"/></svg>`
    },
    {
      view: "online_hub",
      title: "Học thi trực tuyến",
      desc: "Các tính năng hỗ trợ dạy học, kiểm tra, đánh giá trực tuyến",
      accent: "#D97706",
      bg: "#FFFBEB",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/><path d="M8 7h8" stroke="#F97316"/></svg>`
    },
    {
      view: "materials",
      title: "Kho học liệu",
      desc: "Kho học liệu dùng chung cho từng đơn vị",
      accent: "#0284C7",
      bg: "#F0F9FF",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h14a2 2 0 0 1 2 2v0a2 2 0 0 1-2 2H6a2 2 0 0 0-2 2v0a2 2 0 0 0 2 2h14"/><line x1="8" y1="8" x2="14" y2="8" stroke="#F97316"/></svg>`
    },
    {
      view: "curriculum",
      title: "Chương trình học",
      desc: "Các nội dung tham khảo, bổ trợ",
      accent: "#C026D3",
      bg: "#FDF4FF",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 10v6M2 10l10-5 10 5-10 5z"/><path d="M6 12v5c3 3 9 3 12 0v-5" stroke="#F97316"/></svg>`
    },
    {
      view: "meetings",
      title: "Họp trực tuyến",
      desc: "Họp trực tuyến",
      accent: "#4F46E5",
      bg: "#EEF2FF",
      icon: `<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#2563EB" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><polygon points="10 8 15 11 10 14 10 8" stroke="#F97316"/></svg>`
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
    const classesCount = c.getClassesList().length;

    return `
      <section class="hero-banner">
        <div>
          <h1>Xin chào, ${esc(c.state.auth?.fullName || c.state.auth?.username)}!</h1>
          <p>${c.isStudent()
            ? "Khám phá bài giảng, làm bài kiểm tra trực tuyến, theo dõi thời khóa biểu và tự quét mã QR để điểm danh."
            : "Quản lý bài giảng, bài kiểm tra, lớp học ảo, điểm danh QR và theo dõi kết quả học tập của học sinh."}</p>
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
  function renderStudentQrView() {
    const c = ctx();
    const esc = c.esc;
    const classes = c.getClassesList();
    const openSessions = [];
    classes.forEach(cls => {
      c.getSessionsForClass(cls.id).forEach(ses => {
        if (ses.status === "open") {
          openSessions.push({ cls, ses });
        }
      });
    });

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Tự quét mã QR điểm danh</h1>
          <p class="page-subtitle">Hướng camera vào mã QR phiên điểm danh của giáo viên hoặc nhập mã phiên 6 ký tự.</p>
        </div>
      </div>

      <div class="session-split">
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
            Nếu không dùng được camera, hãy nhập mã phiên 6 ký tự hiển thị trên màn hình giáo viên.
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
    `;
  }

  function findMatchingStudentRecord(classId) {
    const c = ctx();
    const students = c.getStudentsForClass(classId);
    const auth = c.state.auth || {};
    const code = String(auth.studentCode || "").trim().toLowerCase();
    const name = String(auth.fullName || "").trim().toLowerCase();
    const uname = String(auth.username || "").trim().toLowerCase();
    return students.find(s =>
      (code && String(s.studentCode || "").trim().toLowerCase() === code) ||
      (name && String(s.fullName || "").trim().toLowerCase() === name) ||
      (uname && String(s.studentCode || "").trim().toLowerCase() === uname)
    ) || null;
  }

  async function processStudentSelfCheckin(rawInput) {
    const c = ctx();
    const text = String(rawInput || "").trim();
    if (!text) return;

    let targetClassId = "";
    let targetSessionId = "";

    if (text.startsWith("SESSION_QR|")) {
      const parts = text.split("|");
      targetClassId = parts[1] || "";
      targetSessionId = parts[2] || "";
    } else {
      const pinUpper = text.toUpperCase();
      for (const cls of c.getClassesList()) {
        for (const ses of c.getSessionsForClass(cls.id)) {
          if (ses.status === "open" && c.getSessionPin(ses).toUpperCase() === pinUpper) {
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
      // Auto-register student into class roster if their account is linked or self-checking in
      const stuId = c.uid("stu");
      const code = c.state.auth.studentCode || ("HS" + c.state.auth.username.toUpperCase().slice(0, 6));
      stu = {
        id: stuId,
        classId: cls.id,
        studentCode: code,
        fullName: c.state.auth.fullName || c.state.auth.username,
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
  // 3. GENERIC LMS CRUD + QUIZ / EXAM / GRADEBOOK VIEWS
  // =========================================================
  const VIEW_META = {
    lectures: {
      col: "lectures",
      title: "Bài giảng trực tuyến",
      sub: "Bài giảng trực tuyến để học sinh tự học và giáo viên biên soạn.",
      addLabel: "+ Thêm bài giảng",
      accent: "#2563EB",
      pillClass: "pill-blue"
    },
    tasks: {
      col: "tasks",
      title: "Nhiệm vụ học tập",
      sub: "Bài tập và nhiệm vụ tự học được giao theo từng lớp.",
      addLabel: "+ Giao nhiệm vụ",
      accent: "#0D9488",
      pillClass: "pill-teal"
    },
    virtual_class: {
      col: "virtual_classes",
      title: "Lớp học ảo",
      sub: "Lớp học ảo tương tác trực tuyến đồng thời 1-nhiều.",
      addLabel: "+ Tạo lớp học ảo",
      accent: "#7C3AED",
      pillClass: "pill-purple"
    },
    meetings: {
      col: "meetings",
      title: "Họp trực tuyến",
      sub: "Phòng họp trực tuyến cho giáo viên, phụ trách và học sinh.",
      addLabel: "+ Tạo cuộc họp",
      accent: "#4F46E5",
      pillClass: "pill-blue"
    },
    materials: {
      col: "materials",
      title: "Kho học liệu",
      sub: "Kho học liệu, tài liệu tham khảo dùng chung cho từng đơn vị.",
      addLabel: "+ Thêm học liệu",
      accent: "#0284C7",
      pillClass: "pill-blue"
    },
    curriculum: {
      col: "curriculum",
      title: "Chương trình học",
      sub: "Khung chương trình và các nội dung tham khảo, bổ trợ.",
      addLabel: "+ Thêm chương trình",
      accent: "#C026D3",
      pillClass: "pill-purple"
    },
    schedule: {
      col: "schedules",
      title: "Thời khóa biểu",
      sub: "Xem thời khóa biểu học và thi trực tuyến.",
      addLabel: "+ Thêm lịch học",
      accent: "#0D9488",
      pillClass: "pill-teal"
    },
    tests: {
      col: "tests",
      title: "Bài kiểm tra",
      sub: "Ôn luyện, kiểm tra, đánh giá học sinh trực tuyến.",
      addLabel: "+ Tạo bài kiểm tra",
      accent: "#EA580C",
      pillClass: "pill-orange"
    },
    exams: {
      col: "exams",
      title: "Kỳ thi",
      sub: "Kỳ thi khảo thí độc lập cấp đơn vị.",
      addLabel: "+ Tạo kỳ thi",
      accent: "#E11D48",
      pillClass: "pill-rose"
    }
  };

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
                <span class="pill ${meta.pillClass}">${esc(item.subject || item.dayOfWeek || item.category || "Chung")}</span>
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
    const isRoom = viewName === "virtual_class" || viewName === "meetings";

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
        ${isSchedule ? `
          <div class="form-group">
            <label class="form-label" for="lmsTimeSlot">Khung giờ</label>
            <input class="input-control" id="lmsTimeSlot" type="text" placeholder="VD: 19:30 - 21:00" />
          </div>
        ` : ""}
        ${isTask ? `
          <div class="form-group">
            <label class="form-label" for="lmsDueDate">Hạn hoàn thành</label>
            <input class="input-control" id="lmsDueDate" type="date" />
          </div>
        ` : ""}
        ${isRoom ? `
          <div class="form-group">
            <label class="form-label" for="lmsStartTime">Thời gian bắt đầu</label>
            <input class="input-control" id="lmsStartTime" type="text" placeholder="VD: 20:00 tối nay" />
          </div>
        ` : ""}
        <div class="form-group">
          <label class="form-label" for="lmsUrl">Đường dẫn (Video / Meet / Tài liệu)</label>
          <input class="input-control" id="lmsUrl" type="url" placeholder="https://..." />
        </div>
        <div class="form-group">
          <label class="form-label" for="lmsDesc">Mô tả ngắn</label>
          <textarea class="input-control" id="lmsDesc" rows="2" placeholder="Mô tả tóm tắt..."></textarea>
        </div>
        <div class="form-group">
          <label class="form-label" for="lmsContent">Nội dung chi tiết (nếu có)</label>
          <textarea class="input-control" id="lmsContent" rows="4" placeholder="Nhập nội dung bài giảng / hướng dẫn..."></textarea>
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

  // =========================================================
  // 4. TESTS & EXAMS (QUIZ BUILDER + RUNNER + AUTO-GRADING)
  // =========================================================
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
          <label class="form-label" for="qzDuration">Thời gian (phút)</label>
          <input class="input-control" id="qzDuration" type="number" min="1" value="15" />
        </div>
        <div class="form-group">
          <label class="form-label" for="qzRaw">
            Danh sách câu hỏi trắc nghiệm (mỗi câu 1 khối, cách nhau bởi dòng trống; dòng có dấu * ở đầu là đáp án đúng):
          </label>
          <textarea class="input-control mono" id="qzRaw" rows="8" required placeholder="2 + 2 bằng mấy?&#10;3&#10;*4&#10;5&#10;6&#10;&#10;Thủ đô của Việt Nam là?&#10;*Hà Nội&#10;Đà Nẵng&#10;TP.HCM"></textarea>
        </div>
        <div class="modal-footer">
          <button class="btn btn-outline" id="btnCancelModal" type="button">Hủy</button>
          <button class="btn btn-primary" type="submit">Lưu bài</button>
        </div>
      </form>
    `, true);
    document.getElementById("btnCloseModal").onclick = c.closeModal;
    document.getElementById("btnCancelModal").onclick = c.closeModal;
    document.getElementById("quizBuilderForm").onsubmit = async (e) => {
      e.preventDefault();
      const blocks = document.getElementById("qzRaw").value.trim().split(/\n\s*\n/);
      const questions = [];
      for (const blk of blocks) {
        const lines = blk.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        if (lines.length < 2) continue;
        const prompt = lines[0];
        const options = [];
        let correctIndex = 0;
        lines.slice(1).forEach((opt, idx) => {
          if (opt.startsWith("*")) {
            correctIndex = idx;
            options.push(opt.slice(1).trim());
          } else {
            options.push(opt);
          }
        });
        questions.push({ prompt, options, correctIndex });
      }
      if (!questions.length) {
        c.showToast("Vui lòng nhập ít nhất 1 câu hỏi hợp lệ.", "warning");
        return;
      }
      const id = c.uid(meta.col.slice(0, 3));
      const payload = {
        id,
        title: document.getElementById("qzTitle").value.trim(),
        classId: document.getElementById("qzClassId").value,
        subject: document.getElementById("qzSubject").value.trim(),
        durationMinutes: Number(document.getElementById("qzDuration").value) || 15,
        questions,
        createdAt: Date.now(),
        createdBy: c.state.auth?.username || "admin"
      };
      try {
        await c.DB.saveLmsItem(meta.col, id, payload);
        if (!c.state.db.lms[meta.col]) c.state.db.lms[meta.col] = {};
        c.state.db.lms[meta.col][id] = payload;
        c.DB.writeCache(c.state.db);
        c.closeModal();
        c.showToast(`Đã tạo bài với ${questions.length} câu hỏi.`, "success");
        c.render();
      } catch (err) {
        c.showToast("Lỗi lưu bài: " + err.message, "error");
      }
    };
  }

  function openQuizRunnerModal(viewName, item) {
    const c = ctx();
    const esc = c.esc;
    const questions = item.questions || [];
    c.openModal(`
      <div class="modal-head">
        <h3 class="modal-title">${esc(item.title)}</h3>
        <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
      </div>
      <form id="quizRunnerForm">
        ${questions.map((q, qi) => `
          <div class="quiz-question-box">
            <div style="font-weight:700;">Câu ${qi + 1}: ${esc(q.prompt)}</div>
            ${q.options.map((opt, oi) => `
              <label class="quiz-option">
                <input type="radio" name="q_${qi}" value="${oi}" required />
                <span>${esc(opt)}</span>
              </label>
            `).join("")}
          </div>
        `).join("")}
        <div class="modal-footer">
          <button class="btn btn-outline" id="btnCancelModal" type="button">Đóng</button>
          <button class="btn btn-primary" type="submit">Nộp bài &amp; Chấm điểm</button>
        </div>
      </form>
    `, true);
    document.getElementById("btnCloseModal").onclick = c.closeModal;
    document.getElementById("btnCancelModal").onclick = c.closeModal;
    document.getElementById("quizRunnerForm").onsubmit = async (e) => {
      e.preventDefault();
      let correct = 0;
      questions.forEach((q, qi) => {
        const picked = document.querySelector(`input[name="q_${qi}"]:checked`);
        if (picked && Number(picked.value) === q.correctIndex) correct++;
      });
      const score10 = questions.length ? Math.round((correct / questions.length) * 100) / 10 : 0;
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
        correctCount: correct,
        totalQuestions: questions.length,
        submittedAt: Date.now()
      };
      try {
        await c.DB.saveLmsItem("submissions", subId, sub);
        if (!c.state.db.lms.submissions) c.state.db.lms.submissions = {};
        c.state.db.lms.submissions[subId] = sub;
        c.DB.writeCache(c.state.db);
        c.closeModal();
        c.playBeep(true);
        c.showToast(`Đã nộp bài! Kết quả: ${correct}/${questions.length} câu đúng (${score10}/10 điểm).`, "success");
        c.render();
      } catch (err) {
        c.showToast("Lỗi lưu bài làm: " + err.message, "error");
      }
    };
  }

  // =========================================================
  // 5. GRADEBOOK & ONLINE HUB VIEWS
  // =========================================================
  function renderGradebookView() {
    const c = ctx();
    const esc = c.esc;
    let subs = Object.values(getLmsMap("submissions")).sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
    if (c.isStudent()) {
      subs = subs.filter(s => s.studentUsername === c.state.auth?.username);
    }

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Bảng điểm trực tuyến</h1>
          <p class="page-subtitle">${c.isStudent() ? "Xem bảng điểm các bài kiểm tra và kỳ thi bạn đã hoàn thành." : "Tổng hợp bảng điểm làm bài kiểm tra và kỳ thi của tất cả học sinh."}</p>
        </div>
      </div>

      <section class="card">
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>STT</th>
                <th>HỌC SINH</th>
                <th>BÀI KIỂM TRA / KỲ THI</th>
                <th>LOẠI</th>
                <th>ĐIỂM</th>
                <th>SỐ CÂU ĐÚNG</th>
                <th>THỜI GIAN NỘP</th>
              </tr>
            </thead>
            <tbody>
              ${subs.length ? subs.map((s, idx) => `
                <tr>
                  <td>${idx + 1}</td>
                  <td><strong>${esc(s.studentName)}</strong></td>
                  <td>${esc(s.targetTitle)}</td>
                  <td><span class="pill ${s.targetType === "exam" ? "pill-rose" : "pill-orange"}">${s.targetType === "exam" ? "Kỳ thi" : "Kiểm tra"}</span></td>
                  <td><strong style="font-size:15px;color:var(--emerald);">${s.score}/${s.maxScore}</strong></td>
                  <td>${s.correctCount}/${s.totalQuestions}</td>
                  <td style="font-size:12px;color:var(--on-surface-muted);">${new Date(s.submittedAt).toLocaleString("vi-VN")}</td>
                </tr>
              `).join("") : `
                <tr>
                  <td colspan="7" style="text-align:center;padding:28px;color:var(--on-surface-muted);">Chưa có dữ liệu điểm bài làm trực tuyến.</td>
                </tr>
              `}
            </tbody>
          </table>
        </div>
      </section>
    `;
  }

  function renderOnlineHubView() {
    const c = ctx();
    const esc = c.esc;
    const hubTiles = FEATURE_TILES.filter(t => ["lectures", "tests", "virtual_class", "exams", "tasks", "gradebook"].includes(t.view));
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
      if (viewName === "gradebook") return renderGradebookView();
      if (viewName === "online_hub") return renderOnlineHubView();
      if (viewName === "tests" || viewName === "exams") return renderQuizListView(viewName);
      if (VIEW_META[viewName]) return renderSimpleCollectionView(viewName);
      return renderOverview();
    },
    bind(viewName) {
      if (viewName === "overview") return bindOverview();
      if (viewName === "student_qr") return bindStudentQrView();
      if (viewName === "online_hub") return bindOverview();
      if (viewName === "tests" || viewName === "exams") return bindQuizListView(viewName);
      if (VIEW_META[viewName]) return bindSimpleCollectionView(viewName);
    }
  };
})();
