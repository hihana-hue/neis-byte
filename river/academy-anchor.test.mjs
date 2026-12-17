import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {lessonRounds} from './academy-model.mjs';
const ctx=vm.createContext({});
vm.runInContext(fs.readFileSync(new URL('./server/worker.mjs',import.meta.url),'utf8').split('function rpPushError')[0]+';this.rounds=rpLessonRounds;',ctx);
const row=(id,start,extra={})=>({id,kind:'과학',subtype:'정규',status:'예정',start,...extra});
const check=(rows,expected)=>{for(const fn of [lessonRounds,ctx.rounds]){const actual=fn(rows);for(const [id,label] of Object.entries(expected))assert.equal(actual.get(id),label,id);}};
const paid=row('paid','2026-10-25',{status:'출석',roundAnchor:true,billIndex:1,billTotal:5});
const second=row('second','2026-11-01',{status:'출석',billIndex:2,billTotal:5});
const third=row('third','2026-11-08',{status:'출석',billIndex:3,billTotal:5});
const fourth=row('fourth','2026-11-18',{status:'출석',billIndex:4,billTotal:5});
const fifth=row('fifth','2026-11-25',{status:'출석',billIndex:5,billTotal:5});
const next=row('next','2026-12-03');
check([next,fifth,paid,third,fourth,second,row('clinic','2026-11-29',{subtype:'클리닉'})],{paid:'1/5',second:'2/5',third:'3/5',fourth:'4/5',fifth:'5/5',next:'6회',clinic:'클리닉'});
check([paid,second,row('dec3','2026-12-03',{status:'출석',roundAnchor:true,billIndex:1}),row('dec13','2026-12-13',{status:'출석',billIndex:2}),row('dec20','2026-12-20',{billIndex:3})],{dec3:'1회',dec13:'2회',dec20:'3회'});
check([paid,second,third,fourth,fifth,
 row('dec3-anchor','2026-12-03',{status:'출석',roundAnchor:true}),
 row('dec13-paid','2026-12-13',{status:'출석',paid:true}),
 row('dec20-upcoming','2026-12-20'),
 row('clinic2','2026-12-06',{subtype:'클리닉'})
],{paid:'1/5',fifth:'5/5','dec3-anchor':'1회','dec13-paid':'2회','dec20-upcoming':'3회',clinic2:'클리닉'});
check([paid,second,row('pt','2026-11-01',{kind:'바디PT',roundAnchor:true})],{pt:'1/5',second:'2/5'});
console.log('Web and widget anchor parity checks passed');

