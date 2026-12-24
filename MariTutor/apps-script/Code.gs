/*
 * 학습일지 서버 (Google Apps Script)
 * 시트 MariTutor_DB의 [확장 프로그램 → Apps Script]에 붙여 웹앱으로 배포합니다.
 * 핀번호·학생 정보는 시트에만 있고, 이 파일에는 들어 있지 않습니다.
 * 함수 이름 끝의 _ 는 브라우저에서 직접 부를 수 없는 내부 함수라는 뜻입니다.
 */
const TZ_ = 'Asia/Seoul';
const SESSION_DAYS_ = 120;
const FAIL_LIMIT_ = 8;          // 이 횟수만큼 틀리면
const FAIL_WINDOW_SEC_ = 600;   // 10분 동안 로그인 차단
const TASK_STATES_ = ['미검사', '완료', '부분', '미완료'];
// 성적 입력 버튼에 나오는 시험 이름과 등급 범위 (내신 5등급제, 모의고사 9등급)
const GRADE_KINDS_ = {
  '내신': {max: 5, exams: ['1학기 중간', '1학기 기말', '2학기 중간', '2학기 기말']},
  '모의고사': {max: 9, exams: ['3월', '4월', '5월', '6월', '7월', '9월', '10월', '11월']},
};
const SCHOOL_YEARS_ = ['고1', '고2', '고3'];

function doGet() {
  return ContentService.createTextOutput('학습일지 서버입니다.');
}

function doPost(e) {
  let req;
  try {
    req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return json_({ok: false, error: '잘못된 요청입니다.'});
  }
  try {
    const action = ACTIONS_[req.action];
    if (!action) throw new Error('알 수 없는 요청입니다.');
    return json_(Object.assign({ok: true}, action(req)));
  } catch (err) {
    return json_({ok: false, error: String((err && err.message) || err), relogin: !!(err && err.relogin)});
  }
}

const ACTIONS_ = {
  login: req => login_(req),
  logout: req => logout_(req),
  home: req => home_(req),
  student: req => studentAction_(req),
  saveProgress: req => saveProgress_(req),
  updateProgress: req => updateProgress_(req),
  deleteProgress: req => deleteRecord_(req, '진도기록', '기록ID'),
  addTask: req => addTask_(req),
  updateTask: req => updateTask_(req),
  setAttendance: req => setAttendance_(req),
  startCycle: req => startCycle_(req),
  moveClass: req => moveClass_(req),
  saveGrades: req => saveGrades_(req),
  checkMyTask: req => checkMyTask_(req),
  requestGrades: req => requestGrades_(req),
  checkTasks: req => checkTasks_(req),
  deleteTask: req => deleteRecord_(req, '과제', '과제ID'),
};

/* ---------- 로그인 ---------- */

function login_(req) {
  const pin = String(req.pin || '').trim();
  if (!/^\d{6}$/.test(pin)) throw new Error('핀번호는 숫자 6자리입니다.');
  const cache = CacheService.getScriptCache();
  const fails = Number(cache.get('loginFails') || 0);
  if (fails >= FAIL_LIMIT_) throw new Error('잘못 입력한 횟수가 많습니다. 10분 뒤에 다시 시도하세요.');
  const matches = accounts_().filter(a => a.pin === pin);
  if (matches.length !== 1) {
    cache.put('loginFails', String(fails + 1), FAIL_WINDOW_SEC_);
    if (matches.length > 1) throw new Error('같은 핀번호를 쓰는 계정이 있습니다. 선생님께 알려 주세요.');
    throw new Error('핀번호가 맞지 않습니다.');
  }
  const acc = matches[0];
  const token = Utilities.getUuid() + Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty('s_' + hash_(token), JSON.stringify({
    key: acc.key, pin: hash_(pin), exp: Date.now() + SESSION_DAYS_ * 864e5,
  }));
  cleanupSessions_();
  return {token: token, me: publicAccount_(acc)};
}

