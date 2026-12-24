/* 학습일지 화면. 데이터는 Apps Script 서버(config.js의 주소)에서 받습니다. */
(() => {
  'use strict';
  const API = window.TUTOR_API_URL || '';
  const APP = '학습일지';
  const PIN_LEN = 6;
  const SKIN = window.TUTOR_SKIN === 'default' ? 'default' : 'minecraft';
  const KEY = {token: 'mt_token', me: 'mt_me', passkey: 'mt_passkey'};
  const $ = id => document.getElementById(id);
  const main = $('main');
  const S = {
    token: load(KEY.token), me: loadJSON(KEY.me), students: [], view: null, sid: '', tab: 'home',
    book: '', picks: {}, checks: {}, edit: '', showChecked: false, progDate: '', taskDate: '',
  };

  /* ---------- 공통 ---------- */
  function load(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function save(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) { /* 저장 불가 */ } }
  function loadJSON(k) { try { return JSON.parse(load(k) || 'null'); } catch (e) { return null; } }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
  function pct(r) { return r == null ? '—' : Math.round(r * 100) + '%'; }
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  const parts = d => d.split('-').map(Number);
  function md(d) {
    if (!d) return '';
    const [y, m, day] = parts(d);
    return m + '/' + day + '(' + WD[new Date(y, m - 1, day).getDay()] + ')';
  }
  function longDate(d) {
    const [y, m, day] = parts(d);
    return y + '년 ' + m + '월 ' + day + '일 (' + WD[new Date(y, m - 1, day).getDay()] + ')';
  }
  function daysFrom(today, d) {
    const n = Math.round((new Date(d + 'T00:00:00') - new Date(today + 'T00:00:00')) / 864e5);
    return n === 0 ? '오늘' : n === 1 ? '내일' : n + '일 뒤';
  }
  // 시트 값은 '미검사'지만 화면에는 '확인 전'으로 보여 줍니다.
  const stateLabel = s => (s === '미검사' ? '확인 전' : s);
  const stateTag = s => `<span class="tag ${s}">${stateLabel(s)}</span>`;
  let toastTimer;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 2200);
  }

  async function api(action, data) {
    if (!API) throw new Error('서버 주소가 아직 설정되지 않았습니다 (config.js).');
    const res = await fetch(API, {method: 'POST', body: JSON.stringify(Object.assign({action: action, token: S.token}, data || {}))});
    const j = await res.json();
    if (!j.ok) {
      if (j.relogin) { clearLogin(); renderLogin(j.error); }
      const e = new Error(j.error || '요청이 실패했습니다.'); e.handled = !!j.relogin; throw e;
    }
    return j;
  }
  async function run(btn, fn) {
    if (btn) btn.disabled = true;
    try { await fn(); } catch (e) { if (!e.handled) toast(e.message); } finally { if (btn && btn.isConnected) btn.disabled = false; }
  }

  // 이름 앞 아이콘 = 등급: 지금 모으는 출석 보상 (금조각 → 금주괴 → 금블럭 → 청금석 → 레드스톤 → 자수정 → 에메랄드 → … → 네더라이트 블럭, 12단계)
  const avaSrc = tier => './items/t' + Math.max(0, Math.min(11, tier || 0)) + '.png';
  function setTop(title, back, right, tier) {
    // 학생 이름이 들어간 제목이면 앞에 픽셀 학생 아이콘
    $('title').innerHTML = (title !== APP ? `<img class="ava" src="${avaSrc(tier || 0)}" alt="">` : '') + esc(title);
    document.title = title;
    $('back').hidden = !back;
    $('back').onclick = back || null;
    $('topRight').innerHTML = right || '';
    // 스킨: 'minecraft'(하늘·잔디 블록) 또는 'default'(흰색 애플 스타일). config.js 의 TUTOR_SKIN 으로 바꿉니다.
    const loggedIn = !!(S.token && S.me);
    document.body.classList.toggle('mc', loggedIn && SKIN === 'minecraft');
    document.body.classList.toggle('teacher', loggedIn && S.me.role !== 'student');
  }
  function clearLogin() { S.token = ''; S.me = null; save(KEY.token, ''); save(KEY.me, ''); }

  /* ---------- 지문(기기 잠금) ---------- */
  // 이 기기에서만 쓰는 잠금입니다. 처음 한 번은 핀으로 로그인하고, 그 뒤엔 지문으로 엽니다.
  const b64 = buf => btoa(String.fromCharCode.apply(null, new Uint8Array(buf)));
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const rand = n => crypto.getRandomValues(new Uint8Array(n));
  async function bioAvailable() {
    try { return !!(window.PublicKeyCredential && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable()); } catch (e) { return false; }
  }
  async function bioRegister() {
    const cred = await navigator.credentials.create({publicKey: {
      rp: {name: APP},
      user: {id: rand(16), name: 'teacher', displayName: '선생님'},
      challenge: rand(32),
      pubKeyCredParams: [{type: 'public-key', alg: -7}, {type: 'public-key', alg: -257}],
      authenticatorSelection: {authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged'},
      timeout: 60000,
    }});
    save(KEY.passkey, b64(cred.rawId));
  }
  async function bioUnlock() {
    await navigator.credentials.get({publicKey: {
      challenge: rand(32),
      allowCredentials: [{type: 'public-key', id: unb64(load(KEY.passkey))}],
      userVerification: 'required', timeout: 60000,
    }});
  }

  /* ---------- 로그인 ---------- */
  function renderLogin(error) {
    setTop(APP);
    let pin = '';
    main.innerHTML = `<div class="login">
      <h2>핀번호를 눌러 주세요</h2><p class="muted small" style="margin:0">숫자 6자리</p>
      <div class="dots" id="dots"></div>
      <div class="pad-grid" id="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button class="btn" data-n="${n}">${n}</button>`).join('')}
        <button class="btn ghost" data-n="del" aria-label="지우기">⌫</button><button class="btn" data-n="0">0</button>
        <button class="btn primary" data-n="ok">확인</button></div>
      <p class="err" id="err">${esc(error || '')}</p>
      <p class="muted small">한 번 로그인하면 이 기기에서는 로그아웃할 때까지 바로 열립니다.</p></div>`;
    const dots = () => { $('dots').innerHTML = Array.from({length: PIN_LEN}, (_, i) => `<i class="${i < pin.length ? 'full' : ''}"></i>`).join(''); };
    dots();
    const submit = btn => run(btn, async () => {
      if (pin.length !== PIN_LEN) { $('err').textContent = PIN_LEN + '자리를 눌러 주세요.'; return; }
      $('err').textContent = '';
      try {
        const j = await api('login', {pin: pin});
        S.token = j.token; S.me = j.me; save(KEY.token, j.token); save(KEY.me, JSON.stringify(j.me));
        await start();
      } catch (e) {
        pin = ''; dots(); $('err').textContent = e.message;
      }
    });
    // 핀은 모두 6자리. 6자리를 다 누르면 확인 없이 바로 들어갑니다.
    const auto = () => { if (pin.length === PIN_LEN) submit($('pad').querySelector('[data-n=ok]')); };
    $('pad').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      const n = b.dataset.n;
      if (n === 'del') pin = pin.slice(0, -1);
      else if (n === 'ok') return submit(b);
      else if (pin.length < PIN_LEN) pin += n;
      dots(); if (n !== 'del') auto();
    };
    document.onkeydown = e => {
      if (!$('pad')) { document.onkeydown = null; return; }
      if (/^\d$|^Enter$|^Backspace$/.test(e.key)) e.preventDefault(); // 눌린 버튼이 한 번 더 눌리지 않게
      if (/^\d$/.test(e.key) && pin.length < PIN_LEN) { pin += e.key; dots(); auto(); }
      else if (e.key === 'Backspace') { pin = pin.slice(0, -1); dots(); }
      else if (e.key === 'Enter') submit($('pad').querySelector('[data-n=ok]'));
    };
  }

  function renderLock() {
    setTop(APP);
    main.innerHTML = `<div class="login"><h2>선생님 화면</h2><p class="muted small">지문(또는 얼굴 인식)으로 열어 주세요.</p>
      <div class="row" style="justify-content:center;margin-top:14px"><button class="btn primary" id="unlock">지문으로 열기</button>
      <button class="btn" id="usePin">핀으로 로그인</button></div><p class="err" id="err"></p></div>`;
    const go = () => run($('unlock'), async () => {
      try { await bioUnlock(); await start(true); } catch (e) { $('err').textContent = '지문 확인이 취소되었거나 실패했습니다.'; }
    });
    $('unlock').onclick = go;
    $('usePin').onclick = () => { clearLogin(); renderLogin(); };
    go();
  }

  async function logout() {
    try { await api('logout'); } catch (e) { /* 이미 끊긴 로그인 */ }
    clearLogin(); renderLogin();
  }

  /* ---------- 툴팁: 그래프 점 ---------- */
  function showTip(dot) {
    document.querySelectorAll('.tip').forEach(t => t.remove());
    if (!dot) return;
    const wrap = dot.closest('.gwrap'), r = dot.getBoundingClientRect(), w = wrap.getBoundingClientRect();
    const tip = document.createElement('div');
    tip.className = 'tip'; tip.innerHTML = dot.dataset.tip;
    const left = r.left + r.width / 2 - w.left;
    tip.style.left = Math.min(Math.max(left, 70), w.width - 70) + 'px';
    tip.style.top = (r.top + r.height / 2 - w.top) + 'px';
    wrap.appendChild(tip);
  }
  document.addEventListener('click', e => showTip(e.target.closest('.g-hit')));
  document.addEventListener('mouseover', e => { const d = e.target.closest('.g-hit'); if (d) showTip(d); });
  document.addEventListener('mouseout', e => { if (e.target.closest('.g-hit')) showTip(null); });

  /* ---------- 시작 ---------- */
  // 이 기기에 로그인이 남아 있으면 핀 없이 바로 그 사람 화면으로 갑니다.
  async function start(unlocked) {
    if (!S.token) return renderLogin();
    if (!unlocked && S.me && S.me.role === 'teacher' && load(KEY.passkey)) return renderLock();
    main.innerHTML = '<p class="muted center pad">불러오는 중…</p>';
    if (window.splash) window.splash.show(S.me && S.me.name);  // 로딩 화면에 'OOO의 학습일지'
    try {
      const j = await api('home');
      S.me = j.me; save(KEY.me, JSON.stringify(j.me));
      if (j.me.role === 'student') { S.view = j.view; S.tab = 'home'; if (j.view.needGrades) renderGradeForm(); else renderStudent(); }
      else { S.students = j.students; renderTeacherHome(); }
    } catch (e) {
      if (!e.handled) main.innerHTML = `<div class="login"><p class="err">${esc(e.message)}</p><button class="btn" id="retry">다시 시도</button></div>`;
      if ($('retry')) $('retry').onclick = () => start(true);
    } finally {
      if (window.splash) window.splash.hide();
    }
  }

  /* ---------- HOME (학생·선생님 공통) ---------- */
  function coverHTML(b) {
    if (b.cover) {
      const src = /^https?:\/\//.test(b.cover) ? b.cover : './covers/' + encodeURIComponent(b.cover);
      return `<img class="cover" src="${esc(src)}" alt="${esc(b.title)} 표지">`;
    }
    return `<div class="cover empty" aria-hidden="true">${esc(b.title)}</div>`;
  }

  // 숙제 완료율: 최근 8회(과제를 낸 날 8번) 또는 전체
  function recentTasks(tasks, n) {
    const ds = Array.from(new Set(tasks.map(t => t.date))).sort().reverse().slice(0, n);
    return tasks.filter(t => ds.indexOf(t.date) >= 0);
  }
  function rateOf(tasks) {
    let full = 0, part = 0, miss = 0;
    tasks.forEach(t => { if (t.state === '완료') full++; else if (t.state === '부분') part++; else if (t.state === '미완료') miss++; });
    const total = full + part + miss;
    return total ? {rate: (full + part * 0.5) / total, full: full, part: part, miss: miss} : null;
  }
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-rate]'); if (!b) return;
    S.rateMode = b.dataset.rate;
    const card = b.closest('.ratecard'); if (!card) return;
    const v = S.view, tr = S.rateMode === 'all' ? rateOf(v.tasks) : rateOf(recentTasks(v.tasks, 8));
    card.querySelectorAll('[data-rate]').forEach(x => x.classList.toggle('on', x === b));
    const old = card.querySelector('.donut-wrap, .muted:not(.small)');
    const html = tr ? donutHTML(tr) : '<div class="muted">아직 검사한 과제가 없습니다.</div>';
    if (old) old.outerHTML = html; else card.insertAdjacentHTML('beforeend', html);
  });
  function donutHTML(tr) {
    const R = 38, C = 2 * Math.PI * R, GAP = 2;
    const segs = [['완료', tr.full, 'var(--ok)'], ['부분', tr.part, 'var(--part)'], ['미완료', tr.miss, 'var(--bad)']].filter(s => s[1]);
    const total = tr.full + tr.part + tr.miss;
    let at = 0;
    const arcs = segs.map(([name, n, color]) => {
      const len = C * n / total;
      const draw = segs.length > 1 ? Math.max(len - GAP, 0.5) : len;
      const el = `<circle r="${R}" cx="50" cy="50" fill="none" stroke="${color}" stroke-width="13"
        stroke-dasharray="${draw} ${C - draw}" stroke-dashoffset="${-at}"><title>${name} ${n}개</title></circle>`;
      at += len;
      return el;
    }).join('');
    return `<div class="donut-wrap">
      <svg class="donut" viewBox="0 0 100 100" role="img" aria-label="과제 완료율 ${pct(tr.rate)}">
        <g transform="rotate(-90 50 50)"><circle r="${R}" cx="50" cy="50" fill="none" stroke="var(--g2)" stroke-width="13"/>${arcs}</g>
        <text x="50" y="50" text-anchor="middle" dominant-baseline="central" class="donut-num">${pct(tr.rate)}</text></svg>
      <ul class="legend">
        <li><i style="background:var(--ok)"></i>완료 <b>${tr.full}</b></li>
        <li><i style="background:var(--part)"></i>부분 <b>${tr.part}</b></li>
        <li><i style="background:var(--bad)"></i>미완료 <b>${tr.miss}</b></li>
        <li class="muted small">부분 완료는 0.5개로 계산 · 확인 전 과제는 빠짐</li></ul></div>`;
  }

  function taskListHTML(items) {
    return `<ul class="list">${items.map(t => `<li class="row"><span class="grow">${esc(t.text)}</span>${stateTag(t.state)}</li>`).join('')}</ul>`;
  }
  function lessonHTML(items, brief) {
    const seen = {};
    items = items.reduce((out, i) => {
      const k = (i.book || '') + '|' + i.code;
      if (!seen[k]) { seen[k] = Object.assign({}, i); out.push(seen[k]); return out; }
      const m = seen[k]; m.done = m.done || i.done;
      if (i.memo && (m.memo || '').indexOf(i.memo) < 0) m.memo = m.memo ? m.memo + ' · ' + i.memo : i.memo;
      return out;
    }, []);
    if (brief) return `<ul class="list brief">${items.map(i => `<li><b>${esc(i.code)}</b> ${esc(i.name)}${i.done ? ' <span class="tag done">완료</span>' : ''}${i.memo ? `<span class="bm"> · ${esc(i.memo)}</span>` : ''}</li>`).join('')}</ul>`;
    return `<ul class="list">${items.map(i => `<li><b>${esc(i.code)}</b> ${esc(i.name)} ${i.done ? '<span class="tag done">단원 완료</span>' : ''}
      ${i.memo ? `<div class="memo">${esc(i.memo)}</div>` : ''}</li>`).join('')}</ul>`;
  }

  // HOME: [책 | 다음 수업] 같은 크기 두 칸 → 이번 과제(학생은 체크박스) → 지난 수업내용
  // 교재 완료: 수강책 상태가 '완료'이거나 진도율 단원을 모두 끝냈을 때 → 보고서 '완료 교재'로
  // 진행 중인 단원이 생겼는데 진도율이 0%면 1%로 보이고 막대 첫 칸을 칠함
  const started = b => b.units.some(u => u.counts && (u.done || u.logs.length));
  const rateOfBook = b => Math.max(b.rate || 0, started(b) ? 0.01 : 0);
  const barW = b => { const r = rateOfBook(b); return r >= 0.01 && (b.rate || 0) < 0.06 ? 'max(1%, 16px)' : Math.round(r * 100) + '%'; };
  const bookDone = b => b.status === '완료' || (b.units.some(u => u.counts) && b.rate >= 1);
  const activeBooks = v => v.books.filter(b => !bookDone(b));
  function homeHTML(v, mine, teacherMid, ex) {
    ex = ex || {};
    // 진행 중인 교재가 여러 권이면 위 패널에 차례로, 지정 전이면 교재 칸은 비움
    const books = activeBooks(v);
    const book = books[0];
    const dd = v.next ? Math.round((new Date(v.next.date + 'T00:00:00') - new Date(v.today + 'T00:00:00')) / 864e5) : null;
    const ddText = dd === null ? '' : dd === 0 ? 'D-DAY' : 'D-' + dd;
    const hero = `<section class="hero">
      <div class="hero-main">
        <div class="hero-label">${subjOf(v) ? `<b class="hero-subj">${esc(subjOf(v))}</b> ` : ''}${ex.round ? `<b class="hero-no ${ex.over ? 'over' : ''}">${ex.round}회</b> ` : ''}${dd === 0 ? '오늘 수업' : '다음 수업'}</div>
        ${v.next ? `<div class="hero-date-row"><div class="hero-date">${md(v.next.date)}</div>${ex.dateSide || ''}</div>
          <div class="hero-when">${esc(v.next.time)}${v.next.end ? '~' + esc(v.next.end) : ''} <span class="hero-dd">${ddText}</span></div>
          ${v.next.memo ? `<div class="hero-memo">${esc(v.next.memo)}</div>` : ''}`
        : '<div class="hero-when">아직 잡히지 않았어요</div>'}
        ${books.length ? books.map(b => `<div class="hero-book"><span>교재</span> ${esc(b.title)}</div>
          <div class="hero-bar"><i style="width:${barW(b)}"></i></div>
          <div class="hero-rate">진도 <b>${pct(rateOfBook(b))}</b></div>`).join('') : '<div class="hero-book"><span>교재</span></div>'}
        ${ex.heroBottom || ''}
      </div>
      ${books.length ? `<div class="hero-cover ${books.length > 1 ? 'multi' : ''}">${books.map(coverHTML).join('')}</div>` : ''}
    </section>`;
    const ct = v.currentTasks;
    const item = t => mine
      ? `<li class="row"><label class="check grow ${t.self ? 'done' : ''}"><input type="checkbox" data-self="${esc(t.id)}" ${t.self ? 'checked' : ''}>
          <span>${esc(t.text)}</span></label>${t.state !== '미검사' ? stateTag(t.state) : ''}</li>`
      : `<li class="row"><span class="grow">${esc(t.text)}</span>${t.self ? '<span class="tag self">학생 체크</span>' : ''}${stateTag(t.state)}</li>`;
    const doneN = ct.items.filter(t => t.self).length;
    const tasks = ct.items.length
      ? `<div class="muted small">${md(ct.date)} 냄${ct.items[0].due ? ' · <b class="due-in">' + md(ct.items[0].due) + ' 수업까지</b>' : ''}</div><ul class="list tasks">${ct.items.map(item).join('')}</ul>`
      : '<div class="muted">과제가 없습니다.</div>';
    const lp = v.lastProgress;
    const last = lp.items.length
      ? `<div class="muted small">${md(lp.date)}</div>${lessonHTML(lp.items, true)}`
      : '<div class="muted">아직 기록이 없습니다.</div>';
    return `<div class="today"><span>${longDate(v.today)}</span>${ex.todaySide || ''}</div>
      ${hero}
      ${teacherMid != null ? teacherMid : `<section class="card todo"><div class="card-head"><h2>이번 과제</h2>${ct.items.length ? `<span class="count-pill">${doneN}/${ct.items.length}</span>` : ''}</div>${tasks}</section>`}
      <section class="card note"><h2>지난 수업내용</h2>${last}</section>`;
  }

  // 학습 보고서: 출석(8회) → 목차별 진도 → 이번 달에 한 것 → 숙제 완료율 → 최근 과제 → 성적
  // 수업 2회씩 한 장, 옆으로 넘기기 (최신이 첫 장)
  function swipeHTML(items) {
    const pages = [];
    for (let i = 0; i < items.length; i += 1) pages.push(items[i]);
    if (pages.length < 2) return pages.join('');
    return `<div class="swipe"><div class="swipe-track">${pages.map(p => `<div class="swipe-page">${p}</div>`).join('')}</div>
      <div class="swipe-dots"><button type="button" class="sw-arrow" data-sw="-1" aria-label="이전">‹</button>${pages.map((_, i) => `<button type="button" class="sw-dot ${i ? '' : 'on'}" data-go="${i}" aria-label="${i + 1}번째"><i></i></button>`).join('')}<button type="button" class="sw-arrow" data-sw="1" aria-label="다음">›</button></div></div>`;
  }
  // PC: 점·화살표를 눌러 넘기기
  document.addEventListener('click', e => {
    const b = e.target.closest('.swipe-dots button'); if (!b) return;
    const t = b.closest('.swipe').querySelector('.swipe-track');
    const n = t.children.length, cur = Math.round(t.scrollLeft / t.clientWidth);
    const i = b.dataset.go != null ? +b.dataset.go : Math.max(0, Math.min(n - 1, cur + (+b.dataset.sw)));
    t.scrollTo({left: i * t.clientWidth, behavior: 'smooth'});
  });
  document.addEventListener('scroll', e => {
    const t = e.target;
    if (!t.classList || !t.classList.contains('swipe-track')) return;
    const i = Math.round(t.scrollLeft / t.clientWidth);
    t.parentNode.querySelectorAll('.sw-dot').forEach((d, k) => d.classList.toggle('on', k === i));
  }, true);

  // 학생 화면 출석: 3×3 칸, 가운데는 돌 블록, 출석하면 금괴가 왼쪽 위부터 시계 방향으로 채워짐 (8회 과정일 때)
  // 출석 보상: 8회(한 회차)를 마칠 때마다 한 단계씩 귀한 재료로
  const TIERS = ['금조각', '금주괴', '금블럭', '청금석', '레드스톤', '자수정', '에메랄드', '에메랄드 블럭', '다이아몬드', '다이아몬드 블럭', '네더라이트 주괴', '네더라이트 블럭'];
  const TOP_TIER = TIERS.length - 1;
  function craftHTML(n, size, tier) {
    if (size !== 8) return '';
    const item = 't' + Math.max(0, Math.min(TOP_TIER, tier || 0));
    const order = [0, 1, 2, 5, 8, 7, 6, 3];   // 칸 번호(0~8): 왼쪽 위 → 오른쪽 → 아래로 → 왼쪽 → 위로 (시계 방향)
    const cells = Array.from({length: 9}, (_, i) => i === 4 ? 'core' : (order.indexOf(i) < n ? item : ''));
    return `<div class="craft" role="img" aria-label="출석 ${n}/8">${cells.map(c => `<i class="${c}"></i>`).join('')}</div>`;
  }
  function reportHTML(v) {
    if (!v.attendance || !v.history) return '<p class="err">서버를 새 버전으로 다시 배포해야 보고서가 보입니다.</p>';
    const a = v.attendance;
    const firstDay = (v.attendedDates || [])[0] || '';
    const dots = Array.from({length: a.size}, (_, i) => `<i class="${i < a.pos ? 'full' : ''}"></i>`).join('');
    const attend = a.count
      ? (a.size === 8 && document.body.classList.contains('mc')
        ? `<div class="att-box">${craftHTML(a.pos, a.size, a.tier || 0)}<div class="big">${a.pos}/${a.size}회${firstDay ? `<small class="first-day">최초 수업 ${md(firstDay)}</small>` : ''}</div>
          <div class="chips">${a.cycleDates.map((d, i) => `<span class="chip">${i + 1}회 ${md(d)}</span>`).join('')}</div></div>`
        : `<div class="att"><div><div class="big">${a.pos}/${a.size}회${firstDay ? `<small class="first-day">최초 수업 ${md(firstDay)}</small>` : ''}</div></div>
          <div class="att-dots" aria-hidden="true">${dots}</div></div>
          <div class="chips">${a.cycleDates.map((d, i) => `<span class="chip">${i + 1}회 ${md(d)}</span>`).join('')}</div>`)
      : '<div class="muted">아직 출석 기록이 없습니다.</div>';
    const doneBooks = v.books.filter(bookDone);
    const doneHTML = doneBooks.length ? `<section class="card span2 donebooks"><h2>완료 교재</h2>${doneBooks.map(b => {
      const last = b.units.reduce((m, u) => u.logs.reduce((mm, l) => (l.date > mm ? l.date : mm), m), '');
      return `<div class="done-book">${coverHTML(b)}<div><b>${esc(b.title)}</b><div class="muted small">${esc(b.subject)}${last ? ' · ' + md(last) + ' 완료' : ''}</div></div></div>`;
    }).join('')}</section>` : '';
    const units = activeBooks(v).map(b => {
      const counted = b.units.filter(u => u.counts);
      const cells = counted.map(u => {
        const st = u.done ? 'done' : u.logs.length ? 'doing' : 'todo';
        const label = st === 'done' ? '완료' : st === 'doing' ? '진행 중' : '시작 전';
        return `<div class="ucell ${st}" title="${esc(u.code + '. ' + u.name + ' · ' + label)}"><b>${esc(u.code)}</b><span>${esc(u.name)}</span><em>${label}</em></div>`;
      }).join('');
      return `<div class="bar-row"><span><b>${esc(b.title)}</b> <span class="muted small">${esc(b.subject)} · 완료 ${counted.filter(u => u.done).length}/${counted.length}단원</span></span><b>${pct(rateOfBook(b))}</b>
        <div class="bar"><i style="width:${barW(b)}"></i></div></div><div class="ugrid">${cells}</div>`;
    }).join('') || '<div class="muted">진행 중인 교재가 없습니다.</div>';
    const month = v.today.slice(0, 7);
    const monthLessons = v.history.filter(h => h.date.slice(0, 7) === month && h.progress.length);
    const monthHTML = monthLessons.length
      ? swipeHTML(monthLessons.map(h => `<div class="lesson"><div class="lesson-date">${md(h.date)}</div>${lessonHTML(h.progress)}</div>`))
      : '<div class="muted">이번 달 기록이 없습니다.</div>';
    const groups = {};
    v.tasks.forEach(t => { (groups[t.date] = groups[t.date] || []).push(t); });
    const recent = Object.keys(groups).sort().reverse().slice(0, 8);
    const tasksHTML = recent.length
      ? swipeHTML(recent.map(d => `<div class="lesson"><div class="lesson-date">${md(d)}</div>${taskListHTML(groups[d])}</div>`))
      : '<div class="muted">과제가 없습니다.</div>';
    const mode = S.rateMode || 'recent';
    const tr = mode === 'all' ? rateOf(v.tasks) : rateOf(recentTasks(v.tasks, 8));
    const rateTabs = `<div class="seg" role="tablist"><button type="button" data-rate="recent" class="${mode === 'recent' ? 'on' : ''}">최근 8회 기준</button><button type="button" data-rate="all" class="${mode === 'all' ? 'on' : ''}">전체</button></div>`;
    const rate = tr ? donutHTML(tr) : '<div class="muted">아직 검사한 과제가 없습니다.</div>';
    const m = parts(v.today)[1];
    return `<div class="grid two">
      <section class="card span2"><h2>${subjPre(v)}출석</h2>${attend}</section>
      <section class="card span2"><h2>목차별 진도</h2>${units}
        <div class="ulegend small muted"><span><i class="done"></i>완료</span><span><i class="doing"></i>진행 중</span><span><i class="todo"></i>시작 전</span></div></section>
      <section class="card span2"><h2>${m}월에 한 것</h2>${monthHTML}</section>
      <section class="card span2 ratecard"><div class="card-head"><h2>숙제 완료율</h2>${rateTabs}</div>${rate}</section>
      <section class="card span2 todo"><h2>최근 과제</h2>${tasksHTML}</section>
      ${gradesHTML(v)}${doneHTML}</div>`;
  }

  /* ---------- 성적 (첫 로그인 입력 · 보고서 그래프) ---------- */
  // 학생이 처음 열 때(또는 선생님이 다시 요청했을 때) 학교·학년·최근 성적을 받습니다.
  function renderGradeForm() {
    const v = S.view;
    setTop(v.student.name + ' ' + APP, null, '<button class="btn small" id="out">로그아웃</button>', (v.attendance || {}).tier);
    $('out').onclick = logout;
    const F = S.gform || (S.gform = {school: v.student.school || '', year: v.student.grade || '', rows: {}});
    const kinds = v.gradeKinds || {};
    const rowHTML = (subject, kind) => {
      const k = subject + '|' + kind;
      const r = F.rows[k] || (F.rows[k] = {exam: '', grade: 0, raw: '', none: false});
      const conf = kinds[kind];
      return `<div class="grow-row" data-row="${esc(k)}">
        <div class="row"><b class="grow">${kind}</b><button class="btn small ${r.none ? 'on' : ''}" data-none>아직 없음</button></div>
        <p class="hint">최근에 받은 ${esc(subject)} ${kind === '내신' ? '내신' : '모의고사'} 성적</p>
        ${r.none ? '' : `<div class="row">${conf.exams.map(x => `<button class="btn small ${r.exam === x ? 'on' : ''}" data-exam="${esc(x)}">${esc(x)}</button>`).join('')}</div>
        <div class="row" style="margin-top:4px">${Array.from({length: conf.max}, (_, i) => i + 1).map(n =>
          `<button class="btn small num ${r.grade === n ? 'on' : ''}" data-grade="${n}">${n}</button>`).join('')}<span class="small muted">등급</span></div>
        <label class="row small muted" style="margin-top:4px">원점수 <input class="text raw" type="number" inputmode="numeric" min="0" max="100" data-raw value="${esc(r.raw)}" placeholder="선택"></label>`}
      </div>`;
    };
    main.innerHTML = `<div class="login-wide">
      <p class="help">선생님이 성적 입력을 요청했어요. 최근에 받은 성적을 적어 주세요.</p>
      <section class="card"><h2>학교·학년</h2>
        <input class="text" id="gSchool" maxlength="40" placeholder="학교 이름" value="${esc(F.school)}">
        <div class="row" style="margin-top:6px">${(v.schoolYears || []).map(y => `<button class="btn small ${F.year === y ? 'on' : ''}" data-year="${y}">${y}</button>`).join('')}</div></section>
      ${(v.gradeSubjects || []).map(sub => `<section class="card" style="margin-top:10px"><h2>${esc(sub)}</h2>
        ${rowHTML(sub, '내신')}${rowHTML(sub, '모의고사')}</section>`).join('')}
      <div class="savebar"><p class="why" id="gWhy"></p><button class="btn primary" id="gSave">저장하기</button></div></div>`;
    // 못 누르는 이유를 버튼 바로 위에 보여 줌
    const why = () => {
      if (!F.school.trim()) return '학교 이름을 적으면 저장할 수 있어요';
      if (!F.year) return '학년을 고르면 저장할 수 있어요';
      for (const k of Object.keys(F.rows)) {
        const r = F.rows[k]; const [sub, kind] = k.split('|');
        if (!r.none && (!r.exam || !r.grade)) return `${sub} ${kind}: 시험과 등급을 고르거나 '아직 없음'을 눌러 주세요`;
      }
      return '';
    };
    const syncWhy = () => { const w = why(); $('gWhy').textContent = w; $('gWhy').hidden = !w; $('gSave').disabled = !!w; };
    syncWhy();
    $('gSchool').oninput = e => { F.school = e.target.value; syncWhy(); };
    main.querySelectorAll('[data-year]').forEach(b => { b.onclick = () => { F.year = b.dataset.year; renderGradeForm(); }; });
    main.querySelectorAll('[data-row]').forEach(el => {
      const r = F.rows[el.dataset.row];
      el.onclick = e => {
        const b = e.target.closest('button'); if (!b) return;
        if ('none' in b.dataset) r.none = !r.none;
        else if (b.dataset.exam) r.exam = b.dataset.exam;
        else if (b.dataset.grade) r.grade = Number(b.dataset.grade);
        renderGradeForm();
      };
      const raw = el.querySelector('[data-raw]');
      if (raw) raw.oninput = () => { r.raw = raw.value; };
    });
    $('gSave').onclick = () => run($('gSave'), async () => {
      if (!F.school.trim()) return toast('학교 이름을 적어 주세요.');
      if (!F.year) return toast('학년을 골라 주세요.');
      const entries = [];
      for (const k of Object.keys(F.rows)) {
        const r = F.rows[k]; const [subject, kind] = k.split('|');
        if (r.none) continue;
        if (!r.exam || !r.grade) return toast(`${subject} ${kind}: 시험과 등급을 고르거나 '아직 없음'을 눌러 주세요.`);
        entries.push({subject: subject, kind: kind, exam: r.exam, grade: r.grade, raw: r.raw});
      }
      const j = await api('saveGrades', {school: F.school.trim(), year: F.year, entries: entries});
      S.gform = null; S.view = j.view; S.tab = 'home';
      toast('저장했습니다.'); renderStudent();
    });
  }

  // 등급 변화: 과목·구분(내신/모의고사)마다 작은 그래프 하나. 1등급이 위.
  function gradeChart(list, max) {
    const W = 300, H = 120, L = 40, R = 26, T = 14, B = 26;
    const x = i => list.length === 1 ? (L + W - R) / 2 : L + i * (W - L - R) / (list.length - 1);
    const y = g => T + (g - 1) * (H - T - B) / (max - 1);
    const grid = [1, max].map(g => `<line x1="${L}" x2="${W - R}" y1="${y(g)}" y2="${y(g)}" class="g-grid"/>
      <text x="${L - 6}" y="${y(g)}" class="g-axis" text-anchor="end" dominant-baseline="central">${g}등급</text>`).join('');
    const line = list.length > 1 ? `<polyline class="g-line" points="${list.map((p, i) => x(i) + ',' + y(p.grade)).join(' ')}"/>` : '';
    const showLabel = i => list.length <= 6 || i === 0 || i === list.length - 1;
    const tipOf = (p, i) => {
      const prev = list[i - 1], d = prev ? prev.grade - p.grade : 0;
      const chg = !prev ? '<span class="muted">처음 입력</span>' : d > 0 ? `<span class="up">▲ ${d}등급</span> <span class="muted">이전 대비</span>`
        : d < 0 ? `<span class="down">▼ ${-d}등급</span> <span class="muted">이전 대비</span>` : '<span class="muted">이전과 같음</span>';
      return `<span class="muted">${esc(p.exam)}</span><br><b>${p.grade}등급</b>${p.raw != null ? ' · ' + p.raw + '점' : ''}<br>${chg}`;
    };
    const dots = list.map((p, i) => `<g><circle class="g-dot" cx="${x(i)}" cy="${y(p.grade)}" r="4.5"/>
      <circle class="g-hit" cx="${x(i)}" cy="${y(p.grade)}" r="14" fill="transparent" data-tip="${esc(tipOf(p, i))}"/>
      ${showLabel(i) ? `<text x="${x(i)}" y="${y(p.grade) - 9}" class="g-val" text-anchor="middle">${p.grade}</text>` : ''}
      ${showLabel(i) ? `<text x="${x(i)}" y="${H - 8}" class="g-axis" text-anchor="middle">${esc(p.exam.replace(' 모의고사', '모의'))}</text>` : ''}</g>`).join('');
    return `<div class="gwrap"><svg class="gchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="등급 변화">${grid}${line}${dots}</svg></div>`;
  }

  function gradesHTML(v) {
    if (!v.grades) return '';
    const kinds = v.gradeKinds || {};
    const blocks = [];
    const teacher = S.me && S.me.role === 'teacher';
    (v.gradeSubjects || []).forEach(sub => ['내신', '모의고사'].forEach(kind => {
      const list = v.grades.filter(g => g.subject === sub && g.kind === kind);
      if (!list.length) return;
      const first = list[0], last = list[list.length - 1];
      const diff = first.grade - last.grade;
      // 성적이 오른 경우만 학생 화면에 보임 (선생님 화면에는 모두 보이고 표시만 붙음)
      if (diff <= 0 && !teacher) return;
      const sum = list.length === 1 ? `처음 입력 <b>${first.grade}등급</b>`
        : `처음 <b>${first.grade}등급</b> → 지금 <b>${last.grade}등급</b>${diff > 0 ? ` <span class="tag 완료">${diff}등급 올림</span>` : ''}`;
      const hiddenNote = diff <= 0 ? '<div class="small muted">오르지 않아 학생 화면에는 안 보임</div>' : '';
      blocks.push(`<div class="gblock"><div class="row"><b class="grow">${esc(sub)} ${kind}</b><span class="small">${sum}</span></div>${hiddenNote}
        ${list.length > 1 ? gradeChart(list, (kinds[kind] || {}).max || 9) : ''}
        <table class="gtable small"><tr><th>시험</th><th>등급</th><th>원점수</th></tr>${list.map(g =>
          `<tr><td>${esc(g.exam)}</td><td>${g.grade}</td><td>${g.raw == null ? '—' : g.raw}</td></tr>`).join('')}</table></div>`);
    }));
    if (!teacher && !blocks.length) return '';
    const status = v.needGrades ? '<span class="tag 미검사">학생 입력 기다리는 중</span> <button class="btn small" id="cancelGrades">요청 취소</button>'
      : (v.gradesDate ? `<span class="small muted">마지막 입력 ${md(v.gradesDate)}</span>` : '');
    return `<section class="card span2"><div class="row"><h2 class="grow" style="margin:0">성적 변화</h2>
        ${teacher ? status + (v.needGrades ? '' : ' <button class="btn small" id="askGrades">성적 입력 요청 보내기</button>') : ''}</div>
      <div class="gblocks">${blocks.join('') || '<p class="muted" style="margin:6px 0 0">아직 입력한 성적이 없습니다.</p>'}</div></section>`;
  }

  // 옆으로 밀기: 가로로 충분히 밀었을 때만 (세로 스크롤·카드 안 스와이프·그래프는 제외)
  function pageSwipe(el, go) {
    let x0 = null, y0 = 0;
    el.addEventListener('touchstart', e => {
      if (e.touches.length !== 1 || e.target.closest('.swipe, .gwrap, input, textarea')) { x0 = null; return; }
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, {passive: true});
    el.addEventListener('touchend', e => {
      if (x0 === null) return;
      const t = e.changedTouches[0], dx = t.clientX - x0, dy = t.clientY - y0;
      x0 = null;
      if (Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.8) go(dx < 0 ? -1 : 1);
    }, {passive: true});
  }
  // 학생 체크 저장: 누르는 대로 화면은 바로 바뀌고, 서버엔 마지막 상태를 차례로 보냄 (저장 중에도 다시 누를 수 있음)
  const selfWant = {}, selfBusy = {};
  function saveSelf(id, on) {
    selfWant[id] = on;
    if (selfBusy[id]) return;
    selfBusy[id] = true;
    const send = want => api('checkMyTask', {id, done: want})
      .then(j => { if (selfWant[id] === want) { S.view = j.view; selfBusy[id] = false; } else send(selfWant[id]); })
      .catch(e => {
        selfBusy[id] = false;
        const cb = document.querySelector('[data-self="' + CSS.escape(id) + '"]');
        if (cb) { cb.checked = !want; cb.closest('label').classList.toggle('done', !want); }
        if (!e.handled) toast(e.message);
      });
    send(on);
  }
  function renderStudent() {
    setTop(S.view.student.name + ' ' + APP, null, '<button class="btn small" id="out">로그아웃</button>', (S.view.attendance || {}).tier);
    $('out').onclick = logout;
    main.innerHTML = `<nav class="tabs">${[['home', 'HOME'], ['report', '학습 보고서']].map(([k, label]) =>
      `<button class="btn ${S.tab === k ? 'on' : ''}" data-tab="${k}">${label}</button>`).join('')}</nav><div id="pane"></div>`;
    main.querySelector('.tabs').onclick = e => {
      const b = e.target.closest('[data-tab]'); if (b) { S.tab = b.dataset.tab; renderStudent(); }
    };
    $('pane').innerHTML = S.tab === 'report' ? reportHTML(S.view) : homeHTML(S.view, true, null, roundOf(S.view));
    $('pane').classList.add('enter');
    pageSwipe($('pane'), dir => {
      const next = dir < 0 ? 'report' : 'home';
      if (next !== S.tab) { S.tab = next; renderStudent(); window.scrollTo(0, 0); }
    });
    // 학생 체크: 체크하면 취소줄, 풀면 취소줄 없어짐. 화면은 바로 바꾸고 저장은 뒤에서.
    $('pane').querySelectorAll('[data-self]').forEach(cb => {
      cb.onchange = () => {
        const on = cb.checked, label = cb.closest('label');
        label.classList.toggle('done', on);
        (S.view.tasks || []).concat(S.view.currentTasks ? S.view.currentTasks.items : []).forEach(t => { if (t.id === cb.dataset.self) t.self = on; });
        const pill = $('pane').querySelector('.count-pill');
        if (pill) { const all = $('pane').querySelectorAll('[data-self]'); pill.textContent = [...all].filter(x => x.checked).length + '/' + all.length; }
        saveSelf(cb.dataset.self, on);
      };
    });
  }

  /* ---------- 선생님: 학생 목록 ---------- */
  async function renderTeacherHome() {
    const bio = await bioAvailable();
    const hasKey = !!load(KEY.passkey);
    setTop(APP, null,
      (bio ? `<button class="btn small ${hasKey ? 'on' : ''}" id="bio">${hasKey ? '지문 켜짐' : '지문 등록'}</button>` : '') +
      '<button class="btn small" id="out">로그아웃</button>');
    $('out').onclick = logout;
    if ($('bio')) $('bio').onclick = () => run($('bio'), async () => {
      if (load(KEY.passkey)) {
        if (confirm('이 기기의 지문 잠금을 끌까요?')) { save(KEY.passkey, ''); toast('지문 잠금을 껐습니다.'); }
      } else {
        try { await bioRegister(); toast('다음부터 지문으로 엽니다.'); } catch (e) { toast('지문 등록이 취소되었습니다.'); }
      }
      renderTeacherHome();
    });
    main.innerHTML = S.students.length
      ? `<div class="students">${S.students.map(s => `<button class="btn student-btn" data-id="${esc(s.id)}">
          <b><img class="ava" src="${avaSrc((s.attendance || {}).tier || 0)}" alt="">${esc(s.name)}</b>
          <span>${[esc(s.grade), s.attendance ? s.attendance.pos + '/' + s.attendance.size + '회' : ''].filter(Boolean).join(' · ') || '&nbsp;'}</span>
          <span>${s.next ? '다음 ' + md(s.next.date) : '다음 수업 없음'}</span>
          <span>${s.pending ? '검사할 과제 ' + s.pending + '개' : '검사할 과제 없음'}</span></button>`).join('')}</div>`
      : '<p class="muted center pad">학생 탭에 학생이 없습니다.</p>';
    main.querySelectorAll('.student-btn').forEach(b => { b.onclick = () => run(b, () => openStudent(b.dataset.id)); });
  }

  async function openStudent(id) {
    const j = await api('student', {studentId: id});
    Object.assign(S, {sid: id, view: j.view, tab: 'home', picks: {}, checks: {}, edit: '', showChecked: false,
      progDate: j.view.today, taskDate: j.view.today});
    S.book = (S.view.books[0] || {}).id || '';
    renderTeacherStudent();
  }

  /* ---------- 선생님: 학생 화면 ---------- */
  const TABS = [['home', 'HOME'], ['prog', '진도 기록'], ['task', '과제'], ['report', '보고서']];
  function renderTeacherStudent() {
    const v = S.view;
    setTop(v.student.name + ' ' + APP, () => run(null, async () => { const j = await api('home'); S.students = j.students; renderTeacherHome(); }), '', (v.attendance || {}).tier);
    const pending = v.pendingTasks.length;
    main.innerHTML = `<nav class="tabs">${TABS.map(([k, label]) =>
      `<button class="btn ${S.tab === k ? 'on' : ''}" data-tab="${k}">${label}${k === 'home' && pending ? ` <span class="count">${pending}</span>` : ''}</button>`).join('')}</nav>
      <div id="pane"></div>`;
    main.querySelector('.tabs').onclick = e => {
      const b = e.target.closest('[data-tab]'); if (!b) return;
      S.tab = b.dataset.tab; S.edit = ''; renderTeacherStudent();
    };
    if (S.tab === 'check') S.tab = 'home';
    ({home: paneHome, report: paneReport, prog: paneProgress, task: paneTask})[S.tab]();
    pane().classList.add('enter');
  }
  const pane = () => $('pane');
  function paneReport() {
    pane().innerHTML = reportHTML(S.view);
    const ask = $('askGrades');
    if (ask) ask.onclick = () => run(ask, async () => {
      if (!confirm('학생이 다음에 앱을 열면 성적 입력 화면이 뜹니다. 보낼까요?')) return;
      applyView(await api('requestGrades', {studentId: S.sid}));
      toast('성적 입력 요청을 보냈습니다.');
    });
    const cancel = $('cancelGrades');
    if (cancel) cancel.onclick = () => run(cancel, async () => {
      applyView(await api('requestGrades', {studentId: S.sid, on: false}));
      toast('요청을 취소했습니다.');
    });
  }
  function applyView(j) { S.view = j.view; S.edit = ''; renderTeacherStudent(); }
  const help = text => `<p class="help">${text}</p>`;

  // 숙제 검사 (선생님 HOME에 들어감)
  function checkHTML(v) {
    const row = t => {
      const cur = S.checks[t.id] || t.state;
      return `<div class="task" data-id="${esc(t.id)}" data-orig="${esc(t.state)}"><div><div>${esc(t.text)}</div>
        <div class="muted small">${md(t.date)}${t.checked ? ' · ' + md(t.checked) + ' 검사' : ''}${t.self ? ' · <span class="tag self">학생 체크함</span>' : ''}</div></div>
        <div class="row">${['미검사', '완료', '부분', '미완료'].map(s => `<button class="btn small s-${s} ${cur === s ? 'on' : ''}" data-s="${s}">${stateLabel(s)}</button>`).join('')}</div></div>`;
    };
    const changed = Object.keys(S.checks).length;
    return `<section class="card checkcard"><div class="card-head"><h2>숙제 검사</h2><span class="count-pill">${v.pendingTasks.length}개 남음</span></div>
        ${v.pendingTasks.length ? v.pendingTasks.map(row).join('') : '<p class="muted" style="margin:0">검사할 과제가 없습니다.</p>'}
        ${v.pendingTasks.length ? `<div class="row" style="margin-top:8px;justify-content:flex-end"><button class="btn small primary" id="saveCheck" ${changed ? '' : 'disabled'}>검사 저장${changed ? ' (' + changed + ')' : ''}</button></div>` : ''}</section>`;
  }
  function bindCheck(root, redraw) {
    root.querySelectorAll('.checkcard .task').forEach(r => {
      r.onclick = e => {
        const b = e.target.closest('[data-s]'); if (!b) return;
        S.checks[r.dataset.id] = b.dataset.s;
        if (b.dataset.s === r.dataset.orig) delete S.checks[r.dataset.id];
        redraw();
      };
    });
    if ($('saveCheck')) $('saveCheck').onclick = () => run($('saveCheck'), async () => {
      const items = Object.keys(S.checks).map(id => ({id: id, state: S.checks[id]}));
      const j = await api('checkTasks', {studentId: S.sid, items: items});
      S.checks = {}; toast('검사 결과를 저장했습니다.'); applyView(j);
    });
  }
  // 선생님 HOME: 다음 수업 → 출석 체크(오늘) → 숙제 검사 → 지난 수업내용
  // 위 패널 수업이 이번 회차 몇 번째인지: 그 날 출석했으면 지금 수, 아니면 다음 번호 (8을 넘으면 9/8 → 새 회차 체크)
  function roundOf(v) {
    const nx = v.next, att = v.attendance || {pos: 0, size: 8};
    if (!nx) return {};
    const present = nx.date <= v.today && (v.attendedDates || []).indexOf(nx.date) >= 0;
    const no = present ? att.pos : att.pos + 1;
    return {round: no + '/' + att.size, over: no > att.size};
  }
  function paneHome() {
    const v = S.view, d = v.today, nx = v.next;
    // 출첵: 위 패널의 수업 날짜 옆. 그 날이 오늘이거나 지난 날일 때만 체크할 수 있음
    const canAtt = !nx || nx.date <= d;
    const attDate = canAtt && nx ? nx.date : d;
    const present = canAtt && (v.attendedDates || []).indexOf(attDate) >= 0;
    const heroBottom = `<label class="check att-chip ${canAtt ? '' : 'off'}" title="${canAtt ? md(attDate) + ' 출석' : '수업 날에 체크합니다'}">
        <input type="checkbox" id="attToday" ${present ? 'checked' : ''} ${canAtt ? '' : 'disabled'}><span>출첵</span></label>`;
    const dateSide = nx ? `<button class="btn small move-btn" id="mvOpen">날짜변경</button>` : '';
    const todaySide = `<label class="check small-check cycle-chip"><input type="checkbox" id="newCycle" ${v.cycleStart === d ? 'checked' : ''}><span>오늘부터 새 회차</span></label>`;
    pane().innerHTML = homeHTML(v, false, checkHTML(v), Object.assign({dateSide: dateSide, todaySide: todaySide, heroBottom: heroBottom}, roundOf(v)));
    if ($('mvOpen')) $('mvOpen').onclick = () => openMove(nx);
    bindCheck(pane(), paneHome);
    $('newCycle').onchange = e => {
      const cb = e.currentTarget, on = cb.checked;
      cb.disabled = true;
      api('startCycle', {studentId: S.sid, date: d, on: on})
        .then(j => { toast(on ? '오늘부터 새 회차를 셉니다.' : '새 회차를 취소했습니다.'); applyView(j); })
        .catch(err => { cb.checked = !on; cb.disabled = false; if (!err.handled) toast(err.message); });
    };
    $('attToday').onchange = e => {
      const cb = e.currentTarget, on = cb.checked;
      cb.disabled = true;
      api('setAttendance', {studentId: S.sid, date: attDate, present: on})
        .then(j => { toast(md(attDate) + (on ? ' 출석 체크했습니다.' : ' 출석을 취소했습니다.')); applyView(j); })
        .catch(err => { cb.checked = !on; cb.disabled = false; if (!err.handled) toast(err.message); });
    };
  }
  // 달력 팝업 (날짜 하나 고르기)
  function pickDate(cur, allow, label, done) {
    const box = document.createElement('div');
    box.className = 'modal-back';
    document.body.appendChild(box);
    let pick = cur;
    const close = () => { box.remove(); document.removeEventListener('keydown', key); };
    const key = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', key);
    const draw = () => {
      box.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(label)}"><h2>${esc(label)}</h2>
        ${dateBar(S.view, pick, 'pdCal', allow || (() => true), label)}
        <div class="row modal-foot"><button class="btn ghost" id="pdCancel">취소</button><button class="btn primary" id="pdOk">${md(pick)}로 정하기</button></div></div>`;
      bindDateBar('pdCal', x => { pick = x; draw(); }, draw);
      $('pdCancel').onclick = close;
      $('pdOk').onclick = () => { close(); done(pick); };
    };
    box.onclick = e => { if (e.target === box) close(); };
    calMonth.pdCal = (cur || S.view.today).slice(0, 7);
    draw();
  }
  // 날짜변경(보강) 팝업: 달력 + 시간
  function openMove(nx) {
    const v = S.view;
    let pick = nx.date, time = nx.time || '18:00', tp = '';
    const box = document.createElement('div');
    box.className = 'modal-back';
    document.body.appendChild(box);
    const close = () => { box.remove(); document.removeEventListener('keydown', esc_); };
    const esc_ = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', esc_);
    const draw = () => {
      const [h, mi] = (time || '00:00').split(':');
      box.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="수업 날짜 변경">
        <h2>날짜변경</h2>
        <p class="muted small" style="margin:0 0 8px">${md(nx.date)} ${esc(nx.time)} 수업을 옮깁니다</p>
        ${dateBar(v, pick, 'mvCal', x => x >= v.today, '바꿀 날짜')}
        <div class="time-row"><span class="small muted">시간</span>
          <button type="button" class="tsel ${tp === 'h' ? 'open' : ''}" data-tp="h">${h}시</button><b>:</b>
          <button type="button" class="tsel ${tp === 'm' ? 'open' : ''}" data-tp="m">${mi}분</button></div>
        ${tp ? `<div class="tgrid ${tp}">${(tp === 'h' ? Array.from({length: 15}, (_, k) => String(k + 8).padStart(2, '0')) : ['00', '10', '20', '30', '40', '50'])
          .map(x => `<button type="button" class="${x === (tp === 'h' ? h : mi) ? 'on' : ''}" data-tv="${x}">${x}</button>`).join('')}</div>` : ''}
        <div class="row modal-foot"><button class="btn ghost" id="mvCancel">취소</button><button class="btn primary" id="mvSave">${md(pick)}로 변경</button></div></div>`;
      const readTime = () => {};
      box.querySelectorAll('[data-tp]').forEach(b => { b.onclick = () => { tp = tp === b.dataset.tp ? '' : b.dataset.tp; draw(); }; });
      box.querySelectorAll('[data-tv]').forEach(b => { b.onclick = () => {
        time = tp === 'h' ? b.dataset.tv + ':' + mi : h + ':' + b.dataset.tv; tp = ''; draw();
      }; });
      bindDateBar('mvCal', x => { pick = x; draw(); }, draw);
      $('mvCancel').onclick = close;
      $('mvSave').onclick = () => run($('mvSave'), async () => {
        readTime();
        const j = await api('moveClass', {studentId: S.sid, from: nx.date, to: pick, time: time});
        close(); toast(md(pick) + ' ' + time + '로 옮겼습니다.'); applyView(j);
      });
    };
    box.onclick = e => { if (e.target === box) close(); };
    calMonth.mvCal = pick.slice(0, 7);
    draw();
  }


  // ② 진도 기록
  // 수업 날짜: 작은 달력. 수업한 날(출석 체크한 날)과 오늘, 다음 수업 날만 누를 수 있음.
  const calMonth = {};
  function classDays(v, cur) {
    const set = {};
    [v.today].concat(v.attendedDates || [], v.next ? [v.next.date] : [], cur ? [cur] : []).forEach(d => { if (d) set[d] = 1; });
    return set;
  }
  function dateBar(v, cur, id, allow, label) {
    const ok = allow ? null : classDays(v, cur);
    const ym = calMonth[id] || cur.slice(0, 7);
    calMonth[id] = ym;
    const [y, m] = ym.split('-').map(Number);
    const first = new Date(y, m - 1, 1).getDay(), days = new Date(y, m, 0).getDate();
    const pad = n => String(n).padStart(2, '0');
    const cells = Array.from({length: first}, () => '<i></i>').concat(Array.from({length: days}, (_, k) => {
      const d = `${y}-${pad(m)}-${pad(k + 1)}`;
      return `<button type="button" class="${d === cur ? 'on' : ''}${d === v.today ? ' today' : ''}" data-d="${d}" ${(allow ? allow(d) : ok[d]) ? '' : 'disabled'}>${k + 1}</button>`;
    })).join('');
    return `<div class="cal" id="${id}"><div class="cal-head"><span class="small muted">${label || '수업 날짜'} <b>${md(cur)}</b></span>
      <span><button type="button" class="cal-nav" data-mv="-1" aria-label="이전 달">‹</button><b>${m}월</b><button type="button" class="cal-nav" data-mv="1" aria-label="다음 달">›</button></span></div>
      <div class="cal-grid">${'일월화수목금토'.split('').map(w => `<em>${w}</em>`).join('')}${cells}</div></div>`;
  }
  function bindDateBar(id, set, redraw) {
    const box = $(id); if (!box) return;
    box.querySelectorAll('[data-d]').forEach(b => { b.onclick = () => set(b.dataset.d); });
    box.querySelectorAll('[data-mv]').forEach(b => { b.onclick = () => {
      const [y, m] = calMonth[id].split('-').map(Number), t = new Date(y, m - 1 + Number(b.dataset.mv), 1);
      calMonth[id] = t.getFullYear() + '-' + String(t.getMonth() + 1).padStart(2, '0'); redraw();
    }; });
  }
  // 최근 마지막 수업일: 오늘 수업이 있거나 오늘 출석했으면 오늘, 아니면 마지막으로 출석한 날 (없으면 오늘)
  function lastClassDay(v) {
    const t = v.today;
    if ((v.next && v.next.date === t) || (v.attendedDates || []).indexOf(t) >= 0) return t;
    const past = (v.attendedDates || []).filter(x => x <= t).sort();
    return past.length ? past[past.length - 1] : t;
  }
  // 패널 제목 앞에 과목명 (학생·선생님 공통) (과목이 여러 개인 학생 대비)
  const subjOf = v => Array.from(new Set(activeBooks(v).map(b => b.subject).filter(Boolean))).join('·');
  const subjPre = v => subjOf(v) ? esc(subjOf(v)) + ' · ' : '';
  const classDayLine = (v, d) => `<div class="classday"><b>${md(d)}</b> ${d === v.today ? '오늘 수업' : '최근 수업'}</div>`;
  function paneProgress() {
    const v = S.view;
    if (!v.books.length) { pane().innerHTML = '<p class="muted">수강책이 없습니다.</p>'; return; }
    const book = v.books.find(b => b.id === S.book) || v.books[0];
    S.book = book.id;
    let chapter = '';
    const units = book.units.map(u => {
      const pick = S.picks[book.id + '|' + u.code];
      const chDone = c => { const us = book.units.filter(x => x.chapter === c && x.counts); return us.length > 0 && us.every(x => x.done); };
      const head = u.chapter !== chapter ? `<div class="chapter">${esc(chapter = u.chapter)}${chDone(u.chapter) ? ' <span class="ch-done">완료</span>' : ''}</div>` : '';
      const logs = u.logs.map(l => S.edit === l.id
        ? `<div class="edit" data-log="${esc(l.id)}"><input type="date" class="text date" data-edate value="${esc(l.date)}">
            <input class="text" data-ememo value="${esc(l.memo)}" placeholder="메모 (선택)" maxlength="200">
            <button class="btn small primary" data-esave>저장</button>
            <button class="btn small ghost" data-ecancel>취소</button>
            <button class="btn small ghost danger" data-edel>삭제</button></div>`
        : `<div class="logrow"><span class="ld">${md(l.date)}</span><span class="lm">${l.memo ? esc(l.memo) : '<i>메모 없음</i>'}</span>
            <button class="btn small ghost icon edit-i" data-open="${esc(l.id)}" title="수정" aria-label="수정">수정</button><button class="btn small ghost danger icon del-i" data-del="${esc(l.id)}" title="삭제" aria-label="삭제">삭제</button></div>`).join('');
      // 한 줄: [체크] 단원 이름 …… [단원 완료]  /  그 아래: 오늘 한 곳 입력칸, 지난 기록
      const doneOn = u.done || !!(pick && pick.done);
      return head + `<div class="unit" data-code="${esc(u.code)}">
        <div class="uhead"><button class="upick ${pick ? 'on' : ''} ${u.done ? 'udone' : ''}" data-pick aria-pressed="${pick ? 'true' : 'false'}"><i class="box"></i><span class="uname"><b>${esc(u.code)}</b> ${esc(u.name)}</span>${u.done ? ' <span class="tag done heart-only" title="완료한 단원" aria-label="완료한 단원"></span>' : ''}</button>
          ${u.counts ? `<button class="btn small udone-btn ${doneOn ? 'on' : ''}" data-done>단원 완료</button>` : ''}</div>
        <div class="side">${pick ? `<div class="edit newlog"><label class="lbl">오늘 한 곳</label><input class="text memo-in" data-memo placeholder="예: 유형 1~6, 개념 정리" value="${esc(pick.memo)}" maxlength="200"></div>` : ''}
          <div class="logs">${logs || (u.counts ? '' : '<span>진도율 제외</span>')}</div></div></div>`;
    }).join('');
    const picked = Object.keys(S.picks).filter(k => k.indexOf(book.id + '|') === 0);
    S.progDate = lastClassDay(v);
    pane().innerHTML = `${v.books.length > 1 ? `<div class="row" style="margin-bottom:8px">${v.books.map(b =>
        `<button class="btn small ${b.id === book.id ? 'on' : ''}" data-book="${esc(b.id)}">${bookDone(b) ? '✓ ' : ''}${esc(b.title)}</button>`).join('')}</div>` : ''}
      ${classDayLine(v, S.progDate)}
      <section class="card"><h2>${S.me.role !== 'student' && book.subject ? esc(book.subject) + ' · ' : ''}${esc(book.title)} · 진도율 ${pct(rateOfBook(book))}</h2>${units}</section>
      <div class="savebar">${picked.length ? '' : '<p class="why">수업한 단원을 고르면 저장할 수 있어요</p>'}
        <button class="btn primary" id="saveProg" ${picked.length ? '' : 'disabled'}>${md(S.progDate)} 진도 저장${picked.length ? ' (' + picked.length + ')' : ''}</button></div>`;
    pane().querySelectorAll('[data-book]').forEach(b => { b.onclick = () => { S.book = b.dataset.book; paneProgress(); }; });
    pane().querySelectorAll('.unit').forEach(row => {
      const key = book.id + '|' + row.dataset.code;
      row.querySelector('[data-pick]').onclick = () => {
        if (S.picks[key]) delete S.picks[key]; else S.picks[key] = {memo: '', done: false};
        paneProgress();
        const m = pane().querySelector(`.unit[data-code="${CSS.escape(row.dataset.code)}"] [data-memo]`);
        if (m && window.matchMedia('(min-width: 600px)').matches) m.focus();
      };
      const memo = row.querySelector('[data-memo]');
      if (memo) memo.oninput = () => { S.picks[key].memo = memo.value; };
      // 단원 완료: 오늘 고른 단원이면 저장할 때 함께 완료, 안 골랐으면 골라 주면서 완료.
      // 이미 완료된 단원에서 누르면 (한 번 물어본 뒤) 완료를 취소합니다.
      const done = row.querySelector('[data-done]');
      if (done) done.onclick = () => {
        const u = book.units.find(x => x.code === row.dataset.code);
        if (u.done) {
          if (!confirm('이 단원의 완료를 취소할까요?')) return;
          const l = u.logs.filter(x => x.done).pop();
          if (!l) return;
          run(done, async () => {
            applyView(await api('updateProgress', {studentId: S.sid, id: l.id, date: l.date, memo: l.memo, done: false}));
            toast('단원 완료를 취소했습니다.');
          });
          return;
        }
        if (!S.picks[key]) S.picks[key] = {memo: '', done: true}; else S.picks[key].done = !S.picks[key].done;
        paneProgress();
      };
    });
    pane().querySelectorAll('[data-open]').forEach(b => { b.onclick = () => { S.edit = b.dataset.open; paneProgress(); }; });
    pane().querySelectorAll('[data-del]').forEach(b => { b.onclick = () => run(b, async () => {
      if (!confirm('이 진도 기록을 지울까요?')) return;
      applyView(await api('deleteProgress', {studentId: S.sid, id: b.dataset.del}));
      toast('기록을 지웠습니다.');
    }); });
    const ed = pane().querySelector('[data-log]');
    if (ed) {
      const id = ed.dataset.log;
      const log = book.units.reduce((f, u) => f || u.logs.find(l => l.id === id), null) || {};
      ed.querySelector('[data-edel]').onclick = e => run(e.currentTarget, async () => {
        if (!confirm('이 진도 기록을 지울까요?')) return;
        applyView(await api('deleteProgress', {studentId: S.sid, id: id}));
        S.edit = ''; toast('기록을 지웠습니다.');
      });
      ed.querySelector('[data-ecancel]').onclick = () => { S.edit = ''; paneProgress(); };
      ed.querySelector('[data-esave]').onclick = e => run(e.currentTarget, async () => {
        applyView(await api('updateProgress', {studentId: S.sid, id: id, date: ed.querySelector('[data-edate]').value,
          memo: ed.querySelector('[data-ememo]').value, done: !!log.done}));
        toast('기록을 고쳤습니다.');
      });
    }
    $('saveProg').onclick = () => run($('saveProg'), async () => {
      const entries = picked.map(k => ({code: k.split('|')[1], memo: S.picks[k].memo, done: S.picks[k].done}));
      const j = await api('saveProgress', {studentId: S.sid, bookId: book.id, date: S.progDate, entries: entries});
      picked.forEach(k => delete S.picks[k]);
      toast(md(S.progDate) + ' 진도를 저장했습니다.'); applyView(j);
    });
  }

  // ③ 과제 관리: 새 과제 + 지금까지 낸 과제 전체(고치기·지우기)
  function paneTask() {
    const v = S.view;
    const byDate = {};
    v.tasks.slice().reverse().forEach(t => { (byDate[t.date] = byDate[t.date] || []).push(t); });
    const dates = Object.keys(byDate);
    const group = d => `<div class="tday"><span class="tday-chip">${md(d)}</span>${byDate[d][0].due ? `<span class="tday-due">→ ${md(byDate[d][0].due)}까지</span>` : ''}</div><ul class="tlist">` + byDate[d].map(t => S.edit === t.id
      ? `<li class="task edit-task" data-task="${esc(t.id)}">
          <input class="text" data-ttext value="${esc(t.text)}" maxlength="300" aria-label="과제 내용">
          <div class="row tstate">${['미검사', '완료', '부분', '미완료'].map(x => `<button type="button" class="btn small s-${x} ${t.state === x ? 'on' : ''}" data-ts="${x}">${stateLabel(x)}</button>`).join('')}</div>
          <div class="row"><button type="button" class="btn small" data-tdate>날짜수정${S.editDate && S.editDate !== t.date ? ' · ' + md(S.editDate) : ''}</button><span class="grow"></span>
          <button class="btn small primary" data-tsave>저장</button><button class="btn small ghost" data-tdel>삭제</button>
          <button class="btn small ghost" data-tcancel>취소</button></div></li>`
      : `<li class="task"><span>${esc(t.text)} ${stateTag(t.state)}</span><button class="btn small" data-topen="${esc(t.id)}">수정</button></li>`).join('') + '</ul>';
    // 낸 과제 전체: 수업 8번치씩 한 장, 옆으로 넘기기
    const pages = [];
    for (let i = 0; i < dates.length; i += 8) pages.push(dates.slice(i, i + 8).map(group).join(''));
    const editPage = S.edit ? Math.floor(dates.findIndex(x => byDate[x].some(t => t.id === S.edit)) / 8) : 0;
    const list = pages.length > 1 ? swipeHTML(pages) : (pages[0] || '');
    const d = S.taskDate = v.today;
    const due = v.taskDue;
    // 자주 내는 과제: 오늘(최근 수업일) 진도 나간 단원 먼저, 다 끝낸 단원은 연하게
    const lp = v.lastProgress, seen = {};
    const chips = (lp.date && lp.date === lastClassDay(v) ? lp.items : [])
      .filter(x => !seen[x.code] && (seen[x.code] = 1))
      .map(x => ({text: x.code + ' ' + x.name, unit: true, done: x.done}))
      .concat(v.recentTaskTexts.map(t => ({text: t})));
    pane().innerHTML = `<section class="card"><div class="card-head"><h2>${subjPre(v)}새 과제</h2>${due ? `<span class="due">${md(due)} 수업까지</span>` : ''}</div>
        <textarea class="text" id="taskText" maxlength="300" placeholder="예) 자이스토리 B 유형 03~05"></textarea>
        ${chips.length ? `<div class="muted small" style="margin:8px 0 4px">자주 내는 과제 (누르면 위 칸에 채워짐)</div>
          <div class="row">${chips.map((c, i) => `<button class="btn small ${c.unit ? 'unit-chip' : ''} ${c.done ? 'done' : ''}" data-recent="${i}">${esc(c.text)}</button>`).join('')}</div>` : ''}
        <div class="row" style="justify-content:flex-end;margin-top:8px"><span class="small muted">${md(d)} 냄${due ? ' · ' + md(due) + '까지' : ''}</span>
          <button class="btn primary" id="addTask">과제 추가</button></div></section>
      <section class="card" style="margin-top:10px"><div class="card-head"><h2>과제 전체</h2>${dates.length ? `<span class="muted small">${dates.length}회 · 8회씩</span>` : ''}</div>${list || '<p class="muted" style="margin:0">아직 없습니다.</p>'}</section>`;
    const tr = pane().querySelector('.swipe-track');
    if (tr && editPage > 0) tr.scrollLeft = editPage * tr.clientWidth;
    pane().querySelectorAll('[data-recent]').forEach(b => { b.onclick = () => { $('taskText').value = chips[b.dataset.recent].text; $('taskText').focus(); }; });
    $('addTask').onclick = () => run($('addTask'), async () => {
      const text = $('taskText').value.trim();
      if (!text) { toast('과제 내용을 적어 주세요.'); return; }
      applyView(await api('addTask', {studentId: S.sid, text: text, date: S.taskDate}));
      toast('과제를 추가했습니다.');
    });
    pane().querySelectorAll('[data-topen]').forEach(b => { b.onclick = () => { S.edit = b.dataset.topen; S.editDate = ''; paneTask(); }; });
    const ed = pane().querySelector('[data-task]');
    if (ed) {
      const id = ed.dataset.task;
      ed.querySelector('[data-tcancel]').onclick = () => { S.edit = ''; S.editDate = ''; paneTask(); };
      const cur = (S.view.tasks.find(t => t.id === id) || {}).date;
      const txt = ed.querySelector('[data-ttext]');
      ed.querySelector('[data-tdate]').onclick = () => {
        const keep = txt.value;
        pickDate(S.editDate || cur, null, '낸 날짜', x => { S.editDate = x; paneTask(); const t2 = pane().querySelector('[data-ttext]'); if (t2) t2.value = keep; });
      };
      const orig = (S.view.tasks.find(t => t.id === id) || {}).state;
      let st = orig;
      ed.querySelectorAll('[data-ts]').forEach(b => { b.onclick = () => { st = b.dataset.ts; ed.querySelectorAll('[data-ts]').forEach(x => x.classList.toggle('on', x === b)); }; });
      ed.querySelector('[data-tsave]').onclick = e => run(e.currentTarget, async () => {
        let j = await api('updateTask', {studentId: S.sid, id: id, date: S.editDate || cur, text: txt.value});
        if (st !== orig) j = await api('checkTasks', {studentId: S.sid, items: [{id: id, state: st}]});
        applyView(j);
        toast('과제를 고쳤습니다.');
      });
      ed.querySelector('[data-tdel]').onclick = e => run(e.currentTarget, async () => {
        if (!confirm('이 과제를 지울까요? 검사 결과도 함께 지워집니다.')) return;
        applyView(await api('deleteTask', {studentId: S.sid, id: id}));
        toast('과제를 지웠습니다.');
      });
    }
  }

  start();
})();
