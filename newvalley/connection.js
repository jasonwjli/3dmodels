export async function localStatus(request=fetch){
  let response
  try{
    response=await request('/status',{cache:'no-store',signal:AbortSignal.timeout(3500)})
  }catch{
    throw Error('无法连接本地游戏服务，请启动 npm run dev 后重试')
  }
  if(!response.ok)throw Error('本地 /status 返回 HTTP '+response.status+'，请检查端口')
  const data=await response.json().catch(()=>null)
  if(typeof data?.enabled!=='boolean'||!Number.isFinite(data.intervalMs))
    throw Error('本地服务版本或地址不匹配，请重启服务并刷新')
  return data
}

export async function describeFailure(error,request=fetch){
  if(error.name==='TimeoutError')return '本地 /v2/think 等待超过 25 秒'
  if(error.name==='SyntaxError')return '本地 /v2/think 返回的内容不是 JSON'
  if(error.name!=='TypeError')return error.message
  try{
    await localStatus(request)
    return '本地服务在线，但 /v2/think 请求失败，请检查浏览器网络面板和终端'
  }catch(e){return e.message}
}