function logout_(req) {
  if (req.token) PropertiesService.getScriptProperties().deleteProperty('s_' + hash_(String(req.token)));
  return {};
}

function session_(req) {
  const fail = () => { const e = new Error('다시 로그인해 주세요.'); e.relogin = true; return e; };
  if (!req.token) throw fail();
  const raw = PropertiesService.getScriptProperties().getProperty('s_' + hash_(String(req.token)));
  if (!raw) throw fail();
  const s = JSON.parse(raw);
  // 핀을 바꾸거나 '사용'을 끄면 그 계정의 기존 로그인은 끊깁니다.
  const acc = accounts_().find(a => a.key === s.key && hash_(a.pin) === s.pin);
  if (!acc || s.exp < Date.now()) throw fail();
  return acc;
}

function teacher_(req) {
  const acc = session_(req);
  if (acc.role !== 'teacher') throw new Error('선생님만 할 수 있습니다.');
  return acc;
}

function accounts_() {
  return rows_('계정')
    .filter(r => r['사용'] === true && String(r['핀번호']).trim() !== '')
    .map(r => {
      const role = String(r['역할']).trim() === '선생님' ? 'teacher' : 'student';
      const studentId = String(r['학생ID'] || '').trim();
      return {
        pin: String(r['핀번호']).trim(), role: role, studentId: studentId,
        name: String(r['이름'] || '').trim(), key: role === 'teacher' ? 'T' : 'S:' + studentId,
      };
    })
    .filter(a => a.role === 'teacher' || a.studentId);
}

function publicAccount_(acc) {
  return {role: acc.role, name: acc.name, studentId: acc.role === 'student' ? acc.studentId : ''};
}

function cleanupSessions_() {
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  Object.keys(all).forEach(k => {
    if (k.indexOf('s_') !== 0) return;
    try { if (JSON.parse(all[k]).exp < Date.now()) props.deleteProperty(k); } catch (e) { props.deleteProperty(k); }
  });
}

/* ---------- 보기 ---------- */

function home_(req) {
  const acc = session_(req);
  const db = db_();
  if (acc.role === 'student') return {me: publicAccount_(acc), view: studentView_(db, acc.studentId)};
  return {me: publicAccount_(acc), students: teacherList_(db)};
}

function studentAction_(req) {
  teacher_(req);
  return {view: studentView_(db_(), String(req.studentId || ''))};
}

function db_() {
  return {
    students: rows_('학생'), schedule: rows_('일정'), books: rows_('책'), units: rows_('목차'),
    enroll: rows_('수강책'), progress: rows_('진도기록'), tasks: rows_('과제'), attend: rows_('출석'),
    subjects: rows_('과목'), grades: rows_('성적'),
  };
}

function teacherList_(db) {
  const today = today_();
  return db.students.filter(s => str_(s['학생ID'])).map(s => {
    const id = str_(s['학생ID']);
    const next = nextClass_(db.schedule, id, today);
    const pending = db.tasks.filter(t => str_(t['학생ID']) === id && taskState_(t) === '미검사').length;
    return {id: id, name: str_(s['이름']), grade: str_(s['학년']), next: next, pending: pending,
      attendance: Object.assign(attendance_(attendDates_(db, s), 8), {tier: tier_(db, s, 8)})};
  });
}

