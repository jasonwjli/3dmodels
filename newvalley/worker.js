let sent=-1,force=true
import {create,tick,context,validate,accept,cell} from './world.js'
import {physics} from './physics.js'
let available=0
let w,b,frame=0,speed=1,enabled=false,status='本地决策',epoch=0,elapsed=0,last=performance.now()
function reset(save){
  const nextWorld=save?.world??create()
  const nextBody=physics(nextWorld,save?.body)
  epoch++
  sent=-1
  b?.close()
  w=nextWorld
  b=nextBody
  frame=save?.frame??0
  elapsed=0
  last=performance.now()
  status=enabled?'AI 待命':'本地决策'
}
const AUTO='auto-v1',MANUAL='v1'
let db,autoEnabled=false,dirty=false
const notice=message=>postMessage({notice:message})
const indicator=message=>postMessage({storage:message})
function openStorage(){
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('new-valley',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('snapshots')
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
function read(slot){
  return new Promise((resolve,reject)=>{
    const request=db.transaction('snapshots').objectStore('snapshots').get(slot)
    request.onsuccess=()=>resolve(request.result)
    request.onerror=()=>reject(request.error)
  })
}
function save(slot=AUTO){
  const auto=slot===AUTO
  if(auto&&(!autoEnabled||!dirty))return
  function failed(){
    if(auto){dirty=true;indicator('自动保存失败，请检查浏览器存储')}
    else notice('手动保存失败')
  }
  try{
    const world=structuredClone(w)
    for(const p of world.people){delete p.waiting;delete p.reply}
    const tx=db.transaction('snapshots','readwrite')
    tx.objectStore('snapshots').put({world,body:b.save(),frame},slot)
    if(auto)dirty=false
    tx.oncomplete=()=>{
      if(auto)indicator('已自动保存 · '+new Date().toLocaleTimeString())
      else notice('世界已手动保存')
    }
    tx.onabort=failed
  }catch{failed()}
}
async function restore(slot){
  const snapshot=await read(slot)
  if(!snapshot)return false
  if(!snapshot.world?.soil||!snapshot.body?.q||!Number.isInteger(snapshot.frame))
    throw Error('无效的存档')
  reset(snapshot)
  notice(slot===AUTO?'已恢复上次的世界':'已读取手动存档')
  return true
}
try{
  db=await openStorage()
  if(!await restore(AUTO))reset()
  autoEnabled=true
  indicator('本地自动保存已开启')
}catch{
  reset()
  indicator('自动存档不可用，当前为临时世界')
}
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
  if(data.reset)reset()
  if(data.saveNow)save(MANUAL)
  if(data.load){
    restore(MANUAL).then(found=>{
      if(!found)return notice('还没有手动存档')
      dirty=true
      save()
    }).catch(()=>notice('读取手动存档失败'))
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
  if(data.at||data.rain||data.reset)dirty=true
  if(data.flush||data.speed===0||data.at||data.rain||data.reset)save()
}

setInterval(()=>save(),10000)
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
    dirty=true
    b.step()
    frame++
    elapsed-=5
  }
  const people=w.people.map(({known,visited,...p})=>({...p,seen:visited.length}))
  const terrain=sent!==w.time||force?w.soil:undefined
  force=false;sent=w.time
  postMessage({people,terrain,time:w.time,events:w.events,rain:w.rain,q:b.pose(),status,speed})
},33)
