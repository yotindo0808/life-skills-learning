/**
 * 小星球連線中｜雲端同步後端（Google Apps Script）
 *
 * 用途：每位學生的 iPad 把作答紀錄與目前進度傳上來；老師在自己的手機或電腦選學生查看，並送出指令（跳題、放行、暫停）。
 * 資料存在老師自己的 Google 試算表，不經過其他伺服器。這份程式碼本身不含任何金鑰或個資。
 * 學生名字和金鑰只存在試算表的「學生名單」分頁，不會放進公開的網站程式碼。
 *
 * 第一次設定（只要做一次）：
 * 1. 新增一個 Google 試算表 → 擴充功能 → Apps Script，把這份程式碼整個貼上，存檔。
 * 2. 上方函式選單選「setup」→ 執行 → 依畫面授權。執行紀錄會顯示「老師密碼」。
 * 3. 部署 → 新增部署作業 → 類型選「網頁應用程式」：執行身分「我」，存取權「所有人」→ 部署，複製網頁應用程式網址。
 * 4. 把網址填進網站的 daji-config.js。學生用老師遙控頁的「新增學生」建立，每位學生會拿到自己的連結。
 *
 * 從舊版（只有一位學生）升級：
 * 1. 把這份程式碼整個貼上取代舊的，存檔。
 * 2. 執行一次「setup」：原本的學生會變成「學生名單」的第一位（代號 s1），原本的學生連結照樣能用。
 *    可以直接在「學生名單」分頁的「名字」欄填上他的名字。
 * 3. 部署 → 管理部署作業 → 鉛筆 → 版本選「新版本」→ 部署。網址不變。
 *
 * 忘記密碼或金鑰：執行 showKeys。要換老師密碼：執行 resetTeacherKey（老師遙控頁要重新登入）。
 */

const SH = { ev: '作答紀錄', st: '目前進度', cmd: '老師指令', stu: '學生名單' };
const HEAD = {
  '作答紀錄': ['收到時間', '裝置時間', '課次', '步驟', '任務', '動作', '內容', '學生'],
  '目前進度': ['更新時間', '課次', '第幾步', '步驟名稱', '詳細（JSON）', '學生'],
  '老師指令': ['編號', '時間', '指令', '參數（JSON）', '學生'],
  '學生名單': ['代號', '名字', '學生金鑰', '建立時間']
};

function setup() {
  const p = PropertiesService.getScriptProperties();
  if (!p.getProperty('TEACHER_KEY')) p.setProperty('TEACHER_KEY', Utilities.getUuid().replace(/-/g, '').slice(0, 10));
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(HEAD).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) { sh.appendRow(HEAD[name]); sh.setFrozenRows(1); return; }
    /* 舊版的分頁少了「學生」欄：補上標題 */
    const want = HEAD[name];
    const n = Math.max(sh.getLastColumn(), 1);
    const have = sh.getRange(1, 1, 1, n).getValues()[0];
    for (let i = 0; i < want.length; i++) if (!have[i]) sh.getRange(1, i + 1).setValue(want[i]);
  });
  /* 舊版只有一組學生金鑰：搬進學生名單當第一位，原本的學生連結照樣能用 */
  const old = p.getProperty('STUDENT_KEY');
  if (old && !students_().some(function (s) { return s.key === old; })) {
    ss.getSheetByName(SH.stu).appendRow(['s1', '', old, new Date()]);
    const st = ss.getSheetByName(SH.st);
    if (st.getLastRow() >= 2 && !st.getRange(2, 6).getValue()) st.getRange(2, 6).setValue('s1');
  }
  showKeys();
}

function showKeys() {
  Logger.log('老師密碼：' + PropertiesService.getScriptProperties().getProperty('TEACHER_KEY'));
  students_().forEach(function (s) { Logger.log('學生 ' + s.id + (s.name ? '（' + s.name + '）' : '') + ' 的金鑰：' + s.key); });
}

function resetTeacherKey() {
  PropertiesService.getScriptProperties().deleteProperty('TEACHER_KEY');
  setup();
}

/* 學生名單：[{ id, name, key }] */
function students_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.stu);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues()
    .filter(function (r) { return r[0] && r[2]; })
    .map(function (r) { return { id: String(r[0]), name: String(r[1] || '').trim(), key: String(r[2]) }; });
}

function doGet() { return out({ ok: true, msg: '小星球連線中後端運作中' }); }

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, err: '格式錯誤' }); }
  const p = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  try { lock.waitLock(8000); } catch (err) { return out({ ok: false, err: '忙碌中，稍後再試' }); }
  try {
    if (b.action === 'push') {
      const find = function () { return b.key ? students_().filter(function (s) { return s.key === b.key; })[0] : null; };
      let me = find();
      /* 升級後還沒執行 setup：原本那位學生連上來時自動搬進學生名單 */
      if (!me && b.key && b.key === p.getProperty('STUDENT_KEY')) { setup(); me = find(); }
      if (!me) return out({ ok: false, err: '學生金鑰不對' });
      return out(push(b, me));
    }
    if (['status', 'cmd', 'addStudent'].indexOf(b.action) >= 0) {
      if (!b.tkey || b.tkey !== p.getProperty('TEACHER_KEY')) return out({ ok: false, err: '老師密碼不對' });
      /* 升級後還沒執行 setup：先補上學生名單與欄位 */
      if (!SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.stu)) setup();
      if (b.action === 'addStudent') return out(addStudent(b));
      const list = students_();
      const sid = list.some(function (s) { return s.id === b.student; }) ? b.student : (list[0] ? list[0].id : '');
      return out(b.action === 'status' ? status(b, sid, list) : cmd(b, sid));
    }
    return out({ ok: false, err: '不認得的動作' });
  } finally { lock.releaseLock(); }
}