function studentView_(db, sid) {
  const student = db.students.find(s => str_(s['학생ID']) === sid);
  if (!student) throw new Error('학생 정보를 찾을 수 없습니다.');
  const today = today_();
  const progress = db.progress.filter(p => str_(p['학생ID']) === sid).map(p => ({
    id: str_(p['기록ID']), date: date_(p['날짜']), bookId: str_(p['책ID']), code: str_(p['항목코드']),
    memo: str_(p['메모']), done: p['단원끝'] === true,
  }));
  const books = db.enroll.filter(e => str_(e['학생ID']) === sid).map(e => {
    const bookId = str_(e['책ID']);
    const book = db.books.find(b => str_(b['책ID']) === bookId) || {};
    const units = db.units.filter(u => str_(u['책ID']) === bookId)
      .sort((a, b) => Number(a['순번']) - Number(b['순번']))
      .map(u => {
        const code = str_(u['항목코드']);
        const logs = progress.filter(p => p.bookId === bookId && p.code === code).sort(byDate_);
        return {
          code: code, name: str_(u['항목명']), chapter: str_(u['대단원']), counts: u['진도율 포함'] === true,
          done: logs.some(l => l.done), logs: logs,
        };
      });
    return {
      id: bookId, title: str_(book['책이름']), subject: str_(book['과목명']), status: str_(e['상태']),
      cover: str_(book['표지']),
      units: units, rate: progressRate_(units),
    };
  });
  const tasks = db.tasks.filter(t => str_(t['학생ID']) === sid).map(t => ({
    id: str_(t['과제ID']), date: date_(t['낸 날짜']), text: str_(t['과제 내용']), state: taskState_(t),
    checked: date_(t['검사일']), memo: str_(t['메모']), self: t['학생체크'] === true,
  })).sort(byDate_);
  // 마감일: 과제를 낸 날 다음의 첫 수업일 (일정 탭). 일정이 없으면 빈 값.
  const classDates = db.schedule.filter(x => str_(x['학생ID']) === sid).map(x => date_(x['수업날짜'])).filter(Boolean).sort();
  tasks.forEach(t => { t.due = classDates.find(c => c > t.date) || ''; });
  const lastTaskDate = tasks.length ? tasks[tasks.length - 1].date : '';
  const lastProgressDate = progress.reduce((m, p) => (p.date > m ? p.date : m), '');
  const bookTitle = id => (books.find(b => b.id === id) || {}).title || id;
  const unitName = (bookId, code) => {
    const b = books.find(x => x.id === bookId);
    const u = b && b.units.find(x => x.code === code);
    return u ? u.name : code;
  };
  // 이번 달·지난 수업 기록용: 진도나 과제가 있는 날. 출석은 따로 '출석' 탭에서 셉니다.
  const lessonSet = {};
  progress.concat(tasks).forEach(x => { if (x.date && x.date <= today) lessonSet[x.date] = 1; });
  const allLessons = Object.keys(lessonSet).sort();
  const history = allLessons.slice().reverse().map(d => ({
    date: d,
    progress: progress.filter(p => p.date === d).map(p => ({
      book: bookTitle(p.bookId), code: p.code, name: unitName(p.bookId, p.code), memo: p.memo, done: p.done,
    })),
    tasks: tasks.filter(t => t.date === d),
  }));
  return {
    student: {id: sid, name: str_(student['이름']), grade: str_(student['학년']), school: str_(student['학교'])},
    attendance: Object.assign(attendance_(attendDates_(db, student), 8), {tier: tier_(db, student, 8)}),
    attendedDates: db.attend.filter(a => str_(a['학생ID']) === sid).map(a => date_(a['날짜'])).filter(Boolean).sort(),
    cycleStart: date_(student['회차시작일']),
    // 선생님이 '성적 입력 요청'을 보냈을 때(성적입력요청 = TRUE)만 학생 화면에 입력 화면이 뜹니다.
    gradesDate: date_(student['성적입력일']),
    needGrades: student['성적입력요청'] === true,
    gradeSubjects: gradeSubjects_(db, sid),
    gradeKinds: GRADE_KINDS_,
    schoolYears: SCHOOL_YEARS_,
    grades: db.grades.filter(g => str_(g['학생ID']) === sid).map(g => ({
      date: date_(g['입력일']), kind: str_(g['구분']), exam: str_(g['시험명']), subject: str_(g['과목']),
      grade: Number(g['등급']) || null, raw: g['원점수'] === '' ? null : Number(g['원점수']),
    })).filter(g => g.grade).sort(byDate_),
    history: history,
    today: today,
    next: nextClass_(db.schedule, sid, today),
    lastProgress: {
      date: lastProgressDate,
      items: progress.filter(p => p.date === lastProgressDate).map(p => ({
        id: p.id, book: bookTitle(p.bookId), code: p.code, name: unitName(p.bookId, p.code), memo: p.memo, done: p.done,
      })),
    },
    currentTasks: {date: lastTaskDate, items: tasks.filter(t => t.date === lastTaskDate)},
    pendingTasks: tasks.filter(t => t.state === '미검사'),
    tasks: tasks,
    taskRate: taskRate_(tasks),
    recentTaskTexts: recentTexts_(tasks, 8),
    taskDue: classDates.find(c => c > today) || '',
    books: books,
  };
}

