import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import fs from 'node:fs';import vm from 'node:vm';
import worker from './worker.mjs';
import {lessonRounds,scheduleCategory,localInput} from '../academy-model.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const context=vm.createContext({});vm.runInContext(fs.readFileSync(new URL('./worker.mjs',import.meta.url),'utf8').split('// Read-only widget credentials')[0]+';this.rounds=rpLessonRounds;this.category=rpKindCategory;',context);
for(const kind of ['과학','바디PT','TEEN','약속','기타 · 개인일정','학원 · 서예','교회 · 찬양팀'])assert.equal(scheduleCategory(kind),context.category(kind));
const a=[{id:'a',kind:'과학',category:'학원',status:'출석',start:'2026-10-25T18:00:00+09:00',roundAnchor:true},{id:'b',kind:'과학',category:'학원',status:'출석',start:'2026-11-01T19:00:00+09:00',originalStart:'2026-11-01T18:00:00+09:00'},{id:'c',kind:'과학',category:'학원',status:'예정',start:'2026-11-08T19:00:00+09:00',title:'마음대로 이름 변경',billIndex:3,billTotal:5,fee:350000}];assert.equal(lessonRounds(a).get('c'),'3/5');assert.equal(context.rounds(a).get('c'),'3/5');assert.equal(lessonRounds([...a,{...a[2],id:'clinic',subtype:'클리닉',start:'2026-11-04T19:00:00+09:00'}]).get('c'),'3/5');assert.equal(localInput('2026-10-26'),'2026-10-26T');
const ds='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';let writes=[],p,queries=[];
const env={NOTION_TOKEN:'test',RIVER_ACCESS_KEY:'admin',SCHOOL_DATA_SOURCE_ID:'school',ACADEMY_DATA_SOURCE_ID:ds};
const source={id:ds,properties:{'일정명':{title:{}},'일정구분':{select:{options:[{name:'과학'},{name:'TEEN'},{name:'약속'}]}},'일정일시':{date:{}},'수강 회차':{number:{}},'묶음 원비':{number:{}}}};
const page=(kind='과학')=>({id,object:'page',last_edited_time:'v1',parent:{type:'data_source_id',data_source_id:ds},properties:{'일정명':{title:[{text:{content:'내가 지은 일정명'}}]},'일정구분':{select:{name:kind}},'수업 구분':{select:{name:'수업'}},'일정일시':{date:{start:'2026-11-01T19:00:00+09:00'}},'출결':{select:{name:'예정'}},'회차 기준':{checkbox:true},'수강 회차':{number:4},'묶음 원비':{number:350000},'원비 납부':{checkbox:true}}});
globalThis.fetch=async(url,opts={})=>{const path=String(url).split('/v1/')[1],body=opts.body?JSON.parse(opts.body):null;if(path==='data_sources/'+ds)return Response.json(source);if(path==='data_sources/'+ds+'/query'){queries.push(body);return Response.json({results:[]});}if(path==='pages'){writes.push(body);return Response.json({...page(),properties:body.properties});}assert.equal(path,'pages/'+id);if(opts.method==='PATCH'){writes.push(body);Object.assign(p.properties,body.properties);}return Response.json(p);};
async function call(body,path='/academy',method='POST'){return worker.fetch(new Request('https://test.invalid'+path,{method,headers:{Authorization:'Bearer admin'},body:JSON.stringify(body)}),env);}
const base={schemaVersion:2,kind:'과학',title:'과학',subtype:'수업',start:'2026-11-08T19:00:00+09:00',note:''};let res=await call(base);assert.equal(res.status,400);assert.equal(writes.length,0);
res=await call({...base,packSize:4,fee:350000,paid:true});assert.equal(res.status,201);let x=(await res.json()).item;assert.equal(x.title,'과학');assert.equal(x.packSize,4);assert.equal(x.fee,350000);assert.equal(writes[0].properties['일정구분'].select.name,'과학');assert.ok(!('일정 분류'in writes[0].properties));assert.ok(!('학원'in writes[0].properties));
writes=[];res=await call({...base,kind:'약속',title:'친구와 점심',fee:999999,packSize:50,paid:true});assert.equal(res.status,201);x=(await res.json()).item;assert.equal(x.title,'친구와 점심');assert.equal(x.category,'약속');assert.ok(!('묶음 원비'in writes[0].properties));assert.equal(writes[0].properties['수업 구분'].select,null);
writes=[];res=await call({...base,subtype:'클리닉'});assert.equal(res.status,201);assert.ok(!('묶음 원비'in writes[0].properties));
writes=[];res=await call({...base,kind:'학원 · 서예',title:'붓글씨',packSize:3,fee:0,paid:false});assert.equal(res.status,201);assert.equal((await res.json()).item.category,'학원');
p=page();writes=[];res=await call({action:'courseSettings',updated:'v1',packSize:4,fee:360000,paid:false},'/academy/'+id,'PATCH');assert.equal(res.status,200);assert.deepEqual(Object.keys(writes[0].properties).sort(),['묶음 원비','수강 회차','원비 납부'].sort());assert.equal(p.properties['일정일시'].date.start,'2026-11-01T19:00:00+09:00');assert.equal(p.properties['회차 기준'].checkbox,true);
p=page();writes=[];res=await call({schemaVersion:2,action:'attendanceNext',nextStart:'2026-11-08T19:00:00+09:00',nextSubtype:'수업',title:'다음 과학',updated:'v1',packSize:4,fee:350000,paid:false},'/academy/'+id,'PATCH');assert.equal(res.status,200);const nextWrite=writes.find(w=>w.parent);assert.equal(nextWrite.properties['일정구분'].select.name,'과학');assert.equal(nextWrite.properties['일정명'].title[0].text.content,'다음 과학');assert.equal(nextWrite.properties['묶음 원비'].number,350000);assert.equal(queries[1].filter.and[0].property,'일정구분');
p=page();writes=[];res=await call({action:'reschedule',start:'2026-11-01T20:00:00+09:00',updated:'v1'},'/academy/'+id,'PATCH');assert.equal(res.status,200);assert.deepEqual(Object.keys(writes[0].properties),['일정일시']);assert.equal(p.properties['수강 회차'].number,4);assert.equal(p.properties['회차 기준'].checkbox,true);
console.log('PASS merged schedule kind, actual title, conditional course requirements, free/clinic/personal, immutable date/anchor on financial edit, next reuse filters, web/feed round parity');

// Server generates academy titles for empty or omitted titles, including next lessons.
for(const [kind,subtype,expected] of [['과학','수업','과학 수업'],['과학','클리닉','과학 클리닉'],['바디PT','수업','바디PT 수업']]){
 writes=[];res=await call({...base,kind,subtype,title:'',packSize:4,fee:350000,paid:false});assert.equal(res.status,201);assert.equal((await res.json()).item.title,expected);
}
res=await call({...base,kind:'약속',title:''});assert.equal(res.status,400);
p=page();writes=[];res=await call({schemaVersion:2,action:'attendanceNext',nextStart:'2026-11-08T19:00:00+09:00',nextSubtype:'수업',updated:'v1',packSize:4,fee:350000,paid:false},'/academy/'+id,'PATCH');assert.equal(res.status,200);assert.equal(writes.find(w=>w.parent).properties['일정명'].title[0].text.content,'과학 수업');
console.log('PASS academy auto-title for lesson/clinic/PT and next class; personal title remains required');
