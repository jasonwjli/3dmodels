import {validateDecision,validateRequest} from '../server/resident-ai/protocol.mjs';

const scope='openid valley/decide';
const transactionKey='valley.ai.oauth';
const sessionKey='valley.ai.session';
const decisionTimeoutMs=38_000;
const errorMessages={
  timeout:'AI response timed out',
  empty_reply:'AI returned an empty reply',
  malformed_reply:'AI returned unreadable JSON',
  invalid_decision:'AI returned an invalid decision',
  decision_unavailable:'AI decision unavailable',
  provider_error:'AI provider unavailable',
  audit_unavailable:'AI logging or quota service unavailable',
  quota_reached:'AI rate limit',
  sign_in_required:'AI sign-in required',
  invalid_request:'AI request rejected',
  duplicate_request:'AI request already submitted',
  connection_error:'Couldn’t reach the AI service',
};
const statusCodes={400:'invalid_request',401:'sign_in_required',403:'sign_in_required',409:'duplicate_request',
  429:'quota_reached',504:'timeout'};
const legacyErrors={
  'AI decision unavailable':'decision_unavailable',
  'AI audit service unavailable':'audit_unavailable',
  'AI quota or audit service unavailable':'audit_unavailable',
};

export function residentAIErrorMessage(error){
  return Object.hasOwn(errorMessages,error?.code)?errorMessages[error.code]:errorMessages.connection_error;
}

function decisionError(code,status){
  const error=Error(status?`AI request returned ${status}`:errorMessages[code]);
  error.code=code;
  return error;
}

const connectionCode=error=>error.name==='TimeoutError'||error.name==='AbortError'?'timeout':'connection_error';
const random=()=>btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))
  .replaceAll('+','-').replaceAll('/','_').replaceAll('=','');

