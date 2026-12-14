import {recordMemory} from './valley-journal.js';

const bias={Curious:{explore:32},Friendly:{drink:9},Reserved:{drink:14},Bold:{explore:17},Balanced:{forage:9}};
const trialDelay=80;
const conditions=climate=>climate.season+'/'+(climate.night?'night':climate.rain?'rain':'daylight');

function describe(steps){
  if(steps.length>1)return 'Combine '+steps.map(step=>step.site.label).join(' and ')+' in one trip';
  const {kind,site}=steps[0];
  return (kind==='forage'?'Test food at ':kind==='drink'?'Check water at ':'Survey ')+site.label;
}

export function goalCandidates(actor,options,elapsed){
  if(actor.goal||elapsed<(actor.nextGoalAt??0))return [];
  const choices=options.filter(({kind,site})=>site.id&&['forage','drink','explore'].includes(kind));
  const candidates=new Map();
  const add=(items,score,teacher)=>{
    if(!items.length||items.some(item=>!item))return;
    const steps=items.map(({kind,site:{id,label,x,z,frontier}})=>({kind,site:{id,label,x,z,frontier}}));
    const key=JSON.stringify(steps.map(({kind,site})=>[kind,site.id]));
    if(actor.lastGoal?.key===key||candidates.has(key))return;
    candidates.set(key,{id:'goal:'+key,kind:'goal',site:steps[0].site,label:describe(steps),steps,key,score,teacher});
  };
  for(const method of (actor.methods??[]).filter(item=>item.teacher&&!item.verified)){
    add(method.steps.map(step=>choices.find(item=>item.kind===step.kind&&item.site.id===step.site.id)),102,method.teacher);
  }
  for(const kind of ['explore','forage','drink']){
    const available=choices.filter(item=>item.kind===kind).sort((a,b)=>{
      const novelty=site=>site.frontier?(actor.visited?.[site.id]==null?24:0):site.outcomes?.length?0:16;
      return b.score+novelty(b.site)-a.score-novelty(a.site);
    });
    for(const choice of available.slice(0,2)){
      const last=choice.site.outcomes?.at(-1);
      const firstLook=choice.site.frontier&&actor.visited?.[choice.site.id]==null;
      const recentFailure=last&&!last.success&&elapsed-last.at<90;
      if(recentFailure)continue;
      add([choice],66+(bias[actor.personality]?.[kind]??0)+(firstLook?10:0)+Math.min(15,Math.max(0,choice.score)*.2));
    }
  }
  for(const food of choices.filter(item=>item.kind==='forage').slice(0,2)){
    for(const water of choices.filter(item=>item.kind==='drink').slice(0,2)){
      const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
      if(distance(food.site,water.site)>100)continue;
      const order=distance(actor,food.site)<=distance(actor,water.site)?[food,water]:[water,food];
      add(order,79+(bias[actor.personality]?.forage??0)*.5);
      const landmark=choices.find(option=>option.kind==='explore'&&!option.site.frontier&&distance(option.site,order[1].site)<42);
      if(landmark)add([...order,landmark],76+(bias[actor.personality]?.explore??0)*.25);
      if(actor.knowledge?.places.some(place=>place.id===food.site.id&&place.outcomes?.some(outcome=>outcome.success)))
        add([...order].reverse(),73);
    }
  }
  return [...candidates.values()].sort((a,b)=>b.score-a.score).slice(0,6);
}

export function proposedGoal(actor,options,ids,elapsed){
  if(actor.goal||elapsed<(actor.nextGoalAt??0)||!Array.isArray(ids)||!ids.length||ids.length>3||
    new Set(ids).size!==ids.length)return null;
  const choices=ids.map(id=>options.find(option=>option.id===id));
  if(choices.some(option=>!option?.site.id||!['forage','drink','explore'].includes(option.kind)||
    option.steps||option.site.missing))return null;
  const steps=choices.map(({kind,site:{id,label,x,z,frontier}})=>({kind,site:{id,label,x,z,frontier}}));
  const key=JSON.stringify(steps.map(({kind,site})=>[kind,site.id]));
  if(actor.lastGoal?.key===key&&actor.lastGoal.result==='Revising')return null;
  return {id:'goal:'+key,kind:'goal',site:steps[0].site,label:describe(steps),steps,key};
}

export function adoptGoal(state,actor,choice,explanation,sources){
  actor.goal={id:crypto.randomUUID(),key:choice.key,label:choice.label,steps:choice.steps,index:0,
    samples:[],failures:0,readyAt:state.elapsed,travel:0,teacher:choice.teacher};
  recordMemory(state,actor,'Intention','goal',explanation||'I want to '+choice.label[0].toLowerCase()+choice.label.slice(1)+'.',
    {topic:'goal:'+actor.goal.id,...(sources?.length?{sources}:{})});
}

