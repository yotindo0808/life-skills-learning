/**
 * 小星球連線中｜雲端同步後端（Google Apps Script）
 *
 * 用途：每位學生的 iPad 把作答紀錄與目前進度傳到老師自己的 Google 試算表。老師直接打開試算表看紀錄。
 * 資料不經過其他伺服器。這份程式碼本身不含任何金鑰或個資；學生名字和金鑰只存在試算表的「學生名單」分頁。
 *
 * 第一次設定（只要做一次）：
 * 1. 新增一個 Google 試算表 → 擴充功能 → Apps Script，把這份程式碼整個貼上，存檔。
 * 2. 上方函式選單選「setup」→ 執行 → 依畫面授權。
 * 3. 部署 → 新增部署作業 → 類型選「網頁應用程式」：執行身分「我」，存取權「所有人」→ 部署，複製網頁應用程式網址。
 * 4. 把網址填進網站的 daji-config.js。
 *
 * 新增學生：
 * 1. 在「學生名單」分頁新的一列，「名字」欄填學生名字或暱稱（其他欄留白）。
 * 2. 執行「setup」。程式會補上代號和金鑰，並在執行紀錄列出每位學生的連結。
 * 3. 用那位學生的 iPad 打開他的連結一次，之後作答就會記在他名下。連結等於學生的通行證，只傳給那台 iPad。
 *
 * 教師密碼：在「設定」分頁的 B1 格（4 位數字）。只有你能改；改了以後，各台 iPad 下次按「老師」就用新密碼。
 *   第一次執行 setup 會先放一組隨機密碼，可以直接改成你要的。
 *
 * 看紀錄：「作答紀錄」分頁每一列的「學生」欄是代號；「目前進度」分頁每位學生一列。
 *
 * 從舊版（只有一位學生）升級：
 * 1. 把這份程式碼整個貼上取代舊的，存檔，執行一次「setup」。
 *    原本的學生會變成「學生名單」的第一位（代號 s1），原本的學生連結照樣能用。可以在「名字」欄填上他的名字。
 * 2. 部署 → 管理部署作業 → 鉛筆 → 版本選「新版本」→ 部署。網址不變。
 * 舊的「老師指令」分頁已經不用，可以留著或刪掉。
 */

const SITE = 'https://yotindo0808.github.io/life-skills-learning/';
const SH = { ev: '作答紀錄', st: '目前進度', stu: '學生名單', cfg: '設定' };
const HEAD = {
  '作答紀錄': ['收到時間', '裝置時間', '課次', '步驟', '任務', '動作', '內容', '學生'],
  '目前進度': ['更新時間', '課次', '第幾步', '步驟名稱', '詳細（JSON）', '學生'],
  '學生名單': ['代號', '名字', '學生金鑰', '建立時間']
};

function setup() {
  const p = PropertiesService.getScriptProperties();
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(HEAD).forEach(function (name) {
    let sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) { sh.appendRow(HEAD[name]); sh.setFrozenRows(1); return; }
    /* 舊版的分頁少了「學生」欄：補上標題 */
    const want = HEAD[name];
    const have = sh.getRange(1, 1, 1, Math.max(sh.getLastColumn(), 1)).getValues()[0];
    for (let i = 0; i < want.length; i++) if (!have[i]) sh.getRange(1, i + 1).setValue(want[i]);
  });
  /* 教師密碼：設定分頁 B1，用文字格式才不會吃掉開頭的 0 */
  let cfg = ss.getSheetByName(SH.cfg);
  if (!cfg) cfg = ss.insertSheet(SH.cfg);
  cfg.getRange('A1').setValue('教師密碼（4 位數字）');
  cfg.getRange('B1').setNumberFormat('@');
  if (!String(cfg.getRange('B1').getValue()).trim()) cfg.getRange('B1').setValue(String(Math.floor(Math.random() * 10000)).padStart(4, '0'));
  cfg.getRange('A2').setValue('改密碼：直接改 B1 的數字。各台 iPad 下次按「老師」就要用新密碼。');
  const stu = ss.getSheetByName(SH.stu);
  /* 舊版只有一組學生金鑰：搬進學生名單當第一位，原本的學生連結照樣能用 */
  const old = p.getProperty('STUDENT_KEY');
  if (old && !students_().some(function (s) { return s.key === old; })) {
    stu.appendRow(['s1', '', old, new Date()]);
    const st = ss.getSheetByName(SH.st);
    if (st.getLastRow() >= 2 && !st.getRange(2, 6).getValue()) st.getRange(2, 6).setValue('s1');
  }
  /* 老師新填的學生：補上代號、金鑰、建立時間 */
  if (stu.getLastRow() >= 2) {
    const rows = stu.getRange(2, 1, stu.getLastRow() - 1, 4).getValues();
    const used = rows.map(function (r) { return String(r[0]); });
    rows.forEach(function (r, i) {
      if (!r[1] && !r[0] && !r[2]) return;           // 空白列
      if (r[0] && r[2]) return;                       // 已經完整
      let id = String(r[0] || '');
      if (!id) { let n = 1; while (used.indexOf('s' + n) >= 0) n++; id = 's' + n; used.push(id); }
      stu.getRange(i + 2, 1, 1, 4).setValues([[id, r[1], r[2] || Utilities.getUuid().replace(/-/g, ''), r[3] || new Date()]]);
    });
  }
  showKeys();
}