export function createResidentAI({origin,clientId,endpoint}){
  let login;
  try{login=new URL(origin);}catch{return null;}
  if(login.protocol!=='https:'||!clientId)return null;
  const callback=location.origin+(location.pathname.startsWith('/valley/')?'/valley/':location.pathname);
  let session,refreshing,retry=0,generation=0;
  try{
    const saved=JSON.parse(sessionStorage.getItem(sessionKey)??'null');
    if(saved?.clientId===clientId&&saved.origin===login.origin&&typeof saved.access==='string'&&saved.access&&
      Number.isFinite(saved.expires)&&(saved.expires>Date.now()||typeof saved.refresh==='string'&&saved.refresh)){
      session=saved;
    }else if(saved)sessionStorage.removeItem(sessionKey);
  }catch{ /* Storage may be blocked. The active page can still use an in-memory session. */ }

  const reset=()=>{
    generation++;
    session=undefined;
    retry=0;
    try{sessionStorage.removeItem(sessionKey);}catch{}
  };
  const token=async(parameters)=>{
    const current=generation;
    const response=await fetch(new URL('/oauth2/token',login),{
      method:'POST',body:new URLSearchParams({...parameters,client_id:clientId}),
      credentials:'omit',signal:AbortSignal.timeout(10000),
    });
    if(!response.ok){
      const error=Error('AI sign-in unavailable');
      error.rejected=[400,401,403].includes(response.status);
      throw error;
    }
    const data=await response.json();
    if(current!==generation||typeof data.access_token!=='string'||!data.access_token||
      !Number.isFinite(data.expires_in)||data.expires_in<=0)throw Error('AI sign-in unavailable');
    const refresh=data.refresh_token??(parameters.grant_type==='refresh_token'?session?.refresh:undefined);
    session={access:data.access_token,refresh,expires:Date.now()+data.expires_in*1000,clientId,origin:login.origin};
    try{sessionStorage.setItem(sessionKey,JSON.stringify(session));}catch{}
  };
  const getAccess=async(reportExpired=false)=>{
    if(session?.expires>Date.now()+10000)return session.access;
    if(!session?.refresh){
      if(session?.expires>Date.now())return session.access;
      if(session){
        reset();
        if(reportExpired)throw decisionError('sign_in_required');
      }
      return null;
    }
    refreshing??=token({grant_type:'refresh_token',refresh_token:session.refresh}).finally(()=>{refreshing=null;});
    const current=generation;
    try{await refreshing;}catch(error){
      if(current!==generation)return null;
      if(!error.rejected)throw error;
      reset();
      if(reportExpired)throw decisionError('sign_in_required');
      return null;
    }
    return current===generation?session?.access:null;
  };
  return {
    signedIn:()=>Boolean(session),
    retryAt:()=>retry>Date.now()?retry:0,
    async signIn(){
      const verifier=random(),state=random();
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
      const challenge=btoa(String.fromCharCode(...new Uint8Array(hash))).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
      sessionStorage.setItem(transactionKey,JSON.stringify({state,verifier,callback,expires:Date.now()+600000}));
      const authorize=new URL('/oauth2/authorize',login);
      authorize.search=new URLSearchParams({response_type:'code',client_id:clientId,redirect_uri:callback,
        scope,state,code_challenge:challenge,code_challenge_method:'S256'});
      location.assign(authorize);
    },
    async completeSignIn(){
      const url=new URL(location.href);
      if(!url.searchParams.has('state')||(!url.searchParams.has('code')&&!url.searchParams.has('error'))){
        if(session)await getAccess();
        return;
      }
      const transaction=JSON.parse(sessionStorage.getItem(transactionKey)??'null');
      sessionStorage.removeItem(transactionKey);
      const code=url.searchParams.get('code'),state=url.searchParams.get('state');
      for(const field of ['code','state','error','error_description'])url.searchParams.delete(field);
      history.replaceState(history.state,'',url);
      if(!transaction||transaction.state!==state||transaction.expires<Date.now()||transaction.callback!==callback||!code)
        throw Error('AI sign-in was not completed');
      await token({grant_type:'authorization_code',code,redirect_uri:callback,code_verifier:transaction.verifier});
    },
    async signOut(){
      const refresh=session?.refresh;
      reset();
      if(refresh){
        await fetch(new URL('/oauth2/revoke',login),{
          method:'POST',body:new URLSearchParams({token:refresh,client_id:clientId}),
          credentials:'omit',signal:AbortSignal.timeout(3500),
        }).catch(()=>{});
      }
      const logout=new URL('/logout',login);
      logout.search=new URLSearchParams({client_id:clientId,logout_uri:callback});
      location.assign(logout);
    },
    async decide(serialized){
      const current=generation;
      const access=await getAccess(true).catch(error=>{
        if(error.code==='sign_in_required')throw error;
        throw decisionError(connectionCode(error));
      });
      if(!access||current!==generation)return null;
      let request;
      try{
        const {mode,...context}=JSON.parse(serialized);
        request=validateRequest({id:crypto.randomUUID(),mode,context});
      }catch{ /* The candidate request is checked below. */ }
      if(!request)throw decisionError('invalid_request');
      let response,result;
      try{
        response=await fetch(endpoint,{method:'POST',
          headers:{'Content-Type':'application/json',Authorization:'Bearer '+access},
          body:JSON.stringify(request),signal:AbortSignal.timeout(decisionTimeoutMs)});
        if(current!==generation)return null;
        if(response.status!==401&&response.status!==403)result=await response.json();
      }catch(error){
        if(current!==generation)return null;
        if(!response||!(error instanceof SyntaxError))throw decisionError(connectionCode(error));
        if(response.ok)throw decisionError('malformed_reply');
      }
      if(current!==generation)return null;
      if(!response.ok){
        const reportedCode=Object.hasOwn(errorMessages,result?.code)?result.code:undefined;
        const legacyCode=Object.hasOwn(legacyErrors,result?.error)?legacyErrors[result.error]:undefined;
        const code=statusCodes[response.status]??reportedCode??legacyCode??'connection_error';
        if(code==='sign_in_required')reset();
        if(code==='quota_reached'){
          const retryAt=Number(result?.retryAt);
          const retrySeconds=Number(response.headers.get('Retry-After'));
          retry=retryAt>Date.now()?retryAt:Date.now()+(retrySeconds>0?retrySeconds:60)*1000;
        }
        throw decisionError(code,response.status);
      }
      const decision=result?.id===request.id?validateDecision(request,result):null;
      if(!decision)throw decisionError('invalid_decision');
      return decision;
    },
  };
}