/* ---------- 기록 (선생님) ---------- */

function saveProgress_(req) {
  teacher_(req);
  const sid = String(req.studentId || '');
  const bookId = String(req.bookId || '');
  const entries = Array.isArray(req.entries) ? req.entries : [];
  if (!entries.length) throw new Error('진도를 하나 이상 골라 주세요.');
  const date = validDate_(req.date) || today_();
  return withLock_(() => {
    const db = db_();
    if (!db.enroll.some(e => str_(e['학생ID']) === sid && str_(e['책ID']) === bookId)) throw new Error('이 학생의 수강책이 아닙니다.');
    const codes = db.units.filter(u => str_(u['책ID']) === bookId).map(u => str_(u['항목코드']));
    const stamp = newId_('P');
    const rows = entries.map((en, i) => {
      const code = String(en.code || '');
      if (codes.indexOf(code) < 0) throw new Error('목차를 찾을 수 없습니다: ' + code);
      return {'기록ID': stamp + '-' + i, '날짜': date, '학생ID': sid, '책ID': bookId, '항목코드': code,
        '메모': clip_(en.memo, 200), '단원끝': en.done === true};
    });
    appendRows_('진도기록', rows);
    return {view: studentView_(db_(), sid)};
  });
}

function addTask_(req) {
  teacher_(req);
  const sid = String(req.studentId || '');
  const text = clip_(req.text, 300);
  if (!text) throw new Error('과제 내용을 적어 주세요.');
  const date = validDate_(req.date) || today_();
  return withLock_(() => {
    if (!rows_('학생').some(s => str_(s['학생ID']) === sid)) throw new Error('학생 정보를 찾을 수 없습니다.');
    appendRows_('과제', [{'과제ID': newId_('T'), '낸 날짜': date, '학생ID': sid, '과제 내용': text, '상태': '미검사'}]);
    return {view: studentView_(db_(), sid)};
  });
}

function updateProgress_(req) {
  teacher_(req);
  const sid = String(req.studentId || '');
  const date = validDate_(req.date);
  return withLock_(() => {
    const row = rows_('진도기록').find(r => str_(r['기록ID']) === String(req.id) && str_(r['학생ID']) === sid);
    if (!row) throw new Error('고칠 기록을 찾을 수 없습니다.');
    setCells_('진도기록', row._row, Object.assign({'메모': clip_(req.memo, 200), '단원끝': req.done === true}, date ? {'날짜': date} : {}));
    return {view: studentView_(db_(), sid)};
  });
}

function updateTask_(req) {
  teacher_(req);
  const sid = String(req.studentId || '');
  const text = clip_(req.text, 300);
  if (!text) throw new Error('과제 내용을 적어 주세요.');
  const date = validDate_(req.date);
  return withLock_(() => {
    const row = rows_('과제').find(r => str_(r['과제ID']) === String(req.id) && str_(r['학생ID']) === sid);
    if (!row) throw new Error('고칠 과제를 찾을 수 없습니다.');
    setCells_('과제', row._row, Object.assign({'과제 내용': text}, date ? {'낸 날짜': date} : {}));
    return {view: studentView_(db_(), sid)};
  });
}

