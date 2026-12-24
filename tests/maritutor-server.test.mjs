// 열공노트 Apps Script 서버를 가짜 시트 위에서 실행해 로그인·기록·계산을 확인합니다.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash, randomUUID} from 'node:crypto';
import vm from 'node:vm';

const source = readFileSync(new URL('../MariTutor/apps-script/Code.gs', import.meta.url), 'utf8');

function makeSheet(rows) {
  const data = rows.map(r => r.slice());
  const width = () => Math.max(...data.map(r => r.length));
  const pad = () => data.forEach(r => { while (r.length < width()) r.push(''); });
  pad();
  const sheet = {
    data,
    getDataRange: () => ({getValues: () => data.map(r => r.slice())}),
    getLastColumn: () => width(),
    getMaxRows: () => data.length,
    insertRowsAfter: (_, n) => { for (let i = 0; i < n; i++) data.push(Array(width()).fill('')); },
    deleteRow: row => data.splice(row - 1, 1),
    getRange: (row, col, nr = 1, nc = 1) => ({
      getValues: () => data.slice(row - 1, row - 1 + nr).map(r => r.slice(col - 1, col - 1 + nc)),
      setValues: vals => vals.forEach((v, i) => { while (data.length < row + i) data.push(Array(width()).fill('')); v.forEach((x, j) => { data[row - 1 + i][col - 1 + j] = x; }); }),
      setValue: v => { data[row - 1][col - 1] = v; },
    }),
  };
  return sheet;
}

const sheets = {
  '계정': makeSheet([['핀번호', '이름', '역할', '학생ID', '사용'], ['987654', '선생님', '선생님', '', true], ['123456', '테스트학생', '학생', 'S01', true], ['', '', '', '', false]]),
  '학생': makeSheet([['학생ID', '이름', '학년', '학교', '메모', '회차시작일', '성적입력일', '성적입력요청'], ['S01', '테스트학생', '고3', '', '', '', '', false]]),
  '과목': makeSheet([['과목ID', '과목명', '성적과목'], ['SUB1', '확률과 통계', '수학'], ['SUB4', '과학', '과학']]),
  '성적': makeSheet([['성적ID', '입력일', '학생ID', '구분', '시험명', '과목', '등급', '원점수']]),
  '출석': makeSheet([['출석ID', '날짜', '학생ID', '메모']]),
  '일정': makeSheet([['학생ID', '수업날짜', '시작시간', '메모'], ['S01', '2099-01-05', '19:00', ''], ['S01', '2000-01-01', '19:00', ''], ['S01', '2099-01-02', '18:30', '']]),
  '책': makeSheet([['책ID', '과목ID', '과목명', '책이름', '비고', '진도율 목차 수', '표지'], ['B001', 'SUB1', '확률과 통계', '자이스토리', '', 2, 'B001.jpg']]),
  '목차': makeSheet([['책ID', '순번', '대단원', '항목코드', '항목명', '진도율 포함'], ['B001', 2, 'Ⅰ', 'B', '중복조합', true], ['B001', 1, 'Ⅰ', 'A', '여러 가지 순열', true], ['B001', 3, 'S', 'M1', '1회 모의고사', false], ['', '', '', '', '', false]]),
  '수강책': makeSheet([['학생ID', '책ID', '상태', '시작일'], ['S01', 'B001', '진행', '']]),
  '진도기록': makeSheet([['기록ID', '날짜', '학생ID', '책ID', '항목코드', '메모', '단원끝']]),
  '과제': makeSheet([['과제ID', '낸 날짜', '학생ID', '과제 내용', '상태', '검사일', '메모', '학생체크']]),
};

const props = new Map();
const cache = new Map();
const pad2 = n => String(n).padStart(2, '0');
const context = vm.createContext({
  SpreadsheetApp: {getActive: () => ({getSheetByName: name => sheets[name] || null})},
  PropertiesService: {getScriptProperties: () => ({
    getProperty: k => props.get(k) ?? null, setProperty: (k, v) => props.set(k, v), deleteProperty: k => props.delete(k),
    getProperties: () => Object.fromEntries(props),
  })},
  CacheService: {getScriptCache: () => ({get: k => cache.get(k) ?? null, put: (k, v) => cache.set(k, v)})},
  LockService: {getScriptLock: () => ({waitLock() {}, releaseLock() {}})},
  ContentService: {createTextOutput: text => ({text, setMimeType() { return this; }}), MimeType: {JSON: 'json'}},
  Utilities: {
    getUuid: () => randomUUID(),
    computeDigest: (_, text) => [...createHash('sha256').update(text).digest()],
    base64Encode: bytes => Buffer.from(bytes).toString('base64'),
    DigestAlgorithm: {SHA_256: 'sha256'}, Charset: {UTF_8: 'utf8'},
    formatDate: (d, _, fmt) => fmt === 'HH:mm' ? pad2(d.getHours()) + ':' + pad2(d.getMinutes())
      : d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()),
  },
});
vm.runInContext(source, context, {filename: 'Code.gs'});

