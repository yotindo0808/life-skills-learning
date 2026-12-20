/* 小星球連線中｜學生端雲端同步
 * - 學生連結帶 ?s=學生金鑰，第一次打開後記在這台 iPad，之後不用再帶。每位學生有自己的金鑰（試算表「學生名單」，執行 setup 產生連結）。
 * - 學生名單上有名字的話，這台 iPad 的學生名字會跟著名單（老師在「學生設定」改過就以那邊為準）。
 * - 每幾秒把新的作答紀錄與目前進度傳到老師的試算表。
 * - 沒網路時先存在 iPad，連上後補傳。沒有設定後端網址時完全不動作。
 */
window.DajiSync = (function () {
  const API = (window.DAJI_CONFIG || {}).api || '';
  const ls = {
    get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  };
  let held = false, ctrl = null;
  let key = '', getState = null, onCmd = null, queue = [], lastCmd = -1, busy = false, enabled = false, lastPush = 0, soonT = null, status = 'off';

  function init(opt) {
    getState = opt.getState; onCmd = opt.onCmd;
    try {
      const s = new URLSearchParams(location.search).get('s');
      if (s) {
        /* 換成另一位學生的連結：舊的指令編號和待傳紀錄不能帶過去 */
        if (s !== ls.get('daji-skey', '')) { try { localStorage.removeItem('daji-lastcmd'); localStorage.removeItem('daji-queue'); } catch (e) {} }
        ls.set('daji-skey', s); history.replaceState(null, '', location.pathname + location.hash);
      }
    } catch (e) {}
    key = ls.get('daji-skey', '');
    lastCmd = Number(ls.get('daji-lastcmd', '-1'));
    try { queue = JSON.parse(ls.get('daji-queue', '[]')) || []; } catch (e) { queue = []; }
    enabled = !!(API && key);
    setStatus(enabled ? 'wait' : 'off');
    if (!enabled) return;
    tick();
    setInterval(() => { if (!document.hidden) tick(); }, 3000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) tick(); });
  }
  function saveQueue() { ls.set('daji-queue', JSON.stringify(queue.slice(-500))); }
  function event(e) { if (!enabled) return; queue.push(e); if (queue.length > 500) queue = queue.slice(-500); saveQueue(); }
  function soon() {
    if (!enabled || held) return;
    clearTimeout(soonT);
    soonT = setTimeout(tick, Math.max(300, 1500 - (Date.now() - lastPush)));
  }
  /* 他按麥克風說話時，暫停所有連線（iPad 在說話時有網路連線，語音辨識會失靈） */
  function hold(on) {
    held = !!on; clearTimeout(hold._t);
    if (held) hold._t = setTimeout(() => hold(false), 60000);
    if (held) { clearTimeout(soonT); if (ctrl) { try { ctrl.abort(); } catch (e) {} } }
    else soon();
  }
  async function tick() {
    if (!enabled || busy || held) return;
    busy = true; lastPush = Date.now();
    const evs = queue.slice(0, 100);
    let state = null;
    try { state = getState ? getState() : null; } catch (e) {}
    try {
      ctrl = (window.AbortController ? new AbortController() : null);
      const r = await fetch(API, { method: 'POST', body: JSON.stringify({ action: 'push', key, events: evs, state, lastCmd }), signal: ctrl ? ctrl.signal : undefined });
      const j = await r.json();
      if (!j.ok) { setStatus('bad', j.err); busy = false; return; }
      queue.splice(0, evs.length); saveQueue();
      if (lastCmd < 0) lastCmd = Number(j.maxCmd) || 0;
      (j.cmds || []).forEach(c => { if (c.id > lastCmd) { lastCmd = c.id; try { onCmd && onCmd(c); } catch (e) {} } });
      ls.set('daji-lastcmd', String(lastCmd));
      /* 學生名單有名字、老師也沒有在這台 iPad 另外設定時，用名單上的名字 */
      if (j.name && ls.get('daji-name-local', '') !== '1' && ls.get('daji-name', '') !== j.name) ls.set('daji-name', String(j.name).slice(0, 12));
      setStatus('ok');
    } catch (e) { setStatus('wait'); }
    ctrl = null; busy = false;
  }
  function setStatus(s, msg) {
    status = s;
    const el = document.getElementById('syncDot');
    if (!el) return;
    el.dataset.s = s;
    el.title = { off: '沒有雲端同步', wait: '連線中', ok: '已連線', bad: '連線設定有問題：' + (msg || '') }[s];
  }
  return { init, event, soon, hold, push: tick, get status() { return status; }, get enabled() { return enabled; } };
})();
