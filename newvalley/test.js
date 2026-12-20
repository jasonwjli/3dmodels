import {test} from 'node:test'
import assert from 'node:assert/strict'
import {create,tick,ecology,validate,context,accept,point,observe,cell} from './world.js'
import {physics} from './physics.js'

test('wet seed grows, fruits, disperses and decomposes without residents',()=>{
  const w=create()
  w.people=[]
  w.rain=true
  for(const s of w.soil)Object.assign(s,{mass:0,age:0,fruit:0,seed:0,water:.7})
  const s=w.soil[510]
  s.seed=1
  for(let i=0;i<60;i++)ecology(w)
  assert.ok(s.mass>.75&&s.fruit>0)
  for(let i=0;i<170;i++)ecology(w)
  assert.ok(w.soil.some(t=>t!==s&&t.mass>0))
  assert.ok(s.age<190||s.mass===0)
})
test('dry ground suppresses germination',()=>{
  const w=create()
  Object.assign(w.soil[0],{seed:1,mass:0,water:0})
  ecology(w)
  assert.equal(w.soil[0].mass,0)
})
test('model cannot invent verbs, out-of-bounds destinations or unseen branches',()=>{
  const w=create(),p=w.people[0],c=context(w,p)
  for(const step of [null,{op:'createPlant',x:1,z:1},{op:'move',x:90,z:0},{op:'grip',id:66,x:0,z:0}]){
    assert.equal(validate({goal:'experiment',steps:[step]},c),null)
  }
  p.waiting=true
  tick(w)
  assert.equal(p.plan.length,0)
  p.waiting=false
  const plan=validate({goal:'journey',steps:[{op:'move',x:70,z:70}]},c)
  assert.ok(accept(w,p,plan))
  assert.ok(!accept(w,p,plan))
  tick(w)
  assert.equal(p.goal,'journey')
})
test('a seed can be moved through general interactions with no planting command',()=>{
  const w=create(),p=w.people[0]
  w.people=[p]
  const start=cell(p.x,p.z),end=start+1
  for(const k of [start,end])Object.assign(w.soil[k],{seed:0,water:0,mass:0,fruit:0})
  w.soil[start].seed=1
  Object.assign(p,point(start))
  p.plan=[{op:'take',...point(start)},{op:'release',...point(end)}]
  p.started=0
  tick(w)
  assert.equal(p.held,'seed')
  Object.assign(p,point(end))
  tick(w)
  assert.equal(w.soil[end].seed,1)
  assert.equal(w.soil[start].seed,0)
  assert.equal(p.held,null)
})
test('personal sight and travel beyond 75m, balance, grip failure and snapshot replay',()=>{
  const w=create(),p=w.people[0]
  observe(w,p)
  assert.equal(p.known[0],undefined)
  accept(w,p,{goal:'journey',steps:[{op:'move',x:-69,z:-68}]})
  const b=physics(w)
  for(let i=0;i<50;i++){
    tick(w)
    for(let j=0;j<200;j++)b.step()
  }
  assert.ok(Math.hypot(p.x-2,p.z-4)>75)
  assert.ok(w.events.some(e=>e.text.includes('滑落')))
  for(const index of [1,12,23])assert.ok(b.pose()[index]>.8)
  const copy=physics(structuredClone(w),b.save())
  for(let j=0;j<40;j++){b.step();copy.step()}
  assert.ok(copy.pose().every((x,i)=>Math.abs(x-b.pose()[i])<1e-6))
  b.close();copy.close()
})
