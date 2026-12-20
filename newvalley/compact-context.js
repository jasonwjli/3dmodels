// Only the wire representation changes. Simulation and validation keep full precision.
const round=n=>typeof n==='number'?Math.round(n*100)/100:n
const limits={
  quick:{places:5,events:2,notes:2,messages:1},
  normal:{places:9,events:4,notes:3,messages:2},
  research:{places:14,events:6,notes:5,messages:4}
}

export function compactContext(c){
  const {places,branches,memory,messages=[],experiences=[],priorEvidence=[],...state}=c
  const last=experiences.at(-1)
  const urgent=Math.min(c.energy,c.hydration,c.satiety)<.18
  const level=urgent||c.previousPlanError?'quick':
    last?.hypothesis||last?.ok===false||c.held!=null||messages.at(-1)?.time>=c.time-10?'research':'normal'
  const limit=limits[level]
  const out={...state,level}
  for(const key of ['x','z','wet','cold','weakness','energy','hydration','satiety'])out[key]=round(out[key])
  out.branches=branches.map(({id,x,y,z})=>({id,x:round(x),y:round(y),z:round(z)}))

  // Retain a nearby example of each resource even when a dense local cluster fills the budget.
  const sites=new Set()
  for(const key of ['water','fruit','seed','growth']){
    const site=places.find(s=>s[key])
    if(site)sites.add(site)
  }
  for(const site of places){
    if(sites.size>=limit.places)break
    sites.add(site)
  }
  if(sites.size){
    out.placeFields='id,x,z,water,moisture,fruit,seed,growth,seenAt,from?'
    out.places=Array.from(sites,s=>{
      const row=[s.id,s.x,s.z,+s.water,s.moisture,s.fruit,s.seed,s.growth,s.at]
      if(s.from)row.push(s.from)
      return row
    })
  }

  // Prefer the last outcome, a relevant earlier observation, then other recent evidence.
  const recent=experiences.slice().reverse()
  const ranked=[last,...priorEvidence.slice().reverse(),...recent]
  const chosen=new Map()
  for(const e of ranked){
    if(!e)continue
    chosen.set([e.time,e.location,e.op].join('/'),e)
    if(chosen.size===limit.events)break
  }
  const events=Array.from(chosen.values()).sort((a,b)=>a.time-b.time)
  if(events.length){
    out.experiences=events.map(e=>({
      time:e.time,op:e.op,ok:e.ok,location:e.location,result:e.result||undefined,
      goal:e.goal!==c.previousGoal?e.goal:undefined,origin:e.origin
    }))
    const idea=events.slice().reverse().find(e=>e.hypothesis||e.expectedOutcome)
    if(idea)out.lastIdea={time:idea.time,hypothesis:idea.hypothesis,expectedOutcome:idea.expectedOutcome}
  }
  if(messages.length)out.messages=messages.slice(-limit.messages)
  const notes=[]
  for(const item of memory){
    if(item.text===c.previousGoal||events.some(e=>e.goal===item.text||
      (e.time===item.time&&(e.result===item.text||item.text.endsWith(' · 完成')||item.text.endsWith(' · 条件已改变，未成功')))))continue
    if(out.messages?.some(m=>item.text===m.from+' 说：'+m.text)||notes.some(n=>n.text===item.text))continue
    notes.push({time:item.time,text:item.text})
    if(notes.length>=limit.notes)break
  }
  if(notes.length)out.memory=notes
  return out
}
