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

test('C leaves intentions to AI even at critical hydration and weakness recovers',()=>{
  const w=create(),p=w.people[0]
  w.mode='C'
  p.water=0
  for(let i=0;i<45;i++)tick(w)
  assert.ok(w.people.every(a=>!a.plan.length&&!a.goal))
  assert.ok(p.weakness>.5)
  assert.ok(accept(w,p,{goal:'recover',steps:[{op:'wait',x:p.x,z:p.z}]}))
  p.water=1
  for(let i=0;i<40;i++)tick(w)
  assert.equal(p.weakness,0)
  assert.equal(p.decisions.AI,1)
})
test('shared rain sequence, shelter and testimony stay independent of local exploration',()=>{
  const a=create(),b=create()
  b.mode='C';b.roof={x:2,z:4}
  b.rain=true
  const [p,q]=b.people
  accept(b,p,{goal:'talk',steps:[{op:'share',to:q.name,message:'测试',x:p.x,z:p.z}]})
  tick(a);tick(b)
  assert.ok(q.wet>p.wet)
  assert.equal(q.messages[0].from,p.name)
  for(let i=1;i<120;i++){tick(a);tick(b)}
  assert.equal(a.weather.seed,b.weather.seed)
})

test('resident seed deposits have provenance through germination',()=>{
  const w=create(),p=w.people[0],i=cell(p.x,p.z)
  w.people=[p];w.mode='C'
  Object.assign(w.soil[i],{seed:0,water:.8,mass:0,fruit:0})
  p.held='seed'
  accept(w,p,{goal:'drop',steps:[{op:'release',x:p.x,z:p.z}]})
  tick(w);tick(w)
  assert.equal(w.soil[i].origin.name,p.name)
  assert.equal(w.history.filter(e=>e.germination===i).length,1)
})

import {activityCSV} from './activity.js'
test('CSV retains full history, links AI steps and quotes spreadsheet input',()=>{
  const w=create(),p=w.people[0]
  w.mode='C'
  const goal='=1+1,"测试"'
  accept(w,p,{goal,steps:[{op:'inspect',x:p.x,z:p.z}]})
  tick(w)
  for(let i=0;i<45;i++)w.history.push({time:i+2,error:'超时'})
  const csv=activityCSV(w)
  assert.ok(csv.startsWith('\uFEFF序号'))
  assert.equal(csv.trimEnd().split('\r\n').length,48)
  assert.ok(csv.includes('"目标","1","AI"'))
  assert.ok(csv.includes('"步骤结果","1","AI"'))
  assert.ok(csv.includes("'=1+1,"+'""测试""'))
  assert.ok(csv.includes('"成功"'))
})

import {readModel} from './model-response.js'
test('DeepSeek errors distinguish authentication, billing, throttling and truncated replies',async()=>{
  const usage={input:0,output:0}
  for(const status of [401,402,429,503]){
    const result=await readModel(new Response('private',{status}),usage)
    assert.ok(result.error.includes(String(status)))
    assert.ok(!result.error.includes('private'))
    assert.equal(result.retry,status>=429)
  }
  const read=(content,finish_reason='stop')=>readModel(Response.json({
    choices:[{message:{content},finish_reason}],usage:{completion_tokens:3}
  }),usage)
  assert.match((await read('','length')).error,/截断/)
  assert.match((await read('')).error,/空内容/)
  assert.match((await read('bad')).error,/JSON/)
  assert.equal((await read('{"goal":"test"}')).plan.goal,'test')
  assert.equal(usage.output,12)
})

import {describeFailure} from './connection.js'
test('distinguishes local outage, interrupted request and provider error without model calls',async()=>{
  const offline=async()=>{throw TypeError('Failed to fetch')}
  const online=async path=>{
    assert.equal(path,'/status')
    return Response.json({enabled:true,intervalMs:5000})
  }
  const error=TypeError('Failed to fetch')
  assert.match(await describeFailure(error,offline),/无法连接本地/)
  assert.match(await describeFailure(error,online),/本地服务在线/)
  assert.equal(await describeFailure(Error('DeepSeek 402'),offline),'DeepSeek 402')
})

import http from 'node:http'
import {Readable} from 'node:stream'

