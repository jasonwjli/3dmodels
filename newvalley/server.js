import http from 'node:http'
import {readFile} from 'node:fs/promises'
const {DEEPSEEK_API_KEY:key,DEEPSEEK_MODEL:model,PORT=4173}=process.env
const files=['index.html','style.css','main.js','worker.js','world.js','physics.js',
  'node_modules/three/build/three.module.js','node_modules/three/build/three.core.js',
  'node_modules/@mujoco/mujoco/mujoco.js','node_modules/@mujoco/mujoco/mujoco.wasm']
const types={html:'text/html',css:'text/css',js:'text/javascript',wasm:'application/wasm'}
const prompt=`你是山谷中的居民，根据个人观测自行设定愿望。尝试实验、探索、交流、改变环境或延续之前的想法。只输出 JSON {"goal":"简短中文意图","steps":[{"op":"move","x":1,"z":2}]}。每步自动走到坐标，再尝试操作。坐标 -72 到 72，每格3米。最多12步。可用 move, inspect, rest, drink(溪流), eat(果实), take(地面种子), scoop(捧水), grip(木头，必须附带数字id), release(松手), share(向附近人分享果实位置)。手一次容纳一物。别假定结果。上次经历在memory，饱腹、水分和体力的1表示充足。`
let next=0
http.createServer(async(req,res)=>{
  const send=(code,data)=>res.writeHead(code,{'Content-Type':'application/json'}).end(JSON.stringify(data))
  try{
    if(!['localhost:'+PORT,'127.0.0.1:'+PORT].includes(req.headers.host))return send(403,{})
    if(req.url==='/status')return send(200,{enabled:!!(key&&model)})
    if(req.url==='/think'){
      if(req.method!=='POST'||req.headers.origin!=='http://'+req.headers.host)return send(403,{})
      if(!key||!model)return send(503,{})
      if(Date.now()<next)return send(429,{})
      next=Date.now()+10000
      let content=''
      for await(const chunk of req.setEncoding('utf8')){
        content+=chunk
        if(content.length>24000)return send(413,{})
      }
      const reply=await fetch('https://api.deepseek.com/chat/completions',{
        method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:JSON.stringify({model,messages:[{role:'system',content:prompt},{role:'user',content}],
          response_format:{type:'json_object'},max_tokens:1200}),signal:AbortSignal.timeout(21000)})
      if(!reply.ok)return send(502,{})
      return send(200,JSON.parse((await reply.json()).choices[0].message.content))
    }
    const file=req.url==='/'?'index.html':req.url.slice(1)
    if(!files.includes(file))return send(404,{})
    const bytes=await readFile(new URL(file,import.meta.url))
    res.writeHead(200,{'Content-Type':types[file.split('.').pop()]}).end(bytes)
  }catch{send(502,{})}
}).listen(Number(PORT),'127.0.0.1',()=>console.log('http://127.0.0.1:'+PORT))
