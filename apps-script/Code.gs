/**
 * 大吉學習站｜雲端同步後端（Google Apps Script）
 *
 * 用途：學生 iPad 把作答紀錄與目前進度傳上來；老師在自己的手機或電腦查看，並送出指令（跳題、放行、暫停）。
 * 資料存在老師自己的 Google 試算表，不經過其他伺服器。這份程式碼本身不含任何金鑰或個資。
 *
 * 設定方式（只要做一次）：
 * 1. 新增一個 Google 試算表 → 擴充功能 → Apps Script，把這份程式碼整個貼上，存檔。
 * 2. 上方函式選單選「setup」→ 執行 → 依畫面授權。執行紀錄會顯示「學生金鑰」與「老師密碼」。
 * 3. 部署 → 新增部署作業 → 類型選「網頁應用程式」：執行身分「我」，存取權「所有人」→ 部署，複製網頁應用程式網址。
 * 4. 把網址、學生金鑰、老師密碼交給網站設定。
 *
 * 忘記金鑰：再執行一次 showKeys。要換新金鑰：執行 resetKeys（舊的學生連結和老師登入都會失效）。
 */

const SH = { ev: '作答紀錄', st: '目前進度', cmd: '老師指令' };
const HEAD = {
  '作答紀錄': ['收到時間', '裝置時間', '課次', '步驟', '任務', '動作', '內容'],
  '目前進度': ['更新時間', '課次', '第幾步', '步驟名稱', '詳細（JSON）'],
  '老師指令': ['編號', '時間', '指令', '參數（JSON）']
};

function setup() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('STUDENT_KEY')) p.setProperty('STUDENT_KEY', Utilities.getUuid().replace(/-/g, ''));
  if (!p.getProperty('TEACHER_KEY')) p.setProperty('TEACHER_KEY', Utilities.getUuid().replace(/-/g, '').slice(0, 10));
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(HEAD).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) { sh.appendRow(HEAD[name]); sh.setFrozenRows(1); }
  });
  showKeys();
}

function showKeys() {
  const p = PropertiesService.getScriptProperties();
  Logger.log('學生金鑰：' + p.getProperty('STUDENT_KEY'));
  Logger.log('老師密碼：' + p.getProperty('TEACHER_KEY'));
}

function resetKeys() {
  const p = PropertiesService.getScriptProperties();
  p.deleteProperty('STUDENT_KEY'); p.deleteProperty('TEACHER_KEY');
  setup();
}

function doGet() { return out({ ok: true, msg: '大吉學習站後端運作中' }); }

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, err: '格式錯誤' }); }
  const p = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  try { lock.waitLock(8000); } catch (err) { return out({ ok: false, err: '忙碌中，稍後再試' }); }
  try {
    if (b.action === 'push') {
      if (!b.key || b.key !== p.getProperty('STUDENT_KEY')) return out({ ok: false, err: '學生金鑰不對' });
      return out(push(b));
    }
    if (b.action === 'status' || b.action === 'cmd') {
      if (!b.tkey || b.tkey !== p.getProperty('TEACHER_KEY')) return out({ ok: false, err: '老師密碼不對' });
      return out(b.action === 'status' ? status(b) : cmd(b));
    }
    return out({ ok: false, err: '不認得的動作' });
  } finally { lock.releaseLock(); }
}

/* 學生：上傳紀錄與進度，順便取回老師的新指令 */
function push(b) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  const evs = (b.events || []).slice(0, 200);
  if (evs.length) {
    const rows = evs.map(function (x) {
      return [now, String(x.ts || ''), String(x.lesson || ''), String(x.step || ''), String(x.task || ''), String(x.type || ''), JSON.stringify(x.data || {}).slice(0, 4000)];
    });
    const ev = ss.getSheetByName(SH.ev);
    ev.getRange(ev.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  }
  if (b.state) {
    const st = ss.getSheetByName(SH.st);
    const s = b.state;
    st.getRange(2, 1, 1, 5).setValues([[now, String(s.lesson || ''), Number(s.cur || 0), String(s.title || ''), JSON.stringify(s).slice(0, 45000)]]);
  }
  const cs = ss.getSheetByName(SH.cmd);
  const last = cs.getLastRow();
  const maxId = Math.max(0, last - 1);
  let since = Number(b.lastCmd);
  if (!(since >= 0)) return { ok: true, cmds: [], maxCmd: maxId };   // 第一次連線：不重播舊指令
  const cmds = [];
  if (maxId > since) {
    const vals = cs.getRange(since + 2, 1, maxId - since, 4).getValues();
    vals.forEach(function (r) { cmds.push({ id: Number(r[0]), type: String(r[2]), arg: safe(r[3]) }); });
  }
  return { ok: true, cmds: cmds, maxCmd: maxId };
}

/* 老師：查看目前進度與新的作答紀錄 */
function status(b) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const st = ss.getSheetByName(SH.st);
  let state = null, updated = null;
  if (st.getLastRow() >= 2) {
    const r = st.getRange(2, 1, 1, 5).getValues()[0];
    updated = r[0] ? new Date(r[0]).getTime() : null;
    state = safe(r[4]);
  }
  const ev = ss.getSheetByName(SH.ev);
  const last = ev.getLastRow();
  let since = Number(b.since);
  if (!(since >= 1)) since = Math.max(1, last - 60);
  const rows = [];
  if (last > since) {
    const from = Math.max(since + 1, last - 199);
    ev.getRange(from, 1, last - from + 1, 7).getValues().forEach(function (r) {
      rows.push({ ts: String(r[1]), lesson: String(r[2]), step: String(r[3]), task: String(r[4]), type: String(r[5]), data: safe(r[6]) });
    });
  }
  return { ok: true, now: Date.now(), updated: updated, state: state, events: rows, since: last };
}

/* 老師：送出指令（jump / next / prev / pass / pause / resume / mark） */
function cmd(b) {
  const ok = ['jump', 'next', 'prev', 'pass', 'pause', 'resume', 'mark'];
  if (!b.cmd || ok.indexOf(b.cmd.type) < 0) return { ok: false, err: '不認得的指令' };
  const cs = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.cmd);
  const id = cs.getLastRow();   // 標題列之後的列數 = 編號
  cs.appendRow([id, new Date(), b.cmd.type, JSON.stringify(b.cmd.arg || {})]);
  return { ok: true, id: id };
}

function safe(s) { try { return JSON.parse(s); } catch (e) { return s; } }
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