const call = body => JSON.parse(context.doPost({postData: {contents: JSON.stringify(body)}}).text);

// 로그인
assert.equal(call({action: 'login', pin: '000000'}).ok, false);
assert.match(call({action: 'login', pin: '1234'}).error, /6자리/);
assert.equal(call({action: 'home', token: 'nope'}).relogin, true);
const student = call({action: 'login', pin: '123456'});
assert.equal(student.ok, true);
assert.equal(student.me.role, 'student');
const teacher = call({action: 'login', pin: '987654'}).token;

// 학생은 기록할 수 없음
assert.match(call({action: 'addTask', token: student.token, studentId: 'S01', text: 'x'}).error, /선생님만/);

// 학생 화면: 다음 수업은 오늘 이후 가장 빠른 날짜, 목차는 순번 순서
let home = call({action: 'home', token: student.token});
assert.deepEqual(home.view.next, {date: '2099-01-02', time: '18:30', end: '20:30', memo: ''});
assert.deepEqual(home.view.books[0].units.map(u => u.code), ['A', 'B', 'M1']);
assert.equal(home.view.books[0].rate, 0);
assert.equal(home.view.books[0].cover, 'B001.jpg');
assert.equal(home.view.taskRate, null);

// 진도 기록: A는 단원 끝, B는 메모만. 모의고사는 진도율에서 빠짐
let r = call({action: 'saveProgress', token: teacher, studentId: 'S01', bookId: 'B001',
  entries: [{code: 'A', memo: '유형 1~3', done: true}, {code: 'B', memo: '', done: false}]});
assert.equal(r.ok, true, r.error);
assert.equal(r.view.books[0].rate, 0.5);
assert.equal(r.view.lastProgress.items.length, 2);
assert.equal(r.view.books[0].units[0].logs[0].memo, '유형 1~3');
assert.equal(call({action: 'saveProgress', token: teacher, studentId: 'S01', bookId: 'B001', entries: [{code: 'Z'}]}).ok, false);

// 과제 추가 → 검사 (부분 = 0.5)
call({action: 'addTask', token: teacher, studentId: 'S01', text: '자이 A 유형 1~5'});
r = call({action: 'addTask', token: teacher, studentId: 'S01', text: '오답노트'});
assert.equal(r.view.pendingTasks.length, 2);
const [t1, t2] = r.view.pendingTasks;
r = call({action: 'checkTasks', token: teacher, studentId: 'S01', items: [{id: t1.id, state: '완료'}, {id: t2.id, state: '부분'}]});
assert.equal(r.ok, true, r.error);
assert.notEqual(t1.id, t2.id);
assert.equal(r.view.pendingTasks.length, 0);
assert.equal(r.view.taskRate.rate, 0.75);
assert.deepEqual(r.view.recentTaskTexts, ['오답노트', '자이 A 유형 1~5']);

// 고치기: 과제 날짜·내용, 진도 메모·완료
r = call({action: 'updateTask', token: teacher, studentId: 'S01', id: t1.id, date: '2026-01-05', text: '고친 과제'});
assert.equal(r.ok, true, r.error);
assert.deepEqual([r.view.tasks.find(t => t.id === t1.id).date, r.view.tasks.find(t => t.id === t1.id).text], ['2026-01-05', '고친 과제']);
const logB = r.view.books[0].units.find(u => u.code === 'B').logs[0];
r = call({action: 'updateProgress', token: teacher, studentId: 'S01', id: logB.id, memo: '끝냄', done: true});
assert.equal(r.view.books[0].rate, 1);
assert.equal(call({action: 'updateTask', token: student.token, studentId: 'S01', id: t1.id, text: 'x'}).ok, false);

// 지우기
r = call({action: 'deleteTask', token: teacher, studentId: 'S01', id: t2.id});
assert.equal(r.view.taskRate.rate, 1);

