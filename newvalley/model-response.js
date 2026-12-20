const errors={
  400:'请求格式错误，请检查模型名称和参数',
  401:'认证失败，请检查 DEEPSEEK_API_KEY',
  402:'账户余额不足',
  403:'访问被拒绝',
  404:'未找到模型或接口，请检查 DEEPSEEK_MODEL',
  422:'请求参数无效',
  429:'请求限频，请稍后重试',
  500:'服务内部错误',
  503:'服务繁忙'
}
function recordUsage(counter,usage,context){
  if(!Number.isSafeInteger(usage?.prompt_tokens)&&!Number.isSafeInteger(usage?.completion_tokens))return
  const input=usage.prompt_tokens??0,output=usage.completion_tokens??0
  const cached=usage.prompt_cache_hit_tokens??usage.prompt_tokens_details?.cached_tokens
  const name=typeof context?.name==='string'?context.name.slice(0,32):'未知'
  const level=['quick','normal','research'].includes(context?.level)?context.level:'legacy'
  counter.input+=input
  counter.output+=output
  counter.samples=(counter.samples||0)+1
  if(Number.isSafeInteger(cached)&&cached>=0&&cached<=input){
    counter.cached=(counter.cached||0)+cached
    counter.cacheSamples=(counter.cacheSamples||0)+1
  }
  const size=keys=>keys.reduce((n,key)=>n+(JSON.stringify(context?.[key])?.length||0),0)
  counter.last={name,level,input,output,cached,
    places:size(['places','placeFields','branches']),
    memory:size(['memory','experiences','messages','lastIdea'])}
  const residents=counter.residents??=Object.create(null)
  const person=residents[name]??={input:0,output:0,samples:0}
  person.input+=input
  person.output+=output
  person.samples++
}

export async function readModel(reply,counter,context){
  if(!reply.ok){
    const s=reply.status
    return {error:'DeepSeek '+s+' · '+(errors[s]||'请求失败'),retry:s>=500||s===429}
  }
  let data
  try{data=await reply.json()}catch(e){
    if(e.name!=='SyntaxError')throw e
    return {error:'DeepSeek 响应不是 JSON'}
  }
  recordUsage(counter,data?.usage,context)
  const choice=data?.choices?.[0]
  if(choice?.finish_reason==='length')return {error:'模型输出达到长度上限，计划被截断',code:'output_length',retry:true}
  const content=choice?.message?.content
  if(typeof content!=='string'||!content.trim())return invalid('模型返回空内容')
  return parsePlan(content)
}

function invalid(error){
  return {error,code:'invalid_plan_json',retry:true}
}

function parsePlan(content){
  const raw=content.trim()
  // Only remove a wrapper around the entire reply. Never extract a partial plan.
  const fence=raw.match(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i)
  const text=fence?fence[1]:raw
  let plan
  try{
    plan=JSON.parse(text)
    if(typeof plan==='string'&&plan.trim().startsWith('{'))plan=JSON.parse(plan)
  }catch(e){
    const location=e.message.match(/line (\d+) column (\d+)/)
    const where=location?'（第 '+location[1]+' 行，第 '+location[2]+' 列）':''
    return invalid('模型计划 JSON 语法错误'+where)
  }
  if(Array.isArray(plan)){
    if(plan.length!==1||typeof plan[0]?.goal!=='string'||!Array.isArray(plan[0].steps))
      return invalid('模型返回 JSON 数组，需要单个包含 goal 和 steps 的计划对象')
    plan=plan[0]
  }
  if(!plan||typeof plan!=='object')return invalid('模型计划 JSON 顶层必须是对象')
  return {plan}
}

export function planRequest(model,prompt,content,compact,env=process.env){
  const thinking=env.DEEPSEEK_THINKING==='enabled'&&!compact?'enabled':'disabled'
  const max_tokens=Number(env.DEEPSEEK_MAX_TOKENS)
  const format=compact?'上次输出不完整或格式无效。只返回一个 JSON 对象，仅含 goal 和 steps，最多 3 步。不要使用数组包裹计划、Markdown、注释或解释。':
    '只返回一个紧凑 JSON 对象，禁止 Markdown 代码块，文本字段各不超过 60 个字，不重复上下文，不输出额外解释。'
  return {model,thinking:{type:thinking},response_format:{type:'json_object'},
    max_tokens:Number.isInteger(max_tokens)&&max_tokens>=512&&max_tokens<=8192?max_tokens:4096,
    messages:[{role:'system',content:prompt+format},{role:'user',content}]}
}
