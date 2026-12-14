const messageLimit=500;
const observationLimit=140;
const observationCount=6;
const activityLimit=90;
const responseTimeout=22000;
const minute=60000;
const day=86400000;
const minuteLimit=6;
const dailyLimit=500;

function clips(text,length){
  const pieces=[];
  let current='';
  for(const character of text){
    if(current.length+character.length>length){
      pieces.push(current);
      current='';
    }
    current+=character;
  }
  if(current)pieces.push(current);
  return pieces;
}

function worldaRequest(prompt){
  const {name,personality,needs,climate,recent,incoming,goal,lastResult,theme,relationship,options}=JSON.parse(prompt);
  const choices=new Map(options.map((option,index)=>['camp:valley-'+(index+1),option]));
  const guidanceLabel='Resident guidance: ';
  const focus=[goal&&'Current goal: '+goal,lastResult&&'Last experiment: '+lastResult,
    theme&&'Conversation topic: '+theme,relationship!=null&&'Completed talks together: '+relationship]
    .filter(Boolean).slice(0,2).map(note=>note.slice(0,observationLimit));
  const guidance=clips(personality,observationLimit-guidanceLabel.length).slice(0,focus.length?2:5).map(part=>guidanceLabel+part);
  const memories=recent.slice().reverse()
    .filter(entry=>typeof entry.text==='string'&&entry.text.trim())
    .map(entry=>((entry.label??'Recent memory')+': '+entry.text).slice(0,observationLimit));
  const memorySlots=Math.max(0,observationCount-guidance.length-focus.length);
  const lesson=memories.find(note=>note.startsWith('Lesson: '));
  const context=memories.slice(0,memorySlots);
  if(lesson&&memorySlots>1&&!context.includes(lesson))context[memorySlots-1]=lesson;
  const observations=[...guidance,...focus,...context].slice(0,observationCount);
  const message=[
    'Simulate Valley resident '+name+'. Choose one listed option by id. Reflect means think privately and take no action.',
    'Use goals and firsthand evidence. Reply briefly in first-person English. Speak only in dialogue or wishes.',
    'Needs (0–100, higher is more urgent): '+JSON.stringify(needs)+'.',
    'Conditions: '+climate.season+', '+Math.round(climate.temperature)+'°C, '+(climate.night?'night':'day')+
      (climate.rain?', precipitation.':'.'),
    relationship!=null?'Completed talks together: '+relationship+'.':'',
    incoming?'Reply to this resident: '+incoming.slice(-130):'',
  ].filter(Boolean).join(' ').slice(0,messageLimit);
  const activities=Array.from(choices,([id,choice])=>({
    id,label:(choice.action+' · '+choice.place).slice(0,activityLimit),
  }));
  return {choices,body:{destination:'valley',message,history:[],trigger:'chat',observations,activities}};
}

export function createWorldaDecisionClient(endpoint,{fetchRequest=fetch,now=Date.now,quota={},onQuotaChange=()=>{}}={}){
  quota.recent??=[];
  quota.resetAt??=0;
  quota.dailySent??=0;
  let pending=false;

  function retryAt(){
    const time=now();
    const utcDay=Math.floor(time/day);
    const nextDay=quota.utcDay===utcDay&&quota.dailySent>=dailyLimit?(utcDay+1)*day:0;
    const nextMinute=quota.recent.length>=minuteLimit?quota.recent[0]+minute:0;
    const reset=Math.max(nextDay,nextMinute,quota.resetAt);
    return reset>time?reset:0;
  }

  async function decide(prompt){
    if(retryAt())throw Error('Worlda decision limit',{cause:429});
    if(pending)throw Error('Worlda decision in progress');
    const {choices,body}=worldaRequest(prompt);
    const time=now();
    const utcDay=Math.floor(time/day);
    if(quota.utcDay!==utcDay){
      quota.utcDay=utcDay;
      quota.dailySent=0;
    }
    pending=true;
    try{
      quota.dailySent++;
      quota.recent=quota.recent.filter(timestamp=>time-timestamp<minute);
      quota.recent.push(time);
      onQuotaChange();
      const response=await fetchRequest(endpoint,{
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),
        credentials:'omit',signal:AbortSignal.timeout(responseTimeout),
      });
      if(response.status===429){
        const limit=await response.json().catch(()=>null);
        const current=now();
        const header=response.headers.get('Retry-After')?.trim();
        const retry=header&&/^\d+$/.test(header)?current+Number(header)*1000:Date.parse(header);
        quota.resetAt=Number.isFinite(limit?.resetAt)&&limit.resetAt>current?limit.resetAt:
          Number.isFinite(retry)&&retry>current?retry:current+minute;
        onQuotaChange();
      }
      if(!response.ok)throw Error('Worlda decision unavailable',{cause:response.status});
      const {action,reply}=await response.json();
      const choice=choices.get(action?.id);
      if(!choice||!['auto','operator','passenger'].includes(action.role)||typeof reply!=='string'||!reply.trim()){
        throw Error('Worlda returned no usable decision');
      }
      const line=reply.trim();
      return ['talk','reply','wish'].includes(choice.kind)?{option:choice.id,say:line.slice(0,200)}:
        {option:choice.id,reason:line.slice(0,160)};
    }finally{
      pending=false;
    }
  }
  return {decide,retryAt};
}