// 출석: 과제를 내도 출석 체크를 안 하면 출석이 아님
let att = call({action: 'student', token: teacher, studentId: 'S01'}).view;
assert.equal(att.attendance.count, 0);
assert.deepEqual(att.history.map(h => h.date), [att.today, '2026-01-05']);
for (const d of ['2026-01-05', '2026-01-12', '2026-01-12']) call({action: 'setAttendance', token: teacher, studentId: 'S01', date: d, present: true});
att = call({action: 'student', token: teacher, studentId: 'S01'}).view;
assert.equal(att.attendance.count, 2, '같은 날 두 번 눌러도 1회');
assert.equal(att.attendance.pos, 2);
att = call({action: 'setAttendance', token: teacher, studentId: 'S01', date: '2026-01-05', present: false}).view;
assert.deepEqual(att.attendedDates, ['2026-01-12']);
call({action: 'setAttendance', token: teacher, studentId: 'S01', date: '2026-01-05', present: true});
att = call({action: 'startCycle', token: teacher, studentId: 'S01', date: '2026-01-12'}).view;
assert.equal(att.cycleStart, '2026-01-12');
assert.equal(att.attendance.count, 1, '회차시작일부터 다시 셈');
assert.equal(call({action: 'setAttendance', token: student.token, studentId: 'S01', date: '2026-01-05', present: true}).ok, false);
assert.equal(call({action: 'home', token: teacher}).students[0].attendance.pos, 1);
// 새 회차 체크 풀기: 이전 회차시작일로 되돌림
att = call({action: 'startCycle', token: teacher, studentId: 'S01', date: '2026-01-05'}).view;
assert.equal(att.cycleStart, '2026-01-05');
att = call({action: 'startCycle', token: teacher, studentId: 'S01', date: '2026-01-05', on: false}).view;
assert.equal(att.cycleStart, '2026-01-12');
assert.equal(context.attendance_(Array.from({length: 9}, (_, i) => 'd' + i), 8).pos, 9, '9/8: 새 회차를 체크하기 전까지 그대로');
assert.equal(context.attendance_(Array.from({length: 9}, (_, i) => 'd' + i), 8).round, 2);
assert.equal(context.attendance_(Array.from({length: 8}, (_, i) => 'd' + i), 8).pos, 8);

// 성적 입력: 처음엔 입력 화면, 듣는 과목(수학)만, 저장 후엔 안 뜸, 선생님 요청 시 다시 뜸
// 처음엔 안 뜸 → 선생님이 요청을 보내야 뜸
let g = call({action: 'home', token: student.token}).view;
assert.equal(g.needGrades, false);
g = call({action: 'requestGrades', token: teacher, studentId: 'S01'}).view;
assert.equal(g.needGrades, true);
assert.equal(call({action: 'requestGrades', token: teacher, studentId: 'S01', on: false}).view.needGrades, false);
call({action: 'requestGrades', token: teacher, studentId: 'S01'});
assert.equal(call({action: 'requestGrades', token: student.token, studentId: 'S01'}).ok, false);
assert.deepEqual(g.gradeSubjects, ['수학']);
assert.match(call({action: 'saveGrades', token: student.token, school: '한빛고', year: '고3',
  entries: [{kind: '내신', exam: '2학기 기말', subject: '수학', grade: 6}]}).error, /1~5/);
assert.match(call({action: 'saveGrades', token: student.token, school: '한빛고', year: '고3',
  entries: [{kind: '모의고사', exam: '9월', subject: '과학', grade: 3}]}).error, /듣는 과목/);
g = call({action: 'saveGrades', token: student.token, school: '한빛고', year: '고3',
  entries: [{kind: '내신', exam: '2학기 기말', subject: '수학', grade: 2, raw: 88}, {kind: '모의고사', exam: '9월', subject: '수학', grade: 3, raw: ''}]}).view;
assert.equal(g.needGrades, false);
assert.equal(g.student.school, '한빛고');
assert.deepEqual(g.grades.map(x => [x.kind, x.exam, x.grade, x.raw]), [['내신', '2학기 기말', 2, 88], ['모의고사', '9월 모의고사', 3, null]]);
assert.equal(call({action: 'saveGrades', token: teacher, school: 'x', year: '고3', entries: []}).ok, false);
assert.equal(call({action: 'requestGrades', token: teacher, studentId: 'S01'}).view.needGrades, true);
// 해당 없음만 골라도 저장되고 다시 뜨지 않음
assert.equal(call({action: 'saveGrades', token: student.token, school: '한빛고', year: '고3', entries: []}).view.needGrades, false);

// 학생 체크: 자기 과제만, 선생님 상태와 별개
let tid = call({action: 'home', token: student.token}).view.tasks[0].id;
let sv = call({action: 'checkMyTask', token: student.token, id: tid, done: true}).view;
assert.equal(sv.tasks.find(t => t.id === tid).self, true);
assert.equal(sv.tasks.find(t => t.id === tid).state, '완료');
assert.equal(call({action: 'checkMyTask', token: student.token, id: tid, done: false}).view.tasks.find(t => t.id === tid).self, false);
assert.equal(call({action: 'checkMyTask', token: teacher, id: tid, done: true}).ok, false);
assert.equal(call({action: 'checkMyTask', token: student.token, id: 'nope', done: true}).ok, false);