/* 在執行紀錄列出教師密碼和每位學生的連結 */
function showKeys() {
  const pin = teacherPin_();
  Logger.log('教師密碼：' + (pin || '（還沒設定）') + (pin && !/^\d{4}$/.test(pin) ? '　← 要是 4 位數字，iPad 上的數字鍵才能輸入' : ''));
  const list = students_();
  if (!list.length) Logger.log('學生名單還是空的：在「學生名單」分頁的「名字」欄填上學生，再執行一次 setup。');
  list.forEach(function (s) { Logger.log(s.id + (s.name ? '（' + s.name + '）' : '') + '：' + SITE + '?s=' + s.key); });
}

/* 學生名單：[{ id, name, key }] */
function students_() {
  const sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.stu);
  if (!sh || sh.getLastRow() < 2) return [];
  return sh.getRange(2, 1, sh.getLastRow() - 1, 3).getValues()
    .filter(function (r) { return r[0] && r[2]; })
    .map(function (r) { return { id: String(r[0]), name: String(r[1] || '').trim(), key: String(r[2]) }; });
}

function teacherPin_() {
  const cfg = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SH.cfg);
  return cfg ? String(cfg.getRange('B1').getValue()).trim() : '';
}

/* 確認教師密碼；10 分鐘內錯 10 次就先暫停，避免被一直猜 */
function checkPin_(pin) {
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('pinfail') || 0);
  if (fails >= 10) return { ok: false, err: '錯太多次了，請 10 分鐘後再試' };
  const want = teacherPin_();
  if (want && String(pin || '') === want) return { ok: true };
  cache.put('pinfail', String(fails + 1), 600);
  return { ok: false, err: want ? '密碼不對，請再試一次' : '後台還沒設定教師密碼' };
}

function doGet() { return out({ ok: true, msg: '小星球連線中後端運作中' }); }

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return out({ ok: false, err: '格式錯誤' }); }
  if (b.action === 'pin') return out(checkPin_(b.pin));
  if (b.action !== 'push') return out({ ok: false, err: '不認得的動作' });
  const lock = LockService.getScriptLock();
  try { lock.waitLock(8000); } catch (err) { return out({ ok: false, err: '忙碌中，稍後再試' }); }
  try {
    const find = function () { return b.key ? students_().filter(function (s) { return s.key === b.key; })[0] : null; };
    let me = find();
    /* 升級後還沒執行 setup：原本那位學生連上來時自動搬進學生名單 */
    if (!me && b.key && b.key === PropertiesService.getScriptProperties().getProperty('STUDENT_KEY')) { setup(); me = find(); }
    if (!me) return out({ ok: false, err: '學生金鑰不對' });
    return out(push(b, me));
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

/* 學生：上傳作答紀錄與目前進度 */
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
  /* 沒有老師遙控了：不再傳指令，cmds 一律是空的（學生端程式照舊能讀） */
  return { ok: true, cmds: [], maxCmd: 0, name: me.name };
}

function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
