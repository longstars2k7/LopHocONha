(function () {
  const LMS_VIEWS = [
    "overview",
    "schedule",
    "lectures",
    "virtual_class",
    "tests",
    "gradebook",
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
  let summarySemFilter = "year"; // hk1 | hk2 | year
  let scheduleWeekOffset = 0;
  let scheduleViewMode = "week"; // week | list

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

  // =========================================================
  // 1. OVERVIEW VIEW (MIRRORS SIDEBAR NAVIGATION)
  // =========================================================
  function getOverviewTilesForRole() {
    const c = ctx();
    const base = [
      {
        view: "schedule",
        title: "Thời khóa biểu",
        desc: "Xem thời khóa biểu học, kiểm tra và lớp học trực tuyến theo tuần",
        icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`
      },
      {
        view: "lectures",
        title: "Tự học",
        desc: "Bài giảng chuyên đề (Video, Text, Tài liệu, Bài tập & Câu hỏi theo giây)",
        icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2"><path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/></svg>`
      },
      {
        view: "virtual_class",
        title: "Học trực tuyến",
        desc: "Phòng học trực tuyến qua Jitsi Meet hoặc Google Meet",
        icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><circle cx="8" cy="18" r="2"/><path d="M4 22c0-1.5 1.8-2.5 4-2.5s4 1 4 2.5"/></svg>`
      },
      {
        view: "tests",
        title: "Kiểm tra",
        desc: "Bài kiểm tra thường xuyên, giữa kỳ, cuối kỳ, tự chấm & chống gian lận",
        icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>`
      },
      {
        view: "gradebook",
        title: "Bảng điểm",
        desc: "Bảng điểm ĐĐGtx, ĐĐGgk, ĐĐGck, tổng kết các lớp & phần thưởng",
        icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#B45309" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="8" y1="16" x2="8" y2="11"/><line x1="12" y1="16" x2="12" y2="7"/><line x1="16" y1="16" x2="16" y2="13"/></svg>`
      }
    ];

    if (c.isStudent()) {
      base.push(
        {
          view: "student_qr",
          title: "Điểm danh",
          desc: "Quét mã QR điểm danh 10 giây và xem báo cáo điểm danh cá nhân",
          icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="#B45309"><path d="M3 11h8V3H3v8zm2-6h4v4H5V5zM3 21h8v-8H3v8zm2-6h4v4H5v-4zM13 3v8h8V3h-8zm6 6h-4V5h4v4z"/></svg>`
        },
        {
          view: "student_classes",
          title: "Lớp học",
          desc: "Xem danh sách các lớp học bạn đang tham gia",
          icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="#B45309"><path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/></svg>`
        }
      );
    } else {
      base.push(
        {
          view: "sessions",
          title: "Phiên điểm danh",
          desc: "Mở phiên điểm danh, quét QR học sinh hoặc chiếu QR 10 giây",
          icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="#B45309"><path d="M3 11h8V3H3v8zm2-6h4v4H5V5zM3 21h8v-8H3v8zm2-6h4v4H5v-4zM13 3v8h8V3h-8zm6 6h-4V5h4v4z"/></svg>`
        },
        {
          view: "classes",
          title: "Lớp học",
          desc: "Quản lý lớp học, học kỳ giảng dạy và danh sách lớp",
          icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="#B45309"><path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2z"/></svg>`
        },
        {
          view: "students",
          title: "Học sinh",
          desc: "Quản lý danh sách học sinh và thẻ QR cố định",
          icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="#B45309"><path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5z"/></svg>`
        },
        {
          view: "reports",
          title: "Báo cáo điểm danh",
          desc: "Thống kê chuyên cần theo từng buổi và xuất Excel",
          icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="#B45309"><path d="M19 3H5c-1.1 0-2 .9-2 2v14a2 2 0 0 0 2 2h14c1.1 0 2-.9 2-2V5a2 2 0 0 0-2-2zm-9 14-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z"/></svg>`
        },
        {
          view: "accounts",
          title: "Tài khoản",
          desc: "Tạo và quản lý tài khoản Học sinh, Phụ trách, cấu hình",
          icon: `<svg width="26" height="26" viewBox="0 0 24 24" fill="#B45309"><path d="M12 1 3 5v6c0 5.55 3.84 10.74 9 12 5.16-1.26 9-6.45 9-12V5l-9-4z"/></svg>`
        }
      );
    }
    return base;
  }

  function renderOverview() {
    const c = ctx();
    const esc = c.esc;
    const lecturesCount = getLmsList("lectures").length;
    const testsCount = getLmsList("tests").length;
    const virtualCount = getLmsList("virtual_classes").length;
    const classesCount = c.isStudent() ? getStudentClassIds().length : c.getClassesList().length;
    const tiles = getOverviewTilesForRole();

    return `
      <section class="hero-banner">
        <div>
          <h1>Xin chào, ${esc(c.state.auth?.fullName || c.state.auth?.username)}!</h1>
          <p>${c.isStudent()
            ? "Theo dõi thời khóa biểu, tự học bài giảng, tham gia học trực tuyến, làm bài kiểm tra và điểm danh QR."
            : "Quản lý thời khóa biểu, bài tự học, phòng học trực tuyến, bài kiểm tra, bảng điểm và điểm danh QR."}</p>
        </div>
        <div class="hero-stats">
          <div class="hero-stat-pill"><strong>${lecturesCount}</strong><span>Tự học</span></div>
          <div class="hero-stat-pill"><strong>${virtualCount}</strong><span>Học trực tuyến</span></div>
          <div class="hero-stat-pill"><strong>${testsCount}</strong><span>Kiểm tra</span></div>
          <div class="hero-stat-pill"><strong>${classesCount}</strong><span>Lớp học</span></div>
        </div>
      </section>

      <div class="section-head" style="margin-top:8px;">
        <h2 class="section-title" style="font-size:18px;font-weight:800;margin:0 0 12px;">Danh mục chức năng hệ thống</h2>
      </div>

      <div class="feature-grid">
        ${tiles.map(tile => `
          <button class="feature-tile" data-goto="${tile.view}" type="button" style="--tile-accent:#D97706;--tile-bg:#FFFBEB;">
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
  }

  // =========================================================
  // 2. TIMETABLE (THỜI KHÓA BIỂU THEO HÌNH 4, 6, 9)
  // =========================================================
  const PERIODS = [
    { id: 1, shift: "SÁNG", label: "Tiết 1", time: "07:00 - 07:45" },
    { id: 2, shift: "SÁNG", label: "Tiết 2", time: "07:50 - 08:35" },
    { id: 3, shift: "SÁNG", label: "Tiết 3", time: "08:40 - 09:25" },
    { id: 4, shift: "SÁNG", label: "Tiết 4", time: "09:40 - 10:25" },
    { id: 5, shift: "SÁNG", label: "Tiết 5", time: "10:30 - 11:15" },
    { id: 6, shift: "SÁNG", label: "Tiết 6", time: "11:20 - 12:05" },
    { id: 7, shift: "CHIỀU", label: "Tiết 7", time: "13:00 - 13:45" },
    { id: 8, shift: "CHIỀU", label: "Tiết 8", time: "13:50 - 14:35" },
    { id: 9, shift: "CHIỀU", label: "Tiết 9", time: "14:40 - 15:25" },
    { id: 10, shift: "CHIỀU", label: "Tiết 10", time: "15:40 - 16:25" },
    { id: 11, shift: "CHIỀU", label: "Tiết 11", time: "16:30 - 17:15" },
    { id: 12, shift: "CHIỀU", label: "Tiết 12", time: "17:20 - 18:05" },
    { id: 13, shift: "TỐI", label: "Tiết 13", time: "18:30 - 19:15" },
    { id: 14, shift: "TỐI", label: "Tiết 14", time: "19:20 - 20:05" },
    { id: 15, shift: "TỐI", label: "Tiết 15", time: "20:10 - 20:55" },
    { id: 16, shift: "TỐI", label: "Tiết 16", time: "21:00 - 21:45" },
    { id: 17, shift: "TỐI", label: "Tiết 17", time: "21:50 - 22:35" },
    { id: 18, shift: "TỐI", label: "Tiết 18", time: "22:40 - 23:25" }
  ];

  function getWeekDates(offsetWeeks = 0) {
    const now = new Date();
    const day = now.getDay();
    const diffToMon = day === 0 ? -6 : 1 - day;
    const monday = new Date(now);
    monday.setHours(0, 0, 0, 0);
    monday.setDate(now.getDate() + diffToMon + offsetWeeks * 7);
    const days = [];
    const names = ["THỨ 2", "THỨ 3", "THỨ 4", "THỨ 5", "THỨ 6", "THỨ 7", "CHỦ NHẬT"];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const vn = `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
      days.push({ idx: i, name: names[i], iso, vn });
    }
    return days;
  }

  let tkbClassFilter = "";
  let tkbTypeFilter = "";

  function renderScheduleView() {
    const c = ctx();
    const esc = c.esc;
    const canEdit = c.isTeacherOrAdmin();
    const classes = c.isStudent()
      ? c.getClassesList().filter(cl => getStudentClassIds().includes(cl.id))
      : c.getClassesList();
    const weekDays = getWeekDates(scheduleWeekOffset);
    let items = getLmsList("schedules");
    if (tkbClassFilter) items = items.filter(it => !it.classId || it.classId === tkbClassFilter);
    if (tkbTypeFilter) items = items.filter(it => it.materialType === tkbTypeFilter);

    const weekRangeLabel = `${weekDays[0].vn} - ${weekDays[6].vn}`;
    const todayIso = (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    })();

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Thời khóa biểu</h1>
          <p class="page-subtitle">Theo dõi lịch Tự học, Kiểm tra và Học trực tuyến theo từng tiết học.</p>
        </div>
        <div class="page-actions">
          ${canEdit ? `<button class="btn btn-primary" id="btnAddScheduleSlot" type="button">+ Gán học liệu vào TKB</button>` : ""}
        </div>
      </div>

      <section class="card" style="margin-bottom:16px;">
        <div class="tkb-toolbar">
          <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;">
            <select class="select-control" id="tkbFilterClass" style="width:auto;min-width:170px;">
              <option value="">-- Tất cả lớp --</option>
              ${classes.map(cl => `<option value="${esc(cl.id)}" ${tkbClassFilter === cl.id ? "selected" : ""}>${esc(cl.name)}</option>`).join("")}
            </select>
            <select class="select-control" id="tkbFilterType" style="width:auto;min-width:170px;">
              <option value="">-- Tất cả học liệu --</option>
              <option value="lectures" ${tkbTypeFilter === "lectures" ? "selected" : ""}>Tự học</option>
              <option value="tests" ${tkbTypeFilter === "tests" ? "selected" : ""}>Kiểm tra</option>
              <option value="virtual_class" ${tkbTypeFilter === "virtual_class" ? "selected" : ""}>Học trực tuyến</option>
            </select>
          </div>

          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
            <button class="btn btn-outline btn-xs" id="btnTkbPrevWeek" type="button">«</button>
            <strong class="mono" style="font-size:13px;">${esc(weekRangeLabel)}</strong>
            <button class="btn btn-outline btn-xs" id="btnTkbNextWeek" type="button">»</button>
            <button class="btn btn-outline btn-xs" id="btnTkbToday" type="button">Hôm nay</button>
            <div class="tab-bar" style="margin:0;">
              <button class="tab-btn ${scheduleViewMode === "week" ? "active" : ""}" id="btnTkbModeWeek" type="button" style="padding:5px 12px;font-size:12px;">Bảng</button>
              <button class="tab-btn ${scheduleViewMode === "list" ? "active" : ""}" id="btnTkbModeList" type="button" style="padding:5px 12px;font-size:12px;">Danh sách</button>
            </div>
          </div>
        </div>

        <div class="tkb-legend">
          <span><span class="tkb-dot" style="background:#2563EB;"></span>Tự học</span>
          <span><span class="tkb-dot" style="background:#DC2626;"></span>Kiểm tra</span>
          <span><span class="tkb-dot" style="background:#059669;"></span>Học trực tuyến</span>
        </div>

        ${scheduleViewMode === "week" ? `
          <div class="table-wrap">
            <table class="tkb-table">
              <thead>
                <tr>
                  <th colspan="2">THỜI GIAN / THỨ</th>
                  ${weekDays.map(d => `
                    <th style="${d.iso === todayIso ? "background:var(--primary-container);color:var(--on-primary-container);" : ""}">
                      <div>${d.name}</div>
                      <div style="font-weight:500;font-size:11px;">${d.vn}</div>
                    </th>
                  `).join("")}
                </tr>
              </thead>
              <tbody>
                ${PERIODS.map((p, pIdx) => {
                  const showShift = pIdx === 0 || PERIODS[pIdx - 1].shift !== p.shift;
                  const shiftSpan = p.shift === "SÁNG" ? 6 : p.shift === "CHIỀU" ? 6 : 6;
                  return `
                    <tr>
                      ${showShift ? `<td class="tkb-shift-cell" rowspan="${shiftSpan}">${p.shift}</td>` : ""}
                      <td class="tkb-period-cell">
                        <strong>${p.label}</strong>
                        <div style="color:var(--on-surface-muted);font-size:10.5px;">${p.time}</div>
                      </td>
                      ${weekDays.map(d => {
                        const cellItems = items.filter(it => it.date === d.iso && Number(it.periodId) === p.id);
                        return `
                          <td class="tkb-slot-cell" data-date="${d.iso}" data-period="${p.id}">
                            ${cellItems.map(it => {
                              const clsType = it.materialType === "tests" ? "is-test" : it.materialType === "virtual_class" ? "is-virtual" : "is-lecture";
                              return `
                                <div class="tkb-event-chip ${clsType}" data-evid="${esc(it.id)}">
                                  <strong>${esc(it.subject || it.title)}</strong>
                                  <div style="font-size:11px;opacity:0.85;">${esc(classNameOf(it.classId))}</div>
                                </div>
                              `;
                            }).join("")}
                          </td>
                        `;
                      }).join("")}
                    </tr>
                  `;
                }).join("")}
              </tbody>
            </table>
          </div>
        ` : `
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${items.length ? items.map(it => `
              <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:10px 14px;border:1px solid var(--outline);border-radius:12px;background:var(--surface-subtle);">
                <div>
                  <strong>${esc(it.title)}</strong> · <span class="pill pill-orange">${esc(classNameOf(it.classId))}</span>
                  <div style="font-size:12px;color:var(--on-surface-muted);margin-top:2px;">
                    ${c.formatDateVN(it.date)} · Tiết ${it.periodId || 1} (${esc(it.startTime || "")} - ${esc(it.endTime || "")}) · ${esc(it.subject || "")}
                  </div>
                </div>
                <div style="display:flex;gap:6px;">
                  <button class="btn btn-primary btn-xs btn-tkb-open" data-evid="${esc(it.id)}" type="button">Chi tiết / Vào học</button>
                </div>
              </div>
            `).join("") : `<p style="text-align:center;color:var(--on-surface-muted);padding:20px;">Chưa có lịch nào được gán.</p>`}
          </div>
        `}
      </section>
    `;
  }

  function bindScheduleView() {
    const c = ctx();
    const canEdit = c.isTeacherOrAdmin();

    document.getElementById("tkbFilterClass").onchange = (e) => { tkbClassFilter = e.target.value; c.render(); };
    document.getElementById("tkbFilterType").onchange = (e) => { tkbTypeFilter = e.target.value; c.render(); };
    document.getElementById("btnTkbPrevWeek").onclick = () => { scheduleWeekOffset--; c.render(); };
    document.getElementById("btnTkbNextWeek").onclick = () => { scheduleWeekOffset++; c.render(); };
    document.getElementById("btnTkbToday").onclick = () => { scheduleWeekOffset = 0; c.render(); };
    document.getElementById("btnTkbModeWeek").onclick = () => { scheduleViewMode = "week"; c.render(); };
    document.getElementById("btnTkbModeList").onclick = () => { scheduleViewMode = "list"; c.render(); };

    const btnAdd = document.getElementById("btnAddScheduleSlot");
    if (btnAdd) btnAdd.onclick = () => openScheduleAssignModal();

    if (canEdit) {
      document.querySelectorAll(".tkb-slot-cell").forEach(cell => {
        cell.onclick = (e) => {
          if (e.target.closest(".tkb-event-chip")) return;
          openScheduleAssignModal(cell.dataset.date, Number(cell.dataset.period));
        };
      });
    }

    document.querySelectorAll(".tkb-event-chip, .btn-tkb-open").forEach(el => {
      el.onclick = (e) => {
        e.stopPropagation();
        const item = getLmsMap("schedules")[el.dataset.evid];
        if (item) openScheduleDetailModal(item);
      };
    });
  }

  function openScheduleAssignModal(defaultDate = "", defaultPeriodId = 1, existing = null) {
    const c = ctx();
    const esc = c.esc;
    const classes = c.getClassesList();
    const period = PERIODS.find(p => p.id === (existing ? Number(existing.periodId) : defaultPeriodId)) || PERIODS[0];
    const [defStart, defEnd] = period.time.split(" - ");
    const todayIso = existing ? existing.date : (defaultDate || new Date().toISOString().slice(0, 10));

    c.openModal(`
      <div class="modal-head">
        <h3 class="modal-title">${existing ? "Chỉnh sửa lịch Thời khóa biểu" : "Gán học liệu vào thời khóa biểu"}</h3>
        <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
      </div>
      <form id="tkbAssignForm">
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="tkbDate">Ngày học *</label>
            <input class="input-control" id="tkbDate" type="date" value="${esc(todayIso)}" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="tkbPeriod">Tiết học *</label>
            <select class="select-control" id="tkbPeriod">
              ${PERIODS.map(p => `<option value="${p.id}" ${p.id === period.id ? "selected" : ""}>${p.label} (${p.time})</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="tkbStart">Thời gian bắt đầu *</label>
            <input class="input-control" id="tkbStart" type="time" value="${esc(existing ? existing.startTime : defStart)}" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="tkbEnd">Thời gian kết thúc *</label>
            <input class="input-control" id="tkbEnd" type="time" value="${esc(existing ? existing.endTime : defEnd)}" required />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="tkbClassId">Lớp *</label>
            <select class="select-control" id="tkbClassId">
              <option value="">Tất cả lớp</option>
              ${classes.map(cl => `<option value="${esc(cl.id)}" ${existing?.classId === cl.id ? "selected" : ""}>${esc(cl.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="tkbSubject">Môn học (mặc định theo Lớp)</label>
            <input class="input-control" id="tkbSubject" type="text" value="${esc(existing?.subject || "")}" placeholder="Để trống sẽ lấy tên Lớp..." />
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="tkbMatType">Loại học liệu *</label>
            <select class="select-control" id="tkbMatType">
              <option value="lectures" ${existing?.materialType === "lectures" ? "selected" : ""}>Tự học</option>
              <option value="virtual_class" ${existing?.materialType === "virtual_class" ? "selected" : ""}>Học trực tuyến</option>
              <option value="tests" ${existing?.materialType === "tests" ? "selected" : ""}>Kiểm tra</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="tkbMatId">Chọn học liệu</label>
            <select class="select-control" id="tkbMatId"></select>
          </div>
        </div>
        <div class="modal-footer">
          <button class="btn btn-outline" id="btnCancelModal" type="button">Hủy bỏ</button>
          <button class="btn btn-primary" type="submit">${existing ? "Lưu thay đổi" : "Lưu"}</button>
        </div>
      </form>
    `, true);

    const periodSel = document.getElementById("tkbPeriod");
    periodSel.onchange = () => {
      const p = PERIODS.find(x => x.id === Number(periodSel.value));
      if (p) {
        const [s, e] = p.time.split(" - ");
        document.getElementById("tkbStart").value = s;
        document.getElementById("tkbEnd").value = e;
      }
    };

    const matTypeSel = document.getElementById("tkbMatType");
    const matIdSel = document.getElementById("tkbMatId");
    const refreshMaterials = () => {
      const col = matTypeSel.value === "virtual_class" ? "virtual_classes" : matTypeSel.value;
      const list = getLmsList(col);
      matIdSel.innerHTML = `<option value="">-- Nhập theo môn học --</option>` +
        list.map(m => `<option value="${esc(m.id)}" ${existing?.materialId === m.id ? "selected" : ""}>${esc(m.title)}</option>`).join("");
    };
    refreshMaterials();
    matTypeSel.onchange = refreshMaterials;

    document.getElementById("btnCloseModal").onclick = c.closeModal;
    document.getElementById("btnCancelModal").onclick = c.closeModal;
    document.getElementById("tkbAssignForm").onsubmit = async (e) => {
      e.preventDefault();
      const id = existing ? existing.id : c.uid("tkb");
      const matType = matTypeSel.value;
      const matId = matIdSel.value;
      const col = matType === "virtual_class" ? "virtual_classes" : matType;
      const matObj = matId ? getLmsMap(col)[matId] : null;
      const clsIdVal = document.getElementById("tkbClassId").value;
      const subject = document.getElementById("tkbSubject").value.trim() || classNameOf(clsIdVal);

      const payload = {
        id,
        date: document.getElementById("tkbDate").value,
        periodId: Number(periodSel.value),
        startTime: document.getElementById("tkbStart").value,
        endTime: document.getElementById("tkbEnd").value,
        classId: clsIdVal,
        subject,
        materialType: matType,
        materialId: matId,
        title: matObj ? matObj.title : subject,
        createdAt: existing?.createdAt || Date.now(),
        createdBy: existing?.createdBy || (c.state.auth?.username || "admin")
      };
      try {
        await c.DB.saveLmsItem("schedules", id, payload);
        if (!c.state.db.lms.schedules) c.state.db.lms.schedules = {};
        c.state.db.lms.schedules[id] = payload;
        c.DB.writeCache(c.state.db);
        if (!existing && c.pushAutoNotification) {
          c.pushAutoNotification(
            `Thời khóa biểu mới: ${payload.title}`,
            `Lớp <strong>${esc(classNameOf(payload.classId))}</strong> có lịch học <strong>${esc(payload.title)}</strong> ngày ${c.formatDateVN(payload.date)} (${payload.startTime} - ${payload.endTime}).`,
            payload.classId,
            "schedule",
            "Xem Thời khóa biểu"
          );
        }
        c.closeModal();
        c.showToast(existing ? "Đã cập nhật thời khóa biểu." : "Đã gán vào thời khóa biểu.", "success");
        c.render();
      } catch (err) {
        c.showToast("Lỗi lưu TKB: " + err.message, "error");
      }
    };
  }

  function openScheduleDetailModal(item) {
    const c = ctx();
    const esc = c.esc;
    const canEdit = c.isTeacherOrAdmin();
    c.openModal(`
      <div class="modal-head">
        <h3 class="modal-title">${esc(item.subject || item.title)}</h3>
        <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
      </div>
      <div style="display:flex;flex-direction:column;gap:8px;font-size:13.5px;margin-bottom:16px;">
        <div><strong>Lớp:</strong> ${esc(classNameOf(item.classId))}</div>
        <div><strong>Học liệu:</strong> ${esc(item.title)}</div>
        <div><strong>Thời gian:</strong> ${c.formatDateVN(item.date)} · Tiết ${item.periodId} (${esc(item.startTime)} - ${esc(item.endTime)})</div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-primary btn-sm" id="btnTkbEnterAction" type="button">${canEdit ? "Vào dạy" : "Vào học"}</button>
        <button class="btn btn-outline btn-sm" id="btnTkbAttendAction" type="button">Điểm danh</button>
        ${canEdit ? `<button class="btn btn-outline btn-sm" id="btnTkbEditAction" type="button">Chỉnh sửa</button>` : ""}
        ${canEdit ? `<button class="btn btn-danger-outline btn-sm" id="btnTkbDeleteAction" type="button" style="margin-left:auto;">Xóa lịch</button>` : ""}
      </div>
    `);
    document.getElementById("btnCloseModal").onclick = c.closeModal;
    document.getElementById("btnTkbEnterAction").onclick = () => {
      c.closeModal();
      if (item.classId) c.state.selectedClassId = item.classId;
      c.setView(item.materialType || "lectures");
    };
    document.getElementById("btnTkbAttendAction").onclick = () => {
      c.closeModal();
      if (item.classId) c.state.selectedClassId = item.classId;
      c.setView(c.isStudent() ? "student_qr" : "sessions");
    };
    const btnEdit = document.getElementById("btnTkbEditAction");
    if (btnEdit) {
      btnEdit.onclick = () => openScheduleAssignModal(item.date, item.periodId, item);
    }
    const btnDel = document.getElementById("btnTkbDeleteAction");
    if (btnDel) {
      btnDel.onclick = async () => {
        if (!confirm("Xóa lịch này khỏi thời khóa biểu?")) return;
        try {
          await c.DB.deleteLmsItem("schedules", item.id);
          delete c.state.db.lms.schedules[item.id];
          c.DB.writeCache(c.state.db);
          c.closeModal();
          c.showToast("Đã xóa khỏi thời khóa biểu.", "success");
          c.render();
        } catch (err) {
          c.showToast("Lỗi xóa: " + err.message, "error");
        }
      };
    }
  }

  // =========================================================
  // 3. TỰ HỌC (5 DẠNG BÀI HỌC, TIẾN ĐỘ & THỜI GIAN HỌC, KHÔNG TUA KHI NHÚNG)
  // =========================================================
  const LESSON_TYPE_LABELS = {
    video: "Bài học dạng Video",
    text: "Bài học dạng Text",
    embed: "Bài học dạng Nhúng (Không tua)",
    exercise: "Bài tập",
    document: "Tài liệu"
  };

  function getStudyProgress(lectureId) {
    const c = ctx();
    const uname = c.state.auth?.username || "guest";
    const map = getLmsMap("study_progress");
    return map[`${lectureId}_${uname}`] || { progressPct: 0, secondsSpent: 0, maxWatchedSec: 0 };
  }

  async function saveStudyProgress(lectureId, progressPct, secondsSpent, maxWatchedSec = 0, qScore = null, qTotal = 0) {
    const c = ctx();
    const uname = c.state.auth?.username || "guest";
    const key = `${lectureId}_${uname}`;
    const existing = getStudyProgress(lectureId);
    const payload = {
      id: key,
      lectureId,
      username: uname,
      fullName: c.state.auth?.fullName || uname,
      progressPct: Math.min(100, Math.round(progressPct)),
      secondsSpent: Math.round(secondsSpent),
      maxWatchedSec: Math.round(maxWatchedSec),
      qScore: qScore !== null ? qScore : (existing.qScore ?? null),
      qTotal: qTotal || existing.qTotal || 0,
      updatedAt: Date.now()
    };
    try {
      await c.DB.saveLmsItem("study_progress", key, payload);
      if (!c.state.db.lms.study_progress) c.state.db.lms.study_progress = {};
      c.state.db.lms.study_progress[key] = payload;
      c.DB.writeCache(c.state.db);
    } catch {}
  }

  function renderLecturesView() {
    const c = ctx();
    const esc = c.esc;
    const items = getLmsList("lectures");
    const canEdit = c.isTeacherOrAdmin();

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Tự học</h1>
          <p class="page-subtitle">5 dạng bài học (Video, Text, Nhúng không tua, Bài tập, Tài liệu) kèm theo dõi tiến độ &amp; thời gian học.</p>
        </div>
        <div class="page-actions">
          ${canEdit ? `<button class="btn btn-primary" id="btnAddLecture" type="button">+ Tạo bài tự học</button>` : ""}
        </div>
      </div>

      ${items.length ? `
        <div class="lms-grid">
          ${items.map(item => {
            const qCount = (item.videoQuestions || []).length;
            const kindLabel = LESSON_TYPE_LABELS[item.lectureType] || "Bài tự học";
            const prog = getStudyProgress(item.id);
            return `
              <article class="lms-card" style="--card-accent:var(--primary);">
                <div class="lms-card-head">
                  <h3 class="lms-card-title">${esc(item.title)}</h3>
                  <span class="pill pill-orange">${esc(kindLabel)}</span>
                </div>
                <div class="lms-card-meta">
                  <span>Lớp / Môn: <strong>${esc(item.subject || classNameOf(item.classId))}</strong></span>
                  ${qCount ? `<span>Câu hỏi video: <strong>${qCount}</strong></span>` : ""}
                </div>
                ${c.isStudent() ? `
                  <div style="margin-top:4px;">
                    <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px;">
                      <span>Tiến độ: <strong>${prog.progressPct}%</strong></span>
                      <span>Thời gian học: <strong>${formatSecToMMSS(prog.secondsSpent)}</strong></span>
                    </div>
                    <div class="progress-track"><div class="progress-fill" style="width:${prog.progressPct}%;"></div></div>
                  </div>
                ` : ""}
                ${item.description ? `<p style="margin:0;font-size:13px;color:var(--on-surface-muted);">${esc(item.description)}</p>` : ""}
                <div class="lms-card-actions">
                  <button class="btn btn-primary btn-xs btn-open-lecture" data-id="${esc(item.id)}" type="button">Vào tự học</button>
                  ${canEdit ? `<button class="btn btn-outline btn-xs btn-progress-lecture" data-id="${esc(item.id)}" type="button">Tiến độ HS</button>` : ""}
                  ${canEdit ? `<button class="btn btn-outline btn-xs btn-edit-lecture" data-id="${esc(item.id)}" type="button">Chỉnh sửa</button>` : ""}
                  ${canEdit ? `<button class="btn btn-danger-outline btn-xs btn-del-lecture" data-id="${esc(item.id)}" type="button">Xóa</button>` : ""}
                </div>
              </article>
            `;
          }).join("")}
        </div>
      ` : `
        <section class="card" style="text-align:center;padding:38px;">
          <p style="margin:0 0 12px;color:var(--on-surface-muted);">Chưa có bài tự học nào.</p>
          ${canEdit ? `<button class="btn btn-primary" id="btnAddLectureEmpty" type="button">+ Tạo bài tự học đầu tiên</button>` : ""}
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

    document.querySelectorAll(".btn-progress-lecture").forEach(btn => {
      btn.onclick = () => {
        const item = getLmsMap("lectures")[btn.dataset.id];
        if (item) openLectureProgressModal(item);
      };
    });

    document.querySelectorAll(".btn-edit-lecture").forEach(btn => {
      btn.onclick = () => {
        const item = getLmsMap("lectures")[btn.dataset.id];
        if (item) openLectureBuilderModal(item);
      };
    });

    document.querySelectorAll(".btn-del-lecture").forEach(btn => {
      btn.onclick = async () => {
        if (!confirm("Xóa bài tự học này?")) return;
        const id = btn.dataset.id;
        try {
          await c.DB.deleteLmsItem("lectures", id);
          delete c.state.db.lms.lectures[id];
          c.DB.writeCache(c.state.db);
          c.showToast("Đã xóa bài tự học.", "success");
          c.render();
        } catch (err) {
          c.showToast("Lỗi xóa: " + err.message, "error");
        }
      };
    });
  }

  function renderVisualFields(container, qType, prefix) {
    if (qType === "mcq") {
      container.innerHTML = `
        <div class="form-group" style="margin-bottom:8px;">
          <input class="input-control" id="${prefix}Prompt" type="text" placeholder="Câu 1. Nhập nội dung câu hỏi..." />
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
          <input class="input-control" id="${prefix}Prompt" type="text" placeholder="Câu 1. Nhập câu hỏi Đúng/Sai..." />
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
          <input class="input-control" id="${prefix}Prompt" type="text" placeholder="Câu hỏi trả lời ngắn..." />
        </div>
        <input class="input-control" id="${prefix}ShortAns" type="text" placeholder="Đáp án: (VD: 10)" />
      `;
    } else {
      container.innerHTML = `
        <div class="form-group" style="margin-bottom:8px;">
          <input class="input-control" id="${prefix}Prompt" type="text" placeholder="Câu hỏi tự luận..." />
        </div>
        <input class="input-control" id="${prefix}EssayGuide" type="text" placeholder="Đáp án / Hướng dẫn chấm (Riêng phần tự luận GV chấm)" />
      `;
    }
  }

  function readVisualQuestion(qType, prefix) {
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
  }

  function openLectureProgressModal(item) {
    const c = ctx();
    const esc = c.esc;
    const allProg = Object.values(getLmsMap("study_progress")).filter(p => p.lectureId === item.id);
    c.openModal(`
      <div class="modal-head">
        <h3 class="modal-title">Theo dõi tiến độ Tự học: ${esc(item.title)}</h3>
        <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>STT</th>
              <th>HỌC SINH</th>
              <th>TIẾN ĐỘ</th>
              <th>THỜI GIAN HỌC</th>
              <th>ĐIỂM CÂU HỎI</th>
              <th>CẬP NHẬT</th>
            </tr>
          </thead>
          <tbody>
            ${allProg.length ? allProg.map((p, idx) => `
              <tr>
                <td>${idx + 1}</td>
                <td><strong>${esc(p.fullName || p.username)}</strong></td>
                <td><span class="pill ${p.progressPct >= 100 ? "pill-green" : "pill-orange"}">${p.progressPct || 0}%</span></td>
                <td class="mono">${formatSecToMMSS(p.secondsSpent || 0)}</td>
                <td>${p.qTotal ? `<strong>${p.qScore ?? 0}/${p.qTotal}</strong>` : "—"}</td>
                <td style="font-size:12px;color:var(--on-surface-muted);">${p.updatedAt ? new Date(p.updatedAt).toLocaleString("vi-VN") : "—"}</td>
              </tr>
            `).join("") : `<tr><td colspan="6" style="text-align:center;padding:24px;color:var(--on-surface-muted);">Chưa có học sinh nào học bài này.</td></tr>`}
          </tbody>
        </table>
      </div>
    `, true);
    document.getElementById("btnCloseModal").onclick = c.closeModal;
  }

  function openLectureBuilderModal(existing = null) {
    const c = ctx();
    const esc = c.esc;
    const classes = c.getClassesList();
    const videoQuestions = existing ? [...(existing.videoQuestions || [])] : [];
    const curType = existing?.lectureType || "video";

    c.openModal(`
      <div class="modal-head">
        <h3 class="modal-title">${existing ? "Chỉnh sửa bài Tự học" : "Biên soạn bài Tự học"}</h3>
        <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
      </div>
      <form id="lectureBuilderForm">
        <div class="form-group">
          <label class="form-label" for="lecTitle">Tên bài Tự học *</label>
          <input class="input-control" id="lecTitle" type="text" value="${esc(existing?.title || "")}" required placeholder="VD: UNIT 12: HE SHOULD SEE A DOCTOR" />
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="lecClassId">Lớp học (Môn học)</label>
            <select class="select-control" id="lecClassId">
              <option value="">Tất cả lớp</option>
              ${classes.map(cl => `<option value="${esc(cl.id)}" ${existing?.classId === cl.id ? "selected" : ""}>${esc(cl.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="lecSubject">Môn học (tùy chọn)</label>
            <input class="input-control" id="lecSubject" type="text" value="${esc(existing?.subject || "")}" placeholder="Để trống sẽ lấy tên Lớp..." />
          </div>
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="lecType">Nội dung chính (Chọn 1 trong 5 dạng) *</label>
            <select class="select-control" id="lecType" required>
              <option value="video" ${curType === "video" ? "selected" : ""}>1. Bài học dạng Video (YouTube / MP4)</option>
              <option value="text" ${curType === "text" ? "selected" : ""}>2. Bài học dạng Text (Văn bản)</option>
              <option value="embed" ${curType === "embed" ? "selected" : ""}>3. Bài học dạng Nhúng (Không cho tua video)</option>
              <option value="exercise" ${curType === "exercise" ? "selected" : ""}>4. Bài tập</option>
              <option value="document" ${curType === "document" ? "selected" : ""}>5. Tài liệu</option>
            </select>
          </div>
          <div class="form-group" id="lecUrlGroup" style="${curType === "text" ? "display:none;" : ""}">
            <label class="form-label" for="lecUrl">Link Video / Link Nhúng / Link Tài liệu</label>
            <input class="input-control" id="lecUrl" type="url" value="${esc(existing?.url || "")}" placeholder="https://www.youtube.com/watch?v=... hoặc https://..." />
          </div>
        </div>

        <div class="form-group" id="lecFileGroup">
          <label class="form-label" for="lecFileInput">Hoặc tải tệp đính kèm (Video MP4, PDF, DOCX, PPTX — tối đa 3MB)</label>
          <input class="input-control" id="lecFileInput" type="file" accept=".pdf,.mp4,.webm,.png,.jpg,.jpeg,.doc,.docx,.ppt,.pptx" />
          <div id="lecFileStatus" style="font-size:11.5px;color:var(--on-surface-muted);margin-top:4px;">${existing?.fileName ? `Đang giữ tệp: ${esc(existing.fileName)}` : ""}</div>
        </div>

        <div class="form-group">
          <label class="form-label" for="lecContent">Nội dung văn bản / Yêu cầu bài tập</label>
          <textarea class="input-control" id="lecContent" rows="4" placeholder="Nhập nội dung bài học dạng text, hướng dẫn bài tập...">${esc(existing?.content || "")}</textarea>
        </div>

        <div style="border:1px solid var(--outline);border-radius:12px;padding:10px;background:var(--surface-subtle);">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <strong style="font-size:13px;">Chèn câu hỏi tại phút:giây thứ n của video</strong>
            <span class="pill pill-orange" id="vqCountBadge">${videoQuestions.length} câu</span>
          </div>
          <div class="form-grid-2">
            <div class="form-group" style="margin-bottom:6px;">
              <input class="input-control mono" id="vqTime" type="text" placeholder="Mốc thời gian (VD: 01:30)" style="height:36px;" />
            </div>
            <div class="form-group" style="margin-bottom:6px;">
              <select class="select-control" id="vqType" style="height:36px;">
                <option value="mcq">Trắc nghiệm nhiều phương án</option>
                <option value="tf">Trắc nghiệm Đúng / Sai</option>
                <option value="short">Trả lời ngắn</option>
                <option value="essay">Tự luận</option>
              </select>
            </div>
          </div>
          <div id="vqVisualFields"></div>
          <button class="btn btn-outline btn-xs" id="btnAddVideoQuestion" type="button" style="margin-top:8px;">+ Chèn câu hỏi</button>
          <div id="vqListPreview" style="margin-top:8px;display:flex;flex-direction:column;gap:4px;"></div>
        </div>

        <div class="modal-footer">
          <button class="btn btn-outline" id="btnCancelModal" type="button">Hủy</button>
          <button class="btn btn-primary" type="submit">${existing ? "Lưu thay đổi" : "Lưu bài tự học"}</button>
        </div>
      </form>
    `, true);

    let uploadedFileData = existing?.fileData || "";
    let uploadedFileName = existing?.fileName || "";
    let uploadedFileType = existing?.fileType || "";
    let uploadedFileHtml = existing?.fileHtml || "";

    const typeSel = document.getElementById("lecType");
    const urlGrp = document.getElementById("lecUrlGroup");
    typeSel.onchange = () => {
      urlGrp.style.display = typeSel.value === "text" ? "none" : "";
    };

    document.getElementById("lecFileInput").onchange = async (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      if (f.size > 3.2 * 1024 * 1024) {
        c.showToast("File vượt quá 3MB.", "warning");
        return;
      }
      if (f.name.toLowerCase().endsWith(".docx") && window.mammoth) {
        try {
          const buf = await f.arrayBuffer();
          const htmlRes = await window.mammoth.convertToHtml({ arrayBuffer: buf });
          uploadedFileHtml = htmlRes.value || "";
        } catch {}
      } else {
        uploadedFileHtml = "";
      }
      const reader = new FileReader();
      reader.onload = () => {
        uploadedFileData = reader.result;
        uploadedFileName = f.name;
        uploadedFileType = f.type || "";
        document.getElementById("lecFileStatus").textContent = f.name;
      };
      reader.readAsDataURL(f);
    };

    const vqTypeSel = document.getElementById("vqType");
    const vqFieldsBox = document.getElementById("vqVisualFields");
    renderVisualFields(vqFieldsBox, vqTypeSel.value, "vq");
    vqTypeSel.onchange = () => renderVisualFields(vqFieldsBox, vqTypeSel.value, "vq");

    const renderVqList = () => {
      document.getElementById("vqCountBadge").textContent = `${videoQuestions.length} câu`;
      document.getElementById("vqListPreview").innerHTML = videoQuestions.map((vq, idx) => `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:5px 8px;background:var(--surface);border:1px solid var(--outline);border-radius:8px;font-size:12px;">
          <span><strong class="mono">${formatSecToMMSS(vq.timestampSec)}</strong> · ${esc(vq.prompt)}</span>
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
    renderVqList();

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
      const id = existing ? existing.id : c.uid("lec");
      const clsIdVal = document.getElementById("lecClassId").value;
      const subj = document.getElementById("lecSubject").value.trim() || classNameOf(clsIdVal);
      const payload = {
        id,
        title: document.getElementById("lecTitle").value.trim(),
        classId: clsIdVal,
        subject: subj,
        lectureType: typeSel.value,
        url: document.getElementById("lecUrl").value.trim(),
        fileData: uploadedFileData,
        fileName: uploadedFileName,
        fileType: uploadedFileType,
        fileHtml: uploadedFileHtml,
        description: document.getElementById("lecContent").value.trim().slice(0, 120),
        content: document.getElementById("lecContent").value.trim(),
        videoQuestions,
        createdAt: existing?.createdAt || Date.now(),
        createdBy: existing?.createdBy || (c.state.auth?.username || "admin")
      };
      try {
        await c.DB.saveLmsItem("lectures", id, payload);
        if (!c.state.db.lms.lectures) c.state.db.lms.lectures = {};
        c.state.db.lms.lectures[id] = payload;
        c.DB.writeCache(c.state.db);
        if (!existing && c.pushAutoNotification) {
          c.pushAutoNotification(
            `Bài tự học mới: ${payload.title}`,
            `Giáo viên vừa đăng bài tự học <strong>${esc(payload.title)}</strong> (${esc(classNameOf(payload.classId))}).`,
            payload.classId,
            "lectures",
            "Vào Tự học"
          );
        }
        c.closeModal();
        c.showToast(existing ? "Đã cập nhật bài tự học." : "Đã lưu bài tự học.", "success");
        c.render();
      } catch (err) {
        c.showToast("Lỗi lưu bài: " + err.message, "error");
      }
    };
  }

  function openLecturePlayerModal(item) {
    const c = ctx();
    const esc = c.esc;
    cleanupVideoPlayer();

    const isNoSeekEmbed = item.lectureType === "embed";
    const ytId = (item.lectureType === "embed" || item.lectureType === "video") ? extractYoutubeId(item.url) : "";
    const isVideoFile = (item.fileData && item.fileType && item.fileType.startsWith("video/")) || /\.(mp4|webm|ogg)(\?|$)/i.test(item.url || "");
    const videoSrc = (item.fileData && item.fileType && item.fileType.startsWith("video/")) ? item.fileData : (isVideoFile ? item.url : "");
    const isPdfFile = item.fileData && (item.fileType === "application/pdf" || (item.fileName || "").toLowerCase().endsWith(".pdf"));
    const vqs = item.videoQuestions || [];
    const savedProg = getStudyProgress(item.id);
    let secondsSpent = savedProg.secondsSpent || 0;
    let maxWatchedSec = savedProg.maxWatchedSec || 0;
    let progressPct = savedProg.progressPct || 0;
    let isVideoPlaying = false;
    let hasCompletedVideo = progressPct >= 100;
    let studyTimer = null;
    const answeredScores = {}; // q.id -> 0..1

    let mediaHtml = "";
    if (ytId) {
      mediaHtml = `
        <div style="position:relative;padding-top:56.25%;border-radius:14px;overflow:hidden;background:#000;margin-bottom:8px;">
          <div id="ytPlayerMount" style="position:absolute;inset:0;width:100%;height:100%;"></div>
          ${isNoSeekEmbed ? `<div id="ytNoSeekShield" style="position:absolute;inset:0;z-index:2;cursor:pointer;" title="Bấm để Phát / Tạm dừng (Không cho tua)"></div>` : ""}
        </div>
        ${isNoSeekEmbed ? `
          <div style="display:flex;gap:8px;align-items:center;margin-bottom:14px;">
            <button class="btn btn-primary btn-xs" id="btnCustomYtPlay" type="button">▶ Phát / Tạm dừng</button>
            <span style="font-size:12px;color:var(--on-surface-muted);">Trình phát riêng (không cho tua video)</span>
          </div>
        ` : ""}
      `;
    } else if (videoSrc) {
      mediaHtml = `
        <video id="html5LectureVideo" ${isNoSeekEmbed ? `controlsList="nodownload noplaybackrate"` : "controls"} style="width:100%;max-height:420px;border-radius:14px;background:#000;margin-bottom:8px;" src="${esc(videoSrc)}"></video>
        ${isNoSeekEmbed ? `
          <div style="display:flex;gap:8px;align-items:center;margin-bottom:14px;">
            <button class="btn btn-primary btn-xs" id="btnCustomVidPlay" type="button">▶ Phát / Tạm dừng</button>
            <button class="btn btn-outline btn-xs" id="btnCustomVidFs" type="button">⛶ Toàn màn hình</button>
            <span style="font-size:12px;color:var(--on-surface-muted);">Trình phát riêng (không cho tua video)</span>
          </div>
        ` : ""}
      `;
    } else if (item.url) {
      mediaHtml = `<div style="position:relative;padding-top:56.25%;border-radius:14px;overflow:hidden;border:1px solid var(--outline);margin-bottom:14px;">
        <iframe src="${esc(item.url)}" style="position:absolute;inset:0;width:100%;height:100%;border:0;" allowfullscreen></iframe>
      </div>`;
    }

    if (item.fileHtml) {
      mediaHtml += `<div style="margin-bottom:14px;padding:16px;border:1px solid var(--outline);border-radius:14px;background:#fff;color:#111;max-height:420px;overflow-y:auto;line-height:1.6;">${item.fileHtml}</div>`;
    } else if (isPdfFile) {
      mediaHtml += `<iframe src="${item.fileData}" style="width:100%;height:440px;border:1px solid var(--outline);border-radius:14px;margin-bottom:14px;"></iframe>`;
    } else if (item.fileData && !isVideoFile) {
      mediaHtml += `<div style="margin-bottom:14px;padding:12px;border:1px solid var(--outline);border-radius:12px;display:flex;align-items:center;justify-content:space-between;gap:10px;">
        <span>Tệp đính kèm: <strong>${esc(item.fileName || "Tài liệu")}</strong></span>
        <a class="btn btn-primary btn-xs" href="${item.fileData}" download="${esc(item.fileName || "tailieu")}">Tải xuống / Xem</a>
      </div>`;
    }

    c.openModal(`
      <div class="modal-head">
        <div>
          <h3 class="modal-title">${esc(item.title)}</h3>
          <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:4px;font-size:12px;">
            <span class="pill pill-orange">${esc(LESSON_TYPE_LABELS[item.lectureType] || "Tự học")}</span>
            <span>Thời gian học: <strong class="mono" id="studyTimeLabel">${formatSecToMMSS(secondsSpent)}</strong></span>
            <span>Tiến độ: <strong id="studyPctLabel">${progressPct}%</strong></span>
          </div>
        </div>
        <button class="btn btn-outline btn-xs" id="btnCloseLectureModal" type="button">Đóng</button>
      </div>
      ${isNoSeekEmbed ? `<div class="info-banner" style="margin-bottom:12px;">Chế độ Nhúng: Không cho phép tua video. Thời gian học tính khi video đang phát và hoàn thành 100% khi xem hết video.</div>` : ""}
      ${mediaHtml}
      <div id="videoQuestionPopup" style="display:none;padding:14px;border:2px solid var(--primary);border-radius:14px;background:var(--info-bg);margin-bottom:14px;"></div>
      <div id="videoFinishScoreBanner" style="display:none;padding:14px;border:2px solid var(--emerald);border-radius:14px;background:var(--emerald-soft);margin-bottom:14px;"></div>
      ${item.content ? `<div style="white-space:pre-wrap;font-size:14px;line-height:1.6;padding:12px;background:var(--surface-subtle);border-radius:12px;border:1px solid var(--outline);margin-bottom:14px;">${esc(item.content)}</div>` : ""}
    `, true);

    const updateProgressUI = () => {
      const tEl = document.getElementById("studyTimeLabel");
      const pEl = document.getElementById("studyPctLabel");
      if (tEl) tEl.textContent = formatSecToMMSS(secondsSpent);
      if (pEl) pEl.textContent = `${progressPct}%`;
    };

    const getVideoQuestionScoreSummary = () => {
      const total = vqs.length;
      const earned = Object.values(answeredScores).reduce((a, b) => a + b, 0);
      const score10 = total ? Math.round((earned / total) * 100) / 10 : 10;
      return { total, earned: Math.round(earned * 10) / 10, score10 };
    };

    const notifyVideoCompleted = async () => {
      if (hasCompletedVideo) return;
      hasCompletedVideo = true;
      isVideoPlaying = false;
      progressPct = 100;
      updateProgressUI();
      const sum = getVideoQuestionScoreSummary();
      await saveStudyProgress(item.id, 100, secondsSpent, maxWatchedSec, sum.score10, 10);
      const banner = document.getElementById("videoFinishScoreBanner");
      if (banner) {
        banner.style.display = "block";
        banner.innerHTML = vqs.length
          ? `<strong>🎉 Hoàn thành 100% bài học!</strong> Tổng điểm các câu hỏi trong bài: <strong>${sum.score10}/10</strong> (${sum.earned}/${sum.total} câu đúng). Thời gian học: <strong>${formatSecToMMSS(secondsSpent)}</strong>.`
          : `<strong>🎉 Hoàn thành 100% bài học!</strong> Thời gian học: <strong>${formatSecToMMSS(secondsSpent)}</strong>.`;
      }
      c.playBeep(true);
      c.showToast(vqs.length ? `Hoàn thành bài học! Điểm câu hỏi: ${sum.score10}/10` : "Đã hoàn thành 100% bài học!", "success");
    };

    const hasVideoMedia = Boolean(ytId || videoSrc);
    studyTimer = setInterval(() => {
      if (hasVideoMedia) {
        if (!isVideoPlaying || hasCompletedVideo) return;
        secondsSpent++;
        updateProgressUI();
      } else {
        if (hasCompletedVideo) return;
        secondsSpent++;
        progressPct = Math.min(100, Math.max(progressPct, Math.round((secondsSpent / 30) * 100)));
        updateProgressUI();
        if (progressPct >= 100) {
          hasCompletedVideo = true;
          saveStudyProgress(item.id, 100, secondsSpent, maxWatchedSec);
        }
      }
      if (secondsSpent % 10 === 0) {
        const sum = getVideoQuestionScoreSummary();
        saveStudyProgress(item.id, progressPct, secondsSpent, maxWatchedSec, vqs.length ? sum.score10 : null, 10);
      }
    }, 1000);

    const closeAll = async () => {
      if (studyTimer) clearInterval(studyTimer);
      cleanupVideoPlayer();
      const sum = getVideoQuestionScoreSummary();
      await saveStudyProgress(item.id, progressPct, secondsSpent, maxWatchedSec, vqs.length ? sum.score10 : null, 10);
      c.closeModal();
      c.render();
    };
    document.getElementById("btnCloseLectureModal").onclick = closeAll;

    const triggeredIds = new Set();
    const showQuestionOverlay = (vq, resumeFn) => {
      isVideoPlaying = false;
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
          answeredScores[vq.id] = okCount / vq.statements.length;
          c.showToast(`Bạn trả lời đúng ${okCount}/${vq.statements.length} ý!`, okCount === vq.statements.length ? "success" : "info");
        } else if (vq.type === "mcq" || vq.type === "tf") {
          const picked = box.querySelector('input[name="vq_ans"]:checked')?.value || "";
          const ok = picked.trim().toLowerCase() === String(vq.correctAnswer || "").trim().toLowerCase();
          answeredScores[vq.id] = ok ? 1 : 0;
          c.showToast(ok ? "Chính xác!" : `Chưa đúng. Đáp án: ${vq.correctAnswer}`, ok ? "success" : "warning");
        } else if (vq.type === "short") {
          const ans = (document.getElementById("vqShortInput")?.value || "").trim().toLowerCase();
          const ok = ans === String(vq.correctAnswer || "").trim().toLowerCase();
          answeredScores[vq.id] = ok ? 1 : 0;
          c.showToast(ok ? "Chính xác!" : `Đáp án gợi ý: ${vq.correctAnswer}`, ok ? "success" : "info");
        } else {
          answeredScores[vq.id] = 1;
          c.showToast("Đã ghi nhận câu trả lời tự luận.", "success");
        }
        box.style.display = "none";
        if (resumeFn) resumeFn();
      };
    };

    const html5Vid = document.getElementById("html5LectureVideo");
    if (html5Vid) {
      html5Vid.onplay = () => { isVideoPlaying = true; };
      html5Vid.onpause = () => { isVideoPlaying = false; };
      html5Vid.onended = () => notifyVideoCompleted();
      if (isNoSeekEmbed) {
        html5Vid.onseeking = () => {
          if (html5Vid.currentTime > maxWatchedSec + 1.5) {
            html5Vid.currentTime = maxWatchedSec;
          }
        };
        const btnPlay = document.getElementById("btnCustomVidPlay");
        if (btnPlay) btnPlay.onclick = () => { if (html5Vid.paused) html5Vid.play(); else html5Vid.pause(); };
        const btnFs = document.getElementById("btnCustomVidFs");
        if (btnFs) btnFs.onclick = () => { if (html5Vid.requestFullscreen) html5Vid.requestFullscreen(); };
      }
      html5Vid.ontimeupdate = () => {
        if (isNoSeekEmbed && html5Vid.currentTime > maxWatchedSec + 2) {
          html5Vid.currentTime = maxWatchedSec;
          return;
        }
        if (html5Vid.currentTime > maxWatchedSec) maxWatchedSec = html5Vid.currentTime;
        if (html5Vid.duration > 0) {
          progressPct = Math.max(progressPct, Math.min(99, Math.round((maxWatchedSec / html5Vid.duration) * 100)));
          updateProgressUI();
        }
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
          playerVars: isNoSeekEmbed ? { controls: 0, disablekb: 1, rel: 0, modestbranding: 1 } : { rel: 0 },
          events: {
            onStateChange: (ev) => {
              if (ev.data === window.YT.PlayerState.PLAYING) isVideoPlaying = true;
              else if (ev.data === window.YT.PlayerState.PAUSED) isVideoPlaying = false;
              else if (ev.data === window.YT.PlayerState.ENDED) notifyVideoCompleted();
            },
            onReady: () => {
              const toggleYt = () => {
                if (!ytPlayerInstance) return;
                if (isVideoPlaying) ytPlayerInstance.pauseVideo();
                else ytPlayerInstance.playVideo();
              };
              const shield = document.getElementById("ytNoSeekShield");
              if (shield) shield.onclick = toggleYt;
              const btnYtPlay = document.getElementById("btnCustomYtPlay");
              if (btnYtPlay) btnYtPlay.onclick = toggleYt;

              ytPollTimer = setInterval(() => {
                if (!ytPlayerInstance || !ytPlayerInstance.getCurrentTime) return;
                const curExact = ytPlayerInstance.getCurrentTime();
                if (isNoSeekEmbed && curExact > maxWatchedSec + 2.5) {
                  ytPlayerInstance.seekTo(maxWatchedSec, true);
                  return;
                }
                if (curExact > maxWatchedSec) maxWatchedSec = curExact;
                const dur = ytPlayerInstance.getDuration ? ytPlayerInstance.getDuration() : 0;
                if (dur > 0) {
                  progressPct = Math.max(progressPct, Math.min(99, Math.round((maxWatchedSec / dur) * 100)));
                  updateProgressUI();
                }
                const cur = Math.floor(curExact);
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
  // 4. HỌC TRỰC TUYẾN (JITSI MEET FULLSCREEN + GOOGLE MEET)
  // =========================================================
  function renderVirtualClassView() {
    const c = ctx();
    const esc = c.esc;
    const items = getLmsList("virtual_classes");
    const canEdit = c.isTeacherOrAdmin();

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Học trực tuyến</h1>
          <p class="page-subtitle">Tạo và tham gia phòng học trực tuyến qua Jitsi Meet (toàn màn hình trong web) hoặc Google Meet.</p>
        </div>
        <div class="page-actions">
          ${canEdit ? `<button class="btn btn-primary" id="btnAddJitsi" type="button">+ Tạo phòng học trực tuyến</button>` : ""}
        </div>
      </div>

      ${items.length ? `
        <div class="lms-grid">
          ${items.map(item => {
            const isGmeet = item.platform === "google_meet";
            const roomUrl = isGmeet ? item.url : `https://jitsi.riot.im/${item.roomName || item.id}`;
            return `
              <article class="lms-card" style="--card-accent:var(--primary);">
                <div class="lms-card-head">
                  <h3 class="lms-card-title">${esc(item.title)}</h3>
                  <span class="pill ${isGmeet ? "pill-green" : "pill-orange"}">${isGmeet ? "Google Meet" : "Jitsi Meet"}</span>
                </div>
                <div class="lms-card-meta">
                  <span>Lớp: <strong>${esc(classNameOf(item.classId))}</strong></span>
                  ${!isGmeet ? `<span>Phòng: <strong class="mono">${esc(item.roomName || item.id)}</strong></span>` : ""}
                  ${item.startTime ? `<span>Giờ: <strong>${esc(item.startTime)}</strong></span>` : ""}
                </div>
                ${item.description ? `<p style="margin:0;font-size:13px;color:var(--on-surface-muted);">${esc(item.description)}</p>` : ""}
                <div class="lms-card-actions">
                  ${isGmeet
                    ? `<a class="btn btn-primary btn-xs" href="${esc(roomUrl)}" target="_blank" rel="noopener noreferrer">${canEdit ? "Mở Google Meet (GV)" : "Vào Google Meet"}</a>`
                    : `<button class="btn btn-primary btn-xs btn-join-jitsi" data-id="${esc(item.id)}" type="button">${canEdit ? "Mở phòng (Quản trị viên)" : "Vào học toàn màn hình"}</button>
                       <a class="btn btn-outline btn-xs" href="${esc(roomUrl)}" target="_blank" rel="noopener noreferrer">Mở tab mới</a>`
                  }
                  ${canEdit ? `<button class="btn btn-outline btn-xs btn-edit-jitsi" data-id="${esc(item.id)}" type="button">Chỉnh sửa</button>` : ""}
                  ${canEdit ? `<button class="btn btn-danger-outline btn-xs btn-del-jitsi" data-id="${esc(item.id)}" type="button">Xóa</button>` : ""}
                </div>
              </article>
            `;
          }).join("")}
        </div>
      ` : `
        <section class="card" style="text-align:center;padding:38px;">
          <p style="margin:0 0 12px;color:var(--on-surface-muted);">Chưa có phòng học trực tuyến nào.</p>
          ${canEdit ? `<button class="btn btn-primary" id="btnAddJitsiEmpty" type="button">+ Tạo phòng học trực tuyến đầu tiên</button>` : ""}
        </section>
      `}
    `;
  }

  function openJitsiFullscreen(item) {
    const c = ctx();
    const esc = c.esc;
    const room = item.roomName || item.id;
    const isHost = c.isTeacherOrAdmin();
    const displayName = c.state.auth?.fullName || c.state.auth?.username || "HocVien";
    const domain = "jitsi.riot.im";

    const overlay = document.createElement("div");
    overlay.id = "jitsiFullscreenOverlay";
    overlay.className = "jitsi-fullscreen-overlay";
    overlay.innerHTML = `
      <div class="jitsi-fullscreen-bar">
        <div>
          <strong style="font-size:15px;">${esc(item.title)}</strong>
          <span class="pill ${isHost ? "pill-green" : "pill-orange"}" style="margin-left:8px;font-size:11px;">
            ${isHost ? "Quản trị viên phòng (Moderator)" : "Học sinh"}
          </span>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          <a class="btn btn-outline btn-xs" style="color:#fff;border-color:rgba(255,255,255,0.35);" href="https://${domain}/${esc(room)}" target="_blank" rel="noopener noreferrer">Mở tab mới</a>
          <button class="btn btn-primary btn-xs" id="btnExitJitsiFullscreen" type="button">Rời phòng</button>
        </div>
      </div>
      <div class="jitsi-fullscreen-mount" id="jitsiFullscreenMount"></div>
    `;
    document.body.appendChild(overlay);

    const closeJitsi = () => {
      if (jitsiApiInstance && jitsiApiInstance.dispose) {
        try { jitsiApiInstance.dispose(); } catch {}
      }
      jitsiApiInstance = null;
      overlay.remove();
    };
    document.getElementById("btnExitJitsiFullscreen").onclick = closeJitsi;

    const mountJitsi = () => {
      const parentNode = document.getElementById("jitsiFullscreenMount");
      if (!parentNode) return;
      if (window.JitsiMeetExternalAPI) {
        jitsiApiInstance = new window.JitsiMeetExternalAPI(domain, {
          roomName: room,
          parentNode,
          width: "100%",
          height: "100%",
          userInfo: { displayName: isHost ? `${displayName} (GV)` : displayName },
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
        jitsiApiInstance.addListener("readyToClose", closeJitsi);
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
  }

  function bindVirtualClassView() {
    const c = ctx();
    const esc = c.esc;
    const openCreate = (existing = null) => {
      const classes = c.getClassesList();
      const defaultRoom = existing?.roomName || `LopHocONha-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
      const isGmInit = existing?.platform === "google_meet";
      c.openModal(`
        <div class="modal-head">
          <h3 class="modal-title">${existing ? "Chỉnh sửa phòng học trực tuyến" : "Tạo phòng học trực tuyến"}</h3>
          <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
        </div>
        <form id="jitsiForm">
          <div class="form-group">
            <label class="form-label" for="jitTitle">Tên buổi học *</label>
            <input class="input-control" id="jitTitle" type="text" value="${esc(existing?.title || "")}" required placeholder="VD: Ôn tập Tin học buổi 1" />
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label" for="jitPlatform">Nền tảng *</label>
              <select class="select-control" id="jitPlatform">
                <option value="jitsi" ${!isGmInit ? "selected" : ""}>Jitsi Meet</option>
                <option value="google_meet" ${isGmInit ? "selected" : ""}>Google Meet</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="jitClassId">Lớp học</label>
              <select class="select-control" id="jitClassId">
                <option value="">Tất cả lớp</option>
                ${classes.map(cl => `<option value="${esc(cl.id)}" ${existing?.classId === cl.id ? "selected" : ""}>${esc(cl.name)}</option>`).join("")}
              </select>
            </div>
          </div>
          <div class="form-group" id="jitRoomGroup" style="${isGmInit ? "display:none;" : ""}">
            <label class="form-label" for="jitRoom">Mã phòng Jitsi Meet *</label>
            <input class="input-control mono" id="jitRoom" type="text" value="${esc(defaultRoom)}" />
          </div>
          <div class="form-group" id="jitGmeetGroup" style="${isGmInit ? "" : "display:none;"}">
            <label class="form-label" for="jitGmeetUrl">Link phòng Google Meet *</label>
            <div style="display:flex;gap:8px;flex-wrap:wrap;">
              <input class="input-control" id="jitGmeetUrl" type="url" value="${esc(isGmInit ? (existing?.url || "") : "")}" placeholder="https://meet.google.com/xxx-xxxx-xxx" style="flex:1;" />
              <a class="btn btn-outline btn-sm" href="https://meet.google.com/new" target="_blank" rel="noopener noreferrer">+ Tạo link Meet mới</a>
            </div>
          </div>
          <div class="form-grid-2">
            <div class="form-group">
              <label class="form-label" for="jitTime">Thời gian</label>
              <input class="input-control" id="jitTime" type="text" value="${esc(existing?.startTime || "")}" placeholder="VD: 19:30 hôm nay" />
            </div>
            <div class="form-group">
              <label class="form-label" for="jitDesc">Ghi chú</label>
              <input class="input-control" id="jitDesc" type="text" value="${esc(existing?.description || "")}" placeholder="Nội dung buổi học..." />
            </div>
          </div>
          <div class="modal-footer">
            <button class="btn btn-outline" id="btnCancelModal" type="button">Hủy</button>
            <button class="btn btn-primary" type="submit">${existing ? "Lưu thay đổi" : "Tạo phòng"}</button>
          </div>
        </form>
      `);

      const platSel = document.getElementById("jitPlatform");
      const roomGrp = document.getElementById("jitRoomGroup");
      const gmeetGrp = document.getElementById("jitGmeetGroup");
      platSel.onchange = () => {
        const isGm = platSel.value === "google_meet";
        roomGrp.style.display = isGm ? "none" : "";
        gmeetGrp.style.display = isGm ? "" : "none";
      };

      document.getElementById("btnCloseModal").onclick = c.closeModal;
      document.getElementById("btnCancelModal").onclick = c.closeModal;
      document.getElementById("jitsiForm").onsubmit = async (e) => {
        e.preventDefault();
        const id = existing ? existing.id : c.uid("vc");
        const platform = platSel.value;
        const roomName = document.getElementById("jitRoom").value.trim().replace(/[^A-Za-z0-9_-]/g, "") || defaultRoom;
        const gmeetUrl = document.getElementById("jitGmeetUrl").value.trim();
        if (platform === "google_meet" && !gmeetUrl) {
          c.showToast("Vui lòng nhập link Google Meet.", "warning");
          return;
        }
        const payload = {
          id,
          title: document.getElementById("jitTitle").value.trim(),
          platform,
          classId: document.getElementById("jitClassId").value,
          startTime: document.getElementById("jitTime").value.trim(),
          roomName: platform === "jitsi" ? roomName : "",
          url: platform === "google_meet" ? gmeetUrl : `https://jitsi.riot.im/${roomName}`,
          description: document.getElementById("jitDesc").value.trim(),
          createdAt: existing?.createdAt || Date.now(),
          createdBy: existing?.createdBy || (c.state.auth?.username || "admin")
        };
        try {
          await c.DB.saveLmsItem("virtual_classes", id, payload);
          if (!c.state.db.lms.virtual_classes) c.state.db.lms.virtual_classes = {};
          c.state.db.lms.virtual_classes[id] = payload;
          c.DB.writeCache(c.state.db);
          if (!existing && c.pushAutoNotification) {
            c.pushAutoNotification(
              `Lớp học trực tuyến mới: ${payload.title}`,
              `Giáo viên vừa mở phòng học trực tuyến <strong>${esc(payload.title)}</strong> (${esc(classNameOf(payload.classId))}).`,
              payload.classId,
              "virtual_class",
              "Vào Học trực tuyến"
            );
          }
          c.closeModal();
          c.showToast(existing ? "Đã cập nhật phòng học." : "Đã tạo phòng học trực tuyến.", "success");
          c.render();
        } catch (err) {
          c.showToast("Lỗi lưu: " + err.message, "error");
        }
      };
    };

    const btnAdd = document.getElementById("btnAddJitsi") || document.getElementById("btnAddJitsiEmpty");
    if (btnAdd) btnAdd.onclick = () => openCreate(null);

    document.querySelectorAll(".btn-edit-jitsi").forEach(btn => {
      btn.onclick = () => {
        const item = getLmsMap("virtual_classes")[btn.dataset.id];
        if (item) openCreate(item);
      };
    });

    document.querySelectorAll(".btn-join-jitsi").forEach(btn => {
      btn.onclick = () => {
        const item = getLmsMap("virtual_classes")[btn.dataset.id];
        if (item) openJitsiFullscreen(item);
      };
    });

    document.querySelectorAll(".btn-del-jitsi").forEach(btn => {
      btn.onclick = async () => {
        if (!confirm("Xóa phòng học trực tuyến này?")) return;
        const id = btn.dataset.id;
        try {
          await c.DB.deleteLmsItem("virtual_classes", id);
          delete c.state.db.lms.virtual_classes[id];
          c.DB.writeCache(c.state.db);
          c.showToast("Đã xóa phòng học.", "success");
          c.render();
        } catch (err) {
          c.showToast("Lỗi xóa: " + err.message, "error");
        }
      };
    });
  }

  // =========================================================
  // 5. KIỂM TRA (HÌNH 7, 8 - ĐẦY ĐỦ DẠNG CÂU HỎI, CHẤM TỰ LUẬN)
  // =========================================================
  function renderQuizListView() {
    const c = ctx();
    const esc = c.esc;
    const items = getLmsList("tests");
    const canEdit = c.isTeacherOrAdmin();
    const submissions = Object.values(getLmsMap("submissions"));

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Kiểm tra</h1>
          <p class="page-subtitle">Bài kiểm tra thường xuyên, giữa kỳ, cuối kỳ — đa dạng câu hỏi, tính giờ, tự chấm &amp; chống gian lận.</p>
        </div>
        <div class="page-actions">
          ${canEdit ? `<button class="btn btn-primary" id="btnAddQuiz" type="button">+ Tạo bài kiểm tra</button>` : ""}
        </div>
      </div>

      ${items.length ? `
        <div class="lms-grid">
          ${items.map(item => {
            const mySub = submissions.find(s => s.targetId === item.id && s.studentUsername === c.state.auth?.username);
            const qCount = (item.questions || []).length;
            const kindLabel = item.evalKind === "gk" ? "Giữa kỳ" : item.evalKind === "ck" ? "Cuối kỳ" : "Thường xuyên";
            const ac = item.antiCheat || {};
            const acFlags = [
              ac.requireScreenShare ? "Màn hình" : "",
              ac.requireCamera ? "Camera" : "",
              ac.requireMic ? "Mic" : "",
              ac.detectTabSwitch ? "Chống chuyển tab" : ""
            ].filter(Boolean);
            return `
              <article class="lms-card" style="--card-accent:var(--primary);">
                <div class="lms-card-head">
                  <h3 class="lms-card-title">${esc(item.title)}</h3>
                  <span class="pill pill-orange">${esc(kindLabel)}</span>
                </div>
                <div class="lms-card-meta">
                  <span>Lớp: <strong>${esc(classNameOf(item.classId))}</strong></span>
                  <span>Số câu: <strong>${qCount}</strong></span>
                  <span>Thời gian: <strong>${item.durationMinutes || 15} phút</strong></span>
                </div>
                ${acFlags.length ? `<div style="font-size:11.5px;color:var(--wrong);font-weight:600;">Giám sát: ${esc(acFlags.join(" · "))}</div>` : ""}
                ${mySub ? `<div class="pill pill-green" style="align-self:flex-start;">Đã làm · Điểm: ${mySub.score}/${mySub.maxScore}</div>` : ""}
                <div class="lms-card-actions">
                  <button class="btn btn-primary btn-xs btn-take-quiz" data-id="${esc(item.id)}" type="button">
                    ${c.isStudent() ? (mySub ? "Làm lại" : "Vào làm bài") : "Xem / Làm thử"}
                  </button>
                  ${canEdit ? `<button class="btn btn-outline btn-xs btn-manage-quiz" data-id="${esc(item.id)}" type="button">Tiến độ HS</button>` : ""}
                  ${canEdit ? `<button class="btn btn-outline btn-xs btn-edit-quiz" data-id="${esc(item.id)}" type="button">Chỉnh sửa</button>` : ""}
                  ${canEdit ? `<button class="btn btn-danger-outline btn-xs btn-del-quiz" data-id="${esc(item.id)}" type="button">Xóa</button>` : ""}
                </div>
              </article>
            `;
          }).join("")}
        </div>
      ` : `
        <section class="card" style="text-align:center;padding:38px;">
          <p style="margin:0 0 12px;color:var(--on-surface-muted);">Chưa có bài kiểm tra nào.</p>
          ${canEdit ? `<button class="btn btn-primary" id="btnAddQuizEmpty" type="button">+ Tạo bài kiểm tra đầu tiên</button>` : ""}
        </section>
      `}
    `;
  }

  function bindQuizListView() {
    const c = ctx();
    const btnAdd = document.getElementById("btnAddQuiz") || document.getElementById("btnAddQuizEmpty");
    if (btnAdd) btnAdd.onclick = () => openQuizBuilderModal();

    document.querySelectorAll(".btn-take-quiz").forEach(btn => {
      btn.onclick = () => {
        const item = getLmsMap("tests")[btn.dataset.id];
        if (item) openQuizRunnerModal(item);
      };
    });

    document.querySelectorAll(".btn-manage-quiz").forEach(btn => {
      btn.onclick = () => {
        const item = getLmsMap("tests")[btn.dataset.id];
        if (item) openTeacherQuizResultsModal(item);
      };
    });

    document.querySelectorAll(".btn-edit-quiz").forEach(btn => {
      btn.onclick = () => {
        const item = getLmsMap("tests")[btn.dataset.id];
        if (item) openQuizBuilderModal(item);
      };
    });

    document.querySelectorAll(".btn-del-quiz").forEach(btn => {
      btn.onclick = async () => {
        if (!confirm("Xóa bài kiểm tra này? Tất cả bài làm và điểm của học sinh liên quan cũng sẽ bị xóa.")) return;
        const id = btn.dataset.id;
        try {
          await c.DB.deleteLmsItem("tests", id);
          delete c.state.db.lms.tests[id];
          // Delete all submissions belonging to this test
          const subsMap = c.state.db.lms.submissions || {};
          for (const subId of Object.keys(subsMap)) {
            if (subsMap[subId] && subsMap[subId].targetId === id) {
              await c.DB.deleteLmsItem("submissions", subId);
              delete c.state.db.lms.submissions[subId];
            }
          }
          c.DB.writeCache(c.state.db);
          c.showToast("Đã xóa bài kiểm tra và dữ liệu điểm liên quan.", "success");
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

  function openQuizBuilderModal(existing = null) {
    const c = ctx();
    const esc = c.esc;
    const classes = c.getClassesList();
    const manualQuestions = existing ? [...(existing.questions || [])] : [];
    let currentQType = "mcq";
    const curKind = existing?.evalKind || "tx";
    const curTf = existing?.tfScale || { 1: 10, 2: 25, 3: 50, 4: 100 };
    const curAc = existing?.antiCheat || {};

    c.openModal(`
      <div class="modal-head">
        <h3 class="modal-title">${existing ? "Chỉnh sửa bài kiểm tra" : "Thông tin bài kiểm tra"}</h3>
        <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
      </div>
      <form id="quizBuilderForm">
        <div class="form-group">
          <label class="form-label" for="qzTitle">Tên bài kiểm tra *</label>
          <input class="input-control" id="qzTitle" type="text" value="${esc(existing?.title || "")}" required placeholder="Nhập tên bài kiểm tra..." />
        </div>

        <div class="form-grid-2" style="margin-bottom:8px;">
          <div class="form-group">
            <label class="form-label">Loại bài kiểm tra *</label>
            <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:13px;">
              <label><input type="radio" name="qzEvalKind" value="tx" ${curKind === "tx" ? "checked" : ""} /> Đánh giá thường xuyên</label>
              <label><input type="radio" name="qzEvalKind" value="gk" ${curKind === "gk" ? "checked" : ""} /> Đánh giá giữa kì</label>
              <label><input type="radio" name="qzEvalKind" value="ck" ${curKind === "ck" ? "checked" : ""} /> Đánh giá cuối kì</label>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label">Hình thức tổ chức</label>
            <div style="display:flex;gap:12px;flex-wrap:wrap;font-size:13px;">
              <label><input type="radio" name="qzOrgMode" value="taptrung" checked /> Tập trung</label>
              <label><input type="radio" name="qzOrgMode" value="phantan" /> Phân tán</label>
            </div>
          </div>
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="qzClassId">Lớp học (Môn học)</label>
            <select class="select-control" id="qzClassId">
              <option value="">Tất cả lớp</option>
              ${classes.map(cl => `<option value="${esc(cl.id)}" ${existing?.classId === cl.id ? "selected" : ""}>${esc(cl.name)}</option>`).join("")}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="qzSubject">Môn học (tùy chọn)</label>
            <input class="input-control" id="qzSubject" type="text" value="${esc(existing?.subject || "")}" placeholder="Để trống sẽ lấy tên Lớp..." />
          </div>
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="qzDuration">Thời gian làm bài (phút) *</label>
            <input class="input-control" id="qzDuration" type="number" min="1" value="${existing?.durationMinutes || 15}" required />
          </div>
          <div class="form-group">
            <label class="form-label" for="qzMinSubmit">Thời gian tối thiểu nộp bài (phút)</label>
            <input class="input-control" id="qzMinSubmit" type="number" min="0" value="${existing?.minSubmitMinutes || 0}" />
          </div>
        </div>

        <div style="border:1px solid var(--outline);border-radius:12px;padding:10px 12px;background:var(--surface-subtle);margin-bottom:12px;">
          <div style="font-weight:700;font-size:13px;margin-bottom:6px;">Cấu hình đề thi &amp; Chống gian lận</div>
          <div class="form-grid-2" style="margin-bottom:8px;">
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="qzMaxAttempts">Số lượt làm (0 = không giới hạn)</label>
              <input class="input-control" id="qzMaxAttempts" type="number" min="0" value="${existing?.maxAttempts || 0}" style="height:36px;" />
            </div>
            <div class="form-group" style="margin-bottom:0;">
              <label class="form-label" for="qzPassword">Mật khẩu đề thi (nếu có)</label>
              <input class="input-control" id="qzPassword" type="text" value="${esc(existing?.examPassword || "")}" placeholder="Bỏ trống nếu không đặt..." style="height:36px;" />
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(175px,1fr));gap:8px;margin-bottom:8px;">
            <label class="checkbox-row" style="margin:0;font-size:12.5px;"><input type="checkbox" id="acScreen" ${curAc.requireScreenShare ? "checked" : ""} /> <span>Chia sẻ màn hình</span></label>
            <label class="checkbox-row" style="margin:0;font-size:12.5px;"><input type="checkbox" id="acCam" ${curAc.requireCamera ? "checked" : ""} /> <span>Bật Camera</span></label>
            <label class="checkbox-row" style="margin:0;font-size:12.5px;"><input type="checkbox" id="acMic" ${curAc.requireMic ? "checked" : ""} /> <span>Bật Micro</span></label>
            <label class="checkbox-row" style="margin:0;font-size:12.5px;"><input type="checkbox" id="acTab" ${curAc.detectTabSwitch !== false ? "checked" : ""} /> <span>Cảnh báo chuyển tab</span></label>
            <label class="checkbox-row" style="margin:0;font-size:12.5px;"><input type="checkbox" id="qzShuffle" ${existing?.shuffleQuestions ? "checked" : ""} /> <span>Đảo câu hỏi &amp; đáp án</span></label>
            <label class="checkbox-row" style="margin:0;font-size:12.5px;"><input type="checkbox" id="qzShowScore" ${existing?.showScore !== false ? "checked" : ""} /> <span>Cho xem điểm ngay</span></label>
            <label class="checkbox-row" style="margin:0;font-size:12.5px;"><input type="checkbox" id="qzShowAns" ${existing?.showAnswers !== false ? "checked" : ""} /> <span>Cho xem đáp án ngay</span></label>
          </div>
          <div style="border-top:1px dashed var(--outline);padding-top:8px;">
            <div style="font-size:12px;font-weight:700;margin-bottom:6px;">Cấu hình thang điểm câu Đúng / Sai (% điểm câu):</div>
            <div style="display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;">
              <label style="font-size:11.5px;">1 ý (%)<input class="input-control" id="tfPct1" type="number" value="${curTf[1] ?? 10}" min="0" max="100" style="height:32px;" /></label>
              <label style="font-size:11.5px;">2 ý (%)<input class="input-control" id="tfPct2" type="number" value="${curTf[2] ?? 25}" min="0" max="100" style="height:32px;" /></label>
              <label style="font-size:11.5px;">3 ý (%)<input class="input-control" id="tfPct3" type="number" value="${curTf[3] ?? 50}" min="0" max="100" style="height:32px;" /></label>
              <label style="font-size:11.5px;">4 ý (%)<input class="input-control" id="tfPct4" type="number" value="${curTf[4] ?? 100}" min="0" max="100" style="height:32px;" /></label>
            </div>
          </div>
        </div>

        <div style="border:1px solid var(--outline);border-radius:14px;padding:12px;background:var(--surface-subtle);margin-bottom:12px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <strong style="font-size:13.5px;">Danh sách câu hỏi (<span id="qzManualCountBadge">${manualQuestions.length}</span> câu)</strong>
            <span class="pill pill-orange" id="qzActiveTypeLabel">Lựa chọn 1 đáp án</span>
          </div>
          <div id="qzVisualFields"></div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;align-items:center;">
            <div class="qtype-menu-wrap">
              <button class="btn btn-primary btn-xs" id="btnToggleQtypeMenu" type="button">+ Thêm câu hỏi ▾</button>
              <div class="qtype-dropdown" id="qtypeDropdown" style="display:none;">
                <button class="qtype-dropdown-item" data-qtype="mcq" type="button">Câu hỏi lựa chọn 1 đáp án</button>
                <button class="qtype-dropdown-item" data-qtype="tf" type="button">Câu hỏi lựa chọn đúng sai 4 ý (a, b, c, d)</button>
                <button class="qtype-dropdown-item" data-qtype="short" type="button">Câu hỏi trắc nghiệm trả lời ngắn</button>
                <button class="qtype-dropdown-item" data-qtype="essay" type="button">Câu hỏi tự luận (GV chấm)</button>
              </div>
            </div>
            <button class="btn btn-outline btn-xs" id="btnConfirmAddQ" type="button">Lưu câu hỏi này vào đề</button>
            <label class="btn btn-outline btn-xs" style="cursor:pointer;">
              Nhập từ Word / PDF / TXT
              <input id="qzFileUpload" type="file" accept=".docx,.pdf,.txt" hidden />
            </label>
            <button class="btn btn-outline btn-xs" id="btnDownloadSampleTemplate" type="button">Tải file mẫu</button>
          </div>
          <div id="qzUploadStatus" style="font-size:12px;color:var(--on-surface-muted);margin-top:4px;">${existing?.attachedDocxName ? `Đang đính kèm: ${esc(existing.attachedDocxName)}` : existing?.attachedPdfName ? `Đang đính kèm: ${esc(existing.attachedPdfName)}` : ""}</div>
          <div id="qzManualPreview" style="margin-top:10px;display:flex;flex-direction:column;gap:6px;"></div>
        </div>

        <div class="form-group">
          <textarea class="input-control mono" id="qzRaw" rows="3" placeholder="Nội dung câu hỏi nhập từ file .docx / .pdf / .txt (nếu dùng)..."></textarea>
        </div>

        <div class="modal-footer">
          <button class="btn btn-outline" id="btnCancelModal" type="button">Hủy</button>
          <button class="btn btn-primary" type="submit">${existing ? "Lưu thay đổi" : "Lưu bài kiểm tra"}</button>
        </div>
      </form>
    `, true);

    let attachedPdfData = existing?.attachedPdfData || "";
    let attachedPdfName = existing?.attachedPdfName || "";
    let attachedDocxHtml = existing?.attachedDocxHtml || "";
    let attachedDocxName = existing?.attachedDocxName || "";

    const qzFieldsBox = document.getElementById("qzVisualFields");
    const typeLabels = {
      mcq: "Lựa chọn 1 đáp án",
      tf: "Đúng / Sai 4 ý (a, b, c, d)",
      short: "Trả lời ngắn",
      essay: "Tự luận (GV chấm)"
    };
    const renderQzPreview = () => {
      document.getElementById("qzManualCountBadge").textContent = String(manualQuestions.length);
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

    renderQzPreview();
    renderVisualFields(qzFieldsBox, currentQType, "qz");

    const dropdown = document.getElementById("qtypeDropdown");
    document.getElementById("btnToggleQtypeMenu").onclick = (e) => {
      e.stopPropagation();
      dropdown.style.display = dropdown.style.display === "none" ? "flex" : "none";
    };
    dropdown.querySelectorAll(".qtype-dropdown-item").forEach(itemBtn => {
      itemBtn.onclick = () => {
        currentQType = itemBtn.dataset.qtype;
        document.getElementById("qzActiveTypeLabel").textContent = typeLabels[currentQType] || "";
        renderQzPreview();
    renderVisualFields(qzFieldsBox, currentQType, "qz");
        dropdown.style.display = "none";
      };
    });

    document.getElementById("btnConfirmAddQ").onclick = () => {
      const qObj = readVisualQuestion(currentQType, "qz");
      if (!qObj) {
        c.showToast("Vui lòng nhập nội dung câu hỏi.", "warning");
        return;
      }
      manualQuestions.push(qObj);
      renderQzPreview();
    renderVisualFields(qzFieldsBox, currentQType, "qz");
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
          const htmlRes = await window.mammoth.convertToHtml({ arrayBuffer: buf });
          attachedDocxHtml = htmlRes.value || "";
          attachedDocxName = file.name;
          document.getElementById("qzRaw").value = res.value || "";
          statusEl.textContent = `Đã nạp & tạo trình đọc Word: ${file.name}`;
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
      if (!questions.length && !attachedPdfData && !attachedDocxHtml) {
        c.showToast("Vui lòng thêm ít nhất 1 câu hỏi hoặc tải lên file Word / PDF.", "warning");
        return;
      }
      const id = existing ? existing.id : c.uid("tst");
      const evalKind = document.querySelector('input[name="qzEvalKind"]:checked')?.value || "tx";
      const clsIdVal = document.getElementById("qzClassId").value;
      const subjectVal = document.getElementById("qzSubject").value.trim() || classNameOf(clsIdVal);
      const payload = {
        id,
        title: document.getElementById("qzTitle").value.trim(),
        evalKind,
        classId: clsIdVal,
        subject: subjectVal,
        durationMinutes: Number(document.getElementById("qzDuration").value) || 15,
        minSubmitMinutes: Number(document.getElementById("qzMinSubmit").value) || 0,
        maxAttempts: Number(document.getElementById("qzMaxAttempts").value) || 0,
        examPassword: document.getElementById("qzPassword").value.trim(),
        shuffleQuestions: document.getElementById("qzShuffle").checked,
        showScore: document.getElementById("qzShowScore").checked,
        showAnswers: document.getElementById("qzShowAns").checked,
        tfScale: {
          1: Number(document.getElementById("tfPct1").value) || 10,
          2: Number(document.getElementById("tfPct2").value) || 25,
          3: Number(document.getElementById("tfPct3").value) || 50,
          4: Number(document.getElementById("tfPct4").value) || 100
        },
        antiCheat: {
          requireScreenShare: document.getElementById("acScreen").checked,
          requireCamera: document.getElementById("acCam").checked,
          requireMic: document.getElementById("acMic").checked,
          detectTabSwitch: document.getElementById("acTab").checked
        },
        attachedPdfData,
        attachedPdfName,
        attachedDocxHtml,
        attachedDocxName,
        questions,
        createdAt: existing?.createdAt || Date.now(),
        createdBy: existing?.createdBy || (c.state.auth?.username || "admin")
      };
      try {
        await c.DB.saveLmsItem("tests", id, payload);
        if (!c.state.db.lms.tests) c.state.db.lms.tests = {};
        c.state.db.lms.tests[id] = payload;
        c.DB.writeCache(c.state.db);
        if (!existing && c.pushAutoNotification) {
          c.pushAutoNotification(
            `Bài kiểm tra mới: ${payload.title}`,
            `Giáo viên vừa giao bài kiểm tra <strong>${esc(payload.title)}</strong> (${esc(classNameOf(payload.classId))}, ${payload.durationMinutes} phút).`,
            payload.classId,
            "tests",
            "Làm bài kiểm tra"
          );
        }
        c.closeModal();
        c.showToast(existing ? "Đã cập nhật bài kiểm tra." : `Đã tạo bài kiểm tra với ${questions.length} câu hỏi.`, "success");
        c.render();
      } catch (err) {
        c.showToast("Lỗi lưu bài: " + err.message, "error");
      }
    };
  }

  async function openQuizRunnerModal(item) {
    const c = ctx();
    const esc = c.esc;
    cleanupExamResources();

    if (c.isStudent()) {
      const existingSubs = Object.values(getLmsMap("submissions")).filter(
        s => s.targetId === item.id && s.studentUsername === c.state.auth?.username
      );
      if (item.maxAttempts > 0 && existingSubs.length >= item.maxAttempts) {
        c.showToast(`Bạn đã hết số lượt làm bài (${item.maxAttempts} lượt).`, "warning");
        return;
      }
      if (item.examPassword) {
        const entered = prompt("Bài kiểm tra có mật khẩu. Vui lòng nhập mật khẩu đề thi:");
        if (entered === null) return;
        if (entered.trim() !== item.examPassword) {
          c.showToast("Mật khẩu đề thi không chính xác.", "error");
          return;
        }
      }
    }

    const ac = item.antiCheat || {};
    let tabSwitches = 0;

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
        c.showToast("Bài kiểm tra yêu cầu cấp quyền Camera / Micro / Chia sẻ màn hình!", "error");
        return;
      }
    }

    let questions = [...(item.questions || [])];
    if (item.shuffleQuestions && questions.length > 1) {
      questions.sort(() => Math.random() - 0.5);
    }
    const startedAt = Date.now();
    let secondsLeft = (item.durationMinutes || 15) * 60;
    const flaggedSet = new Set();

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
      ${item.attachedDocxHtml ? `
        <div style="margin-bottom:14px;border:1px solid var(--outline);border-radius:14px;overflow:hidden;">
          <div style="padding:8px 12px;background:var(--surface-subtle);border-bottom:1px solid var(--outline);font-size:12.5px;font-weight:700;">
            📄 Trình đọc đề Word: ${esc(item.attachedDocxName || "DeKiemTra.docx")}
          </div>
          <div style="padding:14px;background:#fff;color:#111;max-height:360px;overflow-y:auto;line-height:1.6;">
            ${item.attachedDocxHtml}
          </div>
        </div>
      ` : ""}
      ${item.attachedPdfData ? `
        <div style="margin-bottom:14px;border:1px solid var(--outline);border-radius:14px;overflow:hidden;">
          <div style="padding:8px 12px;background:var(--surface-subtle);border-bottom:1px solid var(--outline);display:flex;justify-content:space-between;align-items:center;">
            <span style="font-size:12.5px;font-weight:700;">📄 Trình đọc đề PDF: ${esc(item.attachedPdfName || "DeKiemTra.pdf")}</span>
            <a class="btn btn-outline btn-xs" href="${item.attachedPdfData}" download="${esc(item.attachedPdfName || "dekiemtra.pdf")}">Tải đề PDF</a>
          </div>
          <iframe src="${item.attachedPdfData}" style="width:100%;height:380px;border:0;display:block;"></iframe>
        </div>
      ` : ""}
      <form id="quizRunnerForm">
        <div class="exam-runner-split">
          <div id="examQuestionsPane">
            ${questions.map((q, qi) => {
              const qType = q.type || "mcq";
              let bodyHtml = "";
              if (qType === "tf" && Array.isArray(q.statements) && q.statements.length) {
                bodyHtml = q.statements.map((st, si) => `
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;padding:7px 10px;border:1px solid var(--outline);border-radius:10px;background:var(--surface);margin-top:6px;">
                    <span><strong>${esc(st.label)})</strong> ${esc(st.text)}</span>
                    <div style="display:flex;gap:10px;">
                      <label><input type="radio" class="exam-ans-input" data-qi="${qi}" name="q_${qi}_tf_${si}" value="Đ" /> Đ</label>
                      <label><input type="radio" class="exam-ans-input" data-qi="${qi}" name="q_${qi}_tf_${si}" value="S" /> S</label>
                    </div>
                  </div>
                `).join("");
              } else if (qType === "mcq" || qType === "tf") {
                const opts = q.options?.length ? q.options : ["Đúng", "Sai"];
                bodyHtml = opts.map((opt) => `
                  <label class="quiz-option">
                    <input type="radio" class="exam-ans-input" data-qi="${qi}" name="q_${qi}" value="${esc(opt)}" />
                    <span>${esc(opt)}</span>
                  </label>
                `).join("");
              } else if (qType === "short") {
                bodyHtml = `<input class="input-control exam-ans-input" data-qi="${qi}" name="q_${qi}" type="text" placeholder="Nhập câu trả lời ngắn..." style="margin-top:8px;" />`;
              } else {
                bodyHtml = `<textarea class="input-control exam-ans-input" data-qi="${qi}" name="q_${qi}" rows="3" placeholder="Nhập bài tự luận (giáo viên sẽ chấm)..." style="margin-top:8px;"></textarea>`;
              }
              return `
                <div class="quiz-question-box" id="examQBox_${qi}">
                  <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
                    <div style="font-weight:700;">Câu ${qi + 1} <span class="pill pill-muted" style="font-size:10.5px;">${qType.toUpperCase()}</span></div>
                    <button class="btn btn-outline btn-xs btn-flag-q" data-qi="${qi}" type="button">⚑ Đánh dấu</button>
                  </div>
                  <div style="margin-top:4px;font-weight:600;">${esc(q.prompt)}</div>
                  ${bodyHtml}
                </div>
              `;
            }).join("")}
          </div>

          <aside class="exam-nav-panel">
            <strong style="font-size:13px;">Danh sách câu hỏi (${questions.length})</strong>
            <div class="exam-q-grid">
              ${questions.map((_, qi) => `<button type="button" class="exam-q-num" id="examQNav_${qi}" data-qi="${qi}">${String(qi + 1).padStart(2, "0")}</button>`).join("")}
            </div>
            <div style="margin-top:12px;font-size:11.5px;color:var(--on-surface-muted);">
              • Nền vàng: Đã trả lời<br/>• Viền đỏ: Đang đánh dấu
            </div>
            <button class="btn btn-primary" type="submit" style="width:100%;margin-top:12px;">Nộp bài</button>
          </aside>
        </div>
      </form>
    `, true);

    document.querySelectorAll(".exam-q-num").forEach(btn => {
      btn.onclick = () => {
        document.getElementById(`examQBox_${btn.dataset.qi}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      };
    });
    document.querySelectorAll(".btn-flag-q").forEach(btn => {
      btn.onclick = () => {
        const qi = btn.dataset.qi;
        if (flaggedSet.has(qi)) flaggedSet.delete(qi);
        else flaggedSet.add(qi);
        document.getElementById(`examQNav_${qi}`)?.classList.toggle("is-flagged", flaggedSet.has(qi));
      };
    });
    document.querySelectorAll(".exam-ans-input").forEach(inp => {
      const mark = () => document.getElementById(`examQNav_${inp.dataset.qi}`)?.classList.add("is-answered");
      inp.addEventListener("change", mark);
      inp.addEventListener("input", mark);
    });

    const submitQuiz = async () => {
      const tfScale = item.tfScale || { 1: 10, 2: 25, 3: 50, 4: 100 };
      let earnedPoints = 0;
      let totalAutoPoints = 0;
      let autoCorrectCount = 0;
      let autoTotalCount = 0;
      const answers = [];

      questions.forEach((q, qi) => {
        const qType = q.type || "mcq";
        let val = "";
        let isCorrect = false;
        if (qType === "tf" && Array.isArray(q.statements) && q.statements.length) {
          autoTotalCount++;
          totalAutoPoints += 1;
          let rightSub = 0;
          const subVals = [];
          q.statements.forEach((st, si) => {
            const picked = document.querySelector(`input[name="q_${qi}_tf_${si}"]:checked`)?.value || "";
            if (picked === st.answer) rightSub++;
            subVals.push(`${st.label}) ${picked || "—"}`);
          });
          val = subVals.join(" | ");
          const pct = tfScale[rightSub] || 0;
          earnedPoints += pct / 100;
          if (rightSub === q.statements.length) {
            isCorrect = true;
            autoCorrectCount++;
          }
        } else if (qType === "mcq" || qType === "tf") {
          autoTotalCount++;
          totalAutoPoints += 1;
          val = document.querySelector(`input[name="q_${qi}"]:checked`)?.value || "";
          if (val.trim().toLowerCase() === String(q.correctAnswer || "").trim().toLowerCase()) {
            isCorrect = true;
            autoCorrectCount++;
            earnedPoints += 1;
          }
        } else if (qType === "short") {
          autoTotalCount++;
          totalAutoPoints += 1;
          val = document.querySelector(`input[name="q_${qi}"]`)?.value || "";
          if (val.trim().toLowerCase() === String(q.correctAnswer || "").trim().toLowerCase()) {
            isCorrect = true;
            autoCorrectCount++;
            earnedPoints += 1;
          }
        } else {
          val = document.querySelector(`textarea[name="q_${qi}"]`)?.value || "";
        }
        answers.push({ prompt: q.prompt, type: qType, answer: val, correctAnswer: q.correctAnswer || "", isCorrect });
      });

      const score10 = totalAutoPoints ? Math.round((earnedPoints / totalAutoPoints) * 100) / 10 : 0;
      const durationSpentSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      const subId = c.uid("sub");
      const sub = {
        id: subId,
        targetType: item.evalKind || "tx",
        targetId: item.id,
        targetTitle: item.title,
        classId: item.classId || "",
        studentUsername: c.state.auth?.username || "unknown",
        studentName: c.state.auth?.fullName || c.state.auth?.username || "Học sinh",
        score: score10,
        maxScore: 10,
        correctCount: autoCorrectCount,
        autoTotalCount,
        totalQuestions: questions.length,
        durationSpentSec,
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
        c.playBeep(true);
        openQuizResultModal(item, sub);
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
      if (secondsLeft <= 0) submitQuiz();
    }, 1000);

    document.getElementById("btnCloseQuizRunner").onclick = () => { cleanupExamResources(); c.closeModal(); };
    document.getElementById("quizRunnerForm").onsubmit = (e) => {
      e.preventDefault();
      submitQuiz();
    };
  }

  function openQuizResultModal(item, sub) {
    const c = ctx();
    const esc = c.esc;
    const showScore = item.showScore !== false;
    const showAnswers = item.showAnswers !== false;

    c.openModal(`
      <div class="modal-head">
        <h3 class="modal-title">Bài làm của bạn đã được gửi đi</h3>
        <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
      </div>
      <div style="text-align:center;padding:10px 0 16px;">
        ${showScore ? `<div style="font-size:28px;font-weight:800;color:var(--primary);margin-bottom:6px;">${sub.score}/10 điểm</div>` : `<div class="pill pill-orange">Đã nộp bài thành công</div>`}
        <div style="font-size:13.5px;color:var(--on-surface-muted);">
          Thí sinh: <strong>${esc(sub.studentName)}</strong> · Thời gian làm bài: <strong>${sub.durationSpentSec || 1} giây</strong> · Số câu trắc nghiệm đúng: <strong>${sub.correctCount}/${sub.autoTotalCount || sub.totalQuestions}</strong>
        </div>
      </div>
      ${showAnswers ? `
        <div style="max-height:48vh;overflow-y:auto;display:flex;flex-direction:column;gap:8px;">
          ${(sub.answers || []).map((a, i) => `
            <div style="padding:10px 12px;border:1px solid var(--outline);border-radius:10px;background:var(--surface-subtle);">
              <div style="display:flex;justify-content:space-between;gap:8px;">
                <strong>Câu ${i + 1}: ${esc(a.prompt)}</strong>
                ${a.type === "essay" ? `<span class="pill pill-muted">Tự luận (GV chấm)</span>` : `<span class="pill ${a.isCorrect ? "pill-green" : "pill-red"}">${a.isCorrect ? "Đúng" : "Sai"}</span>`}
              </div>
              <div style="font-size:12.5px;margin-top:4px;">Bạn chọn: <strong>${esc(a.answer || "—")}</strong>${a.correctAnswer ? ` · Đáp án đúng: <strong style="color:var(--emerald);">${esc(a.correctAnswer)}</strong>` : ""}</div>
            </div>
          `).join("")}
        </div>
      ` : ""}
      <div class="modal-footer">
        <button class="btn btn-primary" id="btnDoneModal" type="button">Hoàn tất</button>
      </div>
    `, true);
    const done = () => { c.closeModal(); c.render(); };
    document.getElementById("btnCloseModal").onclick = done;
    document.getElementById("btnDoneModal").onclick = done;
  }

  function openTeacherQuizResultsModal(item) {
    const c = ctx();
    const esc = c.esc;
    const subs = Object.values(getLmsMap("submissions"))
      .filter(s => s.targetId === item.id)
      .sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));

    let targetStudents = [];
    if (item.classId) {
      targetStudents = c.getStudentsForClass(item.classId) || [];
    } else {
      const seen = new Set();
      (c.getClassesList() || []).forEach(cl => {
        (c.getStudentsForClass(cl.id) || []).forEach(st => {
          const key = st.username || st.id || st.fullName;
          if (!seen.has(key)) {
            seen.add(key);
            targetStudents.push(st);
          }
        });
      });
    }

    const subMapByUsername = new Map();
    subs.forEach(s => {
      if (s.studentUsername && !subMapByUsername.has(s.studentUsername)) {
        subMapByUsername.set(s.studentUsername, s);
      }
    });
    const unsubmitted = targetStudents.filter(st => !subMapByUsername.has(st.username));
    const totalCount = Math.max(targetStudents.length, subs.length);
    const doneCount = subs.length;
    const pct = totalCount ? Math.round((doneCount / totalCount) * 100) : 0;

    c.openModal(`
      <div class="modal-head">
        <h3 class="modal-title">Tiến độ & Kết quả HS: ${esc(item.title)}</h3>
        <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
      </div>
      <div style="margin-bottom:14px;padding:12px 14px;border-radius:12px;background:var(--surface-subtle);border:1px solid var(--outline);">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:8px;">
          <div>
            <strong>Đã nộp bài:</strong> <span class="pill pill-green">${doneCount}/${totalCount} HS (${pct}%)</span>
            <span style="margin-left:8px;"><strong>Chưa làm:</strong> <span class="pill pill-orange">${unsubmitted.length} HS</span></span>
          </div>
          <span style="font-size:12px;color:var(--on-surface-muted);">Lớp: ${esc(item.className || "Tất cả lớp")}</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>
      </div>

      <div style="display:flex;flex-direction:column;gap:10px;max-height:55vh;overflow-y:auto;">
        ${subs.length ? `<div style="font-size:12.5px;font-weight:700;color:var(--on-surface-muted);text-transform:uppercase;">Đã nộp bài (${subs.length})</div>` : ""}
        ${subs.length ? subs.map(s => `
          <div style="padding:12px;border:1px solid var(--outline);border-radius:12px;background:var(--surface-subtle);">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <div>
                <strong>${esc(s.studentName)}</strong>
                ${s.studentUsername ? `<span style="font-size:12px;color:var(--on-surface-muted);"> (@${esc(s.studentUsername)})</span>` : ""}
              </div>
              <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
                <span class="pill pill-green">${s.score}/${s.maxScore} điểm</span>
                <span style="font-size:12px;color:var(--on-surface-muted);">⏱ ${s.durationSpentSec || 0}s</span>
                ${s.tabSwitches ? `<span class="pill pill-red">Chuyển tab: ${s.tabSwitches}</span>` : ""}
              </div>
            </div>
            ${(s.answers || []).filter(a => a.type === "essay").map(a => `
              <div style="font-size:13px;margin:6px 0;padding:8px;background:var(--surface);border-radius:8px;">
                <div><strong>Tự luận:</strong> ${esc(a.prompt)}</div>
                <div><strong>Bài làm HS:</strong> ${esc(a.answer || "—")}</div>
              </div>
            `).join("")}
            <div style="display:flex;gap:8px;align-items:center;margin-top:8px;">
              <input class="input-control tqr-score-inp" data-subid="${esc(s.id)}" type="number" min="0" max="10" step="0.1" value="${s.score}" style="width:90px;height:34px;" />
              <button class="btn btn-primary btn-xs btn-tqr-save" data-subid="${esc(s.id)}" type="button">Lưu điểm</button>
            </div>
          </div>
        `).join("") : `<p style="text-align:center;color:var(--on-surface-muted);padding:12px;">Chưa có học sinh nào nộp bài này.</p>`}

        ${unsubmitted.length ? `
          <div style="font-size:12.5px;font-weight:700;color:var(--on-surface-muted);text-transform:uppercase;margin-top:8px;">Chưa nộp bài (${unsubmitted.length})</div>
          <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:8px;">
            ${unsubmitted.map(st => `
              <div style="padding:10px 12px;border:1px dashed var(--outline);border-radius:10px;background:var(--surface);display:flex;justify-content:space-between;align-items:center;gap:6px;">
                <div>
                  <div style="font-weight:600;font-size:13.5px;">${esc(st.fullName || st.username)}</div>
                  <div style="font-size:12px;color:var(--on-surface-muted);">@${esc(st.username || st.code || "")}</div>
                </div>
                <span class="pill pill-muted">Chưa làm</span>
              </div>
            `).join("")}
          </div>
        ` : ""}
      </div>
    `, true);
    document.getElementById("btnCloseModal").onclick = c.closeModal;
    document.querySelectorAll(".btn-tqr-save").forEach(b => {
      b.onclick = async () => {
        const subId = b.dataset.subid;
        const sub = getLmsMap("submissions")[subId];
        const val = Number(document.querySelector(`.tqr-score-inp[data-subid="${subId}"]`)?.value);
        if (!sub || isNaN(val)) return;
        const updated = { ...sub, score: val };
        try {
          await c.DB.saveLmsItem("submissions", subId, updated);
          c.state.db.lms.submissions[subId] = updated;
          c.DB.writeCache(c.state.db);
          c.showToast("Đã cập nhật điểm.", "success");
          c.render();
        } catch (err) {
          c.showToast("Lỗi lưu điểm: " + err.message, "error");
        }
      };
    });
  }

  // =========================================================
  // 6. BẢNG ĐIỂM (KHÔNG CÒN LỊCH SỬ BÀI LÀM, CÓ TỪNG LỚP + ĐTB + HK1/HK2/CẢ NĂM)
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

    if ((overallAvg >= 9.0 && minAvg >= 6.5) || (overallAvg >= 8.0 && minAvg >= 6.5 && countGe9 >= 6)) {
      return { rank: "Học sinh Xuất sắc", pillCls: "pill-green", reward: "Quà 50k", overallAvg };
    }
    if (overallAvg >= 8.0 && minAvg >= 6.5) {
      return { rank: "Học sinh Giỏi", pillCls: "pill-blue", reward: "Quà 25k", overallAvg };
    }
    if (overallAvg >= 6.5 && minAvg >= 5.0) {
      return { rank: "Học sinh Khá", pillCls: "pill-orange", reward: "Quà 10k", overallAvg };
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
    const txSubs = stuSubs.filter(s => s.targetType === "tx" || s.targetType === "test");
    const gkSubs = stuSubs.filter(s => s.targetType === "gk");
    const ckSubs = stuSubs.filter(s => s.targetType === "ck" || s.targetType === "exam");

    const autoTxStr = termKey === "hk1" ? txSubs.map(s => s.score).join(" ") : "";
    const autoGkStr = termKey === "hk1" ? gkSubs.map(s => s.score).join(" ") : "";
    const autoCkStr = termKey === "hk1" && ckSubs.length ? String(ckSubs[0].score) : "";

    const txRaw = man.tx !== undefined && man.tx !== "" ? String(man.tx) : autoTxStr;
    const gkRaw = man.gk !== undefined && man.gk !== "" ? String(man.gk) : autoGkStr;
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

  function computeStudentClassFinalAvg(stu, cls, allSubs, mode = "year") {
    const sem = cls.semester || "Kỳ 1";
    if (mode === "hk1") {
      if (sem === "Kỳ 2") return null;
      return computeStudentClassTermAvg(stu, cls, "hk1", allSubs).avg;
    }
    if (mode === "hk2") {
      if (sem === "Kỳ 1") return null;
      return computeStudentClassTermAvg(stu, cls, "hk2", allSubs).avg;
    }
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
    const existingTests = getLmsMap("tests");
    const allSubs = Object.values(getLmsMap("submissions"))
      .filter(s => existingTests[s.targetId])
      .sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));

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
        const cn = computeStudentClassFinalAvg(stu, activeCls, allSubs, "year");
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

    // Multi-class overall summary with per-class columns + HK1 / HK2 / Year filter
    const allClasses = c.isStudent() ? classes : c.getClassesList();
    const studentRosterMap = new Map();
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
          studentRosterMap.set(identity, { fullName: stu.fullName, studentCode: stu.studentCode, perClass: {}, avgs: [] });
        }
        const clAvg = computeStudentClassFinalAvg(stu, cl, allSubs, summarySemFilter);
        studentRosterMap.get(identity).perClass[cl.id] = clAvg;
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
          ${allClasses.map(cl => {
            const v = entry.perClass[cl.id];
            return `<td style="text-align:center;"><strong>${v !== null && v !== undefined ? v : "—"}</strong></td>`;
          }).join("")}
          <td style="text-align:center;"><strong style="font-size:15px;color:var(--primary);">${res.overallAvg !== null ? res.overallAvg : "—"}</strong></td>
          <td style="text-align:center;"><span class="pill ${res.pillCls}">${esc(res.rank)}</span></td>
          <td style="text-align:center;"><strong>${esc(res.reward)}</strong></td>
        </tr>
      `;
    }).join("");

    return `
      <div class="page-header">
        <div>
          <h1 class="page-title">Bảng điểm &amp; Xếp loại</h1>
          <p class="page-subtitle">Các điểm cách nhau bởi dấu cách (VD: 9 8.5 10). Tính theo quy chế THCS/THPT mới (Thông tư 22/2021).</p>
        </div>
        <div class="page-actions">
          ${canEdit && allSubs.length ? `<button class="btn btn-outline" id="btnOpenEssayGrader" type="button">Chấm bài tự luận (${allSubs.length})</button>` : ""}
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

      <section class="card">
        <div class="card-header-row" style="flex-wrap:wrap;gap:12px;">
          <div>
            <h2 class="card-title">Tổng kết chung các lớp học, Xếp loại &amp; Phần thưởng</h2>
            <p style="margin:2px 0 0;font-size:12.5px;color:var(--on-surface-muted);">Xuất sắc: 50k · Giỏi: 25k · Khá: 10k · Đạt / Chưa đạt: Không thưởng</p>
          </div>
          <div class="tab-bar" style="margin:0;">
            <button class="tab-btn ${summarySemFilter === "hk1" ? "active" : ""}" data-sumsem="hk1" type="button">Học kỳ 1</button>
            <button class="tab-btn ${summarySemFilter === "hk2" ? "active" : ""}" data-sumsem="hk2" type="button">Học kỳ 2</button>
            <button class="tab-btn ${summarySemFilter === "year" ? "active" : ""}" data-sumsem="year" type="button">Cả năm</button>
          </div>
        </div>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr>
                <th>STT</th>
                <th>MÃ HS</th>
                <th>HỌ VÀ TÊN</th>
                ${allClasses.map(cl => `<th style="text-align:center;">${esc(cl.name)}</th>`).join("")}
                <th style="text-align:center;">ĐTB CÁC LỚP</th>
                <th style="text-align:center;">XẾP LOẠI</th>
                <th style="text-align:center;">PHẦN THƯỞNG</th>
              </tr>
            </thead>
            <tbody>
              ${summaryRowsHtml || `<tr><td colspan="${6 + allClasses.length}" style="text-align:center;padding:24px;color:var(--on-surface-muted);">Chưa có dữ liệu tổng kết.</td></tr>`}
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
    document.querySelectorAll(".tab-btn[data-sumsem]").forEach(btn => {
      btn.onclick = () => {
        summarySemFilter = btn.dataset.sumsem;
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

    const btnEssay = document.getElementById("btnOpenEssayGrader");
    if (btnEssay) {
      btnEssay.onclick = () => {
        const existingTests = getLmsMap("tests");
        const subs = Object.values(getLmsMap("submissions"))
          .filter(s => existingTests[s.targetId])
          .sort((a, b) => (b.submittedAt || 0) - (a.submittedAt || 0));
        c.openModal(`
          <div class="modal-head">
            <h3 class="modal-title">Chấm bài tự luận học sinh</h3>
            <button class="btn btn-outline btn-xs" id="btnCloseModal" type="button">Đóng</button>
          </div>
          <div style="display:flex;flex-direction:column;gap:10px;max-height:60vh;overflow-y:auto;">
            ${subs.map(s => `
              <div style="padding:12px;border:1px solid var(--outline);border-radius:12px;background:var(--surface-subtle);">
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
                  <strong>${esc(s.studentName)} · ${esc(s.targetTitle)}</strong>
                  <span class="pill pill-green">${s.score}/${s.maxScore}</span>
                </div>
                ${(s.answers || []).filter(a => a.type === "essay").map(a => `
                  <div style="font-size:13px;margin:4px 0;padding:6px 8px;background:var(--surface);border-radius:8px;">
                    <div><strong>Câu tự luận:</strong> ${esc(a.prompt)}</div>
                    <div><strong>Trả lời:</strong> ${esc(a.answer || "—")}</div>
                  </div>
                `).join("") || `<div style="font-size:12px;color:var(--on-surface-muted);">Không có câu tự luận trong bài này.</div>`}
                <div style="display:flex;gap:8px;align-items:center;margin-top:8px;">
                  <input class="input-control essay-score-inp" data-subid="${esc(s.id)}" type="number" min="0" max="10" step="0.1" value="${s.score}" style="width:90px;height:34px;" />
                  <button class="btn btn-primary btn-xs btn-save-subscore" data-subid="${esc(s.id)}" type="button">Cập nhật điểm</button>
                </div>
              </div>
            `).join("")}
          </div>
        `, true);
        document.getElementById("btnCloseModal").onclick = c.closeModal;
        document.querySelectorAll(".btn-save-subscore").forEach(b => {
          b.onclick = async () => {
            const subId = b.dataset.subid;
            const sub = getLmsMap("submissions")[subId];
            const val = Number(document.querySelector(`.essay-score-inp[data-subid="${subId}"]`)?.value);
            if (!sub || isNaN(val)) return;
            const updated = { ...sub, score: val };
            try {
              await c.DB.saveLmsItem("submissions", subId, updated);
              c.state.db.lms.submissions[subId] = updated;
              c.DB.writeCache(c.state.db);
              c.showToast("Đã cập nhật điểm bài làm.", "success");
              c.render();
            } catch (err) {
              c.showToast("Lỗi lưu điểm: " + err.message, "error");
            }
          };
        });
      };
    }
  }

  // =========================================================
  // 7. STUDENT QR CHECK-IN & STUDENT CLASSES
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
          if (rec.status === "present") { statusText = "Có mặt"; pillCls = "pill-green"; totalPresent++; }
          else if (rec.status === "late") { statusText = "Đi muộn"; pillCls = "pill-orange"; totalLate++; }
          else if (rec.status === "excused") { statusText = "Vắng có phép"; pillCls = "pill-muted"; totalExcused++; }
          else if (rec.status === "unexcused") { statusText = "Vắng không phép"; pillCls = "pill-red"; totalUnexcused++; }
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

    if (text.startsWith("SESSION_QR|")) {
      const parts = text.split("|");
      targetClassId = parts[1] || "";
      targetSessionId = parts[2] || "";
      const scannedPin = parts[3] || "";
      const sesCheck = c.state.db.sessions?.[targetClassId]?.[targetSessionId];
      if (sesCheck && scannedPin && !c.verifySessionQrPin(sesCheck, scannedPin)) {
        c.playBeep(false);
        c.showToast("Mã QR đã hết hạn (quá 10 giây). Vui lòng quét mã mới!", "warning");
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
                  ${cls.courseCode ? `<span>Phụ trách: <strong>${esc(cls.courseCode)}</strong></span>` : ""}
                  <span>Học kỳ: <strong>${esc(cls.semester || "Kỳ 1")}</strong></span>
                  <span>Sĩ số: <strong>${studentsCount}</strong></span>
                  <span>Số buổi: <strong>${sessionsCount}</strong></span>
                </div>
                ${cls.schedule ? `<div style="font-size:12.5px;color:var(--on-surface-muted);">Lịch học: ${esc(cls.schedule)}</div>` : ""}
                <div class="lms-card-actions">
                  <button class="btn btn-primary btn-xs btn-stu-cls-goto" data-cid="${esc(cls.id)}" data-view="lectures" type="button">Tự học</button>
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
  // DISPATCHER
  // =========================================================
  window.LmsModule = {
    handlesView(viewName) {
      return LMS_VIEWS.includes(viewName);
    },
    render(viewName) {
      if (viewName === "overview") return renderOverview();
      if (viewName === "schedule") return renderScheduleView();
      if (viewName === "student_qr") return renderStudentQrView();
      if (viewName === "student_classes") return renderStudentClassesView();
      if (viewName === "lectures") return renderLecturesView();
      if (viewName === "virtual_class") return renderVirtualClassView();
      if (viewName === "tests") return renderQuizListView();
      if (viewName === "gradebook") return renderGradebookView();
      return renderOverview();
    },
    bind(viewName) {
      if (viewName === "overview") return bindOverview();
      if (viewName === "schedule") return bindScheduleView();
      if (viewName === "student_qr") return bindStudentQrView();
      if (viewName === "student_classes") return bindStudentClassesView();
      if (viewName === "lectures") return bindLecturesView();
      if (viewName === "virtual_class") return bindVirtualClassView();
      if (viewName === "tests") return bindQuizListView();
      if (viewName === "gradebook") return bindGradebookView();
    }
  };
})();