// 핀을 바꾸면 기존 로그인은 끊김
sheets['계정'].data[2][0] = '5555';
assert.equal(call({action: 'home', token: student.token}).relogin, true);

// 핀을 여러 번 틀리면 잠시 차단
for (let i = 0; i < 8; i++) call({action: 'login', pin: '111111'});
assert.match(call({action: 'login', pin: '987654'}).error, /10분/);

console.log('maritutor server ok');

// 오늘 수업은 끝나는 시간까지 보이고, 끝나면 다음 수업으로
{
  const sch = [
    {'학생ID': 'S9', '수업날짜': '2030-03-02', '시작시간': '18:00', '끝시간': '', '메모': ''},
    {'학생ID': 'S9', '수업날짜': '2030-03-05', '시작시간': '18:00', '끝시간': '', '메모': ''},
    {'학생ID': 'S9', '수업날짜': '2030-03-08', '시작시간': '10:00', '끝시간': '11:30', '메모': ''},
  ];
  assert.equal(context.nextClass_(sch, 'S9', '2030-03-02', '19:59').date, '2030-03-02', '끝(20:00) 전이면 오늘');
  assert.equal(context.nextClass_(sch, 'S9', '2030-03-02', '19:59').end, '20:00');
  assert.equal(context.nextClass_(sch, 'S9', '2030-03-02', '20:00').date, '2030-03-05', '끝나면 다음 수업');
  assert.equal(context.nextClass_(sch, 'S9', '2030-03-08', '11:00').end, '11:30', '끝시간 칸이 있으면 그 시간');
  assert.equal(context.nextClass_(sch, 'S9', '2030-03-08', '11:31'), null);
  console.log('next class ok');
}

// 수업 날짜 바꾸기(보강)
{
  const r1 = call({action: 'moveClass', token: teacher, studentId: 'S01', from: '2099-01-02', to: '2099-01-03', time: '17:00'});
  assert.equal(r1.ok, true, r1.error);
  assert.equal(r1.view.next.date, '2099-01-03');
  assert.equal(r1.view.next.time, '17:00');
  assert.ok(r1.view.next.memo.indexOf('보강') === 0);
  assert.equal(call({action: 'moveClass', token: student.token, studentId: 'S01', from: '2099-01-03', to: '2099-01-04'}).ok, false, '학생은 못 바꿈');
  assert.equal(call({action: 'moveClass', token: teacher, studentId: 'S01', from: '2099-02-09', to: '2099-02-10'}).ok, false, '없는 수업');
  console.log('move class ok');
}

// 과제 마감일 = 낸 날 다음 첫 수업일
{
  const r = call({action: 'addTask', token: teacher, studentId: 'S01', text: '마감 테스트', date: '2099-01-01'});
  assert.equal(r.ok, true, r.error);
  const t = r.view.tasks.find(x => x.text === '마감 테스트');
  assert.equal(t.due, '2099-01-03', '앞 테스트에서 1/2 수업을 1/3으로 옮김');
  console.log('task due ok');
}

// 출석 보상 단계: 이번 회차 전 출석 8회마다 한 단계
{
  const att = Array.from({length: 17}, (_, i) => ({'학생ID': 'S7', '날짜': '2030-01-' + String(i + 1).padStart(2, '0')}));
  const db = {attend: att};
  assert.equal(context.tier_(db, {'학생ID': 'S7', '회차시작일': ''}, 8), 0);
  assert.equal(context.tier_(db, {'학생ID': 'S7', '회차시작일': '2030-01-09'}, 8), 1, '앞 8회 → 금주괴');
  assert.equal(context.tier_(db, {'학생ID': 'S7', '회차시작일': '2030-01-17'}, 8), 2, '앞 16회 → 금블럭');
  console.log('tier ok');
}

// 12단계: 앞 출석 88회 이상이면 마지막(네더라이트 블럭 = 11)에 머묾
{
  const att = Array.from({length: 120}, (_, i) => ({'학생ID': 'S8', '날짜': '2031-' + String(Math.floor(i / 28) + 1).padStart(2, '0') + '-' + String(i % 28 + 1).padStart(2, '0')}));
  assert.equal(context.tier_({attend: att}, {'학생ID': 'S8', '회차시작일': '2031-12-01'}, 8), 11);
  console.log('tier max ok');
}