export function knownMethodOptions(actor,options,climate,elapsed){
  const choices=[];
  for(const method of actor.methods??[]){
    if(!method.verified||method.context!==conditions(climate)||elapsed-(method.usedAt??-120)<110)continue;
    const steps=method.steps.map(step=>options.find(option=>option.site.id===step.site.id&&option.kind===step.kind));
    if(steps.some(step=>!step))continue;
    choices.push({...steps[0],id:'method:'+method.key,label:method.label,steps,methodKey:method.key,
      strategy:'I’ll reuse a method that worked for me. '+method.label+'.',score:Math.max(...steps.map(step=>step.score))+14});
  }
  return choices;
}

function retireGoal(state,actor,result,text,source){
  const {id,key,label}=actor.goal;
  actor.lastGoal={key,label,result,text,at:state.elapsed};
  actor.nextGoalAt=state.elapsed+(result==='Verified'?100:35);
  delete actor.goal;
  recordMemory(state,actor,'Lesson','goal-result',text,{topic:'goal-result:'+id,evidence:'Experienced',source});
}

export function recordGoalResult(state,actor,task,climate,success,activity){
  const goal=actor.goal;
  if(!goal||task.goalId!==goal.id||task.goalStep!==goal.index)return;
  if(success&&(!activity?.id||activity.actor!==actor.id))return;
  const source=activity?{kind:'events',id:activity.id,text:activity.text}:undefined;
  const context=conditions(climate);
  if(!success){
    goal.failures++;
    goal.index=0;
    goal.travel=0;
    delete goal.context;
    goal.readyAt=state.elapsed+trialDelay;
    if(goal.failures>=2)retireGoal(state,actor,'Revising','This approach failed twice. I’ll look for another way to '+goal.label[0].toLowerCase()+goal.label.slice(1)+'.',source);
    else recordMemory(state,actor,'Lesson','trial','My first attempt at '+goal.label+' ran into a problem.',
      {topic:'trial-issue:'+goal.id,evidence:'Experienced',source});
    return;
  }
  goal.context??=context;
  if(goal.context!==context)goal.context='Mixed conditions';
  goal.travel+=Math.max(0,(task.arrivedAt??state.elapsed)-(task.startedAt??state.elapsed));
  if(++goal.index<goal.steps.length)return;
  goal.failures=0;
  goal.samples.push({context:goal.context,travel:goal.travel,activityId:activity?.id});
  const comparable=goal.samples.filter(sample=>sample.context===goal.context&&sample.context!=='Mixed conditions');
  if(comparable.length>=2){
    const method={key:goal.key,label:goal.label,steps:goal.steps,teacher:goal.teacher,verified:true,
      context:goal.context,averageTravel:comparable.reduce((sum,sample)=>sum+sample.travel,0)/comparable.length};
    actor.methods=[...(actor.methods??[]).filter(item=>item.key!==method.key),method].slice(-24);
    retireGoal(state,actor,'Verified','I confirmed that I can '+goal.label[0].toLowerCase()+goal.label.slice(1)+' under similar conditions.',source);
    return;
  }
  if(goal.samples.length>=5){
    retireGoal(state,actor,'Inconclusive','I need more comparable conditions before relying on '+goal.label+'.',source);
    return;
  }
  recordMemory(state,actor,'Lesson','trial','That worked once. I want to try it again under similar conditions.',
    {topic:'trial:'+goal.id,evidence:'Experienced',source});
  goal.index=0;
  goal.travel=0;
  delete goal.context;
  goal.readyAt=state.elapsed+(climate.season==='Winter'&&goal.steps.some(step=>step.kind==='forage')?155:trialDelay);
}

export function teachableMethod(speaker,listener){
  return speaker.methods?.find(method=>method.verified&&method.steps.every(step=>!step.site.frontier)&&
    method.steps.every(step=>speaker.knowledge?.places.some(place=>place.id===step.site.id&&!place.missing&&place.evidence!=='Heard'))&&
    !listener.methods?.some(item=>item.key===method.key)&&listener.goal?.key!==method.key);
}

export function hearMethod(listener,speaker,method,turn){
  listener.methods=[...(listener.methods??[]),{key:method.key,label:method.label,steps:structuredClone(method.steps),
    teacher:speaker.id,turnId:turn.id,verified:false}].slice(-24);
}
