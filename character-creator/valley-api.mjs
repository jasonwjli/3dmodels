import {readFile} from 'node:fs/promises';
import {fetchValleyWeather} from './src/valley-weather-api.js';

const weatherCache=new Map();
const updateFile=new URL('./world-updates.json',import.meta.url);
const settings=(env,key)=>process.env[key]||env[key];

function send(res,status,data){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
}

async function requestData(req){
  if(!req.headers['content-type']?.startsWith('application/json'))throw Error('Expected JSON');
  let size=0;
  const parts=[];
  for await(const part of req){
    size+=part.length;
    if(size>20000)throw Error('Request is too large');
    parts.push(part);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}

async function weather(url){
  const lat=url.searchParams.get('lat'), lon=url.searchParams.get('lon');
  if(!lat?.trim()||!lon?.trim()||!Number.isFinite(Number(lat))||!Number.isFinite(Number(lon))||
      Math.abs(Number(lat))>90||Math.abs(Number(lon))>180)return null;
  const key=Number(lat).toFixed(2)+','+Number(lon).toFixed(2);
  const cached=weatherCache.get(key);
  if(cached&&Date.now()-cached.fetchedAt<900000)return cached;
  try{
    const result=await fetchValleyWeather(lat,lon);
    if(weatherCache.size>=64)weatherCache.delete(weatherCache.keys().next().value);
    weatherCache.set(key,result);
    return result;
  }catch{
    return cached??{available:false};
  }
}

export function valleyApi(env){
  const endpoint=settings(env,'VALLEY_DECISION_UPSTREAM');
  const middleware=async(req,res,next)=>{
    const url=new URL(req.url,'http://'+req.headers.host);
    const decision=url.pathname==='/valley/api/decide';
    if(!decision&&!url.pathname.startsWith('/api/valley/'))return next();
    if((req.headers.origin&&new URL(req.headers.origin,'http://local.invalid').host!==url.host)||
        req.headers['sec-fetch-site']==='cross-site')return send(res,403,{error:'Same-origin requests only'});
    try{
      if(req.method==='GET'&&url.pathname==='/api/valley/updates'){
        const data=JSON.parse(await readFile(updateFile,'utf8').catch(error=>{
          if(error.code!=='ENOENT')throw error;
          return '{"updates":[]}';
        }));
        return send(res,200,data);
      }
      if(req.method==='GET'&&url.pathname==='/api/valley/weather'){
        const data=await weather(url);
        return data?send(res,200,data):send(res,400,{error:'Invalid coordinates'});
      }
      if(req.method==='POST'&&decision){
        const authorization=req.headers.authorization;
        if(!authorization?.startsWith('Bearer '))return send(res,401,{code:'sign_in_required',error:'AI sign-in required'});
        if(!endpoint)return send(res,503,{code:'connection_error',error:'Resident AI upstream unavailable'});
        let data;
        try{data=await requestData(req);}catch{return send(res,400,{code:'invalid_request',error:'Invalid request'});}
        const result=await fetch(endpoint,{method:'POST',signal:AbortSignal.timeout(32_000),redirect:'error',
          headers:{'Content-Type':'application/json',Authorization:authorization},body:JSON.stringify(data)});
        const headers={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'};
        const retry=result.headers.get('Retry-After');
        if(retry)headers['Retry-After']=retry;
        const body=await result.text();
        res.writeHead(result.status,headers);
        return res.end(body);
      }
      return send(res,404,{error:'Route unavailable'});
    }catch(error){
      if(decision){
        const timeout=error.name==='TimeoutError'||error.name==='AbortError';
        return send(res,timeout?504:502,{code:timeout?'timeout':'connection_error',error:'Valley service unavailable'});
      }
      return send(res,502,{error:'Valley service unavailable'});
    }
  };
  const install=(server)=>{server.middlewares.use(middleware);};
  return {name:'valley-local-api',configureServer:install,configurePreviewServer:install};
}
