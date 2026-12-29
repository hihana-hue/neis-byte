import assert from 'node:assert/strict';
import {createRequire} from 'node:module';import fs from 'node:fs';
const require=createRequire(import.meta.url),{JSDOM}=require('jsdom');
const dom=new JSDOM(fs.readFileSync(new URL('./index.html',import.meta.url),'utf8'),{url:'https://test.invalid/river/'});
for(const key of ['document','Event','location','history'])globalThis[key]=dom.window[key];globalThis.setInterval=()=>0;
dom.window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};dom.window.HTMLDialogElement.prototype.close=function(){this.open=false;};
const {createAcademy}=await import('./main-academy.mjs');const $=id=>document.getElementById(id),writes=[],notifications=[];
let sourceKinds=['과학','TEEN','약속'];
let records=[{id:'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',title:'친구와 점심',kind:'약속',category:'약속',start:'2026-10-01T12:30:00+09:00',status:'예정',updated:'v1'},{id:'cccccccc-cccc-cccc-cccc-cccccccccccc',title:'과학',kind:'과학',category:'학원',subtype:'수업',start:'2026-11-08T19:00:00+09:00',round:'3회',packSize:4,fee:350000,paid:false,status:'예정',updated:'v1'}];
const controller=createAcademy(async(path,opts)=>{if(!opts)return {items:records,kinds:sourceKinds};const body=JSON.parse(opts.body);writes.push(body);const old=records.find(x=>path.endsWith(x.id))||{},item={...old,id:old.id||'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',...body,status:body.status||'예정',category:body.kind==='약속'?'약속':old.category||'학원',updated:'v2'};records=[...records.filter(x=>x.id!==item.id),item];return {ok:true,item};},x=>notifications.push(x));
await controller.load({items:records,kinds:['과학','TEEN','약속']});assert.equal(document.querySelector('.workspace-actions').firstElementChild.className,'personal-filter');assert.equal(document.querySelector('.personal-filter').nextElementSibling.id,'message');assert.equal($('academy-category'),null);assert.equal($('academy-kind-options'),null);assert.match($('academy-rows').textContent,/친구와 점심/);assert.equal(document.querySelectorAll('.academy-round')[1].textContent,'3회');assert.equal(document.querySelector('.academy-line strong').textContent,'친구와 점심');
await $('academy-add').onclick();assert.equal($('academy-dialog').open,true);assert.equal($('academy-billing'),null);assert.equal($('academy-type-field').hidden,true);assert.equal($('academy-pack'),null);$('academy-title').value='영화 보기';$('academy-date').value='2026-11-03T19:00';await $('academy-form').onsubmit({preventDefault(){}});assert.equal(writes[0].title,'영화 보기');assert.equal(writes[0].kind,'약속');assert.ok(!('category'in writes[0]));assert.ok(!('fee'in writes[0]));assert.equal($('academy-dialog').open,false);
await $('academy-add').onclick();$('academy-kind').value='과학';$('academy-kind').onchange();assert.equal($('academy-title-field').hidden,true);assert.equal($('academy-title').required,false);assert.equal($('academy-billing'),null);assert.equal($('academy-course-settings'),null);assert.equal($('academy-pack'),null);$('academy-date').value='2026-11-15T19:00';const before=writes.length;await $('academy-form').onsubmit({preventDefault(){}});assert.equal(writes.length,before+1);assert.ok(!('fee' in writes.at(-1)));assert.ok(!('paid' in writes.at(-1)));assert.equal($('academy-fee'),null);assert.ok(!('packSize' in writes.at(-1)));assert.equal($('academy-dialog').open,false);await $('academy-add').onclick();$('academy-kind').value='과학';$('academy-kind').onchange();$('academy-date').value='2026-11-15T19:00';
$('academy-type').value='클리닉';$('academy-type').onchange();assert.equal($('academy-billing'),null);assert.equal($('academy-pack'),null);await $('academy-form').onsubmit({preventDefault(){}});assert.equal(writes.at(-1).subtype,'클리닉');assert.equal(writes.at(-1).title,'과학 클리닉');assert.ok(!('fee'in writes.at(-1)));assert.equal($('academy-dialog').open,false);
await $('academy-add').onclick();$('academy-kind').value='__new_academy';$('academy-kind').onchange();assert.equal($('academy-new-kind-field').hidden,false);$('academy-new-kind').value='서예';$('academy-title').value='';$('academy-date').value='2026-11-12T15:00';await $('academy-form').onsubmit({preventDefault(){}});assert.equal(writes.at(-1).kind,'학원 · 서예');assert.equal(writes.at(-1).title,'서예 수업');assert.ok(!('fee' in writes.at(-1)));assert.ok(!('packSize' in writes.at(-1)));assert.equal($('academy-dialog').open,false);
await $('academy-add').onclick();$('academy-kind').value='과학';$('academy-kind').onchange();$('academy-kind').value='약속';$('academy-kind').onchange();assert.equal($('academy-title-field').hidden,false);assert.equal($('academy-title').required,true);$('academy-title').value='';$('academy-date').value='2026-11-15T19:00';const missingTitle=writes.length;await $('academy-form').onsubmit({preventDefault(){}});assert.equal(writes.length,missingTitle);assert.match($('academy-error').textContent,/일정명/);$('academy-dialog').close();
// Personal completion closes instead of showing a next-class dialog.
const personal=document.querySelector('.academy-line');personal.click();assert.equal($('academy-attend').textContent,'완료');await $('academy-attend').onclick();assert.equal(writes.at(-1).status,'완료');assert.equal($('academy-dialog').open,false);
// The latest Notion options replace, rather than supplement, stale and hard-coded choices.
sourceKinds=['과학','교회','schedule'];await $('academy-add').onclick();
assert.deepEqual([...$('academy-kind').options].map(x=>x.value),['과학','교회','schedule','__new_academy']);
assert.equal($('academy-kind').value,'교회');$('academy-kind').value='schedule';$('academy-kind').onchange();assert.equal($('academy-title').required,true);
assert.deepEqual([...document.querySelector('.personal-filter').options].map(x=>x.textContent),['전체','과학','교회','schedule']);
$('academy-dialog').close();sourceKinds=['과학','교회','My plans'];await $('academy-add').onclick();
assert.deepEqual([...$('academy-kind').options].map(x=>x.textContent),['과학','교회','My plans','＋ 새 학원']);
assert.equal($('academy-kind').value,'교회');assert.ok(![...$('academy-kind').options].some(x=>['약속','기타','schedule'].includes(x.value)));
console.log('PASS current Notion option names in registration/filter, rename refresh, no synthetic classifications');
$('academy-dialog').close();
const sample=(id,kind,subtype,title)=>({id,kind,category:'학원',subtype,title,start:'2026-11-12T19:00:00+09:00',originalStart:'2026-11-07T19:00:00+09:00',status:'예정',packSize:5});
await controller.load({items:[sample('one','과학','수업','7일 보강'),sample('two','과학','클리닉','보충'),sample('three','운동','수업','7일 보강'),sample('four','바디PT','클리닉','PT 연습')],kinds:['과학','운동','바디PT']});
assert.deepEqual([...document.querySelectorAll('.academy-line strong')].map(x=>x.textContent),['과학 수업','과학 클리닉','바디PT','바디PT']);
assert.ok(!$('academy-rows').textContent.includes('7일 보강'));assert.match($('academy-rows').textContent,/원 수업/);assert.equal(document.querySelectorAll('.academy-line small').length,4);
console.log('PASS actual title, one classification field, no tuition required or written, retained pack size, clinic omission, new academy, successful-save close/completion');

records=[{id:'dddddddd-dddd-dddd-dddd-dddddddddddd',title:'대수(화)',kind:'수학·대수',category:'학원',subtype:'수업',start:'2027-01-05T09:30:00+09:00',round:'1/8',status:'예정',updated:'v1'}];sourceKinds=['수학·대수'];
await controller.load({items:records,kinds:sourceKinds});assert.match($('academy-rows').textContent,/1\/8/);
await $('academy-add').onclick();$('academy-kind').value='수학·대수';$('academy-kind').onchange();assert.equal($('academy-title-field').hidden,true);assert.equal($('academy-type-field').hidden,false);
$('academy-type').value='수업';$('academy-date').value='2027-01-07T09:30';await $('academy-form').onsubmit({preventDefault(){}});assert.equal(writes.at(-1).category,'학원');assert.equal(writes.at(-1).kind,'수학·대수');assert.equal(writes.at(-1).subtype,'수업');
console.log('PASS renamed course offers lesson registration and sends persistent lesson identity');

dom.window.close();
