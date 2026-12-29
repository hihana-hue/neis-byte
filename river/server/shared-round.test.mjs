import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {webcrypto} from 'node:crypto';
import worker from './worker.mjs';
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const ds='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const page=(id,kind,date,status,extra={})=>({id,object:'page',properties:{수업명:{title:[{plain_text:kind}]},학원:{select:{name:kind}},수업일시:{date:{start:date+'T18:00:00+09:00'}},출결:{select:{name:status}},'수업 구분':{select:{name:'수업'}},...extra}});
const pages=[page('algebra','수학·대수','2027-01-05','예정',{'회차 기준':{checkbox:true},'청구 총회차':{number:8}}),page('algebra-next','수학·대수','2027-01-07','예정'),page('algebra-clinic','수학·대수','2027-01-13','예정',{'수업 구분':{select:{name:'클리닉'}}}),page('algebra-explicit','학원 · 영어','2027-01-05','예정',{'청구 회차':{number:3},'청구 총회차':{number:8}}),page('one','과학','2026-12-06','출석',{'회차 기준':{checkbox:true}}),page('two','과학','2026-12-13','출석'),page('three','과학','2026-12-20','예정'),page('pt','바디PT','2026-12-21','예정'),page('clinic','과학','2026-12-22','예정',{'수업 구분':{select:{name:'클리닉'}}})];
pages.find(x=>x.id==='clinic').properties['일정명']={title:[{plain_text:'27일 보강'}]};
globalThis.fetch=async(url,opts={})=>{const path=String(url).split('/v1/')[1];if(path==='data_sources/'+ds+'/query')return Response.json({results:pages,has_more:false});if(path==='data_sources/'+ds)return Response.json({properties:{학원:{select:{options:[{name:'과학'},{name:'바디PT'}]}}}});throw Error('Unexpected Notion request '+path);};
const res=await worker.fetch(new Request('https://api.test/academy',{headers:{Authorization:'Bearer admin'}}),{NOTION_TOKEN:'test',RIVER_ACCESS_KEY:'admin',SCHOOL_DATA_SOURCE_ID:'school',ACADEMY_DATA_SOURCE_ID:ds});assert.equal(res.status,200);const web=(await res.json()).items;
const ctx=vm.createContext({URL,rpSubjectColors:async()=>({}),rpHash:async()=> 'id',rpJson:async()=>({scope:'widget:read'}),rpPages:async(env,id)=>id===ds?pages:[]});
vm.runInContext(fs.readFileSync(new URL('./worker.mjs',import.meta.url),'utf8').split('function rpPushError')[0]+';this.route=rpWidgetRoute;',ctx);
const feed=await ctx.route({url:'https://api.test/widget/feed',method:'GET',headers:{get:()=> 'Bearer '+'a'.repeat(43)}},{RIVER_KV:{},NOTION_TOKEN:'test',SCHOOL_DATA_SOURCE_ID:'school',ACADEMY_DATA_SOURCE_ID:ds},x=>x);
for(const item of feed.academy)assert.equal(item.round,web.find(x=>x.id===item.id).round,item.id);
assert.equal(web.find(x=>x.id==='three').round,'3회');assert.equal(feed.academy.find(x=>x.id==='three').round,'3회');assert.equal(web.find(x=>x.id==='clinic').round,'클리닉');
console.log('PASS web API and widget feed return identical server rounds including science 3회, PT and clinic');

assert.equal(web.find(x=>x.id==='algebra').round,'1/8');
assert.equal(web.find(x=>x.id==='algebra-next').round,'2/8');
assert.equal(web.find(x=>x.id==='algebra-clinic').round,'클리닉');
assert.equal(web.find(x=>x.id==='algebra-explicit').round,'3/8');
console.log('PASS custom academy Notion anchor and total, following lesson, clinic and explicit count');

assert.equal(feed.academy.find(x=>x.id==='clinic').title,'27일 보강 (클)');
assert.equal(feed.academy.find(x=>x.id==='clinic').subtype,'클리닉');
assert.equal(web.find(x=>x.id==='clinic').title,'27일 보강');
console.log('PASS makeup widget title retains clinic without changing stored title or subtype');

assert.equal(web.find(x=>x.id==='algebra').category,'학원');
assert.equal(feed.academy.find(x=>x.id==='algebra-next').category,'학원');
const renamed=pages.find(x=>x.id==='algebra');renamed.properties['일정명']={title:[{plain_text:'대수(화)'}]};
const check=vm.createContext({});vm.runInContext(fs.readFileSync(new URL('./worker.mjs',import.meta.url),'utf8').split('// Read-only widget credentials')[0]+';this.category=rpCategory;',check);
assert.equal(check.category({'일정구분':{select:{name:'아무 이름으로 바꾼 강좌'}},'수업 구분':{select:{name:'수업'}}}),'학원');
assert.equal(check.category({'일정구분':{select:{name:'개인 약속 이름'}}}),'기타');
assert.equal(check.category({'일정구분':{select:{name:'기타 · 개인일정'}},'수업 구분':{select:{name:'수업'}}}),'기타');
console.log('PASS renamed kinds preserve lesson identity; personal schedules stay separate');
