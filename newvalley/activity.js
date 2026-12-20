import {verbs} from './world.js'

function quote(value){
  let text=String(value??'')
  if(typeof value==='string'&&/^\s*[=+@-]/.test(text))text="'"+text
  return '"'+text.replaceAll('"','""')+'"'
}
const rounded=n=>Number.isFinite(n)?Math.round(n*100)/100:''
const type=e=>e.kind??(e.decision?'目标':e.outcome?'步骤结果':e.error?'模型错误':
  e.intervention?'玩家干预':e.germination!=null?'发芽':e.jointGrip!=null?'共同抓取':e.mode?'切换模式':'历史记录')

export function activityCSV(w){
  const lines=['序号,场景,种子,模式,模拟秒,第几天,居民,事件,目标编号,决策来源,目标,计划,理由,假设,预期,操作,步骤耗时秒,步骤结果,记录,位置X,位置Z,目标X,目标Z,饱腹,水分,体力,虚弱,降雨,手持,地块编号,种子放置者,放置时间秒,共同抓取木头编号']
  const history=w.history||[]
  let mode=history.some(e=>type(e)==='切换模式')?'':w.mode
  history.forEach((e,i)=>{
    const d=e.decision||e.outcome||{}
    const origin=e.origin||d.origin
    const op=e.op??d.op
    const steps=e.steps??e.decision?.steps
    if(e.mode)mode=e.mode
    const result=e.outcome?(d.ok?'成功':'失败'):['失手','超时'].includes(e.kind)?'失败':''
    lines.push([i+1,w.scene||'普通世界',w.initialSeed,mode,e.time,1+Math.floor(e.time/240),e.name,
      type(e),e.planId,e.source??(e.decision?'AI':''),e.goal??d.goal,
      steps?.map(t=>verbs[t.op]+'('+rounded(t.x)+','+rounded(t.z)+')').join(' → '),
      d.reason,d.hypothesis,d.expectedOutcome,verbs[op],e.kind==='步骤结果'||result?e.duration:null,
      result,e.text??e.error??JSON.stringify(e.intervention),rounded(e.x),rounded(e.z),rounded(e.targetX),
      rounded(e.targetZ),rounded(e.hunger),rounded(e.water),rounded(e.energy),rounded(e.weakness),
      e.rain==null?'':Number(e.rain),e.held,e.germination??d.location,origin?.name,origin?.time,e.jointGrip
    ].map(quote).join(','))
  })
  return '\uFEFF'+lines.join('\r\n')+'\r\n'
}
