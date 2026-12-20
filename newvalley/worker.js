import {compactContext} from './compact-context.js'
import {localStatus,describeFailure} from './connection.js'
import {activityCSV} from './activity.js'
let sent=-1,force=true
import {create,tick,context,checkPlan,accept,cell,observe,scenario} from './world.js'
import {physics} from './physics.js'
let available=0,interval=5000,usage={},model='',active=null,failure='',cursor=0,tries=0
let experiment=false
const slotName=slot=>experiment?'lab-'+slot:slot
let w,b,frame=0,speed=1,enabled=false,status='本地决策',epoch=0,elapsed=0,last=performance.now()
function reset(save){
  const nextWorld=save?.world??create()
  const nextBody=physics(nextWorld,save?.body)
  epoch++
  active?.abort()
  active=null;failure='';tries=cursor=0
  nextWorld.mode??='B'
  nextWorld.history??=[]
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
    const request=db.transaction('snapshots').objectStore('snapshots').get(slotName(slot))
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
    tx.objectStore('snapshots').put({world,body:b.save(),frame},slotName(slot))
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
let connectionError='',checking=false
async function reconnect(){
  if(checking)return
  checking=true
  try{
    const data=await localStatus()
    interval=data.intervalMs;usage=data.usage;model=data.model;enabled=data.enabled
    connectionError=''
    status=enabled?'AI 待命':'本地决策'
  }catch(e){
    enabled=false
    connectionError=status=e.message
  }finally{checking=false}
}
await reconnect()
function queue(){
  return w.people.slice(cursor).concat(w.people.slice(0,cursor)).filter(p=>!p.plan.length&&!p.reply)
}
function think(p){
  if(checking||active||performance.now()<available)return false
  const controller=active=new AbortController()
  available=performance.now()+interval
  p.waiting=true
  p.next=w.time+55
  status='AI 思考中'
  observe(w,p)
  const c=context(w,p),token=epoch
  if(p.previousPlanError)c.previousPlanError=p.previousPlanError
  fetch('/v2/think',{method:'POST',body:JSON.stringify(compactContext(c)),
    headers:{'X-Compact-Plan':p.compactRetry?'1':'0'},
    signal:AbortSignal.any([controller.signal,AbortSignal.timeout(25000)])})
    .then(async r=>{
      const data=await r.json()
      if(epoch!==token)return
      if(data.exhausted)throw Error('请求预算已用完')
      if(r.status===429){
        available=performance.now()+Math.max(500,data.retryMs||0)
        status='请求限频'
        return
      }
      p.compactRetry=!r.ok&&['output_length','invalid_plan_json'].includes(data?.code)
      if(p.compactRetry)p.previousPlanError=data.error
      if(!r.ok)throw Object.assign(Error(data.error||'本地服务 HTTP '+r.status),{retry:data.retry})
      const {plan,error}=checkPlan(data,c)
      if(error){
        p.previousPlanError=error
        throw Error('计划无效 · '+error)
      }
      delete p.previousPlanError
      p.reply=plan
      cursor=(w.people.indexOf(p)+1)%w.people.length
      tries=0
      status='AI 已连接'
    }).catch(async e=>{
      if(epoch!==token)return
      const reason=await describeFailure(e)
      if(epoch!==token)return
      w.history.push({time:w.time,name:p.name,mode:w.mode,error:reason})
      if(w.mode==='C'){
        if(e.retry===false||++tries>=2||reason.includes('预算'))failure=reason
        status=failure||reason+' · 准备重试'
      }else status=reason+' · 本地决策'
    }).finally(()=>{
      if(epoch!==token)return
      active=null;p.waiting=false
      fetch('/v2/usage').then(r=>r.json()).then(u=>usage=u).catch(()=>{})
    })
  return true
}
function gate(){
  if(w.days&&w.time>=w.days*240&&frame%200===0){failure='实验结束';return true}
  if(w.mode!=='C')return false
  if(checking)return true
  if(!enabled)failure=connectionError||'请配置 DeepSeek 并重启'
  if(failure)return true
  for(const p of w.people){
    if(p.reply){accept(w,p,p.reply);w.history.at(-1).frame=frame;delete p.reply;dirty=true}
  }
  const pending=queue()
  if(!pending.length)return false
  if(!active&&!think(pending[0]))status='等待调用额度'
  return true
}
async function switchWorld(data){
  if(!db||!autoEnabled)return notice('本地存储不可用')
  dirty=true;save()
  const old=experiment
  experiment=data.lab!=='return'
  try{
    if(data.lab==='new'){
      const world=scenario(data)
      reset({world})
      dirty=true;save()
    }else if(!await restore(AUTO)){
      experiment=old
      notice('未找到存档')
    }
  }catch{experiment=old;notice('无法切换世界')}
}
let switching=false
onmessage=({data})=>{
  if(switching)return
  if(data.lab){
    switching=true
    switchWorld(data).finally(()=>{switching=false;last=performance.now()})
    return
  }
  if(data.activity)return postMessage({csv:activityCSV(w),fileMode:w.mode})
  if(data.export)return postMessage({report:{scene:w.scene,seed:w.initialSeed,days:w.days,time:w.time,frame,mode:w.mode,model,usage,
    history:w.history,people:w.people.map(({name,decisions,visited,experiences,messages,sheltered})=>({name,decisions,sheltered,tiles:visited.length,experiences,messages}))}})
  if(data.retry&&!active){failure='';tries=0;status='检查本地服务';reconnect()}
  if(data.mode&&data.mode!==w.mode){
    reset({world:w,body:b.save(),frame})
    w.mode=data.mode
    for(const p of w.people){p.plan=[];delete p.saved;delete p.reply;delete p.waiting}
    w.history.push({time:w.time,mode:w.mode})
    dirty=true;save()
  }
  if('speed'in data)speed=data.speed
  if(data.reset){
    if(experiment)return notice('请在实验室新建实验')
    reset()
  }
  if(data.rain||data.at)w.history.push({time:w.time,intervention:data})
  if(data.saveNow)save(MANUAL)
  if(data.load){
    switching=true
    restore(MANUAL).then(found=>{
      if(!found)return notice('还没有手动存档')
      w.history.push({time:w.time,intervention:'manual restore'})
      dirty=true;save()
    }).catch(()=>notice('读取手动存档失败')).finally(()=>{switching=false;last=performance.now()})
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
  if(enabled&&!active)fetch('/v2/usage').then(r=>r.json()).then(u=>usage=u).catch(()=>{})
},5000)
setInterval(()=>{
  const now=performance.now()
  if(!switching)elapsed+=Math.min(100,now-last)*speed
  last=now
  let count=0
  while(!switching&&speed&&elapsed>=5&&count++<60){
    if(gate()){elapsed=0;break}
    if(frame%200===0){
      for(const p of w.people)if(p.reply){accept(w,p,p.reply);delete p.reply}
      tick(w,w.mode==="B"&&enabled?think:null)
    }
    dirty=true
    b.step()
    frame++
    elapsed-=5
  }
  const people=w.people.map(({known,visited,experiences,messages,...p})=>({...p,seen:visited.length,experiences:experiences?.slice(-4),messages:messages?.slice(-3)}))
  const terrain=sent!==w.time||force?w.soil:undefined
  force=false;sent=w.time
  postMessage({people,terrain,time:w.time,events:w.events,rain:w.rain,q:b.pose(),status:failure||(w.mode==='A'?'本地决策':status),speed,
    lab:{experiment,scene:w.scene,roof:w.roof,mode:w.mode,model,usage,interval,failure,
      seconds:Math.max(0,Math.ceil((available-now)/1000)),queue:w.mode==='C'?queue().map(p=>p.name):[] }})
},33)
