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
export async function readModel(reply,counter){
  if(!reply.ok){
    const s=reply.status
    return {error:'DeepSeek '+s+' · '+(errors[s]||'请求失败'),retry:s>=500||s===429}
  }
  let data
  try{data=await reply.json()}catch(e){
    if(e.name!=='SyntaxError')throw e
    return {error:'DeepSeek 响应不是 JSON'}
  }
  counter.input+=data?.usage?.prompt_tokens||0
  counter.output+=data?.usage?.completion_tokens||0
  const choice=data?.choices?.[0]
  if(choice?.finish_reason==='length')return {error:'模型输出达到长度上限，计划被截断',code:'output_length',retry:true}
  const content=choice?.message?.content
  if(typeof content!=='string'||!content.trim())return {error:'模型返回空内容'}
  try{
    const plan=JSON.parse(content)
    if(plan&&typeof plan==='object'&&!Array.isArray(plan))return {plan}
  }catch{}
  return {error:'模型未返回有效 JSON 计划'}
}

export function planRequest(model,prompt,content,compact,env=process.env){
  const thinking=env.DEEPSEEK_THINKING==='enabled'&&!compact?'enabled':'disabled'
  const max_tokens=Number(env.DEEPSEEK_MAX_TOKENS)
  const format=compact?'上次输出超长。这次仅返回 goal 和 steps，最多 3 步。':
    '使用紧凑 JSON，文本字段各不超过 60 个字，不重复上下文，不输出额外解释。'
  return {model,thinking:{type:thinking},response_format:{type:'json_object'},
    max_tokens:Number.isInteger(max_tokens)&&max_tokens>=512&&max_tokens<=8192?max_tokens:4096,
    messages:[{role:'system',content:prompt+format},{role:'user',content}]}
}
