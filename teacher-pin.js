/* 小星球連線中｜教師密碼
 * 教師密碼只在後台（老師的 Google 試算表「設定」分頁）設定與修改，iPad 上不能自己設。
 * 按「老師」輸入密碼時，向後台確認；確認過的密碼在這台 iPad 只留一個雜湊值，沒網路時用它比對。
 */
window.DajiPin = (function () {
  try { localStorage.removeItem('daji-pin'); } catch (e) {}   // 舊版存在 iPad 上的密碼，不再使用
  let msg = '';
  async function sha(t) {
    try {
      const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('xqq-pin:' + t));
      return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
    } catch (e) { return ''; }
  }
  const get = k => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } };
  async function check(pin) {
    const API = (window.DAJI_CONFIG || {}).api || '';
    if (!API) { msg = '網站還沒設定後台，沒辦法確認教師密碼。'; return false; }
    try {
      const r = await fetch(API, { method: 'POST', body: JSON.stringify({ action: 'pin', pin: String(pin) }) });
      const j = await r.json();
      if (j.ok) { const h = await sha(pin); if (h) try { localStorage.setItem('daji-pin-hash', h); } catch (e) {} return true; }
      msg = j.err || '密碼不對，請再試一次';
      return false;
    } catch (e) {
      /* 連不上後台：用上次確認過的密碼比對 */
      const h = get('daji-pin-hash');
      if (h && h === await sha(pin)) return true;
      msg = h ? '密碼不對，請再試一次' : '要連上網路，才能確認教師密碼。';
      return false;
    }
  }
  return { check, get msg() { return msg; } };
})();
