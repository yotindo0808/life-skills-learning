/* 小星球連線中｜聲音回饋與 iPad 說話方式
 * 1. 回饋有聲音：畫面上出現新的回饋（答對、答錯、提示）時，先響一聲，再把那句話唸出來。
 * 2. iPad 改用鍵盤聽寫：iPad 的網頁語音辨識在同一頁只有第一次有效（老師 12/17 用語音測試頁實測）。
 *    所以在 iPad 上按藍色按鈕時，直接打開文字框和鍵盤，請他按鍵盤上的麥克風說；
 *    說完停 2 秒就自動送出，不用再按「送出」。
 */
(function () {
  const ua = navigator.userAgent;
  const IOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const ivs = /[\u{E0100}-\u{E01EF}]/gu;

  /* ---------- 提示音 ---------- */
  let ac = null;
  function ctx() {
    try { if (!ac) ac = new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) {}
    return ac;
  }
  document.addEventListener('touchend', ctx, { passive: true });
  document.addEventListener('click', ctx, true);
  function tone(freqs, dur, type) {
    const a = ctx(); if (!a) return;
    let t = a.currentTime + 0.02;
    freqs.forEach(f => {
      const o = a.createOscillator(), g = a.createGain();
      o.type = type || 'sine'; o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(a.destination); o.start(t); o.stop(t + dur + 0.02); t += dur * 0.85;
    });
  }
  const chime = good => good ? tone([660, 880, 1175], 0.16, 'triangle') : tone([392, 330], 0.22, 'sine');

  /* ---------- 回饋唸出來 ---------- */
  let voice = null;
  function pick() { try { const v = speechSynthesis.getVoices(); voice = v.find(x => /zh[-_]TW/i.test(x.lang)) || v.find(x => /zh/i.test(x.lang)) || null; } catch (e) {} }
  if (window.speechSynthesis) { pick(); try { speechSynthesis.addEventListener('voiceschanged', pick); } catch (e) {} }
  function say(t) {
    if (!window.speechSynthesis || !t) return;
    try { const u = new SpeechSynthesisUtterance(t); u.lang = 'zh-TW'; u.rate = (function () { try { return +localStorage.getItem('daji-rate') || 0.85; } catch (e) { return 0.85; } })(); if (voice) u.voice = voice; speechSynthesis.speak(u); } catch (e) {}
  }
  const dictating = () => { const a = document.activeElement; return !!(a && a.id === 'kbdIn'); };
  let last = '', timer = null;
  function scan() {
    const els = [...document.querySelectorAll('.msg')].filter(e => !e.closest('.panel,.modal,#banner') && e.offsetParent !== null);
    const el = els[els.length - 1];
    const text = el ? el.textContent.replace(ivs, '').trim() : '';
    if (!text) { last = ''; return; }
    if (text === last) return;
    last = text;
    if (dictating()) return;                 /* 他正在用鍵盤麥克風說話，不出聲 */
    chime(el.classList.contains('good'));
    setTimeout(() => {
      let busy = false; try { busy = speechSynthesis.speaking || speechSynthesis.pending; } catch (e) {}
      if (!busy && !dictating()) say(text);  /* 網頁本來就要唸的話（例如「答案是…」）就不重複 */
    }, 450);
  }
  function fixTips() {
    return;   /* 不再改提示文字（鍵盤聽寫模式已停用） */
    document.querySelectorAll('.sub').forEach(e => {
      if (/藍色按鈕沒反應的話|請點下面的格子，按鍵盤上的麥克風說/.test(e.textContent)) e.textContent = '按藍色按鈕，再按鍵盤上的 🎤 說。說完停一下，就會自動送出。';
    });
  }
  function watch() {
    new MutationObserver(() => { fixTips(); clearTimeout(timer); timer = setTimeout(scan, 120); })
      .observe(document.body, { childList: true, subtree: true, characterData: true });
  }
  if (document.body) watch(); else document.addEventListener('DOMContentLoaded', watch);

  /* ---------- iPad：鍵盤聽寫 ---------- */
  let auto = false, sendT = null, later = null;
  function hint(on) {
    let h = document.getElementById('dictHint');
    if (!h) {
      h = document.createElement('div'); h.id = 'dictHint';
      h.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:60;background:#2f5fa0;color:#fff;font-size:24px;padding:10px 22px;border-radius:16px;box-shadow:0 6px 20px rgba(0,0,0,.2);display:none;max-width:90vw;text-align:center';
      h.textContent = '按鍵盤上的 🎤 麥克風，說答案。說完停一下，就會自動送出。';
      document.body.appendChild(h);
    }
    h.style.display = on ? 'block' : 'none';
  }
  function send() {
    const i = document.getElementById('kbdIn');
    if (!i || !i.value.trim()) return;
    auto = false; hint(false);
    const b = document.querySelector('[data-kbd]');
    try { i.blur(); } catch (e) {}
    if (b) b.click();
  }
  document.addEventListener('input', e => {
    if (!e.target || e.target.id !== 'kbdIn' || !auto) return;
    clearTimeout(sendT); sendT = setTimeout(send, 2200);
  }, true);
  document.addEventListener('focusout', e => {
    if (!e.target || e.target.id !== 'kbdIn') return;
    setTimeout(() => {
      if (dictating()) return;
      hint(false);
      if (auto) send();   /* 用目前畫面上的文字框；已經送出的話會是空的，不會重複送 */
      auto = false;
      if (later) { const f = later; later = null; f(); }
    }, 300);
  }, true);

  window.DajiDict = {
    /* iPad 上一律用鍵盤聽寫 */
    /* 12/31 起停用：數學小站實測網頁語音辨識在他的 iPad 上可以連續使用，鍵盤聽寫反而會擋住畫面。
       改回所有頁面都跟數學小站一樣用網頁語音辨識；鍵盤只在辨識出錯時才出現。 */
    use() { return false; },
    start() {
      const i = document.getElementById('kbdIn'); if (!i) return false;
      try { speechSynthesis.cancel(); } catch (e) {}
      i.value = ''; auto = true; clearTimeout(sendT);
      i.focus(); try { i.click(); } catch (e) {}
      hint(true);
      return true;
    },
    /* 他正在文字框裡說話時，畫面先不要重畫（重畫會把鍵盤關掉） */
    holding() { return dictating(); },
    later(f) { later = f; }
  };
  window.DajiFB = { chime, say };
})();