test('model network failure returns JSON and leaves the server available',async t=>{
  const env=process.env
  process.env={...env,PORT:'4173',DEEPSEEK_API_KEY:'fake',DEEPSEEK_MODEL:'fake',
    AI_DAILY_REQUEST_LIMIT:'0',AI_REQUEST_INTERVAL_MS:'1'}
  t.after(()=>{process.env=env})
  let handle
  t.mock.method(http,'createServer',handler=>{
    handle=handler
    return {listen(){}}
  })
  t.mock.method(globalThis,'fetch',async()=>{
    throw new TypeError('fetch failed',{cause:{code:'ENOTFOUND'}})
  })
  await import('./server.js')
  async function request(url,body='{}'){
    const req=Object.assign(Readable.from([body]),{url,method:'POST',
      headers:{host:'127.0.0.1:4173',origin:'http://127.0.0.1:4173'}})
    const res={writeHead(code){this.code=code;return this},end(text){this.data=JSON.parse(text)}}
    await handle(req,res)
    return res
  }
  const failure=await request('/v2/think')
  assert.equal(failure.code,502)
  assert.match(failure.data.error,/ENOTFOUND/)
  assert.equal(failure.data.retry,true)
  const status=await request('/status')
  assert.equal(status.code,200)
  assert.equal(status.data.usage.busy,false)
  const oversized=await request('/think','x'.repeat(24001))
  assert.equal(oversized.code,413)
  assert.equal(oversized.data.retry,false)
})

import {planRequest} from './model-response.js'
test('truncated output is discarded and compact retry requests a short plan',async()=>{
  const response=await readModel(Response.json({choices:[{finish_reason:'length',message:{content:'{"goal":'}}]}),{input:0,output:0})
  assert.equal(response.code,'output_length')
  assert.equal(response.plan,undefined)
  assert.equal(response.retry,true)
  const normal=planRequest('fake','JSON','{}',false,{})
  assert.equal(normal.max_tokens,4096)
  assert.equal(normal.thinking.type,'disabled')
  const env={DEEPSEEK_THINKING:'enabled',DEEPSEEK_MAX_TOKENS:'6000'}
  assert.equal(planRequest('fake','JSON','{}',false,env).thinking.type,'enabled')
  const compact=planRequest('fake','JSON','{}',true,env)
  assert.equal(compact.max_tokens,6000)
  assert.equal(compact.thinking.type,'disabled')
  assert.match(compact.messages[0].content,/最多 3 步/)
})

import {checkPlan} from './world.js'
test('six-step model response normalizes local actions and preserves branch zero',async()=>{
  const w=create(),p=w.people[0]
  observe(w,p)
  const c=context(w,p)
  const raw={goal:'观察附近',steps:[{op:'inspect'},{op:' MOVE ',x:'3',z:'4'},
    {op:'wait'},{op:'grip',id:'0'},{op:'release'},{op:'rest'}]}
  const reply=Response.json({choices:[{message:{content:JSON.stringify(raw)}}]})
  const {plan}=await readModel(reply,{input:0,output:0})
  const checked=checkPlan(plan,c)
  assert.ok(accept(w,p,checked.plan))
  assert.equal(p.plan.length,6)
  assert.deepEqual(p.plan[0],{op:'inspect',x:p.x,z:p.z})
  assert.deepEqual(p.plan[2],{op:'wait',x:3,z:4})
  assert.equal(p.plan[3].id,0)
  assert.equal(p.plan[4].x,c.branches[0].x)
  assert.deepEqual(validate(checked.plan,c),checked.plan)
})
test('invalid step rejects entire plan with indexed reason',()=>{
  const c={x:0,z:0,branches:[]}
  const check=last=>checkPlan({goal:'test',steps:[{op:'wait'},last]},c)
  for(const step of [{op:'move'},{op:'rest',x:1},{op:'move',x:null,z:0},
    {op:'grip',id:0},{op:'createPlant'},{op:'move',x:75,z:0}]){
    const result=check(step)
    assert.match(result.error,/第 2 步/)
    assert.equal(result.plan,undefined)
  }
  assert.ok(check({op:'move',x:73.5,z:-73.5}).plan)
})
