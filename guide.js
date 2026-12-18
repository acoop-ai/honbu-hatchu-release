'use strict';
// テンチャク【惣菜】利用ガイド（v2.12）。言葉（本文）はログインの後に窓口（getGuide）から受け取る＝公開の画面に本文を置かない。
//   窓口は、ログインした人の役割（店舗の方／本部の方／管理者）に合う節だけを返す（ほかの役割の節の言葉は届かない）。
//   節 = { id, title, fig: 図の名前, figDef: 図の中身, steps: [{ h: 見出し, t: 補い }]（図の番号の丸 ①②… の説明・順番が番号）, items: [短い文], table: { head, rows }, forWho }
//   図は、窓口が figDef を付けた節だけに出す（流れの図の部品・写真の大きさと丸の位置。写真の中身は getGuideImages）。
//   窓口の文字は全部 textContent（HTML として入れない）。見出しの番号はここで振る（節を減らしても番号がずれない）。
//   型: 左に目次・右に本文・双方向に連動。移るときは滑らせて、着いた所を光らせる。
//   v2.13: 「ひとつ前に戻る」「TOPに戻る」は上の帯の中（目次・本文を送っても同じ所で押せる＝原則0）。待つ間は本文の場所の真ん中にハチ（ミツバチの部品）・
//          30 秒・通信の失敗は困り顔のハチと「もう一度読み込む」。いちばん下に節「待つ間のハチの絵」と、生成AIの明示の1行。
//   v2.17: 節「待つ間のハチの絵」の字も窓口の節（id 'bee'）から受け取る（公開の画面に字を置かない）。画面に残すのは場面の絵（BEE_PICS）と選ぶ釦の部品だけ。
//   v2.18: 図の中身（節の figDef）と写真も窓口から受け取る（公開の画面に guide-img・figs.js を置かない）。写真は近づいた節の分だけ getGuideImages で頼む。
(function () {
  // 窓口のアドレス（index.html の CONFIG.GAS_URL と同じ・tests/guide_test.js が同じかを確かめる）とログインの札の置き場（index.html と同じ）
  var GAS_URL = 'https://script.google.com/macros/s/AKfycbwhb1kd2Zp12nSdBiNo3Ac87TBLd8pjw2gYX6OVQEANfJcyzdIsmNIADWbjgE_xtn4/exec';
  var SESSION_STORE_KEY = 'honbu_hatchu_session_v1';
  var own = function (o, k) { return typeof k === 'string' && Object.prototype.hasOwnProperty.call(o, k); };
  var el = function (t, c, x) { var n = document.createElement(t); if (c) n.className = c; if (x !== undefined && x !== null) n.textContent = String(x); return n; };
  var status = document.getElementById('guide-status');
  var scroller = document.getElementById('guide-scroll');
  var toc = document.getElementById('guide-toc');
  var narrow = window.matchMedia('(max-width: 760px)');
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  // ------------------------------------------------------------ 図の中身（v2.18 から窓口の節の figDef）。流れの図＝部品の見本の字（画面と同じ）・写真＝大きさ・丸の位置・説明の字・印
  //   形の違う物は図なし（言葉だけ出す）。字は全部 textContent
  var NAME_RE = /^[a-z0-9-]{1,40}$/;
  var size = function (n) { return typeof n === 'number' && n % 1 === 0 && n > 0 && n <= 4000; };
  var pct = function (x) { return typeof x === 'number' && x >= 0 && x <= 100; };
  function figOf(name, d) {
    if (typeof name !== 'string' || !NAME_RE.test(name) || !d || typeof d !== 'object') return null;
    if (d.kind === 'flow' && Array.isArray(d.ui)) return { kind: 'flow', ui: d.ui.map(function (u) { return Array.isArray(u) && typeof u[0] === 'string' ? [u[0], typeof u[1] === 'string' ? u[1] : '', u[2] === true] : null; }) };
    if (d.kind === 'shot' && size(d.w) && size(d.h) && /^[0-9a-f]{8}$/.test(String(d.v))) {
      var marks = Array.isArray(d.marks) ? d.marks.filter(function (m) { return Array.isArray(m) && m.length === 6 && m.every(pct); }) : [];
      return { kind: 'shot', name: name, w: d.w, h: d.h, alt: typeof d.alt === 'string' ? d.alt : '', marks: marks, v: String(d.v) };
    }
    return null;
  }
  function ui(kind, text, primary) {
    switch (kind) {
      case 'btn': return el('span', 'gui-btn' + (primary ? ' is-primary' : ''), text);
      case 'file': case 'sheet': { var b = el('span', 'gui-file' + (kind === 'sheet' ? ' is-sheet' : '')); b.append(el('i', '', kind === 'sheet' ? '表' : 'X'), document.createTextNode(text)); return b; }
      case 'paper': { var p = el('span', 'gui-paper'); for (var i = 0; i < 5; i++) p.append(el('i')); return p; }
      case 'cells': { var c = el('span', 'gui-cells'); for (var j = 0; j < 8; j++) c.append(el('span')); return c; }
      default: return el('span', '', text);
    }
  }
  function num(n) { var c = el('span', 'gnum', n); c.setAttribute('aria-hidden', 'true'); return c; }
  function flowFig(f, steps) {
    var box = el('div', 'gflow');
    var list = el('ol', 'gflow-list');
    steps.forEach(function (s, i) {
      var li = el('li', 'gflow-step'); li.append(num(i + 1));
      var u = f.ui && f.ui[i]; if (u) { var w = el('span', 'gflow-ui'); w.setAttribute('aria-hidden', 'true'); w.append(ui(u[0], u[1], u[2])); li.append(w); }
      li.append(el('strong', '', s.h)); if (s.t) li.append(el('span', 'gflow-t', s.t));
      list.append(li);
    });
    box.append(list);
    return box;
  }
  // 写真＋番号の丸（丸の位置は％なので、どの大きさでもずれない）。丸か手順にさわると、同じ番号の枠が光る
  //   v2.18: 写真は窓口から後で届く。枠の大きさ（w・h の比）を先に決めた仮の枠を置き、届いたら同じ大きさの写真に替える（下の字がずれない）
  function shotFig(f) {
    var fig = el('figure', 'gshot'); fig.style.setProperty('--gw', f.w + 'px');
    var sc = el('div', 'gshot-scroll');
    var frame = el('div', 'gshot-frame is-wait');
    var ph = el('div', 'gshot-ph'); ph.style.aspectRatio = f.w + ' / ' + f.h; ph.setAttribute('role', 'img'); ph.setAttribute('aria-label', f.alt); ph.setAttribute('aria-busy', 'true');
    frame.append(ph);
    holdShot(f, frame, ph);   // 番号の丸と枠は、写真が出たときに置く（待つ間・読めないときは出さない）
    sc.append(frame); fig.append(sc);
    var cap = el('figcaption', 'gcap'); cap.append(el('span', '', '見本の写真（作り物のデータ）'));
    if (f.w > 640) {
      var z = el('button', 'gzoom', '大きく見る'); z.type = 'button'; z.setAttribute('aria-pressed', 'false');
      var setZoom = function (on) { fig.classList.toggle('is-zoom', on); z.textContent = on ? '画面の幅に戻す' : '大きく見る'; z.setAttribute('aria-pressed', String(on)); };
      z.addEventListener('click', function () { setZoom(!fig.classList.contains('is-zoom')); });
      // スマホの幅では、横に広い写真は縮めると字が読めない＝はじめから元の大きさ（写真の枠の中で横に送る）
      if (narrow.matches) setZoom(true);
      cap.append(z);
    }
    fig.append(cap);
    return fig;
  }
  // ------------------------------------------------------------ 写真（v2.18: ログインの後に窓口から受け取る・公開の画面に写真を置かない）
  //   近づいた節（上下 600px）の写真だけを、8 枚ずつ・同時に 2 本まで頼む。待つ間は枠の中にハチ（0.3 秒を超えたら部品が出す）・読めなければ枠の中に困り顔と「もう一度」。
  //   2 回目からは、この端末の覚え（Cache Storage・ログインの札の印つき）から出す＝窓口を呼ばない。ほかの札で覚えた物は使わずに消す。
  //   ログアウト・札の期限切れ・取り消しで覚えを消す（index.html も同じ名前を消す）。覚えが使えない端末は、ページを開いている間だけ覚える
  var IMG_CACHE = 'tenchaku-guide-img-v1';   // index.html の GUIDE_IMG_CACHE と同じ名前
  var IMG_BATCH = 8, IMG_LANES = 2, IMG_NEAR = '600px 0px', IMG_GIVEUP = 30000;
  var B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
  var shots = {};     // 名前 → { f: 図の中身, state: ''｜'look'（覚えを見ている）｜'net'（窓口に頼んだ）｜'done'｜'err', url, frames: [{ frame, ph, host, wait, near, painted }] }
  var memo = {};      // ページを開いている間の覚え（名前?v=印 → data: の URL）
  var secShot = typeof WeakMap === 'function' ? new WeakMap() : null;   // 節 → 写真の名前（見張る物）
  var queue = [], lanes = 0, sessTok = '', tagP = null, io = null, known = {};   // known＝いま受け取ったガイドの写真（名前 → 印）
  var imgStore = (function () { try { return window.isSecureContext && window.caches && typeof window.caches.open === 'function' ? window.caches : null; } catch (_) { return null; } })();
  var imgKey = function (n, v) { return new URL('__guide-img/' + n + '?v=' + v, location.href).href; };
  function tagOf() {   // ログインの札の印（SHA-256 の頭 16 字）。札そのものは覚えに書かない
    if (!tagP) tagP = Promise.resolve().then(function () {
      if (!sessTok || !(window.crypto && crypto.subtle)) return '';
      return crypto.subtle.digest('SHA-256', new TextEncoder().encode(sessTok)).then(function (d) { return Array.prototype.map.call(new Uint8Array(d).slice(0, 8), function (b) { return ('0' + b.toString(16)).slice(-2); }).join(''); });
    }).catch(function () { return ''; });
    return tagP;
  }
  // 上の写真をガイドの返事に入れてもらうか（imgFirst）: この端末の覚えに、いまの札で写真を入れた印（札の期限の時刻＝札そのものではない）が無いときだけ頼む
  var IMG_FIRST = 2, IMG_MARK = 'tenchaku_gimg_e';   // index.html の dropGuideImages_ も同じ印を消す
  var sessE = function () { try { var o = JSON.parse(localStorage.getItem(SESSION_STORE_KEY) || 'null'); return o && o.e ? String(o.e) : ''; } catch (_) { return ''; } };
  var marked = function () { try { return !!imgStore && !!sessE() && localStorage.getItem(IMG_MARK) === sessE(); } catch (_) { return false; } };
  var pendingFirst = [];   // ガイドの返事に入っていた上の写真（描いた後で覚えに入れる）
  function dropImgCache() { memo = {}; try { localStorage.removeItem(IMG_MARK); } catch (_) { /* 読めない端末 */ } if (imgStore) imgStore.delete(IMG_CACHE).catch(function () { /* 次に開いたとき */ }); }
  function readStore(n, v) {
    var k = n + '?v=' + v; if (own(memo, k)) return Promise.resolve(memo[k]);
    if (!imgStore) return Promise.resolve('');
    var c = null;
    return tagOf().then(function (tag) {
      if (!tag) return '';
      return imgStore.open(IMG_CACHE).then(function (cc) { c = cc; return c.match(imgKey(n, v)); }).then(function (r) {
        if (!r) return '';
        return (r.headers.get('X-Guide-Tag') === tag ? r.text() : Promise.resolve('')).then(function (b) {
          if (!B64_RE.test(b)) { return c.delete(imgKey(n, v)).then(function () { return ''; }); }   // ほかの札で覚えた物・壊れた物は使わずに消す
          memo[k] = 'data:image/png;base64,' + b; return memo[k];
        });
      });
    }).catch(function () { return ''; });
  }
  function writeStore(n, v, b) {
    memo[n + '?v=' + v] = 'data:image/png;base64,' + b;
    if (!imgStore) return;
    swept.then(tagOf).then(function (tag) {   // 掃除（sweepStore）が済んでから書く＝掃除が、いま書いた写真を古い物と取り違えて消さない
      if (!tag) return null;
      var e = sessE();
      return imgStore.open(IMG_CACHE).then(function (c) { return c.put(imgKey(n, v), new Response(b, { headers: { 'Content-Type': 'text/plain', 'X-Guide-Tag': tag } })); })
        .then(function () { try { if (e && e === sessE()) localStorage.setItem(IMG_MARK, e); } catch (_) { /* 印が無くても見られる */ } });
    }).catch(function () { /* 覚えなくても見られる */ });
  }
  var swept = Promise.resolve();
  function sweepStore() {   // 本文を出した後に、ほかの札・古い印・もう無い写真の覚えを消す（済むまで覚えに書かない＝writeStore が待つ）
    if (!imgStore) return Promise.resolve();
    var tag = '', c = null;
    return tagOf().then(function (t) { tag = t; return imgStore.open(IMG_CACHE); }).then(function (cc) { c = cc; return c.keys(); }).then(function (reqs) {
      return Promise.all(reqs.map(function (req) {
        var u = new URL(req.url), n = u.pathname.split('/').pop();
        return c.match(req).then(function (r) {
          if (!tag || !own(known, n) || known[n] !== u.searchParams.get('v') || !r || r.headers.get('X-Guide-Tag') !== tag) return c.delete(req);
          return null;
        });
      }));
    }).catch(function () { /* 次に開いたとき */ });
  }
  function holdShot(f, frame, ph) {
    var s = own(shots, f.name) ? shots[f.name] : null;
    if (!s || s.f.v !== f.v) { s = { f: f, state: '', url: '', frames: [] }; shots[f.name] = s; }
    var host = el('div', 'gwait'); ph.append(host);
    s.frames.push({ frame: frame, ph: ph, host: host, wait: null, near: false, painted: false });
    if (s.state === 'err') s.state = '';   // 前に読めなかった写真は、近づいたらもう一度頼む
  }
  // 近づいた節: 届いている写真は出す（遠い節の写真は描かない＝開く・送るを重くしない）・待っている写真は枠の中にハチ・まだの写真は頼む
  function nearShots(names) {
    var want = [];
    names.forEach(function (n) {
      var s = own(shots, n) ? shots[n] : null; if (!s) return;
      s.frames.forEach(function (fr) { fr.near = true; });
      if (s.state === 'done') s.frames.forEach(function (fr) { paintShot(s, fr); });
      else if (s.state === 'net') s.frames.forEach(waitShot);
      else if (!s.state) want.push(n);
    });
    if (want.length) wantShots(want);
  }
  function paintShot(s, fr) {
    if (!fr.near || fr.painted) return;
    fr.painted = true; if (fr.wait) { fr.wait.end(); fr.wait = null; }
    var img = el('img'); img.alt = s.f.alt; img.width = s.f.w; img.height = s.f.h; img.decoding = 'async'; img.src = s.url;
    fr.ph.replaceWith(img); fr.frame.classList.remove('is-wait', 'is-err');
    s.f.marks.forEach(function (m, i) {
      var n = String(i + 1);
      var b = el('span', 'gbox'); b.dataset.n = n; b.style.left = m[2] + '%'; b.style.top = m[3] + '%'; b.style.width = m[4] + '%'; b.style.height = m[5] + '%';
      var c = num(n); c.classList.add('gmark'); c.dataset.n = n; c.style.left = m[0] + '%'; c.style.top = m[1] + '%';
      fr.frame.append(b, c);
    });
  }
  function waitShot(fr) { if (fr.near && !fr.wait && MB) fr.wait = MB.wait(fr.host, { text: '写真を読み込んでいます…', place: 'inline' }); }
  function failShot(s, msg, retry) {
    s.state = 'err';
    s.frames.forEach(function (fr) {
      if (fr.wait) { fr.wait.end(); fr.wait = null; }
      fr.host.replaceChildren(); fr.ph.style.aspectRatio = ''; fr.frame.classList.add('is-err'); fr.ph.removeAttribute('aria-busy');
      var again = function () {
        s.frames.forEach(function (x) { x.host.replaceChildren(); x.ph.style.aspectRatio = s.f.w + ' / ' + s.f.h; x.frame.classList.remove('is-err'); x.ph.setAttribute('aria-busy', 'true'); });
        s.state = ''; wantShots([s.f.name]);
      };
      if (MB) MB.error(fr.host, { title: '写真を読み込めませんでした', text: msg, retryLabel: 'もう一度', onRetry: retry ? again : undefined, size: 's48', place: 'inline' });
      else fr.host.append(el('p', 'gs-text', msg));
    });
  }
  function doneShot(s, url) { s.state = 'done'; s.url = url; s.frames.forEach(function (fr) { paintShot(s, fr); }); }
  // 頼む: まず覚えを見て、無い物だけを窓口へ（1 回の見張りで近づいた分を 1 本にまとめる）
  function wantShots(names) {
    var list = names.map(function (n) { return own(shots, n) ? shots[n] : null; }).filter(function (s) { return s && !s.state; });
    if (!list.length) return;
    list.forEach(function (s) { s.state = 'look'; });
    Promise.all(list.map(function (s) { return readStore(s.f.name, s.f.v); })).then(function (urls) {
      list.forEach(function (s, i) { if (s.state !== 'look') return; if (urls[i]) doneShot(s, urls[i]); else { s.state = 'net'; queue.push(s.f.name); s.frames.forEach(waitShot); } });
      pumpShots();
    });
  }
  function pumpShots() {
    while (lanes < IMG_LANES && queue.length) { lanes++; fetchShots(queue.splice(0, IMG_BATCH)).then(function () { lanes--; pumpShots(); }); }
  }
  function fetchShots(names) {
    var ctl = typeof AbortController === 'function' ? new AbortController() : null, gaveUp = false, sent = sessTok;
    var timer = ctl ? setTimeout(function () { gaveUp = true; ctl.abort(); }, IMG_GIVEUP) : 0;
    var fail = function (msg, retry) { names.forEach(function (n) { failShot(shots[n], msg, retry); }); };
    return fetch(GAS_URL, { method: 'POST', cache: 'no-store', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ action: 'getGuideImages', session: sent, names: names }), signal: ctl ? ctl.signal : undefined })
      .then(function (res) { if (!res.ok) throw new Error(res.status >= 500 || res.status === 429 ? NET.busy : NET.offline); return res.json(); })
      .then(function (out) {
        clearTimeout(timer);
        if (!out || out.ok !== true) {
          var code = out && out.code;
          if (code === 'SESSION') { dropSession(sent); dropImgCache(); }   // 札の期限切れ・取り消し＝覚えも消す
          fail(String((out && out.error) || '写真を読めませんでした。'), code !== 'SESSION' && code !== 'DENIED');
          return;
        }
        var d = out.result || {}, imgs = d.images && typeof d.images === 'object' ? d.images : {}, vs = d.v && typeof d.v === 'object' ? d.v : {};
        names.forEach(function (n) {
          var s = shots[n], b = own(imgs, n) ? imgs[n] : '';
          if (typeof b !== 'string' || b.length > 200000 || !B64_RE.test(b) || !own(vs, n) || vs[n] !== s.f.v) { failShot(s, '写真を読めませんでした。もう一度お試しください。', true); return; }
          writeStore(n, s.f.v, b); doneShot(s, memo[n + '?v=' + s.f.v]);
        });
      })
      .catch(function (e) { clearTimeout(timer); fail(gaveUp ? NET.timeout : (e && e.message === NET.busy ? NET.busy : NET.offline), true); });
  }
  // 見張る: 写真のある節が近づいたら頼む（節の箱を見張る＝画面の外の節の中身は描いていないため）
  function watchShots() {
    var secs = Array.prototype.slice.call(document.querySelectorAll('.guide-section')).filter(function (s) { return secShot && secShot.has(s); });
    if (typeof IntersectionObserver !== 'function') { nearShots(secs.map(function (s) { return secShot.get(s); })); return; }
    io = new IntersectionObserver(function (entries) {
      var near = entries.filter(function (e) { return e.isIntersecting; }).map(function (e) { io.unobserve(e.target); return secShot.get(e.target); });
      if (near.length) nearShots(near);
    }, { root: scroller, rootMargin: IMG_NEAR });
    secs.forEach(function (s) { io.observe(s); });
  }
  function stepList(steps) {
    var ol = el('ol', 'gsteps');
    steps.forEach(function (s, i) { var li = el('li'); li.dataset.n = String(i + 1); li.append(num(i + 1), el('strong', '', s.h)); if (s.t) li.append(el('span', 'gstep-t', s.t)); ol.append(li); });
    return ol;
  }
  function linkHot(sec) {
    var set = function (n) { sec.querySelectorAll('[data-n]').forEach(function (x) { x.classList.toggle('is-hot', x.dataset.n === n); }); };
    sec.addEventListener('mouseover', function (e) { var t = e.target.closest('.gshot [data-n], .gsteps [data-n]'); set(t ? t.dataset.n : ''); });
    sec.addEventListener('mouseleave', function () { set(''); });
    sec.addEventListener('click', function (e) { var t = e.target.closest('.gmark, .gsteps li'); if (t) set(t.dataset.n); });
  }
  // このアカウントでできること（表）。見出しの行と左の列は CSS の sticky で残す（スマホは上の目次の帯の下に）
  //   行ごとに、くわしい節（t.go）があれば、行を押すとその節へ移る（右に「→ 番号」の札。番号は全部の節を描いた後に入れる）
  function tableFig(t) {
    var table = el('table', 'gtable');
    var thead = el('thead'); var hr = el('tr');
    (t.head || []).forEach(function (h) { var th = el('th', '', h); th.scope = 'col'; hr.append(th); });
    thead.append(hr); table.append(thead);
    var tb = el('tbody'); var go = Array.isArray(t.go) ? t.go : [];
    (t.rows || []).forEach(function (r, i) {
      if (!Array.isArray(r)) return;
      var tr = el('tr'); var th = el('th', '', r[0]); th.scope = 'row'; tr.append(th);
      var cells = r.slice(1).map(function (c) { var td = el('td', '', c); tr.append(td); return td; });
      var id = typeof go[i] === 'string' ? go[i].replace(/[^a-z0-9-]/gi, '') : '';
      if (id && cells.length) {
        var b = el('button', 'ggo', '→'); b.type = 'button'; b.dataset.go = id; cells[cells.length - 1].append(b);
        tr.classList.add('is-go');   // 押したときの動きは render の終わりで付ける（行のどこを押しても1回だけ移る）
      }
      tb.append(tr);
    });
    table.append(tb);
    return table;
  }

  // ------------------------------------------------------------ 目次と本文の連動・移る・戻る
  var pinned = '';
  var history_ = [];
  var backBtn = document.getElementById('g-back');
  var topGap = function () { return narrow.matches ? document.querySelector('.guide-side').offsetHeight : 0; }; // スマホでは目次の帯が上に残る分
  function setTableTop() { document.documentElement.style.setProperty('--gtable-top', topGap() + 'px'); }
  function setCurrent(id) {
    toc.querySelectorAll('a').forEach(function (a) {
      var on = a.dataset.id === id; a.classList.toggle('is-current', on);
      if (on) {
        a.setAttribute('aria-current', 'true');
        // 目次の現在地が、目次の見えている範囲から外れないように（縦の目次・スマホの横の帯の両方）
        if (toc.scrollHeight > toc.clientHeight + 1) { var ar = a.getBoundingClientRect(), tr = toc.getBoundingClientRect(); if (ar.top < tr.top || ar.bottom > tr.bottom) toc.scrollTop += ar.top - tr.top - (toc.clientHeight - a.offsetHeight) / 2; }
        if (toc.scrollWidth > toc.clientWidth + 1) toc.scrollLeft = a.offsetLeft - (toc.clientWidth - a.offsetWidth) / 2;
      } else a.removeAttribute('aria-current');
    });
  }
  function spy() {
    if (pinned) { setCurrent(pinned); return; }
    var secs = Array.prototype.slice.call(document.querySelectorAll('.guide-section')); if (!secs.length) return;
    var top = scroller.getBoundingClientRect().top + topGap() + 40; var cur = secs[0];
    secs.forEach(function (s) { if (s.getBoundingClientRect().top <= top) cur = s; });
    if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) cur = secs[secs.length - 1];
    setCurrent(cur.id.replace('g-', ''));
  }
  var toastTimer = 0;
  function say(text) { var t = document.getElementById('g-toast'); t.textContent = text; t.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(function () { t.hidden = true; }, 1400); }
  // 光らせるのは着いた所の1つだけ（前に光らせた節の印は外す）。光り終えたら印も外す
  function flash(node) {
    if (!node) return;
    document.querySelectorAll('.guide-section.is-landing').forEach(function (x) { x.classList.remove('is-landing'); });
    void node.offsetWidth; node.classList.add('is-landing');
    node.addEventListener('animationend', function done() { node.classList.remove('is-landing'); node.removeEventListener('animationend', done); });
  }
  // すっと滑らせる（0.28〜0.65 秒・始めと終わりを緩める）。描画の合図が止まっても、時間切れの保険で必ず着く。自分で送ったらやめる
  //   行き先は毎こま測り直す（通り過ぎた節を描くと上の節の高さが変わり、行き先がずれる＝着いてから跳ねない）
  var glideJob = 0;
  function glideTo(target, done) {
    var at = typeof target === 'function' ? target : function () { return target; };
    var start = scroller.scrollTop, job = ++glideJob, dist = at() - start;
    var finish = function () { if (job !== glideJob) return; glideJob++; scroller.scrollTop = at(); if (done) done(); };
    if (Math.abs(dist) < 2 || reduce.matches || document.visibilityState === 'hidden') { finish(); return; }
    var dur = Math.min(650, Math.max(280, Math.abs(dist) / 5)), t0 = performance.now();
    var step = function (now) {
      if (job !== glideJob) return;
      var p = Math.min(1, (now - t0) / dur), e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
      scroller.scrollTop = start + (at() - start) * e; spy();
      if (p < 1) requestAnimationFrame(step); else finish();
    };
    requestAnimationFrame(step);
    setTimeout(finish, dur + 90);
  }
  ['wheel', 'touchstart', 'keydown', 'mousedown'].forEach(function (ev) { scroller.addEventListener(ev, function () { pinned = ''; glideJob++; }, { passive: true }); });
  scroller.addEventListener('scroll', spy, { passive: true });
  function targetOf(s) { return Math.max(0, scroller.scrollTop + s.getBoundingClientRect().top - scroller.getBoundingClientRect().top - topGap() - 8); }
  function pushHistory() { history_.push({ top: scroller.scrollTop, id: currentId() }); backBtn.disabled = false; }
  function currentId() { var a = toc.querySelector('a.is-current'); return a ? a.dataset.id : ''; }
  // 画面の外の節は描いていない（大きさが仮）。行き先は毎こま測り直し、着いた次のこまで1回だけ確かめる（そのとき描いた節の分）
  function jump(id, label) {
    var s = document.getElementById('g-' + id); if (!s) return;
    pushHistory(); pinned = id; setCurrent(id);
    glideTo(function () { return targetOf(s); }, function () {
      requestAnimationFrame(function () { if (pinned === id) { var d = targetOf(s) - scroller.scrollTop; if (Math.abs(d) > 1) scroller.scrollTop += d; } });
      flash(s);
    });
    say('→ ' + label);
  }
  backBtn.addEventListener('click', function () {
    var h = history_.pop(); backBtn.disabled = history_.length === 0; if (!h) return;
    pinned = '';
    glideTo(h.top, function () { var s = h.id && document.getElementById('g-' + h.id); flash(s); spy(); });
    say('← 元の場所へ戻りました');
  });
  document.getElementById('g-top').addEventListener('click', function () {
    pushHistory(); pinned = '';
    glideTo(0, function () { flash(document.querySelector('.guide-section')); spy(); });
    say('↑ はじめへ');
  });
  // 印刷のときは、まだ頼んでいない写真も頼む（届く前に印刷が始まったら、その写真は枠だけ）
  window.addEventListener('beforeprint', function () { nearShots(Object.keys(shots)); });
  narrow.addEventListener('change', setTableTop);
  window.addEventListener('resize', setTableTop);

  var textList = function (a) { return Array.isArray(a) ? a.filter(function (x) { return typeof x === 'string' && x; }) : []; };
  var stepsOf = function (a) { return Array.isArray(a) ? a.filter(function (s) { return s && typeof s.h === 'string'; }).map(function (s) { return { h: s.h, t: typeof s.t === 'string' ? s.t : '' }; }) : []; };
  var str = function (x) { return typeof x === 'string' ? x : ''; };
  // 節「待つ間のハチの絵」（v2.13・v2.17 から字は窓口の節）: 場面ごとの止まった絵に番号の丸・選ぶ所（もふ／むぎわら）・見本の入口（画面のハチの見本が開く）。
  //   図「bee」＝場面の絵だけを画面に持つ（部品の描き方の値・窓口の steps の順）。字は全部、窓口の節から textContent で入れる
  var BEE_PICS = [['F', ''], ['F', 'sad'], ['3F', '']];
  function beeSection(n, s) {
    var M = window.Mitsubachi;
    var sec = el('section', 'guide-section gbee'); sec.id = 'g-bee';
    var h2 = el('h2', '', s.title); h2.dataset.n = String(n); sec.append(h2);
    var cards = el('ol', 'gbee-scenes');
    stepsOf(s.steps).forEach(function (x, i) {
      var p = BEE_PICS[i] || BEE_PICS[0];
      var li = el('li', 'gbee-scene'); li.append(num(i + 1));
      var b = M.bee({ view: p[0], mood: p[1], size: 's56' }); b.setAttribute('aria-hidden', 'true');
      li.append(b, el('strong', '', x.h), el('span', 'gbee-t', x.t));
      cards.append(li);
    });
    sec.append(cards);
    var pk = s.pick && typeof s.pick === 'object' ? s.pick : null;
    if (pk) {
      var pick = el('div', 'gbee-pick');
      pick.append(el('p', 'gbee-pick-title', str(pk.title)));
      M.picker(pick, { label: 'ハチの絵を選ぶ' });
      var demo = el('a', 'gbee-demo', str(pk.demo)); demo.href = 'index.html?beedemo=1';
      pick.append(demo, el('span', 'gbee-demo-t', str(pk.demoNote)));
      sec.append(pick);
    }
    var items = textList(s.items);
    if (items.length) { var ul = el('ul', 'gnotes'); items.forEach(function (t) { ul.append(el('li', '', t)); }); sec.append(ul); }
    return sec;
  }
  function render(g) {
    document.title = String(g.title || document.title);
    var who = document.getElementById('guide-who'); if (g.who) { who.textContent = String(g.who) + '向け'; who.hidden = false; }
    var box = document.getElementById('guide-content');
    var sections = Array.isArray(g.sections) ? g.sections : [];
    var n = 0, lastFor = '', labels = {};
    sections.forEach(function (s) {
      var id = String(s.id || '').replace(/[^a-z0-9-]/gi, ''); if (!id || !s.title) return;
      var isBee = id === 'bee';
      if (isBee && !window.Mitsubachi) return;   // 部品が読めない端末では、ハチの節ごと出さない
      n++;
      var label = n + ' ' + String(s.title); labels[id] = { n: n, label: label };
      var forWho = isBee ? '' : typeof s.forWho === 'string' ? s.forWho : '';
      if (isBee) { if (lastFor && str(s.group)) toc.append(el('div', 'tgroup', s.group)); }   // 本部・管理者の目次では、前の節と区切る
      else if (forWho && forWho !== lastFor) toc.append(el('div', 'tgroup', forWho));
      lastFor = forWho;
      var a = el('a'); a.href = '#g-' + id; a.dataset.id = id; a.append(el('span', 'tn', n), el('span', '', s.title));
      a.addEventListener('click', function (e) { e.preventDefault(); jump(id, label); }); toc.append(a);
      if (isBee) { box.append(beeSection(n, s)); return; }
      var sec = el('section', 'guide-section'); sec.id = 'g-' + id;
      var h2 = el('h2', '', s.title); h2.dataset.n = String(n); if (forWho) h2.append(el('span', 'gfor-tag', forWho));
      sec.append(h2);
      var steps = stepsOf(s.steps), fig = figOf(s.fig, s.figDef);
      if (fig && fig.kind === 'flow') sec.append(flowFig(fig, steps));
      else if (fig && fig.kind === 'shot') { var pair = el('div', 'gpair' + (fig.w <= 640 || (fig.w <= 1000 && fig.w / fig.h < 1.6) ? ' is-side' : '')); pair.append(shotFig(fig)); if (steps.length) pair.append(stepList(steps)); sec.append(pair); linkHot(sec); known[fig.name] = fig.v; if (secShot) secShot.set(sec, fig.name); }
      else if (steps.length) sec.append(stepList(steps));
      var items = textList(s.items);
      if (items.length) { var ul = el('ul', 'gnotes'); items.forEach(function (t) { ul.append(el('li', '', t)); }); sec.append(ul); }
      if (s.table && typeof s.table === 'object') sec.append(tableFig(s.table));
      box.append(sec);
    });
    var credit = el('p', 'gcredit', '生成物の作成にAIを利用しています。'); box.append(credit);   // 社内の生成AI利用ガイドライン 6.(4)・いちばん最後に小さく
    // 表の行 → くわしい節（番号は描いた節から。返されていない節を指す札は外す）
    box.querySelectorAll('.gtable .ggo').forEach(function (b) {
      var to = own(labels, b.dataset.go) ? labels[b.dataset.go] : null, tr = b.closest('tr');
      if (!to) { b.remove(); tr.classList.remove('is-go'); return; }
      b.textContent = '→ ' + to.n; b.setAttribute('aria-label', to.label + ' へ移る');
      tr.addEventListener('click', function () { jump(b.dataset.go, to.label); });
    });
    status.hidden = true; document.getElementById('guide-root').hidden = false;
    setTableTop(); spy();
    swept = sweepStore();   // ほかの札や古い印の覚えを消す（v2.18）
    pendingFirst.forEach(function (x) { writeStore(x[0], x[1], x[2]); }); pendingFirst = [];   // 返事に入っていた上の写真（描く前に覚えに入れる＝窓口へ頼まない）
    watchShots();   // 写真は近づいた節の分だけ頼む
    // 画面から戻ってきた（guide.html#g-bee など）: その節へ滑らせて着く（ひとつ前に戻るの履歴は積まない）
    var hid = String(location.hash || '').replace(/^#g-/, '');
    if (hid && own(labels, hid)) {
      var hs = document.getElementById('g-' + hid); pinned = hid; setCurrent(hid);
      // 画面の外の節は大きさが仮＝着いた次のこまで、描いた節の分だけ測り直す（jump と同じ）
      var fix = function (k) { requestAnimationFrame(function () { if (pinned !== hid) return; var d = targetOf(hs) - scroller.scrollTop; if (Math.abs(d) > 1) { scroller.scrollTop += d; if (k > 0) fix(k - 1); } }); };
      glideTo(function () { return targetOf(hs); }, function () { fix(3); setTimeout(function () { fix(2); }, 250); flash(hs); });
    }
  }

  function session() { try { var o = JSON.parse(localStorage.getItem(SESSION_STORE_KEY) || 'null'); return o && typeof o.t === 'string' && Date.now() < Number(o.e) - 60000 ? o.t : ''; } catch (_) { return ''; } }
  // 窓口が札を断った（7日を過ぎた・止められた）: 端末の札を捨てる（送った札のときだけ＝別のタブで入り直した新しい札は消さない。画面の clearSession_ と同じ）
  function dropSession(sent) { try { var o = JSON.parse(localStorage.getItem(SESSION_STORE_KEY) || 'null'); if (o && o.t === sent) localStorage.removeItem(SESSION_STORE_KEY); } catch (_) { /* 読めない端末 */ } }

  // ------------------------------------------------------------ 待つ間（v2.13・ハチ）: 本文の場所の真ん中に、動くハチ（v2.16 から部品 0.4.1＝出るたびに 4 つの動きのどれか・8 の字が半分）と「利用ガイドを読み込んでいます…」（0.3 秒たってから）。
  //   8 秒で「時間がかかっています」・30 秒で待つのをやめて、困り顔のハチと理由と「もう一度読み込む」（通信の失敗・窓口の混雑も同じ）。
  //   ログインが要る・期限が切れた（人がすること）は、前と同じ字とリンク（ハチなし）。部品が読めない端末は前と同じ回る印と字
  var MB = window.Mitsubachi || null;
  var WAIT_TEXT = '利用ガイドを読み込んでいます…';
  var waitH = null;
  function placeBox() { status.classList.remove('is-loading'); status.classList.add('is-wait'); status.replaceChildren(); return status; }   // v2.15: 真ん中に寄せる箱は部品が作る（ミツバチ 0.3.2）
  function showWait() {
    if (MB) { waitH = MB.wait(placeBox(), { text: WAIT_TEXT }); return; }
    status.classList.add('is-loading'); status.replaceChildren(el('span', 'guide-status-text', WAIT_TEXT));
    waitH = { end: function () {} , timer: setTimeout(function () { var t = status.querySelector('.guide-status-text'); if (t) t.textContent = WAIT_TEXT + '（時間がかかっています。通信を確かめています）'; }, 8000) };
  }
  function endWait() { if (waitH) { if (waitH.timer) clearTimeout(waitH.timer); waitH.end(); waitH = null; } }
  // 文字だけの知らせ（人がすること・読めない形）
  function done_(nodes) { endWait(); status.classList.remove('is-loading', 'is-wait'); status.replaceChildren.apply(status, nodes); }
  function say_(text) { done_([document.createTextNode(text)]); }
  function askLogin(msg) { done_([document.createTextNode(msg + ' '), Object.assign(el('a', '', '画面でログインする'), { href: 'index.html?guide=1' })]); }
  // やり直せば直る失敗（通信・30 秒・混雑）: 同じ所に困り顔のハチ・理由・「もう一度読み込む」（このページのまま読み直す）
  function showRetry(title, text) {
    endWait();
    if (!MB) { done_([document.createTextNode(title + '。' + text + ' '), Object.assign(el('a', '', 'もう一度読み込む'), { href: 'guide.html' })]); return; }
    MB.error(placeBox(), { title: title, text: text, retryLabel: 'もう一度読み込む', onRetry: function () { start(); }, closeLabel: '画面へ戻る', onClose: function () { location.href = 'index.html'; }, size: 's64' });
    var b = status.querySelector('button'); if (b) b.focus();
  }
  var NET = { timeout: '30 秒たっても返事がありませんでした。通信を確かめて、もう一度お試しください。', offline: '通信できませんでした。電波やネットワークを確かめて、もう一度お試しください。', busy: '窓口が混み合っています。少し待ってから、もう一度お試しください。' };
  function start() {
    var s = session(); if (!s) { dropImgCache(); askLogin('ログインすると、利用ガイドを表示します。'); return; }
    if (s !== sessTok) { sessTok = s; tagP = null; }
    showWait();
    var ctl = typeof AbortController === 'function' ? new AbortController() : null;
    var gaveUp = false;
    var stop = setTimeout(function () { gaveUp = true; if (ctl) ctl.abort(); }, 30000);
    var net = function (kind) { var e = new Error(NET[kind]); e.net = kind; return e; };
    fetch(GAS_URL, { method: 'POST', cache: 'no-store', redirect: 'follow', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify(marked() ? { action: 'getGuide', session: s } : { action: 'getGuide', session: s, imgFirst: IMG_FIRST }), signal: ctl ? ctl.signal : undefined })
      .catch(function () { throw net(gaveUp ? 'timeout' : 'offline'); })
      .then(function (res) { if (!res.ok) throw net(res.status >= 500 || res.status === 429 ? 'busy' : 'offline'); return res.json().catch(function () { throw net(gaveUp ? 'timeout' : 'busy'); }); })
      .then(function (out) {
        clearTimeout(stop);
        if (out && (out.code === 'BUSY' || out.error === 'BUSY')) { showRetry('利用ガイドを開けませんでした', NET.busy); return; }
        if (!out || out.error) { if (out && out.code === 'SESSION') { dropSession(s); dropImgCache(); askLogin(String(out.error)); } else say_('利用ガイドを読めませんでした。開き直してください。' + (out && out.error ? '（' + out.error + '）' : '')); return; }
        var g = out.result || {};
        // 窓口が v2.11 以前（本文を html で返す）: 画面だけ先に公開した形。画面と同じ言い方で止める
        if (!Array.isArray(g.sections) && typeof g.html === 'string') { say_('ログインの窓口（GAS）が、まだ新しい版になっていません（E-GAS-OLD）。管理担当へ連絡してください。'); return; }
        if (!Array.isArray(g.sections) || !g.sections.length) { say_('利用ガイドを読めませんでした。開き直してください。'); return; }
        endWait();
        status.classList.remove('is-loading', 'is-wait');
        // 上の写真（頼んだときだけ入っている）: 節の図の中身の印と合い、base64 の形の物だけ使う
        var imgs = g.images && typeof g.images === 'object' ? g.images : {}, iv = g.imgV && typeof g.imgV === 'object' ? g.imgV : {};
        pendingFirst = [];
        g.sections.forEach(function (sec) {
          var n = sec && sec.fig, d = sec && sec.figDef;
          if (typeof n === 'string' && d && d.kind === 'shot' && own(imgs, n) && own(iv, n) && iv[n] === d.v && typeof imgs[n] === 'string' && imgs[n].length <= 200000 && B64_RE.test(imgs[n]) && !pendingFirst.some(function (x) { return x[0] === n; })) pendingFirst.push([n, String(d.v), imgs[n]]);
        });
        render(g);
      })
      .catch(function (e) {
        clearTimeout(stop);
        if (e && e.net) { showRetry('利用ガイドを開けませんでした', e.message); return; }
        say_('利用ガイドを読めませんでした。開き直してください。');
      });
  }

  // ------------------------------------------------------------ 新しい版の自動の読み直し（v2.13・画面と同じ ver.js と比べる）。開いた直後でまだ何も押していない → 1回だけ読み直す／途中 → 知らせだけ
  var GUIDE_VER = '2.19', VER_KEY = 'tenchaku_ver_reloaded_guide', touched = false, openedAt = Date.now();
  ['pointerdown', 'keydown', 'wheel'].forEach(function (ev) { window.addEventListener(ev, function () { touched = true; }, { capture: true, passive: true }); });
  window.__tenchaVer = function (v) {
    v = String(v || ''); if (!/^[0-9]+(\.[0-9]+){1,3}$/.test(v)) return;
    if (v === GUIDE_VER) { try { sessionStorage.removeItem(VER_KEY); } catch (_) { } return; }
    var tried = ''; try { tried = sessionStorage.getItem(VER_KEY) || ''; } catch (_) { tried = v; }
    if (!touched && Date.now() - openedAt < 20000 && tried !== v) { try { sessionStorage.setItem(VER_KEY, v); } catch (_) { } location.reload(); return; }
    say('新しい版があります（v' + v + '）。読み直すと新しいガイドになります');
  };
  function verCheck() { var sc = document.createElement('script'); sc.src = 'ver.js?t=' + Date.now(); sc.async = true; sc.onload = sc.onerror = function () { sc.remove(); }; document.head.append(sc); }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') verCheck(); });

  function boot() { verCheck(); start(); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
