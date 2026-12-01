(() => {
  'use strict';

  const esc = t => String(t == null ? '' : t)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
  const uid = () => 'x' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const clone = o => JSON.parse(JSON.stringify(o));
  const isGAS = () => typeof google !== 'undefined' && google.script && google.script.run;

  const loader = document.getElementById('globalLoader');
  const loaderText = document.getElementById('loaderText');
  const showLoader = (msg = 'Memproses data...') => { loaderText.textContent = msg; loader.classList.add('show'); };
  const hideLoader = () => loader.classList.remove('show');

  function runGAS(fnName, ...args) {
    return new Promise((resolve, reject) => {
      if (!isGAS()) { resolve(null); return; }
      google.script.run.withSuccessHandler(resolve).withFailureHandler(reject)[fnName](...args);
    });
  }

  function navigateToPage(page) {
    const paths = { login: '/', workspace: '/?page=workspace', admin: '/admin', followup: '/followup' };
    window.location.href = paths[page] || '/';
  }

  function compressImageFile(file, maxWidth = 1024, quality = 0.78) {
    return new Promise((resolve) => {
      if (!file) return resolve('');
      const reader = new FileReader();
      reader.onerror = () => resolve('');
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => resolve('');
        img.onload = () => {
          let w = img.width, h = img.height;
          if (w > maxWidth) { h = Math.round((h * maxWidth) / w); w = maxWidth; }
          const canvas = document.createElement('canvas');
          canvas.width = w; canvas.height = h;
          canvas.getContext('2d').drawImage(img, 0, 0, w, h);
          resolve(canvas.toDataURL('image/jpeg', quality));
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  }

  // Pilih sumber foto: Kamera atau Galeri (memakai input file yang sama)
  document.addEventListener('click', e => {
    const btn = e.target.closest('[data-photo-src]');
    if (!btn) return;
    const input = btn.parentElement.parentElement.querySelector('input[type="file"]');
    if (!input || input.disabled) return;
    if (btn.dataset.photoSrc === 'camera') input.setAttribute('capture', 'environment');
    else input.removeAttribute('capture');
    input.click();
  });

  // Theme Toggle (Top-Right)
  const THEME_KEY = 'MOD_Theme_Pref_v1';
  const btnTheme = document.getElementById('btnThemeToggle');
  function applyTheme(theme) {
    document.documentElement.setAttribute('data-theme', theme);
    document.getElementById('themeIcon').innerHTML = theme === 'dark' ? '☾' : '☼';
    document.getElementById('themeText').textContent = theme === 'dark' ? 'Gelap' : 'Terang';
    try { localStorage.setItem(THEME_KEY, theme); } catch (e) {}
  }
  applyTheme(localStorage.getItem(THEME_KEY) || 'light');
  btnTheme.addEventListener('click', () => applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark'));

  // Realtime Clock & Shift Auto-Detection
  const HARI_ID = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const BULAN_ID = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  function detectCurrentShift(d) {
    const h = d.getHours();
    if (h >= 7 && h < 14) return 'Shift Pagi (07.00 - 16.00)';
    if (h >= 14 && h < 18) return 'Shift Siang (14.00 - 23.00)';
    if (h >= 18 && h < 23) return 'Shift Petang (18.00 - 23.00)';
    return 'Shift Siang (14.00 - 23.00)';
  }
  let userPickedShift = false;
  const loginShiftSel = document.getElementById('cl-login08-shift');
  loginShiftSel.addEventListener('change', () => { userPickedShift = true; });
  function updateClock() {
    const now = new Date();
    const dayStr = `${HARI_ID[now.getDay()]}, ${now.getDate()} ${BULAN_ID[now.getMonth()]} ${now.getFullYear()}`;
    const timeStr = [now.getHours(), now.getMinutes(), now.getSeconds()].map(n => String(n).padStart(2, '0')).join(':');
    const shiftStr = detectCurrentShift(now);
    document.getElementById('loginClockDay').textContent = dayStr;
    document.getElementById('loginClockTime').textContent = timeStr + ' WIB';
    document.getElementById('loginClockShift').textContent = 'Aktif: ' + shiftStr;
    const navClk = document.getElementById('navLiveClock');
    if (navClk) navClk.textContent = `${dayStr} • ${timeStr}`;
    if (!userPickedShift) loginShiftSel.value = shiftStr;
  }
  updateClock();
  setInterval(updateClock, 1000);

  // Master State
  let appState = {
    currentUser: null,
    currentShift: '',
    users: [],
    modules: [{ id: 'mod', name: 'MOD', link: '', showOnLogin: true }],
    pics: [
      { dept: 'Housekeeping' }, { dept: 'Engineering' }, { dept: 'IT' }
    ],
    dashboard: { logs: [], tickets: [], summaries: [] }
  };

  function getUniquePicDepartments() {
    const depts = [];
    appState.pics.forEach(p => { if (p.dept && p.active !== false && !depts.includes(p.dept)) depts.push(p.dept); });
    return depts.length ? depts : ['Housekeeping', 'Engineering', 'IT'];
  }

  // Login Module
  const root = document.querySelector('.cl-login08');
  const form = root.querySelector('[data-form]');
  const userSel = form.elements.user;
  const pw = form.elements.password;
  const forgotSel = document.getElementById('cl-login08-f-user');
  const digits = v => v.replace(/\D/g, '').slice(0, 6);
  const isPin = v => /^\d{6}$/.test(v);

  const modeSel = form.elements.mode;

  // Hanya nama yang punya akses ke tugas terpilih yang ditampilkan
  function fillUserSelect(sel, keepVal, moduleId) {
    const first = sel.options[0];
    sel.innerHTML = ''; sel.appendChild(first);
    const list = appState.users.filter(u => !moduleId || (u.modules || []).includes(moduleId));
    list.forEach(u => {
      const o = document.createElement('option'); o.value = u.id; o.textContent = u.name; sel.appendChild(o);
    });
    sel.value = list.some(u => u.id === keepVal) ? keepVal : '';
  }

  function updateAvatar() {
    const u = appState.users.find(x => x.id === userSel.value);
    const av = root.querySelector('[data-avatar]'), img = root.querySelector('[data-avatar-img]');
    if (u && u.photo) { img.src = u.photo; av.hidden = false; }
    else { av.hidden = true; img.removeAttribute('src'); }
  }

  userSel.addEventListener('change', () => { updateAvatar(); if (userSel.value) pw.focus(); });

  pw.addEventListener('input', () => { pw.value = digits(pw.value); });
  pw.addEventListener('focus', () => root.classList.toggle('is-shy', pw.type === 'password'));
  pw.addEventListener('blur', () => root.classList.remove('is-shy'));
  root.querySelector('[data-pw-toggle]').addEventListener('click', () => {
    pw.type = pw.type === 'password' ? 'text' : 'password';
  });

  // ===== Login, menu tugas, daftar, reset & ganti PIN =====
  function applyLoginMode() {
    const mode = modeSel.value;
    document.getElementById('modOnlyFields').hidden = mode !== 'mod';
    document.getElementById('modOnlyDest').hidden = mode !== 'mod';
    document.getElementById('btnLoginSubmit').textContent = mode === 'mod' ? 'Masuk Sekarang →' : 'Masuk';
    document.getElementById('loginSubtitle').textContent = mode === 'mod' ? 'Pilih tugas, nama, shift bertugas, PIN, dan halaman tujuan Anda.' : 'Pilih nama dan masukkan PIN.';
    form.querySelectorAll('[data-error]').forEach(el => el.textContent = '');
    fillUserSelect(userSel, userSel.value, mode);
    updateAvatar();
  }
  modeSel.addEventListener('change', applyLoginMode);

  const wantedTask = new URLSearchParams(location.search).get('tugas');

  function fillModules() {
    const keep = modeSel.value;
    const list = appState.modules.filter(m => m.showOnLogin || m.id === wantedTask);
    modeSel.innerHTML = list.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('');
    const target = [wantedTask, keep].find(id => list.some(m => m.id === id));
    if (target) modeSel.value = target;
    applyLoginMode();
    fillUserSelect(forgotSel, forgotSel.value);
  }

  async function loadLoginData() {
    if (!isGAS()) { fillModules(); return; }
    showLoader('Memuat daftar nama...');
    try {
      const data = await runGAS('getLoginData');
      appState.users = data.users || [];
      appState.modules = data.modules || [];
    } catch (e) {
      alert('Gagal memuat data: ' + e.message);
    } finally {
      hideLoader();
    }
    fillModules();
  }

  function showMenu(sess) {
    form.hidden = true;
    document.getElementById('loginMenu').hidden = false;
    document.getElementById('menuName').textContent = sess.userName;
    const mine = appState.modules.filter(m => sess.modules.includes(m.id));
    if (sess.modules.includes('admin')) mine.push({ id: 'admin', name: 'Dashboard Admin' });
    document.getElementById('menuList').innerHTML = mine.length
      ? mine.map(m => `<button type="button" class="btn btn-success fw-bold rounded-pill py-2" data-open="${esc(m.id)}">${esc(m.name)}</button>`).join('')
      : '<div class="text-muted small">Belum ada akses. Hubungi Admin.</div>';
  }

  async function openTask(id) {
    const sess = MOD_AUTH.get();
    if (!sess) return location.replace('/');
    if (id === 'admin') return navigateToPage('admin');
    if (id === 'mod') {
      showLoader('Memuat data operasional...');
      try { await refreshAllFromBackend(); } catch (e) { return alert(e.message); } finally { hideLoader(); }
      enterWorkspace({ name: sess.userName }, sess.shift || detectCurrentShift(new Date()), 'area');
      return;
    }
    const m = appState.modules.find(x => x.id === id);
    // Hanya alamat internal atau https; token tidak pernah dikirim ke situs luar
    if (m && /^(\/(?!\/)|https:\/\/)/i.test(m.link)) window.location.href = m.link;
  }
  document.getElementById('menuList').addEventListener('click', e => {
    const b = e.target.closest('[data-open]');
    if (b) openTask(b.dataset.open);
  });
  document.getElementById('btnMenuLogout').addEventListener('click', () => MOD_AUTH.logout());

  function enterWorkspace(userObj, shiftStr, targetTab = 'area') {
    appState.currentUser = userObj;
    appState.currentShift = shiftStr;
    document.getElementById('viewLogin').hidden = true;
    document.getElementById('viewWorkspace').hidden = false;
    document.getElementById('navActiveUserBadge').textContent = `MOD: ${userObj.name}`;
    document.getElementById('navActiveShiftBadge').textContent = shiftStr;
    ['modName', 'roomModName', 'sumModName'].forEach(id => { const el = document.getElementById(id); if (el && !el.value) el.value = userObj.name; });
    ['areaShift', 'roomShift', 'sumShift'].forEach(id => { const el = document.getElementById(id); if (el) el.value = shiftStr; });
    const tabBtn = document.getElementById('tabBtn-' + targetTab);
    if (tabBtn) new bootstrap.Tab(tabBtn).show();
  }

  const dlgPin = document.getElementById('dlgPin');
  dlgPin.addEventListener('cancel', e => e.preventDefault());
  let afterPinChange = null;

  document.getElementById('pinForm').addEventListener('submit', async e => {
    e.preventDefault();
    const a = digits(document.getElementById('newPin').value), b = digits(document.getElementById('newPin2').value);
    const msg = document.getElementById('pinMsg');
    if (!isPin(a) || a !== b) { msg.textContent = 'PIN harus 6 digit dan sama.'; return; }
    showLoader('Menyimpan PIN...');
    try {
      const res = await runGAS('changePin', a);
      if (!res.success) { msg.textContent = res.message; return; }
      dlgPin.close();
      if (afterPinChange) await afterPinChange();
    } catch (err) {
      msg.textContent = err.message;
    } finally {
      hideLoader();
    }
  });

  form.addEventListener('submit', async e => {
    e.preventDefault();
    const errs = form.querySelectorAll('[data-error]');
    errs.forEach(el => el.textContent = '');
    const mode = modeSel.value;
    const errUser = userSel.closest('[data-field]').querySelector('[data-error]');
    const errPin = pw.closest('[data-field]').querySelector('[data-error]');
    if (!userSel.value) { errUser.textContent = 'Pilih nama terlebih dahulu.'; return; }
    if (!isPin(pw.value)) { errPin.textContent = 'PIN harus 6 digit.'; return; }
    const remember = form.elements.remember.checked;
    const shift = loginShiftSel.value;
    const target = (form.querySelector('input[name="loginTarget"]:checked') || {}).value || 'workspace';
    const btn = document.getElementById('btnLoginSubmit');
    btn.disabled = true;
    showLoader('Memeriksa PIN...');
    try {
      const res = await runGAS('login', { userId: userSel.value, pin: pw.value, module: mode, remember });
      if (!res || !res.success) { errPin.textContent = (res && res.message) || 'Login gagal.'; pw.select(); return; }
      const mods = res.user.modules;
      MOD_AUTH.set({ token: res.token, userId: res.user.id, userName: res.user.name, modules: mods, userRole: mods.includes('admin') ? 'Admin MOD' : 'MOD', shift, remember });
      pw.value = '';
      const proceed = async () => {
        if (mode === 'mod' && target === 'admin') return navigateToPage('admin');
        await openTask(mode);
        if (mode !== 'mod') return;
      };
      if (res.mustChange) {
        afterPinChange = proceed;
        document.getElementById('pinForm').reset();
        dlgPin.showModal();
        return;
      }
      await proceed();
    } catch (err) {
      errPin.textContent = err.message;
    } finally {
      btn.disabled = false;
      hideLoader();
    }
  });

  document.getElementById('btnLogout').addEventListener('click', () => MOD_AUTH.logout());

  // Lupa PIN
  const dlgForgot = root.querySelector('[data-dlg-forgot]');
  const forgotForm = root.querySelector('[data-forgot-form]');
  const forgotMsg = root.querySelector('[data-forgot-msg]');
  root.querySelector('[data-forgot]').addEventListener('click', e => { e.preventDefault(); forgotForm.reset(); forgotSel.value = userSel.value; forgotMsg.textContent = ''; dlgForgot.showModal(); });
  dlgForgot.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => dlgForgot.close()));
  forgotForm.addEventListener('submit', async e => {
    e.preventDefault();
    showLoader('Mengirim PIN sementara...');
    try {
      const res = await runGAS('requestPinReset', forgotSel.value, forgotForm.elements.femail.value.trim());
      forgotMsg.textContent = res.message;
      forgotMsg.classList.toggle('is-error', !res.success);
    } catch (err) {
      forgotMsg.textContent = err.message;
      forgotMsg.classList.add('is-error');
    } finally {
      hideLoader();
    }
  });

  // Daftar akun (verifikasi email, lalu persetujuan Admin)
  const dlgReg = document.getElementById('dlgRegister');
  const regForm = document.getElementById('registerForm');
  const regMsg = document.getElementById('regMsg');
  const val = id => document.getElementById(id).value.trim();
  let regStep = 1;
  function setRegStep(n) {
    regStep = n;
    document.getElementById('regStep1').hidden = n !== 1;
    document.getElementById('regStep2').hidden = n !== 2;
    document.getElementById('regSubmit').hidden = n === 3;
    document.getElementById('regSubmit').textContent = n === 1 ? 'Kirim Kode' : 'Verifikasi';
  }
  const say = (text, isError) => { regMsg.textContent = text; regMsg.classList.toggle('is-error', !!isError); };
  document.getElementById('btnRegister').addEventListener('click', () => { regForm.reset(); say(''); setRegStep(1); dlgReg.showModal(); });
  dlgReg.querySelectorAll('[data-close-dlg]').forEach(b => b.addEventListener('click', () => dlgReg.close()));
  regForm.addEventListener('submit', async e => {
    e.preventDefault();
    if (regStep === 1 && (!isPin(val('regPin')) || val('regPin') !== val('regPin2'))) return say('PIN harus 6 digit dan sama.', true);
    showLoader('Memproses pendaftaran...');
    try {
      const res = regStep === 1
        ? await runGAS('registerStart', { name: val('regName'), dept: val('regDept'), email: val('regEmail'), pin: val('regPin'), module: modeSel.value })
        : await runGAS('registerVerify', val('regEmail'), val('regCode'));
      say(res.message, !res.success);
      if (res.success) setRegStep(regStep + 1);
    } catch (err) {
      say(err.message, true);
    } finally {
      hideLoader();
    }
  });

  // Tab 1: Area Checklist
  const DEFAULT_CONFIG = [
    {"id": "s1", "name": "GF", "items": [{"id": "s1i1", "name": "LANDSCAPING"}, {"id": "s1i2", "name": "TOTEM"}, {"id": "s1i3", "name": "BANNER PROMOTION"}, {"id": "s1i4", "name": "COUNTER GF"}, {"id": "s1i5", "name": "PANTRY ROOM"}]},
    {"id": "s2", "name": "P7", "items": [{"id": "s2i1", "name": "LANDING LIFT P7 MALL"}, {"id": "s2i2", "name": "KORIDOR RENDEZVOUS"}, {"id": "s2i3", "name": "HRD OFFICE"}, {"id": "s2i4", "name": "CLINIC"}, {"id": "s2i5", "name": "EDR"}, {"id": "s2i6", "name": "SMOKING AREA"}, {"id": "s2i7", "name": "EHK OFFICE"}, {"id": "s2i8", "name": "ITM OFFICE"}, {"id": "s2i9", "name": "FEMALE REST AREA"}, {"id": "s2i10", "name": "MUSHOLA EMPLOYEE"}, {"id": "s2i11", "name": "RESTROOM EMPLOYEE"}, {"id": "s2i12", "name": "PARKING AREA P7"}, {"id": "s2i13", "name": "WORKSHOP ENGINEER"}, {"id": "s2i14", "name": "LANDING LIFT P7 GUEST"}, {"id": "s2i15", "name": "POS SECURITY"}, {"id": "s2i16", "name": "RECEIVING & LOADING DOCK"}, {"id": "s2i17", "name": "LOKER MALE"}, {"id": "s2i18", "name": "LOKER FEMALE"}, {"id": "s2i19", "name": "HK OFFICE"}, {"id": "s2i20", "name": "ENGINEERING OFFICE"}]},
    {"id": "s3", "name": "Lobby", "items": [{"id": "s3i1", "name": "KORIDOOR BOH"}, {"id": "s3i2", "name": "ESCALATOR"}, {"id": "s3i3", "name": "BALLROOM"}, {"id": "s3i4", "name": "RESTROOM BALLROOM"}, {"id": "s3i5", "name": "VIP TRANSIT"}, {"id": "s3i6", "name": "RESTROOM LOBBY"}, {"id": "s3i7", "name": "LONTAR MEETING ROOM"}, {"id": "s3i8", "name": "MUSHOLA NURUL JANNAH"}, {"id": "s3i9", "name": "MUSHOLA SMALL"}, {"id": "s3i10", "name": "RESTROOM LONTAR"}, {"id": "s3i11", "name": "KITCHEN"}, {"id": "s3i12", "name": "KITCHEN OFFICE"}, {"id": "s3i13", "name": "NIRA RESTAURANT"}, {"id": "s3i14", "name": "MAIN LOBBY"}]},
    {"id": "s4", "name": "L2", "items": [{"id": "s4i1", "name": "MANGGAR LOUNGE & BAR"}, {"id": "s4i2", "name": "SPA"}, {"id": "s4i3", "name": "GYM"}, {"id": "s4i4", "name": "SWIMMING POOL"}, {"id": "s4i5", "name": "TENNIS COURT"}, {"id": "s4i6", "name": "RESTROOM TENNIS COURT"}, {"id": "s4i7", "name": "RESTROOM POOL"}]}
  ];
  const STATUSES = [['OK', 'OK', 'success'], ['NotOK', 'Not OK', 'danger'], ['NA', 'NA', 'secondary']];
  let areaConfig = clone(DEFAULT_CONFIG), draftCfg = [], areaAnswers = {};
  const ansArea = id => areaAnswers[id] || (areaAnswers[id] = { s: 'OK', remarks: '', pic: getUniquePicDepartments()[0] });

  function renderAreaChecklist(activeId) {
    const tabs = document.getElementById('secTabs'), content = document.getElementById('secContent'), depts = getUniquePicDepartments();
    if (!areaConfig.some(s => s.id === activeId)) activeId = areaConfig[0] && areaConfig[0].id;
    tabs.innerHTML = areaConfig.map(sec => `<li class="nav-item"><button class="nav-link ${sec.id === activeId ? 'active' : ''}" id="tab_${sec.id}" data-bs-toggle="pill" data-bs-target="#pane_${sec.id}" type="button">${esc(sec.name)}</button></li>`).join('');
    content.innerHTML = areaConfig.map((sec, s) => `
      <div class="tab-pane fade ${sec.id === activeId ? 'show active' : ''}" id="pane_${sec.id}">
        <h5 class="text-primary fw-bold mb-3">Section ${esc(sec.name)}</h5>
        ${sec.items.map((it, i) => {
          const a = ansArea(it.id);
          const btns = STATUSES.map(([v, t, c]) => `<input type="radio" class="btn-check area-status-radio" name="st_${it.id}" id="st_${it.id}_${v}" value="${v}" data-id="${it.id}" ${a.s === v ? 'checked' : ''}><label class="btn btn-outline-${c}" for="st_${it.id}_${v}">${t}</label>`).join('');
          return `<div class="checklist-item ${a.s === 'NotOK' ? 'notok' : ''}" id="item_${it.id}">
            <div class="item-row"><div class="item-label">${i + 1}. ${esc(it.name)}</div><div class="btn-group status-group">${btns}</div></div>
            <div class="defect-fields">
              <div class="mb-2"><label class="form-label text-muted small">Catatan / Temuan</label><textarea class="form-control area-field-remarks" data-id="${it.id}" rows="2" placeholder="Jelaskan temuan...">${esc(a.remarks)}</textarea></div>
              <div class="mb-2"><label class="form-label text-muted small">Bukti Foto</label><input type="file" class="form-control" id="areaPhoto_${it.id}" accept="image/*"><div class="d-flex gap-2 mt-2 photo-src-btns"><button type="button" class="btn btn-outline-primary btn-sm fw-bold flex-fill" data-photo-src="camera">📷 Kamera</button><button type="button" class="btn btn-outline-secondary btn-sm fw-bold flex-fill" data-photo-src="gallery">🖼 Galeri</button></div></div>
              <div><label class="form-label text-muted small">Assign To (PIC)</label><select class="form-select area-field-pic" data-id="${it.id}">${depts.map(d => `<option value="${esc(d)}" ${a.pic === d ? 'selected' : ''}>${esc(d)}</option>`).join('')}</select></div>
            </div>
          </div>`;
        }).join('')}
        <div class="d-grid gap-2 mt-4 mb-5">
          <button class="btn ${s < areaConfig.length - 1 ? 'btn-primary' : 'btn-success'} btn-lg fw-bold area-save-next-btn" data-idx="${s}">☁ Simpan ${esc(sec.name)} & Kirim${s < areaConfig.length - 1 ? ', lalu Lanjut' : ''}</button>
        </div>
      </div>`).join('');
  }

  document.addEventListener('change', e => {
    const el = e.target;
    if (el.classList.contains('area-status-radio')) {
      ansArea(el.dataset.id).s = el.value;
      document.getElementById('item_' + el.dataset.id).classList.toggle('notok', el.value === 'NotOK');
    } else if (el.classList.contains('area-field-pic')) {
      ansArea(el.dataset.id).pic = el.value;
    } else if (el.classList.contains('room-status-radio')) {
      document.getElementById(`item_${el.dataset.room}_${el.dataset.sec}_${el.dataset.item}`).classList.toggle('notok', el.value === 'NotOK');
    } else if (el.classList.contains('room-type-select')) {
      const r = el.dataset.room;
      const isSuite = el.value === 'Suite Room';
      const suiteSec = document.getElementById(`roomSuiteSec_${r}`);
      if (suiteSec) {
        suiteSec.hidden = !isSuite;
        suiteSec.querySelectorAll('input,select,textarea').forEach(inp => inp.disabled = !isSuite);
      }
    } else if (el.classList.contains('room-full-switch')) {
      const r = el.dataset.room;
      const on = el.checked;
      const wrap = document.getElementById(`roomInspectWrap_${r}`);
      const pane = document.getElementById(`room${r}`);
      pane.classList.toggle('is-full-room', on);
      if (wrap) {
        wrap.hidden = on;
        wrap.querySelectorAll('input,select,textarea').forEach(inp => inp.disabled = on);
      }
      if (!on) {
        const typeSel = document.getElementById(`roomType_${r}`);
        const isSuite = typeSel && typeSel.value === 'Suite Room';
        const suiteSec = document.getElementById(`roomSuiteSec_${r}`);
        if (suiteSec) {
          suiteSec.hidden = !isSuite;
          suiteSec.querySelectorAll('input,select,textarea').forEach(inp => inp.disabled = !isSuite);
        }
      }
      document.getElementById(`room${r}-tab`).innerHTML = `Kamar ${r}` + (on ? ' <span class="badge text-bg-warning">FULL</span>' : '');
    } else if (el.dataset.chk) {
      const [i, c, v] = el.dataset.chk.split('|');
      sumState.vip[i].checks[c].v = v;
    }
  });

  document.addEventListener('input', e => {
    const el = e.target;
    if (el.classList.contains('area-field-remarks')) ansArea(el.dataset.id).remarks = el.value;
    else if (el.dataset.info) sumState.info[el.dataset.info] = el.value;
    else if (el.dataset.k) sumState[el.dataset.t][el.dataset.i][el.dataset.k] = el.value;
    else if (el.dataset.rem) { const [i, c] = el.dataset.rem.split('|'); sumState.vip[i].checks[c].r = el.value; }
  });

  // Area Section Settings Modal
  const areaSettingsModal = new bootstrap.Modal(document.getElementById('settingsModal'));
  function renderAreaSettings() {
    document.getElementById('settingsBody').innerHTML = draftCfg.map((sec, s) => `
      <div class="set-sec" data-s="${s}">
        <div class="input-group mb-2"><span class="input-group-text fw-bold">Section</span><input type="text" class="form-control fw-bold" value="${esc(sec.name)}" data-act="secname" data-s="${s}"><button class="btn btn-outline-danger icon-btn" data-act="secdel" data-s="${s}">Hapus</button></div>
        ${sec.items.map((it, i) => `<div class="set-item"><span class="num">${i + 1}.</span><input type="text" class="form-control form-control-sm" value="${esc(it.name)}" data-act="itemname" data-s="${s}" data-i="${i}"><button class="btn btn-outline-danger btn-sm icon-btn" data-act="itemdel" data-s="${s}" data-i="${i}">×</button></div>`).join('')}
        <div class="input-group input-group-sm mt-2"><input type="text" class="form-control" placeholder="Tambah item..." id="newItem_${s}"><button class="btn btn-success" data-act="itemadd" data-s="${s}">+ Tambah</button></div>
      </div>`).join('');
  }
  document.getElementById('btnSettings').onclick = () => { draftCfg = clone(areaConfig); renderAreaSettings(); areaSettingsModal.show(); };
  document.getElementById('btnAddSection').onclick = () => { const inp = document.getElementById('newSectionName'); if (inp.value.trim()) { draftCfg.push({ id: uid(), name: inp.value.trim(), items: [] }); inp.value = ''; renderAreaSettings(); } };
  document.getElementById('settingsBody').addEventListener('input', e => { const a = e.target.dataset.act, s = +e.target.dataset.s, i = +e.target.dataset.i; if (a === 'secname') draftCfg[s].name = e.target.value; else if (a === 'itemname') draftCfg[s].items[i].name = e.target.value; });
  document.getElementById('settingsBody').addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act, s = +b.dataset.s, i = +b.dataset.i;
    if (a === 'secdel') draftCfg.splice(s, 1);
    else if (a === 'itemdel') draftCfg[s].items.splice(i, 1);
    else if (a === 'itemadd') { const inp = document.getElementById('newItem_' + s); if (inp.value.trim()) draftCfg[s].items.push({ id: uid(), name: inp.value.trim() }); }
    renderAreaSettings();
  });
  document.getElementById('btnApply').onclick = async () => { areaConfig = draftCfg; await runGAS('saveAreaConfigToSheet', areaConfig); areaSettingsModal.hide(); renderAreaChecklist(); };
  document.getElementById('btnDefault').onclick = () => { draftCfg = clone(DEFAULT_CONFIG); renderAreaSettings(); };

  // Tab 2: Room Checklist
  const ROOM_TYPES = ['Superior Room', 'Deluxe Room', 'Suite Room'];
  const ROOM_SECTIONS = [
    {
      id: 'entrance',
      title: 'ENTRANCE & LIVING ROOM',
      isSuiteOnly: false,
      items: [
        { label: 'Rm No Plate, Peep hole & Bell' },
        { label: 'Door Frame' },
        { label: 'Handle' },
        { label: 'Door Lock' },
        { label: 'Door Stopper' },
        { label: 'Evacuation Sign' },
        { label: 'Key Tag' },
        { label: 'DND & Make up Sign' },
        { label: 'Room Odor' },
        { label: 'Wardrobe' },
        { label: 'Hanger (2 Set)' },
        { label: 'Flash Light' },
        { label: 'SDB' },
        { label: 'Cooler / Refigerator' },
        { label: 'Laundry Box + Laundry List' },
        { label: 'Slipper Uk 39 & 40' },
        { label: 'Water jug' },
        { label: 'Coffe capsul set', sub: '2pcs Coffee capsul • 2pcs Mug Espresso', fullName: 'Coffe capsul set (2pcs Coffee capsul, 2pcs Mug Espresso)' },
        { label: 'Coffee Machine' },
        { label: 'Tea Set', sub: '2pcs tea bag • 4pcs white sugar • 2pcs brown sugar • 2pcs Creamer', fullName: 'Tea Set (2pcs tea bag, 4pcs white sugar, 2pcs brown sugar, 2pcs Creamer)' },
        { label: 'Mug' },
        { label: 'Cettle Jug' },
        { label: 'Tumblr Glass' },
        { label: 'Lugage rack' },
        { label: 'Standing Mirror' }
      ]
    },
    {
      id: 'bedroom',
      title: 'BED ROOM',
      isSuiteOnly: false,
      items: [
        { label: 'Ceiling' },
        { label: 'Ceiling Light' },
        { label: 'Sprinkler' },
        { label: 'Smoke Detector' },
        { label: 'Kiblat Sign' },
        { label: 'Floor' },
        { label: 'Bench' },
        { label: 'Carpet' },
        { label: 'Walls' },
        { label: 'Writing Desk' },
        { label: 'Mineral Water Bottle (Exclude Superior Room)' },
        { label: 'Room Service Menu' },
        { label: 'Writing Chair' },
        { label: 'TV (Volume standard 12)' },
        { label: 'Tentcard (Gressmall,Spa & Guest Directory)' },
        { label: 'Matches + Astray (smooking room only)' },
        { label: 'Dustbin' },
        { label: 'Night Curtain' },
        { label: 'Day Curtain' },
        { label: 'Bed Side Table & Lamp' },
        { label: 'Head Board' },
        { label: 'Painting Decoration' },
        { label: 'Pillow & Cover (4 Pcs)' },
        { label: 'Sheet & Duve Cover' },
        { label: 'Earplug Signage' },
        { label: 'Bed Menu' },
        { label: 'Telephone' }
      ]
    },
    {
      id: 'bathroom',
      title: 'BATH ROOM',
      isSuiteOnly: false,
      items: [
        { label: 'Bath Mat' },
        { label: 'Rack Towel' },
        { label: 'Bath Towel' },
        { label: 'Rain Shower' },
        { label: 'Head Shower' },
        { label: 'Shampoo & Conditioner Bottle Pump' },
        { label: 'Tumblr Glass (2pcs)' },
        { label: 'Dental Kit (2pcs)' },
        { label: 'Shower Cap (1pcs)' },
        { label: 'Soap (1pcs)' },
        { label: 'Tray Soap' },
        { label: 'Tissue Box' },
        { label: 'Hairdyer' },
        { label: 'Wastafel Tube' },
        { label: 'Jet Shower' },
        { label: 'Toilet Bowl' },
        { label: 'Tissue Holder' },
        { label: 'Hook' },
        { label: 'Bath Dustbin' }
      ]
    },
    {
      id: 'suite_additional',
      title: 'SUITE ROOM ADDITIONAL',
      isSuiteOnly: true,
      items: [
        { label: 'Kitchen set' },
        { label: 'Water Dispenser' },
        { label: 'Sofa Living room' },
        { label: 'Dinning Table' },
        { label: 'Carpet Living Room' },
        { label: 'Carpet dinning room' },
        { label: 'Google Nest' },
        { label: 'Writing desk Flower Decoration Bed room' },
        { label: 'writing desk flower Decoration Living Room' },
        { label: 'Sink & Pantry' },
        { label: 'Prayer Set' },
        { label: 'Slipper' },
        { label: 'Bathrobe' },
        { label: 'Bathup' },
        { label: 'Tray Bathup' },
        { label: 'Hand Towel' },
        { label: 'Face Towel' },
        { label: 'Bathroom Flower Decoration' }
      ]
    }
  ];
  const ROOMS_COUNT = 5;

  function renderRoomChecklist() {
    const depts = getUniquePicDepartments();
    document.getElementById('roomTabs').innerHTML = Array.from({ length: ROOMS_COUNT }, (_, k) => k + 1).map(r => `<li class="nav-item"><button class="nav-link ${r === 1 ? 'active' : ''}" id="room${r}-tab" data-bs-toggle="pill" data-bs-target="#room${r}" type="button">Kamar ${r}</button></li>`).join('');
    document.getElementById('roomTabsContent').innerHTML = Array.from({ length: ROOMS_COUNT }, (_, k) => k + 1).map(r => `
      <div class="tab-pane fade ${r === 1 ? 'show active' : ''}" id="room${r}">
        <div class="full-box mb-3">
          <div class="form-check form-switch m-0">
            <input class="form-check-input room-full-switch" type="checkbox" id="full_${r}" data-room="${r}">
            <label class="form-check-label fw-bold" for="full_${r}">Kamar Full (pengecekan ditiadakan)</label>
          </div>
          <div class="full-notice small text-warning-emphasis mt-1">Kamar ini berstatus FULL, input nomor kamar, tipe kamar, dan seluruh menu checklist disembunyikan.</div>
        </div>

        <div class="room-inspect-wrap" id="roomInspectWrap_${r}">
          <div class="room-meta-box mb-3">
            <div class="row g-2">
              <div class="col-sm-6">
                <label class="form-label fw-bold small mb-1" for="roomNumber_${r}">Nomor Kamar ${r}</label>
                <input type="text" class="form-control form-control-lg border-primary" id="roomNumber_${r}" placeholder="Masukkan Nomor Kamar ${r} (misal: 101)">
              </div>
              <div class="col-sm-6">
                <label class="form-label fw-bold small mb-1" for="roomType_${r}">Type Kamar ${r}</label>
                <select class="form-select form-select-lg border-primary room-type-select" id="roomType_${r}" data-room="${r}">
                  ${ROOM_TYPES.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join('')}
                </select>
              </div>
            </div>
          </div>

          <div class="room-meta-box mb-3">
            <label class="form-label fw-bold small mb-1" for="roomPhoto_${r}">Foto Kamar (Sebelum) — Opsional</label>
            <input type="file" class="form-control" id="roomPhoto_${r}" accept="image/*"><div class="d-flex gap-2 mt-2 photo-src-btns"><button type="button" class="btn btn-outline-primary btn-sm fw-bold flex-fill" data-photo-src="camera">📷 Kamera</button><button type="button" class="btn btn-outline-secondary btn-sm fw-bold flex-fill" data-photo-src="gallery">🖼 Galeri</button></div>
            <div class="form-text">Keterangan: foto menggunakan collage (gabungkan beberapa foto menjadi satu).</div>
          </div>

          <div class="room-body" id="roomBody_${r}">
            ${ROOM_SECTIONS.map((sec, sIdx) => `
              <div class="room-sec-block" ${sec.isSuiteOnly ? `id="roomSuiteSec_${r}" hidden` : ''}>
                <div class="room-sec-header ${sec.isSuiteOnly ? 'is-suite-header' : ''}">
                  <span>${esc(sec.title)}</span>
                  <span class="badge ${sec.isSuiteOnly ? 'text-bg-dark' : 'bg-primary'}">${sec.items.length} Item</span>
                </div>
                ${sec.items.map((it, i) => {
                  const btns = STATUSES.map(([v, t, c]) => `<input type="radio" class="btn-check room-status-radio" name="status_${r}_${sIdx}_${i}" id="status_${r}_${sIdx}_${i}_${v}" value="${v}" data-room="${r}" data-sec="${sIdx}" data-item="${i}" ${v === 'OK' ? 'checked' : ''} ${sec.isSuiteOnly ? 'disabled' : ''}><label class="btn btn-outline-${c}" for="status_${r}_${sIdx}_${i}_${v}">${t}</label>`).join('');
                  return `<div class="checklist-item" id="item_${r}_${sIdx}_${i}">
                    <div class="item-row">
                      <div class="item-label">${i + 1}. ${esc(it.label)}${it.sub ? `<span class="item-sub">${esc(it.sub)}</span>` : ''}</div>
                      <div class="btn-group status-group">${btns}</div>
                    </div>
                    <div class="defect-fields">
                      <div class="mb-2"><label class="form-label text-muted small">Catatan / Temuan</label><textarea class="form-control" id="remarks_${r}_${sIdx}_${i}" rows="2" ${sec.isSuiteOnly ? 'disabled' : ''}></textarea></div>
                      <div class="mb-2"><label class="form-label text-muted small">Bukti Foto</label><input type="file" class="form-control" accept="image/*" id="photo_${r}_${sIdx}_${i}" ${sec.isSuiteOnly ? 'disabled' : ''}><div class="d-flex gap-2 mt-2 photo-src-btns"><button type="button" class="btn btn-outline-primary btn-sm fw-bold flex-fill" data-photo-src="camera">📷 Kamera</button><button type="button" class="btn btn-outline-secondary btn-sm fw-bold flex-fill" data-photo-src="gallery">🖼 Galeri</button></div></div>
                      <div><label class="form-label text-muted small">Assign To (PIC)</label><select class="form-select" id="pic_${r}_${sIdx}_${i}" ${sec.isSuiteOnly ? 'disabled' : ''}>${depts.map(d => `<option value="${esc(d)}">${esc(d)}</option>`).join('')}</select></div>
                    </div>
                  </div>`;
                }).join('')}
              </div>`).join('')}
          </div>
        </div>

        <div class="d-grid gap-2 mt-4 mb-5">
          <button class="btn ${r < ROOMS_COUNT ? 'btn-primary' : 'btn-success'} btn-lg fw-bold room-save-next-btn" data-current-room="${r}">☁ Simpan Kamar ${r} & Kirim${r < ROOMS_COUNT ? ', lalu Lanjut' : ''}</button>
        </div>
      </div>`).join('');
  }

  // Tab 3: MOD Summary Report
  const VIP_CHECKS = ['Room blocking', 'Room checking', 'Double check VIP amenities', 'Checks on registration card', 'Escort guests to room', 'Second effort call'];
  const f = (key, label, type = 'text', col = 'col-sm-6') => ({ key, label, type, col });
  const SUM_TYPES = {
    welcome: { label: 'Mingle', fields: [f('guest', 'Name of guest'), f('company', 'Company'), f('stay', 'Period of stay'), f('room', 'Room Number'), f('comment', 'Comment', 'textarea', 'col-12')] },
    vip: { label: 'VIP', fields: [f('leader', 'Leader Standby'), f('time', 'Time', 'time'), f('guest', 'Name of guest'), f('company', 'Company'), f('stay', 'Period of stay'), f('eta', 'Estimation Time Arrival', 'time'), f('room', 'Room Number')], checks: true },
    incident: { label: 'Insiden', fields: [f('guest', 'Name of guest'), f('company', 'Company'), f('stay', 'Period of stay'), f('room', 'Room number'), f('summary', 'Summary', 'textarea', 'col-12')] }
  };
  let sumState = { info: {}, welcome: [], vip: [], incident: [] };
  function newSumEntry(t) { const e = {}; SUM_TYPES[t].fields.forEach(x => e[x.key] = ''); if (SUM_TYPES[t].checks) { e.checks = {}; VIP_CHECKS.forEach(c => e.checks[c] = { v: '', r: '' }); } return e; }
  function renderSummaryEntries() {
    Object.keys(SUM_TYPES).forEach(t => {
      const box = document.getElementById('list-' + t), T = SUM_TYPES[t];
      if (!sumState[t].length) { box.innerHTML = '<div class="text-muted small">Belum ada data. Tekan "+ Tambah".</div>'; return; }
      box.innerHTML = sumState[t].map((e, idx) => `
        <div class="entry">
          <div class="entry-title"><span>${T.label} #${idx + 1}</span><button class="btn btn-sm btn-outline-danger no-print" data-del="${t}:${idx}">Hapus</button></div>
          <div class="row g-2">${T.fields.map(x => `<div class="${x.col}"><label class="form-label">${x.label}</label>${x.type === 'textarea' ? `<textarea class="form-control" rows="3" data-t="${t}" data-i="${idx}" data-k="${x.key}">${esc(e[x.key])}</textarea>` : `<input type="${x.type}" class="form-control" data-t="${t}" data-i="${idx}" data-k="${x.key}" value="${esc(e[x.key])}">`}</div>`).join('')}</div>
          ${T.checks ? `<div class="mt-3">${VIP_CHECKS.map((c, ci) => `<div class="chk-row"><div class="chk-label">${c}</div><div class="btn-group"><input type="radio" class="btn-check" name="vc_${t}_${idx}_${ci}" id="vc_${idx}_${ci}_y" data-chk="${idx}|${c}|Y" ${e.checks[c].v === 'Y' ? 'checked' : ''}><label class="btn btn-outline-success" for="vc_${idx}_${ci}_y">Y</label><input type="radio" class="btn-check" name="vc_${t}_${idx}_${ci}" id="vc_${idx}_${ci}_n" data-chk="${idx}|${c}|N" ${e.checks[c].v === 'N' ? 'checked' : ''}><label class="btn btn-outline-danger" for="vc_${idx}_${ci}_n">N</label></div><input type="text" class="form-control form-control-sm chk-remarks" placeholder="Remarks" data-rem="${idx}|${c}" value="${esc(e.checks[c].r)}"></div>`).join('')}</div>` : ''}
        </div>`).join('');
    });
  }

  // ===== Simpan per Section / per Kamar: langsung ke Drive, Sheets & email PIC =====
  const sentSignatures = {};

  async function readPhoto(inputId) {
    const inp = document.getElementById(inputId);
    const file = inp && inp.files[0];
    if (!file) return '';
    const data = await compressImageFile(file);
    if (!data) throw new Error('Foto tidak bisa dibaca. Gunakan format JPG atau PNG.');
    return data;
  }

  // true = boleh lanjut ke section/kamar berikutnya
  async function sendPart(key, label, fnName, buildPayload, btn) {
    btn.disabled = true;
    showLoader(`Menyimpan ${label} & mengirim email PIC...`);
    try {
      const payload = await buildPayload();
      const signature = JSON.stringify(payload);
      if (sentSignatures[key] === signature) return true; // tidak berubah, tidak dikirim ulang
      if (sentSignatures[key] && !confirm(`${label} sudah pernah dikirim. Kirim ulang akan membuat data dan tiket baru. Lanjutkan?`)) return false;
      const res = await runGAS(fnName, payload);
      if (!res || !res.success) throw new Error((res && res.message) || 'Server tidak merespons.');
      sentSignatures[key] = signature;
      hideLoader();
      alert(res.message);
      refreshTicketsOnly();
      return true;
    } catch (err) {
      alert(`${label} gagal disimpan: ${err.message}`);
      return false;
    } finally {
      hideLoader();
      btn.disabled = false;
    }
  }

  // Hanya memperbarui angka tiket, supaya isian section/kamar lain tidak terhapus
  async function refreshTicketsOnly() {
    try {
      const data = await runGAS('getInitialAppData');
      if (data && data.dashboard) { appState.dashboard = data.dashboard; updateOpenTicketBadge(); }
    } catch (e) {}
  }

  async function saveAreaSection(idx, btn) {
    const sec = areaConfig[idx];
    const date = document.getElementById('inspectionDate').value, modName = document.getElementById('modName').value.trim(), shift = document.getElementById('areaShift').value;
    if (!date || !modName) return alert('Isi Tanggal dan Nama MOD.');
    const ok = await sendPart(`area|${date}|${sec.id}`, `Section ${sec.name}`, 'submitAreaInspection', async () => {
      const items = [];
      for (const it of sec.items) {
        const a = ansArea(it.id);
        const photoBase64 = a.s === 'NotOK' ? await readPhoto('areaPhoto_' + it.id) : '';
        items.push({ section: sec.name, itemName: it.name, status: a.s, remarks: a.remarks, pic: a.pic, photoBase64 });
      }
      return { date, modName, shift, label: sec.name, items };
    }, btn);
    if (ok && idx < areaConfig.length - 1) { new bootstrap.Tab(document.getElementById('tab_' + areaConfig[idx + 1].id)).show(); window.scrollTo(0, 0); }
  }

  async function saveRoom(r, btn) {
    const date = document.getElementById('roomInspectionDate').value, modName = document.getElementById('roomModName').value.trim(), shift = document.getElementById('roomShift').value;
    if (!date || !modName) return alert('Isi Tanggal dan Nama MOD.');
    const isFull = document.getElementById(`full_${r}`).checked;
    const roomNumber = isFull ? '' : document.getElementById(`roomNumber_${r}`).value.trim();
    if (!isFull && !roomNumber) return alert(`Isi Nomor Kamar ${r}.`);
    const roomType = isFull ? '' : document.getElementById(`roomType_${r}`).value;
    const label = isFull ? `Kamar ${r} (FULL)` : `Kamar ${roomNumber}`;
    const ok = await sendPart(`room|${date}|${r}`, label, 'submitRoomInspection', async () => {
      const items = [];
      for (let sIdx = 0; !isFull && sIdx < ROOM_SECTIONS.length; sIdx++) {
        const sec = ROOM_SECTIONS[sIdx];
        if (sec.isSuiteOnly && roomType !== 'Suite Room') continue;
        for (let i = 0; i < sec.items.length; i++) {
          const itObj = sec.items[i];
          const st = (document.querySelector(`input[name="status_${r}_${sIdx}_${i}"]:checked`) || {}).value || 'OK';
          items.push({
            section: sec.title,
            itemName: itObj.fullName || itObj.label,
            status: st,
            remarks: document.getElementById(`remarks_${r}_${sIdx}_${i}`).value,
            pic: document.getElementById(`pic_${r}_${sIdx}_${i}`).value,
            photoBase64: st === 'NotOK' ? await readPhoto(`photo_${r}_${sIdx}_${i}`) : ''
          });
        }
      }
      const roomPhotoBase64 = isFull ? '' : await readPhoto(`roomPhoto_${r}`);
      return { date, modName, shift, label, rooms: [{ slot: r, roomNumber, roomType, isFull, roomPhotoBase64, items }] };
    }, btn);
    if (ok && r < ROOMS_COUNT) { new bootstrap.Tab(document.getElementById(`room${r + 1}-tab`)).show(); window.scrollTo(0, 0); }
  }

  // Global Click Delegation
  document.addEventListener('click', async e => {
    const aBtn = e.target.closest('.area-save-next-btn');
    if (aBtn) { await saveAreaSection(+aBtn.dataset.idx, aBtn); return; }

    const rBtn = e.target.closest('.room-save-next-btn');
    if (rBtn) { await saveRoom(+rBtn.dataset.currentRoom, rBtn); return; }

    const addBtn = e.target.closest('[data-add]');
    if (addBtn) { sumState[addBtn.dataset.add].push(newSumEntry(addBtn.dataset.add)); renderSummaryEntries(); return; }

    const delBtn = e.target.closest('[data-del]');
    if (delBtn) { const [t, i] = delBtn.dataset.del.split(':'); sumState[t].splice(i, 1); renderSummaryEntries(); return; }
  });

  document.getElementById('btnPrint').onclick = () => window.print();
  document.getElementById('btnReset').onclick = () => { sumState = { info: {}, welcome: [newSumEntry('welcome')], vip: [], incident: [] }; document.querySelectorAll('[data-info]').forEach(el => el.value = ''); renderSummaryEntries(); };
  document.getElementById('btnSubmitSummaryCloud').onclick = async () => {
    const date = document.getElementById('reportDate').value, modName = document.getElementById('sumModName').value.trim(), shift = document.getElementById('sumShift').value;
    if (!date || !modName) return alert('Isi MOD In charge dan Date.');
    showLoader('Menyimpan MOD Summary Report...');
    const res = await runGAS('submitGuestSummary', { date, modName, shift, info: sumState.info, welcome: sumState.welcome, vip: sumState.vip, incident: sumState.incident });
    hideLoader(); alert((res && res.message) || 'Berhasil disimpan!'); await refreshAllFromBackend();
  };

  function updateOpenTicketBadge() {
    const openT = (appState.dashboard.tickets || []).filter(t => t.status !== 'RESOLVED');
    const badge = document.getElementById('badgeOpenTickets');
    if (badge) badge.textContent = openT.length;
  }

  // Boot & Backend Sync
  async function refreshAllFromBackend() {
    if (!isGAS()) { updateOpenTicketBadge(); return; }
    const data = await runGAS('getInitialAppData');
    if (data) {
      if (data.pics && data.pics.length) appState.pics = data.pics;
      if (data.areaConfig && data.areaConfig.length) areaConfig = data.areaConfig;
      if (data.dashboard) appState.dashboard = data.dashboard;
    }
    renderAreaChecklist();
    renderRoomChecklist();
    updateOpenTicketBadge();
  }

  async function bootApp() {
    const t = new Date(); t.setMinutes(t.getMinutes() - t.getTimezoneOffset());
    const dStr = t.toISOString().slice(0, 10);
    ['inspectionDate', 'roomInspectionDate', 'reportDate'].forEach(id => document.getElementById(id).value = dStr);
    sumState.welcome = [newSumEntry('welcome')];
    renderSummaryEntries();
    renderAreaChecklist(); renderRoomChecklist();

    await loadLoginData();

    const sess = MOD_AUTH.get();
    if (!sess) return;
    if ((window.SERVER_INIT || {}).initialPage === 'workspace' && sess.modules.includes('mod')) { await openTask('mod'); return; }
    if (wantedTask && sess.modules.includes(wantedTask)) { await openTask(wantedTask); return; }
    showMenu(sess);
  }

  bootApp();
})();
