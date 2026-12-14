import {recordMemory} from './valley-journal.js';

export const adviceTopics={forage:'food',drink:'water',rest:'a place to rest'};
const otherTopics={gather:'materials',explore:'exploration',foraging:'foraging',wayfinding:'wayfinding',cooperation:'cooperation'};
export const relationshipTopics={...adviceTopics,...otherTopics};
const topicNeeds={forage:'hunger',drink:'thirst',rest:'fatigue'};

export function adviceTopic(actor,onlyNeeded=false){
  return Object.keys(topicNeeds).filter(topic=>!onlyNeeded||needsAdvice(actor,topic))
    .sort((a,b)=>advicePressure(actor,b)-advicePressure(actor,a))[0];
}

export function advicePressure(actor,topic){
  return actor.needs[topicNeeds[topic]];
}

function needsAdvice(actor,topic){
  return advicePressure(actor,topic)>=35&&(topic!=='forage'||actor.food<=1);
}

function rememberHelp(actor,advice){
  actor.advice??=[];
  if(!actor.advice.some(item=>item.id===advice.id))actor.advice.push(advice);
}

export function rememberAdvice(actor,topic,site,turn,conversationId){
  rememberHelp(actor,{id:turn.id,adviser:turn.speaker,topic,siteId:site.id,siteLabel:site.label,conversationId,text:turn.text});
}

export function rememberTechniqueAdvice(actor,skill,turn,conversationId){
  const {id,speaker:adviser,text}=turn;
  rememberHelp(actor,{id:'tip:'+id,turnId:id,adviser,topic:skill,conversationId,text});
}

export function adviceForPlace(actor,site){
  return actor.advice?.find(item=>item.siteId===site.id&&item.topic===site.kind&&!item.outcome);
}

export function relationshipTrust(actor,peer,topic){
  return actor.advice?.filter(item=>item.adviser===peer&&(!topic||item.topic===topic)&&item.outcome).length??0;
}

export function verifyAdvice(state,actor,task,activity){
  if(!task.adviceId)return;
  const advice=actor.advice?.find(item=>item.id===task.adviceId&&item.topic===task.kind&&item.siteId===task.site.id);
  if(advice)creditHelp(state,actor,advice,activity,advice.siteLabel);
}

export function verifyTechniqueAdvice(state,actor,skill,tip,activity){
  const advice=actor.advice?.find(item=>item.turnId===tip.id&&item.topic===skill);
  if(advice)creditHelp(state,actor,advice,activity,'a '+relationshipTopics[skill]+' technique');
}

function creditHelp(state,actor,advice,activity,subject){
  if(advice.outcome||activity?.actor!==actor.id)return;
  const name=state.residents.find(resident=>resident.id===advice.adviser)?.name??'Another resident';
  advice.outcome={id:activity.id,text:activity.text,at:activity.at};
  recordMemory(state,actor,'Lesson','trust',name+' suggested '+subject+' and I found it useful.',
    {topic:'advice:'+advice.id,evidence:'Experienced',conversationId:advice.conversationId,
      source:{kind:'conversations',id:advice.turnId??advice.id,conversationId:advice.conversationId,text:advice.text}});
}