function setAttendance_(req) {
  teacher_(req);
  const sid = String(req.studentId || '');
  const date = validDate_(req.date);
  if (!date) throw new Error('날짜를 골라 주세요.');
  return withLock_(() => {
    if (!rows_('학생').some(s => str_(s['학생ID']) === sid)) throw new Error('학생 정보를 찾을 수 없습니다.');
    const mine = rows_('출석').filter(r => str_(r['학생ID']) === sid && date_(r['날짜']) === date);
    if (req.present === true && !mine.length) {
      appendRows_('출석', [{'출석ID': newId_('A'), '날짜': date, '학생ID': sid}]);
    } else if (req.present !== true) {
      const sh = sheet_('출석');
      mine.map(r => r._row).sort((a, b) => b - a).forEach(n => sh.deleteRow(n));
    }
    return {view: studentView_(db_(), sid)};
  });
}

// 학생이 듣는 책의 과목 → 과목 탭 '성적과목'(수학·과학 등). 겹치면 한 번만.
function gradeSubjects_(db, sid) {
  const out = [];
  db.enroll.filter(e => str_(e['학생ID']) === sid).forEach(e => {
    const book = db.books.find(b => str_(b['책ID']) === str_(e['책ID'])) || {};
    const subj = db.subjects.find(x => str_(x['과목ID']) === str_(book['과목ID'])) || {};
    const name = str_(subj['성적과목']) || str_(subj['과목명']) || str_(book['과목명']);
    if (name && out.indexOf(name) < 0) out.push(name);
  });
  return out;
}

function saveGrades_(req) {
  const acc = session_(req);
  if (acc.role !== 'student') throw new Error('학생 화면에서 입력합니다.');
  const sid = acc.studentId;
  const school = clip_(req.school, 40);
  const year = String(req.year || '');
  if (!school) throw new Error('학교 이름을 적어 주세요.');
  if (SCHOOL_YEARS_.indexOf(year) < 0) throw new Error('학년을 골라 주세요.');
  const entries = Array.isArray(req.entries) ? req.entries : [];
  return withLock_(() => {
    const db = db_();
    const row = db.students.find(s => str_(s['학생ID']) === sid);
    if (!row) throw new Error('학생 정보를 찾을 수 없습니다.');
    const subjects = gradeSubjects_(db, sid);
    const today = today_();
    const stamp = newId_('G');
    const rows = entries.map((en, i) => {
      const kind = GRADE_KINDS_[en.kind];
      const grade = Number(en.grade);
      if (!kind || kind.exams.indexOf(en.exam) < 0) throw new Error('시험을 골라 주세요.');
      if (subjects.indexOf(en.subject) < 0) throw new Error('듣는 과목이 아닙니다: ' + en.subject);
      if (!(grade >= 1 && grade <= kind.max && Math.floor(grade) === grade)) throw new Error(en.kind + ' 등급은 1~' + kind.max + '입니다.');
      const raw = en.raw === '' || en.raw == null ? '' : Number(en.raw);
      if (raw !== '' && !(raw >= 0 && raw <= 100)) throw new Error('원점수는 0~100입니다.');
      return {'성적ID': stamp + '-' + i, '입력일': today, '학생ID': sid, '구분': en.kind,
        '시험명': en.kind === '모의고사' ? en.exam + ' 모의고사' : en.exam, '과목': en.subject, '등급': grade, '원점수': raw};
    });
    if (rows.length) appendRows_('성적', rows);
    setCells_('학생', row._row, {'학교': school, '학년': year, '성적입력일': today, '성적입력요청': false});
    return {view: studentView_(db_(), sid)};
  });
}

