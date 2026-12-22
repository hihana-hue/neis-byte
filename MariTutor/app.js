/* 최산T와 열공노트 화면. 데이터는 Apps Script 서버(config.js의 주소)에서 받습니다. */
(() => {
  'use strict';
  const API = window.TUTOR_API_URL || '';
  const KEY = {token: 'mt_token', me: 'mt_me', passkey: 'mt_passkey'};
  const $ = id => document.getElementById(id);
  const main = $('main');
  const S = {token: load(KEY.token), me: loadJSON(KEY.me), students: [], view: null, sid: '', tab: 'sum', book: '', picks: {}, checks: {}};

  /* ---------- 공통 ---------- */
  function load(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function save(k, v) { try { v ? localStorage.setItem(k, v) : localStorage.removeItem(k); } catch (e) { /* 저장 불가 */ } }
  function loadJSON(k) { try { return JSON.parse(load(k) || 'null'); } catch (e) { return null; } }
  function esc(v) { return String(v == null ? '' : v).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c])); }
  function pct(r) { return r == null ? '—' : Math.round(r * 100) + '%'; }
  const WD = ['일', '월', '화', '수', '목', '금', '토'];
  function md(d) {
    if (!d) return '';
    const [y, m, day] = d.split('-').map(Number);
    return m + '/' + day + '(' + WD[new Date(y, m - 1, day).getDay()] + ')';
  }
  function daysFrom(today, d) {
    const a = new Date(today + 'T00:00:00'), b = new Date(d + 'T00:00:00');
    const n = Math.round((b - a) / 864e5);
    return n === 0 ? '오늘' : n === 1 ? '내일' : n + '일 뒤';
  }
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

  function setTop(title, back, right) {
    $('title').textContent = title;
    $('back').hidden = !back;
    $('back').onclick = back || null;
    $('topRight').innerHTML = right || '';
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
      rp: {name: '최산T와 열공노트'},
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
    setTop('최산T와 열공노트');
    let pin = '';
    main.innerHTML = `<div class="login">
      <h2>핀번호를 눌러 주세요</h2><p class="muted small" style="margin:0">숫자 4자리 이상</p>
      <div class="dots" id="dots"></div>
      <div class="pad-grid" id="pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => `<button class="btn" data-n="${n}">${n}</button>`).join('')}
        <button class="btn ghost" data-n="del" aria-label="지우기">⌫</button><button class="btn" data-n="0">0</button>
        <button class="btn primary" data-n="ok">확인</button></div>
      <p class="err" id="err">${esc(error || '')}</p></div>`;
    const dots = () => { $('dots').innerHTML = Array.from({length: Math.max(4, pin.length)}, (_, i) => `<i class="${i < pin.length ? 'full' : ''}"></i>`).join(''); };
    dots();
    const submit = btn => run(btn, async () => {
      if (pin.length < 4) { $('err').textContent = '4자리 이상 눌러 주세요.'; return; }
      $('err').textContent = '';
      try {
        const j = await api('login', {pin: pin});
        S.token = j.token; S.me = j.me; save(KEY.token, j.token); save(KEY.me, JSON.stringify(j.me));
        await start();
      } catch (e) { pin = ''; dots(); $('err').textContent = e.message; }
    });
    $('pad').onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      const n = b.dataset.n;
      if (n === 'del') pin = pin.slice(0, -1);
      else if (n === 'ok') return submit(b);
      else if (pin.length < 12) pin += n;
      dots();
    };
    document.onkeydown = e => {
      if (!$('pad')) { document.onkeydown = null; return; }
      if (/^\d$/.test(e.key) && pin.length < 12) { pin += e.key; dots(); }
      else if (e.key === 'Backspace') { pin = pin.slice(0, -1); dots(); }
      else if (e.key === 'Enter') submit($('pad').querySelector('[data-n=ok]'));
    };
  }

  function renderLock() {
    setTop('최산T와 열공노트');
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

  /* ---------- 시작 ---------- */
  async function start(unlocked) {
    if (!S.token) return renderLogin();
    if (!unlocked && S.me && S.me.role === 'teacher' && load(KEY.passkey)) return renderLock();
    main.innerHTML = '<p class="muted center pad">불러오는 중…</p>';
    try {
      const j = await api('home');
      S.me = j.me; save(KEY.me, JSON.stringify(j.me));
      if (j.me.role === 'student') { S.view = j.view; renderStudent(); }
      else { S.students = j.students; renderTeacherHome(); }
    } catch (e) {
      if (!e.handled) main.innerHTML = `<div class="login"><p class="err">${esc(e.message)}</p><button class="btn" id="retry">다시 시도</button></div>`;
      if ($('retry')) $('retry').onclick = () => start(true);
    }
  }

  /* ---------- 학생 요약 (학생·선생님 공통) ---------- */
  function summaryHTML(v) {
    const next = v.next
      ? `<div class="big">${md(v.next.date)} ${esc(v.next.time)}</div><div class="muted small">${daysFrom(v.today, v.next.date)}${v.next.memo ? ' · ' + esc(v.next.memo) : ''}</div>`
      : '<div class="muted">잡힌 수업이 없습니다.</div>';
    const lp = v.lastProgress;
    const last = lp.items.length
      ? `<div class="muted small">${md(lp.date)}</div><ul class="list">${lp.items.map(i => `<li><b>${esc(i.code)}</b> ${esc(i.name)} ${i.done ? '<span class="tag done">단원 끝</span>' : ''}
          <div class="muted small">${esc(i.book)}${i.memo ? ' · ' + esc(i.memo) : ''}</div></li>`).join('')}</ul>`
      : '<div class="muted">아직 기록이 없습니다.</div>';
    const ct = v.currentTasks;
    const tasks = ct.items.length
      ? `<div class="muted small">${md(ct.date)}에 낸 과제</div><ul class="list">${ct.items.map(t => `<li class="row"><span class="grow">${esc(t.text)}</span><span class="tag ${t.state}">${t.state}</span></li>`).join('')}</ul>`
      : '<div class="muted">과제가 없습니다.</div>';
    const books = v.books.length
      ? v.books.map(b => `<div class="bar-row"><span><b>${esc(b.title)}</b> <span class="muted small">${esc(b.subject)}</span></span><b>${pct(b.rate)}</b>
          <div class="bar"><i style="width:${Math.round((b.rate || 0) * 100)}%"></i></div></div>`).join('')
      : '<div class="muted">등록된 책이 없습니다.</div>';
    const tr = v.taskRate;
    const rate = tr
      ? `<div class="big">${pct(tr.rate)}</div><div class="muted small">완료 ${tr.full} · 부분 ${tr.part} · 미완료 ${tr.miss} (부분은 0.5로 계산)</div>`
      : '<div class="muted">검사한 과제가 없습니다.</div>';
    return `<div class="grid two">
      <section class="card"><h2>다음 수업</h2>${next}</section>
      <section class="card"><h2>과제 완료율</h2>${rate}</section>
      <section class="card"><h2>지난 수업 진도</h2>${last}</section>
      <section class="card"><h2>현재 과제</h2>${tasks}</section>
      <section class="card span2"><h2>책별 진도율</h2>${books}</section></div>`;
  }

  function renderStudent() {
    setTop(S.view.student.name + ' 열공노트', null, '<button class="btn small" id="out">로그아웃</button>');
    $('out').onclick = logout;
    main.innerHTML = summaryHTML(S.view);
  }

  /* ---------- 선생님: 학생 목록 ---------- */
  async function renderTeacherHome() {
    const bio = await bioAvailable();
    const hasKey = !!load(KEY.passkey);
    setTop('최산T와 열공노트', null,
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
          <b>${esc(s.name)}</b><span>${esc(s.grade)}${s.next ? ' · 다음 ' + md(s.next.date) : ''}</span>
          <span>${s.pending ? '검사할 과제 ' + s.pending + '개' : '검사할 과제 없음'}</span></button>`).join('')}</div>`
      : '<p class="muted center pad">학생 탭에 학생이 없습니다.</p>';
    main.querySelectorAll('.student-btn').forEach(b => { b.onclick = () => run(b, () => openStudent(b.dataset.id)); });
  }

  async function openStudent(id) {
    const j = await api('student', {studentId: id});
    S.sid = id; S.view = j.view; S.tab = 'sum'; S.picks = {}; S.checks = {};
    S.book = (S.view.books[0] || {}).id || '';
    renderTeacherStudent();
  }

  /* ---------- 선생님: 학생 화면 ---------- */
  const TABS = [['sum', '요약'], ['check', '숙제 검사'], ['prog', '오늘 진도'], ['task', '과제 내기']];
  function renderTeacherStudent() {
    const v = S.view;
    setTop(v.student.name, () => run(null, async () => { const j = await api('home'); S.students = j.students; renderTeacherHome(); }));
    const pending = v.pendingTasks.length;
    main.innerHTML = `<nav class="tabs">${TABS.map(([k, label]) =>
      `<button class="btn ${S.tab === k ? 'on' : ''}" data-tab="${k}">${label}${k === 'check' && pending ? ' ' + pending : ''}</button>`).join('')}</nav>
      <div id="pane"></div>`;
    main.querySelector('.tabs').onclick = e => {
      const b = e.target.closest('[data-tab]'); if (!b) return;
      S.tab = b.dataset.tab; renderTeacherStudent();
    };
    ({sum: paneSummary, check: paneCheck, prog: paneProgress, task: paneTask})[S.tab]();
  }
  const pane = () => $('pane');
  function applyView(j) { S.view = j.view; renderTeacherStudent(); }

  function paneSummary() { pane().innerHTML = summaryHTML(S.view); }

  // ① 숙제 검사: 검사 안 한 과제 + 최근 검사한 과제(고치기용)
  function paneCheck() {
    const v = S.view;
    const all = v.currentTasks.items.concat(v.pendingTasks);
    const seen = {};
    const pendingList = v.pendingTasks;
    const recent = v.currentTasks.items.filter(t => t.state !== '미검사');
    const rowHTML = t => {
      if (seen[t.id]) return ''; seen[t.id] = 1;
      const cur = S.checks[t.id] || t.state;
      return `<div class="task" data-id="${esc(t.id)}"><div><div>${esc(t.text)}</div><div class="muted small">${md(t.date)}에 냄</div></div>
        <div class="row">${['완료', '부분', '미완료'].map(s => `<button class="btn small s-${s} ${cur === s ? 'on' : ''}" data-s="${s}">${s}</button>`).join('')}</div></div>`;
    };
    const body = (pendingList.length ? pendingList.map(rowHTML).join('') : '<p class="muted" style="margin:0">검사할 과제가 없습니다.</p>') +
      (recent.length ? `<h2 style="margin-top:12px">최근 검사한 과제</h2>${recent.map(rowHTML).join('')}` : '');
    const changed = Object.keys(S.checks).length;
    pane().innerHTML = `<section class="card"><h2>숙제 검사</h2>${body}</section>
      <div class="savebar"><button class="btn primary" id="saveCheck" ${changed ? '' : 'disabled'}>검사 저장${changed ? ' (' + changed + ')' : ''}</button></div>`;
    pane().querySelectorAll('.task').forEach(row => {
      row.onclick = e => {
        const b = e.target.closest('[data-s]'); if (!b) return;
        const id = row.dataset.id;
        const orig = (all.find(t => t.id === id) || {}).state;
        S.checks[id] = b.dataset.s;
        if (b.dataset.s === orig) delete S.checks[id];
        paneCheck();
      };
    });
    $('saveCheck').onclick = () => run($('saveCheck'), async () => {
      const items = Object.keys(S.checks).map(id => ({id: id, state: S.checks[id]}));
      const j = await api('checkTasks', {studentId: S.sid, items: items});
      S.checks = {}; toast('검사 결과를 저장했습니다.'); applyView(j);
    });
  }

  // ② 오늘 진도: 중단원 버튼 + 지난 기록 + 메모(선택)
  function paneProgress() {
    const v = S.view;
    if (!v.books.length) { pane().innerHTML = '<p class="muted">수강책이 없습니다.</p>'; return; }
    const book = v.books.find(b => b.id === S.book) || v.books[0];
    S.book = book.id;
    let chapter = '';
    const units = book.units.map(u => {
      const pick = S.picks[book.id + '|' + u.code];
      const head = u.chapter !== chapter ? `<div class="chapter">${esc(chapter = u.chapter)}</div>` : '';
      const logs = u.logs.map(l => `<div><span>${md(l.date)}</span>${l.memo ? '<span>· ' + esc(l.memo) + '</span>' : ''}${l.done ? '<span class="tag done">끝</span>' : ''}
        ${l.date === v.today ? `<button class="x" data-del="${esc(l.id)}" aria-label="기록 지우기">×</button>` : ''}</div>`).join('');
      return head + `<div class="unit" data-code="${esc(u.code)}">
        <button class="btn ${pick ? 'on' : ''}" data-pick>${esc(u.code)}. ${esc(u.name)}${u.done ? ' ✓' : ''}</button>
        <div class="side">${pick ? `<div class="edit"><input class="text" data-memo placeholder="한 것 메모 (선택)" value="${esc(pick.memo)}" maxlength="200">
          <button class="btn small ${pick.done ? 'on' : ''}" data-done>단원 끝</button></div>` : ''}
          <div class="logs">${logs || (u.counts ? '' : '<span>진도율 제외</span>')}</div></div></div>`;
    }).join('');
    const picked = Object.keys(S.picks).filter(k => k.indexOf(book.id + '|') === 0);
    pane().innerHTML = `${v.books.length > 1 ? `<div class="row" style="margin-bottom:8px">${v.books.map(b =>
        `<button class="btn small ${b.id === book.id ? 'on' : ''}" data-book="${esc(b.id)}">${esc(b.title)}</button>`).join('')}</div>` : ''}
      <section class="card"><h2>${esc(book.title)} · 진도율 ${pct(book.rate)}</h2>${units}</section>
      <div class="savebar"><button class="btn primary" id="saveProg" ${picked.length ? '' : 'disabled'}>오늘 진도 저장${picked.length ? ' (' + picked.length + ')' : ''}</button></div>`;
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
      const done = row.querySelector('[data-done]');
      if (done) done.onclick = () => { S.picks[key].done = !S.picks[key].done; done.classList.toggle('on', S.picks[key].done); };
      row.querySelectorAll('[data-del]').forEach(x => {
        x.onclick = () => run(x, async () => {
          if (!confirm('오늘 기록을 지울까요?')) return;
          applyView(await api('deleteProgress', {studentId: S.sid, id: x.dataset.del}));
        });
      });
    });
    $('saveProg').onclick = () => run($('saveProg'), async () => {
      const entries = picked.map(k => ({code: k.split('|')[1], memo: S.picks[k].memo, done: S.picks[k].done}));
      const j = await api('saveProgress', {studentId: S.sid, bookId: book.id, entries: entries});
      picked.forEach(k => delete S.picks[k]);
      toast('오늘 진도를 저장했습니다.'); applyView(j);
    });
  }

  // ③ 과제 내기: 직접 입력 + 최근 과제 버튼
  function paneTask() {
    const v = S.view;
    const today = v.currentTasks.date === v.today ? v.currentTasks.items : [];
    pane().innerHTML = `<section class="card"><h2>과제 내기</h2>
        <textarea class="text" id="taskText" maxlength="300" placeholder="예) 자이스토리 B 유형 03~05"></textarea>
        ${v.recentTaskTexts.length ? `<div class="muted small" style="margin:8px 0 4px">최근 과제 (눌러서 불러오기)</div>
          <div class="row">${v.recentTaskTexts.map((t, i) => `<button class="btn small" data-recent="${i}">${esc(t)}</button>`).join('')}</div>` : ''}
        <div class="row" style="justify-content:flex-end;margin-top:8px"><button class="btn primary" id="addTask">과제 추가</button></div></section>
      <section class="card" style="margin-top:10px"><h2>오늘 낸 과제</h2>${today.length
        ? today.map(t => `<div class="task"><span>${esc(t.text)}</span><button class="btn small ghost" data-del="${esc(t.id)}">삭제</button></div>`).join('')
        : '<p class="muted" style="margin:0">아직 없습니다.</p>'}</section>`;
    pane().querySelectorAll('[data-recent]').forEach(b => { b.onclick = () => { $('taskText').value = v.recentTaskTexts[b.dataset.recent]; $('taskText').focus(); }; });
    $('addTask').onclick = () => run($('addTask'), async () => {
      const text = $('taskText').value.trim();
      if (!text) { toast('과제 내용을 적어 주세요.'); return; }
      applyView(await api('addTask', {studentId: S.sid, text: text}));
      toast('과제를 추가했습니다.');
    });
    pane().querySelectorAll('[data-del]').forEach(b => {
      b.onclick = () => run(b, async () => {
        if (!confirm('이 과제를 지울까요?')) return;
        applyView(await api('deleteTask', {studentId: S.sid, id: b.dataset.del}));
      });
    });
  }

  start();
})();
