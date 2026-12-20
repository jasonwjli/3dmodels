import {readFile} from 'node:fs/promises'
import {scenario,accept,observe,tick,validate,context} from './world.js'
import {physics} from './physics.js'
const report=JSON.parse(await readFile(process.argv[2],'utf8'))
if(!report.scene||report.mode!=='C'||report.history.some(e=>e.intervention||e.mode))
  throw Error('需要无玩家干预、全程 C 模式的实验报告')
const w=scenario(report),body=physics(w)
const decisions=report.history.filter(e=>e.decision)
let index=0
try{
  for(let frame=0;frame<report.frame;frame++){
    while(decisions[index]?.frame===frame){
      const entry=decisions[index++],p=w.people.find(a=>a.name===entry.name)
      observe(w,p)
      const plan=validate(entry.decision,context(w,p))
      if(!accept(w,p,plan))throw Error('计划不能重放，帧 '+frame)
    }
    if(w.people.some(p=>!p.plan.length))throw Error('缺失计划，帧 '+frame)
    if(frame%200===0)tick(w)
    body.step()
  }
  const outcomes=events=>events.filter(e=>e.outcome).map(e=>[e.name,e.outcome])
  if(JSON.stringify(outcomes(w.history))!==JSON.stringify(outcomes(report.history)))throw Error('结果不一致')
  console.log('已核对',index,'项计划和',outcomes(w.history).length,'项行动结果')
}finally{body.close()}