// 학생이 '했어요' 체크. 선생님 검사 결과(상태)와는 따로 저장됩니다.
function checkMyTask_(req) {
  const acc = session_(req);
  if (acc.role !== 'student') throw new Error('학생 화면에서 체크합니다.');
  const sid = acc.studentId;
  return withLock_(() => {
    const row = rows_('과제').find(r => str_(r['과제ID']) === String(req.id) && str_(r['학생ID']) === sid);
    if (!row) throw new Error('과제를 찾을 수 없습니다.');
    setCells_('과제', row._row, {'학생체크': req.done === true});
    return {view: studentView_(db_(), sid)};
  });
}

function requestGrades_(req) {
  teacher_(req);
  const sid = String(req.studentId || '');
  return withLock_(() => {
    const row = rows_('학생').find(s => str_(s['학생ID']) === sid);
    if (!row) throw new Error('학생 정보를 찾을 수 없습니다.');
    setCells_('학생', row._row, {'성적입력요청': req.on !== false});
    return {view: studentView_(db_(), sid)};
  });
}

// 수업 날짜 바꾸기(보강): 일정 탭에서 그 학생의 from 날짜 수업을 to 날짜·시간으로 옮김. 메모에 원래 날짜를 남김.
function moveClass_(req) {
  teacher_(req);
  const sid = String(req.studentId || '');
  const from = validDate_(req.from), to = validDate_(req.to);
  if (!from || !to) throw new Error('날짜를 골라 주세요.');
  const time = time_(req.time);
  return withLock_(() => {
    const row = rows_('일정').find(r => str_(r['학생ID']) === sid && date_(r['수업날짜']) === from);
    if (!row) throw new Error('바꿀 수업을 일정에서 찾을 수 없습니다.');
    const cells = {'수업날짜': to};
    if (time) cells['시작시간'] = time;
    const orig = str_(row['메모']);
    if (from !== to && orig.indexOf('보강') < 0) cells['메모'] = ('보강 (원래 ' + from.slice(5).replace('-', '/') + ') ' + orig).trim();
    setCells_('일정', row._row, cells);
    return {view: studentView_(db_(), sid)};
  });
}
function startCycle_(req) {
  teacher_(req);
  const sid = String(req.studentId || '');
  const date = validDate_(req.date);
  if (!date) throw new Error('날짜를 골라 주세요.');
  return withLock_(() => {
    const row = rows_('학생').find(s => str_(s['학생ID']) === sid);
    if (!row) throw new Error('학생 정보를 찾을 수 없습니다.');
    // 체크 풀기(on:false): 이 날로 바꾸기 전 회차시작일로 되돌림
    const props = PropertiesService.getScriptProperties(), key = 'prevCycle_' + sid;
    const cur = date_(row['회차시작일']);
    if (req.on === false) {
      if (cur === date) { setCells_('학생', row._row, {'회차시작일': props.getProperty(key) || ''}); props.deleteProperty(key); }
    } else if (cur !== date) {
      props.setProperty(key, cur || '');
      setCells_('학생', row._row, {'회차시작일': date});
    }
    return {view: studentView_(db_(), sid)};
  });
}

function checkTasks_(req) {
  teacher_(req);
  const sid = String(req.studentId || '');
  const items = Array.isArray(req.items) ? req.items : [];
  return withLock_(() => {
    const sh = sheet_('과제');
    const head = headers_(sh);
    const rows = rows_('과제');
    const today = today_();
    items.forEach(it => {
      if (TASK_STATES_.indexOf(it.state) < 0) throw new Error('검사 결과가 올바르지 않습니다.');
      const row = rows.find(r => str_(r['과제ID']) === String(it.id) && str_(r['학생ID']) === sid);
      if (!row) throw new Error('과제를 찾을 수 없습니다.');
      setCells_('과제', row._row, {'상태': it.state, '검사일': it.state === '미검사' ? '' : today}, sh, head);
    });
    return {view: studentView_(db_(), sid)};
  });
}