/* 進度表裡這位學生的那一列（沒有就是 0） */
function stateRow_(st, sid) {
  const last = st.getLastRow();
  if (last < 2 || !sid) return 0;
  const ids = st.getRange(2, 6, last - 1, 1).getValues();
  for (let i = 0; i < ids.length; i++) if (String(ids[i][0]) === sid) return i + 2;
  return 0;
}

/* 學生：上傳紀錄與進度，順便取回老師給他的新指令 */
function push(b, me) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const now = new Date();
  const evs = (b.events || []).slice(0, 200);
  if (evs.length) {
    const rows = evs.map(function (x) {
      return [now, String(x.ts || ''), String(x.lesson || ''), String(x.step || ''), String(x.task || ''), String(x.type || ''), JSON.stringify(x.data || {}).slice(0, 4000), me.id];
    });
    const ev = ss.getSheetByName(SH.ev);
    ev.getRange(ev.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
  }
  if (b.state) {
    const st = ss.getSheetByName(SH.st);
    const s = b.state;
    const row = stateRow_(st, me.id) || st.getLastRow() + 1;
    st.getRange(row, 1, 1, 6).setValues([[now, String(s.lesson || ''), Number(s.cur || 0), String(s.title || ''), JSON.stringify(s).slice(0, 45000), me.id]]);
  }
  const cs = ss.getSheetByName(SH.cmd);
  const maxId = Math.max(0, cs.getLastRow() - 1);
  const since = Number(b.lastCmd);
  if (!(since >= 0)) return { ok: true, cmds: [], maxCmd: maxId, name: me.name };   // 第一次連線：不重播舊指令
  const cmds = [];
  if (maxId > since) {
    cs.getRange(since + 2, 1, maxId - since, 5).getValues().forEach(function (r) {
      if (String(r[4]) === me.id) cmds.push({ id: Number(r[0]), type: String(r[2]), arg: safe(r[3]) });
    });
  }
  return { ok: true, cmds: cmds, maxCmd: maxId, name: me.name };
}

/* 老師：查看一位學生的目前進度與新的作答紀錄 */
function status(b, sid, list) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const st = ss.getSheetByName(SH.st);
  let state = null, updated = null;
  const row = stateRow_(st, sid);
  if (row) {
    const r = st.getRange(row, 1, 1, 5).getValues()[0];
    updated = r[0] ? new Date(r[0]).getTime() : null;
    state = safe(r[4]);
  }
  const ev = ss.getSheetByName(SH.ev);
  const last = ev.getLastRow();
  let since = Number(b.since);
  if (!(since >= 1)) since = Math.max(1, last - 300);
  const rows = [];
  if (last > since) {
    const from = Math.max(since + 1, last - 499);
    ev.getRange(from, 1, last - from + 1, 8).getValues().forEach(function (r) {
      if (String(r[7]) !== sid) return;
      rows.push({ ts: String(r[1]), lesson: String(r[2]), step: String(r[3]), task: String(r[4]), type: String(r[5]), data: safe(r[6]) });
    });
  }
  return {
    ok: true, now: Date.now(), updated: updated, state: state, events: rows.slice(-200), since: last, student: sid,
    students: list.map(function (s) { return { id: s.id, name: s.name }; })
  };
}

/* 老師：送出指令給一位學生（jump / next / prev / pass / pause / resume / mark） */
function cmd(b, sid) {
  const ok = ['jump', 'next', 'prev', 'pass', 'pause', 'resume', 'mark'];
  if (!b.cmd || ok.indexOf(b.cmd.type) < 0) return { ok: false, err: '不認得的指令' };
  if (!sid) return { ok: false, err: '還沒有學生' };
  const cs = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.cmd);
  const id = cs.getLastRow();   // 標題列之後的列數 = 編號
  cs.appendRow([id, new Date(), b.cmd.type, JSON.stringify(b.cmd.arg || {}), sid]);
  return { ok: true, id: id };
}

/* 老師：新增一位學生，回傳他的金鑰（給學生 iPad 開的連結用） */
function addStudent(b) {
  const name = String(b.name || '').trim().slice(0, 12);
  const used = students_().map(function (s) { return s.id; });
  let n = used.length + 1;
  while (used.indexOf('s' + n) >= 0) n++;
  const id = 's' + n, key = Utilities.getUuid().replace(/-/g, '');
  SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.stu).appendRow([id, name, key, new Date()]);
  return { ok: true, id: id, name: name, key: key };
}

function safe(s) { try { return JSON.parse(s); } catch (e) { return s; } }
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
