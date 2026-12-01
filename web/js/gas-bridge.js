// Pengganti google.script.run: permintaan dikirim ke Apps Script lewat fetch (doPost).
(() => {
  'use strict';
  const q = new URLSearchParams(location.search);
  const page = (q.get('page') || '').toLowerCase();
  const ticket = q.get('ticket') || '';

  // Link gaya lama (?page=admin / ?page=followup) diarahkan ke halaman yang benar
  if ((page === 'admin' || page === 'followup') && !location.pathname.startsWith('/' + page)) {
    location.replace('/' + page + (ticket ? '?ticket=' + encodeURIComponent(ticket) : ''));
  }
  const KEY = 'MOD_Active_Session_v1';
  const ticketKey = q.get('k') || '';
  const auth = window.MOD_AUTH = {
    ticketKey,
    get() { try { const v = JSON.parse(localStorage.getItem(KEY)); return v && v.token ? v : null; } catch (e) { return null; } },
    set(v) { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch (e) {} },
    clear() { try { localStorage.removeItem(KEY); } catch (e) {} },
    has(...mods) { const v = auth.get(); return !!v && mods.some(m => (v.modules || []).includes(m)); },
    toLogin(task) { location.replace('/' + (task ? '?tugas=' + task : '')); },
    async logout() { try { if (auth.get()) await call('logout', []); } catch (e) {} auth.clear(); location.href = '/'; }
  };
  window.SERVER_INIT = { initialPage: page || 'login', initialTicket: ticket, webAppUrl: '' };

  async function call(fn, args) {
    const url = (window.MOD_CONFIG && window.MOD_CONFIG.GAS_URL) || '';
    if (!/^https:\/\/script\.google\.com\/.+\/exec$/.test(url)) throw new Error('GAS_URL di js/config.js belum diisi dengan benar.');
    let data;
    try {
      // Body string dikirim sebagai text/plain, sehingga tidak butuh preflight CORS
      const res = await fetch(url, { method: 'POST', body: JSON.stringify({ fn, args, token: (auth.get() || {}).token || '', key: ticketKey }) });
      data = await res.json();
    } catch (e) {
      throw new Error('Tidak bisa terhubung ke server. Cek internet dan akses Web App (harus "Anyone").');
    }
    if (!data.ok) {
      if (data.code === 'AUTH' && location.pathname !== '/') {
        auth.clear();
        alert(data.error);
        auth.toLogin(location.pathname.slice(1) === 'admin' ? 'mod' : location.pathname.slice(1));
      }
      const err = new Error(data.error);
      err.code = data.code;
      throw err;
    }
    if (data.result) delete data.result.webAppUrl; // link website tidak boleh balik ke Apps Script
    return data.result;
  }

  const runner = (onOk, onFail) => new Proxy({}, {
    get(_, name) {
      if (name === 'withSuccessHandler') return fn => runner(fn, onFail);
      if (name === 'withFailureHandler') return fn => runner(onOk, fn);
      return (...args) => { call(name, args).then(r => onOk && onOk(r), e => onFail && onFail(e)); };
    }
  });
  window.google = { script: { get run() { return runner(); } } };

  // Jika ada error yang tidak tertangani, jangan biarkan layar loading menggantung
  window.addEventListener('unhandledrejection', e => {
    const loader = document.getElementById('globalLoader');
    if (loader) loader.classList.remove('show');
    alert((e.reason && e.reason.message) || 'Terjadi kesalahan.');
  });
})();