function deleteRecord_(req, sheetName, idHeader) {
  teacher_(req);
  const sid = String(req.studentId || '');
  return withLock_(() => {
    const row = rows_(sheetName).find(r => str_(r[idHeader]) === String(req.id) && str_(r['학생ID']) === sid);
    if (!row) throw new Error('지울 기록을 찾을 수 없습니다.');
    sheet_(sheetName).deleteRow(row._row);
    return {view: studentView_(db_(), sid)};
  });
}

/* ---------- 계산 (테스트 가능) ---------- */

function progressRate_(units) {
  const counted = units.filter(u => u.counts);
  if (!counted.length) return null;
  return counted.filter(u => u.done).length / counted.length;
}

function taskRate_(tasks) {
  let full = 0, part = 0, miss = 0;
  tasks.forEach(t => {
    if (t.state === '완료') full++;
    else if (t.state === '부분') part++;
    else if (t.state === '미완료') miss++;
  });
  const total = full + part + miss;
  return total ? {rate: (full + part * 0.5) / total, full: full, part: part, miss: miss} : null;
}

// 출석 = 선생님이 '출석 체크'한 날. 학생 탭 회차시작일부터 셉니다.
function attendDates_(db, student) {
  const sid = str_(student['학생ID']);
  const start = date_(student['회차시작일']);
  const set = {};
  db.attend.forEach(a => {
    const d = date_(a['날짜']);
    if (str_(a['학생ID']) === sid && d && (!start || d >= start)) set[d] = 1;
  });
  return Object.keys(set).sort();
}

// 출석 보상 단계: 이번 회차 전에 출석한 수 ÷ 8 (8회 = 한 단계). 0 금조각 … 11 네더라이트 블럭(12단계), 그 뒤로는 11에 머묾.
function tier_(db, student, size) {
  const sid = str_(student['학생ID']);
  const start = date_(student['회차시작일']);
  if (!start) return 0;
  const set = {};
  db.attend.forEach(a => {
    const d = date_(a['날짜']);
    if (str_(a['학생ID']) === sid && d && d < start) set[d] = 1;
  });
  return Math.min(11, Math.floor(Object.keys(set).length / size));
}
// 회차: 회차시작일부터 센 출석 수. 8을 넘어도 저절로 1로 돌아가지 않음(9/8) → 선생님이 '오늘부터 새 회차'를 체크하면 1/8.
function attendance_(dates, size) {
  const n = dates.length;
  return {count: n, size: size, round: Math.max(1, Math.ceil(n / size)), pos: n, cycleDates: dates.slice()};
}

// 다음 수업: 오늘 수업은 끝나는 시간까지 '오늘 수업'으로 보이고, 끝나면 다음 수업으로 넘어감.
// 끝나는 시간은 일정 탭 '끝시간' 칸, 비어 있으면 시작 + 2시간.
function nextClass_(schedule, sid, today, now) {
  now = now || Utilities.formatDate(new Date(), TZ_, 'HH:mm');
  const next = schedule
    .filter(s => str_(s['학생ID']) === sid && date_(s['수업날짜']) >= today)
    .map(s => {
      const time = time_(s['시작시간']);
      const end = time_(s['끝시간']) || (time ? addMinutes_(time, 120) : '');
      return {date: date_(s['수업날짜']), time: time, end: end, memo: str_(s['메모'])};
    })
    .filter(c => c.date > today || !c.end || c.end > now)
    .sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1));
  return next[0] || null;
}
function addMinutes_(hm, min) {
  const [h, m] = hm.split(':').map(Number), t = Math.min(h * 60 + m + min, 23 * 60 + 59);
  return ('0' + Math.floor(t / 60)).slice(-2) + ':' + ('0' + (t % 60)).slice(-2);
}

