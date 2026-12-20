export const N=50, river=z=>-5+6*Math.sin(z*.087)
export const cell=(x,z)=>Math.floor((z+75)/3)*N+Math.floor((x+75)/3)
export const point=i=>({x:i%N*3-73.5,z:Math.floor(i/N)*3-73.5})
export const dist=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z)
const clamp=x=>Math.min(1,Math.max(0,x))
export function random(w){
  w.seed=(Math.imul(w.seed,1664525)+1013904223)>>>0
  return w.seed/4294967296
}
export function create(seed=42){
  const w={weather:{seed},mode:"B",history:[],seed,time:0,rain:false,soil:[],people:[],logs:[],branches:[],events:[]}
  for(let i=0;i<N*N;i++){
    const {x,z}=point(i), gap=Math.abs(x-river(z))
    const plant=gap>2 && random(w)<.044
    w.soil.push({water:gap<2?1:.17+random(w)*.36,food:1,seed:0,age:plant?55:0,
      mass:plant?.8:0,fruit:plant?2:0,channel:gap<2})
  }
  for(const [i,name] of ['青禾','阿岚','望川'].entries()){
    const x=2+i*4,z=i===1?-4:4
    w.people.push({name,x,z,energy:.9,water:.87,hunger:.82,
      known:{},trials:{},visited:[],memory:[],plan:[],held:null,next:0,curiosity:[.6,1,.85][i]})
    w.branches.push({x:x+2,z:z+2,kg:[1,9,2][i]})
  }
  return w
}
export function ecology(w){
  const delta=new Float64Array(N*N)
  w.soil.forEach((s,i)=>{
    for(const j of [i%N<N-1?i+1:-1,i+N]){
      const t=w.soil[j]
      if(!t)continue
      const flow=(s.water-t.water)*.07
      delta[i]-=flow
      delta[j]+=flow
    }
  })
  const light=.6+.4*Math.cos(w.time*Math.PI/120)
  w.soil.forEach((s,i)=>{
    s.water=s.channel?1:clamp(s.water+delta[i]+(w.rain?.024:0)-.003*light)
    if(s.channel)return
    if(!s.mass){
      if(s.seed && s.water>.28 && s.food>.12){
        s.seed--
        s.mass=.04
        s.origin=s.deposits?.shift()||null
        if(s.origin)w.history.push({time:w.time,germination:i,origin:s.origin})
        s.age=0
      }
      return
    }
    s.age++
    const growth=Math.min(s.food,s.water,.035*light,1-s.mass)
    if(s.water>.14 && s.age<190){
      s.mass+=growth
      s.food-=growth*.45
      s.water-=growth*.45
    }else s.mass=Math.max(0,s.mass-.04)
    if(s.mass>.75 && s.age%22===0 && s.fruit<3 && s.food>.06){
      s.fruit++
      s.food-=.06
    }
    if(s.fruit && s.age%31===0){
      s.fruit--
      const j=i+(Math.floor(random(w)*3)-1)*N+Math.floor(random(w)*3)-1
      if(w.soil[j] && dist(point(i),point(j))<5)w.soil[j].seed++
    }
    if(!s.mass){
      s.seed+=s.fruit
      s.fruit=0
      s.food=clamp(s.food+.42)
    }
  })
}
export function observe(w,p){
  for(let i=0;i<w.soil.length;i++){
    const pos=point(i)
    if(dist(pos,p)>16)continue
    const s=w.soil[i]
    if(s.fruit||s.channel||s.mass||s.seed||p.known[i]){
      p.known[i]={...pos,id:i,at:w.time,water:s.channel,moisture:+s.water.toFixed(2),
        fruit:s.fruit,seed:s.seed,growth:+s.mass.toFixed(2)}
    }
  }
  const here=cell(p.x,p.z)
  if(!p.visited.includes(here))p.visited.push(here)
}
export function log(w,p,text,kind="交流"){
  const item={time:w.time,name:p.name,text}
  const step=p.plan[0]
  ;(w.history??=[]).push({...item,kind,mode:w.mode,source:p.source,goal:p.goal,planId:p.planId,
    op:step?.op,targetX:step?.x,targetZ:step?.z,x:p.x,z:p.z,rain:w.rain,
    duration:step?w.time-p.started:undefined,hunger:p.hunger,water:p.water,energy:p.energy,
    weakness:p.weakness,held:p.held})
  p.memory.unshift(item)
  p.memory.length=Math.min(12,p.memory.length)
  w.events.unshift(item)
  w.events.length=Math.min(40,w.events.length)
}
export function context(w,p){
  const sort=(a,b)=>dist(p,a)-dist(p,b)
  const places=Object.values(p.known).sort(sort)
  const experiences=p.experiences||[]
  const latest=experiences.at(-1)
  const priorEvidence=[]
  for(let i=experiences.length-2;i>=0&&priorEvidence.length<3;i--){
    const e=experiences[i]
    if(e.location===cell(p.x,p.z)||e.goal===p.goal||e.op===latest.op&&(!e.ok||e.result))
      priorEvidence.push(e)
  }
  return {name:p.name,wet:p.wet,cold:p.cold,weakness:p.weakness,previousGoal:p.goal,
    priorEvidence:priorEvidence.reverse(),
    experiences:p.experiences?.slice(-6),messages:p.messages?.slice(-4),
    roof:w.roof&&dist(w.roof,p)<16?w.roof:undefined,overheadCover:Math.min(...w.branches.filter(b=>b.y>2.05).map(b=>dist(p,b)))<.75,
    x:p.x,z:p.z,time:w.time,rain:w.rain,held:p.held,energy:p.energy,
    hydration:p.water,satiety:p.hunger,curiosity:p.curiosity,memory:p.memory,
    places:[...new Set([...places.slice(0,18),...places.filter(a=>a.fruit).slice(0,3),
      ...places.filter(a=>a.water).slice(0,3),...places.filter(a=>a.seed).slice(0,2)])],
    branches:w.branches.map((b,id)=>({x:b.x,z:b.z,y:b.y,id})).filter(b=>dist(p,b)<16),
    neighbors:w.people.filter(a=>a!==p&&dist(p,a)<10).map(a=>a.name)}
}
// Accept decimal strings without coercing null, blanks or booleans to zero.
function numeric(v){
  return typeof v==='string'&&/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(v.trim())?Number(v):v
}
export function checkPlan(plan,c){
  if(typeof plan?.goal!=='string'||!plan.goal.trim()||plan.goal.length>100)
    return {error:'goal 必须是 1–100 字的意图'}
  if(!Array.isArray(plan.steps)||!plan.steps.length||plan.steps.length>12)
    return {error:'steps 必须包含 1–12 个步骤'}
  const steps=[]
  for(const item of plan.steps){
    const op=typeof item?.op==='string'?item.op.trim().toLowerCase():''
    const reject=reason=>({error:'第 '+(steps.length+1)+' 步 '+(Object.hasOwn(verbs,op)?op:'')+'：'+reason})
    if(!Object.hasOwn(verbs,op))return reject('op 缺失或不支持')
    const id=numeric(item.id),wood=op==='grip'||op==='push'
    const branch=wood&&c.branches.find(b=>b.id===id)
    if(wood&&!branch)return reject('id 必须是可见木头的编号')
    let x=numeric(item.x),z=numeric(item.z)
    if(x===undefined&&z===undefined){
      // Local actions happen at the last planned destination, not the initial position.
      const at=branch||steps.at(-1)||c
      if(wood||['rest','inspect','release','wait','share'].includes(op)){
        x=at.x
        z=at.z
      }
    }
    if(![x,z].every(Number.isFinite))return reject('需要完整的数字坐标 x 和 z')
    if(Math.max(Math.abs(x),Math.abs(z))>73.5)return reject('坐标超出地块中心范围 ±73.5')
    const step={op,x,z}
    if(wood)step.id=id
    if(op==='push'){
      step.dx=numeric(item.dx)
      step.dz=numeric(item.dz)
      if(![step.dx,step.dz].every(n=>Number.isFinite(n)&&Math.abs(n)<=1))
        return reject('dx 和 dz 必须是 -1 到 1 的数字')
    }
    if(op==='share'){
      step.message=String(item.message||'').slice(0,180)
      step.to=String(item.to||'')
    }
    steps.push(step)
  }
  const text=k=>typeof plan[k]==='string'?plan[k].slice(0,160):''
  return {plan:{goal:plan.goal,steps,reason:text('reason'),hypothesis:text('hypothesis'),expectedOutcome:text('expectedOutcome')}}
}
export function validate(plan,c){
  return checkPlan(plan,c).plan??null
}
function start(w,p,goal,steps,source){
  p.goal=goal
  p.decisions??={AI:0,'本地':0}
  p.decisions[source]++
  p.detail=null
  p.plan=steps
  p.source=source
  p.started=w.time
  p.planId=w.history.length+1
  log(w,p,goal,'目标')
  w.history.at(-1).steps=structuredClone(steps)
}
export function accept(w,p,plan){
  if(!plan||p.plan.length||(w.mode!=="C"&&(p.held!==null||urgent(p))))return false
  start(w,p,plan.goal,plan.steps,'AI')
  p.detail={reason:plan.reason,hypothesis:plan.hypothesis,expectedOutcome:plan.expectedOutcome}
  w.history.at(-1).decision=structuredClone(plan)
  return true
}
const urgent=p=>Math.min(p.energy,p.water,p.hunger)<.18
function local(w,p){
  const known=Object.values(p.known).sort((a,b)=>dist(p,a)-dist(p,b))
  const spring=known.find(a=>a.water), fruit=known.find(a=>a.fruit)
  const one=(goal,op,{x,z}=p,id)=>start(w,p,goal,[{op,x,z,id}],'本地')
  if(p.energy<.28)return one('停下来恢复体力','rest')
  if(spring&&p.water<.45)return one('沿记忆中的路线去溪边补水','drink',spring)
  if(fruit&&p.hunger<.48)return one('回到见过果实的地方','eat',fruit)
  if(p.saved&&!urgent(p)){
    const {goal,plan,source}=p.saved
    delete p.saved
    return start(w,p,goal,plan,source)
  }
  if(p.held!==null)return one('松开手中的物品','release')
  // Try unfamiliar materials, preferring nearby objects and avoiding repeated failures.
  const candidates=[]
  w.branches.forEach((b,id)=>{
    if(!w.people.some(a=>a.held===id||a.plan.some(t=>t.id===id)))
      candidates.push({op:'grip',id,x:b.x,z:b.z,label:'木头',key:'wood'+id})
  })
  for(const site of known){
    if(site.seed)candidates.push({...site,op:'take',key:'seed',label:'种子'})
    if(site.water)candidates.push({...site,op:'scoop',key:'water',label:'水'})
  }
  const material=candidates.filter(o=>dist(p,o)<10 && !p.trials[o.key])
    .sort((a,b)=>dist(p,a)-dist(p,b))[0]
  if(material && p.curiosity>.7){
    const {op,id,x,z,key,label}=material
    const nearby=known.filter(a=>!a.water&&dist(p,a)>4&&dist(p,a)<14)
    const dest=nearby[Math.floor(random(w)*nearby.length)]??point(p.visited[0])
    const target={x:dest.x,z:dest.z}
    p.trials[key]={at:w.time,target}
    return start(w,p,'试着移动'+label+'，观察周围的变化',[
      {op,id:op==='grip'?id:undefined,x,z},{op:'release',...target},{op:'inspect',...target}],'本地')
  }
  let best,score=-Infinity
  for(let i=0;i<24;i++){
    const target={x:random(w)*140-70,z:random(w)*140-70}
    const value=Math.min(85,...p.visited.slice(-160).map(k=>dist(target,point(k))))*p.curiosity+random(w)*12
    if(value>score){best=target;score=value}
  }
  one('探索未走过的区域','move',best)
}
export function tick(w,request){
  w.time++
  if(w.time%60===0)w.rain=random(w.weather??={seed:w.seed})<.3
  ecology(w)
  for(const p of w.people){
    observe(w,p)
    p.hunger=clamp(p.hunger-.003)
    p.water=clamp(p.water-.005)
    p.energy=clamp(p.energy-.0035)
    const sheltered=(w.roof&&dist(w.roof,p)<3)||w.branches.some(b=>b.y>2.05&&dist(b,p)<.75)
    if(w.rain&&sheltered)p.sheltered=(p.sheltered||0)+1
    if(Number.isInteger(p.held)&&w.people.some(a=>a!==p&&a.held===p.held)){
      const b=w.branches[p.held]
      w.history.push({time:w.time,name:p.name,jointGrip:p.held,x:b.x,z:b.z,y:b.y})
    }
    p.wet=clamp((p.wet||0)+(w.rain&&!sheltered?.04:-.025))
    p.cold=clamp((p.cold||0)+p.wet*.025-.012)
    p.weakness=clamp((p.weakness||0)+(Math.min(p.water,p.hunger)<.15||p.cold>.65?.015:-.025))
    if(w.mode==='C'&&!p.plan.length)continue
    if(w.mode!=='C'&&urgent(p)&&p.plan.length&&!p.saved&&p.held===null&&p.plan[0].op==='move' &&
      (p.energy<.18||Object.values(p.known).some(a=>a.water&&p.water<.18||a.fruit&&p.hunger<.18))){
      w.history.push({time:w.time,name:p.name,planId:p.planId,goal:p.goal,mode:w.mode,source:p.source,kind:'中断',text:'紧急生理需求'})
      p.saved={goal:p.goal,plan:p.plan,source:p.source}
      p.plan=[]
    }
    if(!p.plan.length){
      if(p.waiting&&!urgent(p))continue
      if(!p.saved&&!urgent(p)&&request&&p.held===null&&w.time>=p.next&&request(p))continue
      local(w,p)
    }
    const t=p.plan[0],s=w.soil[cell(p.x,p.z)]
    if(w.time-p.started>115){log(w,p,'未能及时抵达，重新评估','超时');p.plan=[];continue}
    if(dist(p,t)>1.05)continue
    let result='',ok=true
    switch(t.op){
      case 'wait':if(w.time-p.started<5)continue;break
      case 'push':
        ok=dist(p,w.branches[t.id])<1.3
        if(ok&&!t.pushed){t.pushed=w.time;continue}
        break
      case 'rest':p.energy=clamp(p.energy+.09);if(p.energy<.94)continue;break
      case 'drink':ok=s.channel;if(ok)p.water=1;break
      case 'eat':ok=s.fruit>0;if(ok){s.fruit--;s.seed++;p.hunger=1}break
      case 'take':ok=s.seed>0&&p.held===null;if(ok){s.seed--;s.deposits?.shift();p.held='seed'}break
      case 'scoop':ok=s.water>=.2&&p.held===null;if(ok){s.water-=.2;p.held='water'}break
      case 'release':
        ok=p.held!==null
        if(p.held==='seed'){
          const seeds=s.deposits??=[]
          while(seeds.length<s.seed)seeds.push(null)
          seeds.push({name:p.name,time:w.time})
          s.seed++
        }
        if(p.held==='water')s.water=clamp(s.water+.2)
        p.held=null
        break
      case 'grip':{
        const b=w.branches[t.id]
        ok=dist(p,b)<1.15&&p.held===null&&w.people.filter(a=>a.held===t.id).length<2
        if(ok)p.held=t.id
        break
      }
      case 'share':{
        const peer=w.people.find(a=>a!==p&&(!t.to||a.name===t.to)&&dist(a,p)<10)
        if(peer&&t.message){
          ;(peer.messages??=[]).push({from:p.name,text:t.message,time:w.time})
          log(w,peer,p.name+' 说：'+t.message)
          break
        }
        const fact=Object.values(p.known).find(a=>a.fruit&&!peer?.known[a.id])
        ok=!!(peer&&fact)
        if(ok){peer.known[fact.id]={...fact,from:p.name};log(w,peer,p.name+' 告诉我一处果树的位置')}
        break
      }
      case 'inspect':result='土壤含水 '+Math.round(100*s.water)+'%，种子 '+s.seed+'，果实 '+s.fruit
    }
    log(w,p,result||verbs[t.op]+(ok?' · 完成':' · 条件已改变，未成功'),'步骤结果')
    if(t.op==='grip')p.memory[0].branch=t.id
    const evidence={origin:t.op==='eat'&&ok?s.origin:undefined,time:w.time,op:t.op,ok,result,goal:p.goal,location:cell(p.x,p.z),...p.detail}
    ;(p.experiences??=[]).push(evidence)
    w.history.at(-1).outcome=evidence
    if(ok)p.plan.shift()
    else p.plan=[]
    p.started=w.time
  }
}
export const verbs={wait:'等待',push:'推动',move:'行走',rest:'休息',drink:'饮水',eat:'进食',take:'拾取种子',release:'放下',scoop:'捧水',grip:'抓取木头',share:'交流',inspect:'观察'}

export function scenario(data){
  const world=create(data.seed)
  world.scene=data.scene;world.initialSeed=data.seed;world.days=data.days
  world.mode=data.mode
  if(world.scene==='农业')world.soil.forEach((s,i)=>{if(i%4){s.mass=s.fruit=s.age=0}})
  if(world.scene==='避雨'){world.rain=true;world.roof={x:6,z:0}}
  if(world.scene==='搬运')world.branches[0].kg=8
  if(world.scene==='传承'){
    const p=world.people[0]
    const site=world.soil.findIndex(s=>s.fruit)
    if(site>=0){
      p.x=site%50*3-73.5;p.z=Math.floor(site/50)*3-73.5
      const x=p.x,z=p.z
      observe(world,p)
      p.x=2;p.z=4
      p.memory.push({time:0,name:p.name,text:'曾在 '+x+','+z+' 见过果实'})
    }
  }
  return world
}
