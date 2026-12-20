import {readModel,planRequest} from './model-response.js'
import http from 'node:http'
import {readFile,access,constants} from 'node:fs/promises'
import {loadEnvFile} from 'node:process'

try{
  loadEnvFile(new URL('.env.local',import.meta.url))
}catch(error){
  if(error.code!=='ENOENT')throw error
}

const {DEEPSEEK_API_KEY:key,DEEPSEEK_MODEL:model,PORT=4173}=process.env
const files=['compact-context.js','connection.js','activity.js','index.html','style.css','main.js','map-view.js','worker.js','world.js','physics.js',
  'node_modules/three/build/three.module.js','node_modules/three/build/three.core.js',
  'node_modules/@mujoco/mujoco/mujoco.js','node_modules/@mujoco/mujoco/mujoco.wasm']
const types={html:'text/html',css:'text/css',js:'text/javascript',wasm:'application/wasm'}
const installHint='在 newvalley 目录运行 npm ci，成功后重新运行 npm start。'
for(const file of files.filter(name=>name.startsWith('node_modules/'))){
  try{
    await access(new URL(file,import.meta.url),constants.R_OK)
  }catch(error){
    console.error('无法读取依赖文件',file,error.code)
    console.error(error.code==='ENOENT'?installHint:'请检查文件访问权限。')
    process.exit(1)
  }
}
const prompt=`你是山谷中的居民，根据个人观测自行设定愿望。尝试实验、探索、交流、改变环境或延续之前的想法。只输出 JSON {"goal":"简短中文意图","steps":[{"op":"move","x":1,"z":2}]}。每步自动走到坐标，再尝试操作。每一步都写 op、x、z，原地动作重复上一步坐标，首步原地使用当前坐标。x、z 是 -73.5 到 73.5 的数字，每格3米。最多12步。可用 move, inspect, rest, drink(溪流), eat(果实), take(地面种子), scoop(捧水), grip(木头，必须附带数字id), release(松手), share(向附近人分享果实位置)。手一次容纳一物。别假定结果。上次经历在memory，饱腹、水分和体力的1表示充足。`
const intervalMs=Number(process.env.AI_REQUEST_INTERVAL_MS||5000)
const budget=Number(process.env.AI_DAILY_REQUEST_LIMIT||0)
if(!Number.isSafeInteger(intervalMs)||intervalMs<1||!Number.isSafeInteger(budget)||budget<0)
  throw Error('Invalid AI interval or budget')
const prices=['AI_INPUT_PER_M','AI_OUTPUT_PER_M','AI_CACHED_PER_M'].map(k=>Number(process.env[k]))
function estimatedCost(u){
  const [input,output,cached]=prices
  if(!u.samples||!prices.every(n=>Number.isFinite(n)&&n>=0)||u.cacheSamples!==u.samples)return undefined
  return ((u.input-u.cached)*input+u.output*output+u.cached*cached)/1e6
}
let next=0,busy=false,recent=[],usage={}
function stats(){
  const now=Date.now(),day=new Date(now).toISOString().slice(0,10)
  if(usage.day!==day)usage={day,total:0,success:0,input:0,output:0,ms:0}
  recent=recent.filter(t=>now-t<60000)
  return {...usage,estimatedCost:estimatedCost(usage),minute:recent.length,busy,budget,retryMs:Math.max(0,next-now)}
}
const cognition=prompt+' places 各行依 placeFields 排列，water=1 表示溪流，seenAt 是观察时间，from 是转述者。可用 wait 等待约5秒。share 可带 message 和 to 邻居姓名。可用 push 向物体施力，需提供 branches 中的数字 id 和 -1 到 1 的方向分量 dx,dz。返回 reason 简短理由、hypothesis 待检验假设、expectedOutcome 可观察预期。若有 previousPlanError，请修正指出的字段并重新输出完整计划。参考已有记录，必要时调整方法。'

http.createServer(async(req,res)=>{
  const send=(code,data)=>res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify(data))
  const fail=(code,error,retry=true,reason)=>{
    console.warn("[New Valley]",code,error)
    return send(code,{error,retry,code:reason})
  }
  try{
    if(!['localhost:'+PORT,'127.0.0.1:'+PORT].includes(req.headers.host))return send(403,{})
    if(req.url==='/status')return send(200,{enabled:!!(key&&model),intervalMs,model,usage:stats()})
    if(req.url==='/v2/usage')return send(200,stats())
    if(['/think','/v2/think'].includes(req.url)){
      if(req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host)return send(403,{})
      if(!key||!model)return fail(503,'请配置 DeepSeek 密钥和模型并重启',false)
      let content=''
      for await(const chunk of req.setEncoding('utf8')){
        content+=chunk
        if(content.length>24000)return fail(413,'居民上下文过长',false)
      }
      let resident
      try{resident=JSON.parse(content)}catch{return fail(400,'上下文 JSON 无效',false)}
      const current=stats()
      if(busy||current.retryMs)return send(429,current)
      if(budget&&usage.total>=budget)return send(429,{...current,exhausted:true})
      const started=Date.now(),counter=usage
      next=started+intervalMs
      recent.push(started)
      counter.total++
      busy=true
      try{
      const reply=await fetch('https://api.deepseek.com/chat/completions',{
        method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:JSON.stringify(planRequest(model,req.url==='/think'?prompt:cognition,content,
          req.headers['x-compact-plan']==='1')),signal:AbortSignal.timeout(21000)})
      const {plan,error,retry,code}=await readModel(reply,counter,resident)
      if(error)return fail(502,error,retry,code)
      counter.success++
      return send(200,plan)
      }finally{
        counter.ms+=Date.now()-started
        busy=false
      }
    }
    const path=req.url.split('?')[0]
    const file=path==='/'?'index.html':path.slice(1)
    if(!files.includes(file))return send(404,{})
    const bytes=await readFile(new URL(file,import.meta.url))
    res.writeHead(200,{'Content-Type':types[file.split('.').pop()]}).end(bytes)
  }catch(error){
    if(req.url.endsWith('/think')){
      if(error.name==='TimeoutError'||error.name==='AbortError')return fail(504,'DeepSeek 请求超时（21 秒）')
      const code=error.cause?.code
      return fail(502,'无法连接 DeepSeek，请检查网络或代理'+(/^[A-Z0-9_]+$/.test(code||'')?' · '+code:''))
    }
    console.error('Static file error',req.url,error.code)
    if(error.code==='ENOENT')return send(404,{error:'File missing',hint:req.url.startsWith('/node_modules/')?installHint:'检查项目文件是否完整。'})
    send(500,{error:'File read failed',code:error.code})
  }
}).listen(Number(PORT),'127.0.0.1',()=>console.log('http://127.0.0.1:'+PORT))