function recentTexts_(tasks, limit) {
  const seen = [];
  for (let i = tasks.length - 1; i >= 0 && seen.length < limit; i--) {
    if (tasks[i].text && seen.indexOf(tasks[i].text) < 0) seen.push(tasks[i].text);
  }
  return seen;
}

function taskState_(t) {
  const s = str_(t['상태']);
  return TASK_STATES_.indexOf(s) < 0 ? '미검사' : s;
}

/* ---------- 시트 도우미 ---------- */

function sheet_(name) {
  const sh = SpreadsheetApp.getActive().getSheetByName(name);
  if (!sh) throw new Error('시트 탭이 없습니다: ' + name);
  return sh;
}

function headers_(sh) {
  return sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0].map(h => String(h).trim());
}

function rows_(name) {
  const sh = sheet_(name);
  const values = sh.getDataRange().getValues();
  const head = values.shift().map(h => String(h).trim());
  return values.map((r, i) => {
    const o = {_row: i + 2};
    head.forEach((h, j) => { if (h) o[h] = r[j]; });
    return o;
  }).filter(o => head.some((h, j) => h && o[h] !== '' && o[h] !== false && j < 2));
}

function appendRows_(name, objects) {
  const sh = sheet_(name);
  const head = headers_(sh);
  const values = objects.map(o => head.map(h => (h in o ? o[h] : '')));
  // 체크박스만 미리 깔린 빈 행이 있을 수 있어, 앞 두 칸이 비지 않은 마지막 행 다음에 씁니다.
  const firstCols = sh.getRange(1, 1, sh.getMaxRows(), 2).getValues();
  let last = 1;
  firstCols.forEach((r, i) => { if (String(r[0]) !== '' || String(r[1]) !== '') last = i + 1; });
  if (last + values.length > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), values.length + 50);
  sh.getRange(last + 1, 1, values.length, head.length).setValues(values);
}

function newId_(prefix) {
  // 같은 순간에 두 번 저장돼도 겹치지 않게 시간 뒤에 무작위 글자를 붙입니다.
  return prefix + Date.now().toString(36) + Utilities.getUuid().replace(/-/g, '').slice(0, 6);
}

function setCells_(name, rowNo, values, sh, head) {
  sh = sh || sheet_(name);
  head = head || headers_(sh);
  Object.keys(values).forEach(h => {
    const col = head.indexOf(h);
    if (col < 0) throw new Error(name + ' 탭에 ' + h + ' 칸이 없습니다.');
    sh.getRange(rowNo, col + 1).setValue(values[h]);
  });
}

function withLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function hash_(text) {
  return Utilities.base64Encode(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(text), Utilities.Charset.UTF_8));
}

function isDate_(v) {
  return Object.prototype.toString.call(v) === '[object Date]' && !isNaN(v.getTime());
}

function date_(v) {
  if (isDate_(v)) return Utilities.formatDate(v, TZ_, 'yyyy-MM-dd');
  return validDate_(v) || '';
}

function time_(v) {
  if (isDate_(v)) return Utilities.formatDate(v, TZ_, 'HH:mm');
  const m = String(v || '').trim().match(/^(\d{1,2}):(\d{2})/);
  return m ? ('0' + m[1]).slice(-2) + ':' + m[2] : '';
}

function validDate_(v) {
  const m = String(v || '').trim().match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})$/);
  return m ? m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2) : '';
}

function today_() {
  return Utilities.formatDate(new Date(), TZ_, 'yyyy-MM-dd');
}

function str_(v) {
  return v === null || v === undefined ? '' : String(v).trim();
}

function clip_(v, max) {
  return String(v || '').replace(/\s+/g, ' ').trim().slice(0, max);
}

// 같은 날짜끼리는 시트에 적힌 순서(저장한 순서)를 그대로 둡니다. (V8 정렬은 안정 정렬)
function byDate_(a, b) {
  return a.date < b.date ? -1 : a.date > b.date ? 1 : 0;
}
