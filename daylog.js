/* 小星球連線中｜練習日曆紀錄：每完成一題，記下「哪一天、哪個練習區、做了幾題、一次就對幾題」。只存在這台 iPad。 */
window.DajiDay = (function () {
  const K = 'daji-days';
  const z = n => String(n).padStart(2, '0');
  function today() { const d = new Date(); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; }
  function get() { try { return JSON.parse(localStorage.getItem(K) || '{}') || {}; } catch (e) { return {}; } }
  function mark(area, info) {
    const d = get(), t = today();
    d[t] = d[t] || {};
    const a = d[t][area] = d[t][area] || { n: 0, first: 0 };
    a.n++; if (info && info.first) a.first++;
    try { localStorage.setItem(K, JSON.stringify(d)); } catch (e) {}
  }
  return { mark, get, today };
})();
