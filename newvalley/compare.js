import {readFile} from 'node:fs/promises'
const reports=await Promise.all(process.argv.slice(2).map(async path=>JSON.parse(await readFile(path,'utf8'))))
if(!reports.length)throw Error('请指定一个或多个实验 JSON 文件')
console.table(reports.map(({mode,scene,seed,time,history,people})=>{
  const actions=history.flatMap(e=>e.outcome?[e.outcome]:[])
  const goals=history.filter(e=>e.decision)
  return {scene,seed,time,mode,interventions:history.filter(e=>e.intervention||e.mode).length,
    AI:goals.length,local:people.reduce((n,p)=>n+(p.decisions?.本地||0),0),
    distinctAI:new Set(goals.map(e=>e.decision.goal)).size,failures:actions.filter(e=>!e.ok).length,
    germination:history.filter(e=>e.origin).length,harvest:actions.filter(e=>e.origin).length,
    shelterSeconds:people.reduce((n,p)=>n+(p.sheltered||0),0),
    jointSeconds:new Set(history.filter(e=>e.jointGrip!==undefined).map(e=>e.time)).size,
    messages:people.reduce((n,p)=>n+(p.messages?.length||0),0)}
}))
