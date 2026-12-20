let sent=-1,force=true
import {create,tick,context,validate,accept,cell} from './world.js'
import {physics} from './physics.js'
let available=0
let w,b,frame=0,speed=1,enabled=false,status='本地决策',epoch=0,elapsed=0,last=performance.now()
function reset(save){
  epoch++
  sent=-1
  b?.close()
  w=save?.world??create()
  b=physics(w,save?.body)
  frame=save?.frame??0
  elapsed=0
  last=performance.now()
  status=enabled?'AI 待命':'本地决策'
}
reset()
await fetch('/status').then(r=>r.json()).then(data=>{
  enabled=data.enabled
  if(enabled)status='AI 待命'
}).catch(()=>{status="离线 · 本地决策"})
function think(p){
  if(performance.now()<available||w.people.some(a=>a.waiting))return false
  available=performance.now()+10500
  p.waiting=true
  p.next=w.time+55
  status='AI 思考中'
  const c=context(w,p),token=epoch
  fetch('/think',{method:'POST',body:JSON.stringify(c),signal:AbortSignal.timeout(25000)})
    .then(async r=>{
      if(!r.ok)throw Error(r.status===429?'请求限频':'服务异常')
      const plan=validate(await r.json(),c)
      if(epoch!==token)return
      if(!plan)throw Error('计划无效')
      p.reply=plan
      status='AI 已连接'
    }).catch(e=>{if(epoch===token)status=(e.name==='TimeoutError'?'超时':e.message)+' · 本地决策'})
    .finally(()=>{if(epoch===token)p.waiting=false})
  return true
}
onmessage=({data})=>{
  if('speed'in data)speed=data.speed
  if(data.reset)reset(data.save)
  if(data.saveNow){
    const world=structuredClone(w)
    for(const p of world.people){delete p.waiting;delete p.reply}
    postMessage({snapshot:{world,body:b.save(),frame}})
  }
  if(data.rain)w.rain=!w.rain
  if(data.at){
    force=true
    const {x,z,tool}=data.at,s=w.soil[cell(x,z)]
    if(s&&!s.channel){
      if(tool==='water')s.water=1
      if(tool==='seed')s.seed++
    }
  }
}

setInterval(()=>{
  const now=performance.now()
  elapsed+=Math.min(100,now-last)*speed
  last=now
  let count=0
  while(speed&&elapsed>=5&&count++<60){
    if(frame%200===0){
      for(const p of w.people)if(p.reply){accept(w,p,p.reply);delete p.reply}
      tick(w,enabled?think:null)
    }
    b.step()
    frame++
    elapsed-=5
  }
  const people=w.people.map(({known,visited,...p})=>({...p,seen:visited.length}))
  const terrain=sent!==w.time||force?w.soil:undefined
  force=false;sent=w.time
  postMessage({people,terrain,time:w.time,events:w.events,rain:w.rain,q:b.pose(),status,speed})
},33)
