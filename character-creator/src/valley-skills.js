import {recordMemory} from './valley-journal.js';
import {rememberTechniqueAdvice,verifyTechniqueAdvice} from './valley-relationships.js';

export const skillNames={foraging:'Foraging',wayfinding:'Wayfinding',cooperation:'Cooperation'};
export const skillLevels=['Undiscovered','Introduced','Practiced','Proficient','Mastered'];
const techniques={
  foraging:{topic:'forage',text:'Checking for ripeness before gathering has worked for me.'},
  wayfinding:{text:'Reusing a familiar route has helped me get where I need to go.'},
  cooperation:{text:'Comparing a place that worked with what someone else found helps us learn.'},
};
const requirements=[null,null,{successes:3,contexts:2,techniques:0,techniqueContexts:0},
  {successes:7,contexts:3,techniques:2,techniqueContexts:0},{successes:12,contexts:3,techniques:2,techniqueContexts:2}];

const evidenceLink=(activity,kind='events')=>({kind,id:activity.id,text:activity.text,
  ...(activity.conversationId?{conversationId:activity.conversationId}:{})});

export function skillProgress(actor,skill){
  const track=actor.skills?.tracks?.[skill];
  const practice=track?.practice??[];
  const known=actor.knowledge?.places??[];
  const introduced=track?.introduced||(skill==='foraging'&&known.some(place=>place.kind==='forage'))||
    (skill==='wayfinding'&&known.some(place=>place.evidence!=='Heard'))||
    (skill==='cooperation'&&actor.memory?.some(entry=>entry.kind==='dialogue'));
  const techniques=practice.filter(item=>item.technique);
  const progress={level:introduced?1:0,successes:practice.length,contexts:new Set(practice.map(item=>item.context)).size,
    techniques:techniques.length,techniqueContexts:new Set(techniques.map(item=>item.context)).size};
  for(let level=2;level<=4;level++){
    if(Object.entries(requirements[level]).every(([key,value])=>progress[key]>=value))progress.level=level;
    else break;
  }
  return {...progress,next:requirements[progress.level+1],source:track?.source};
}

function skillTrack(actor,skill){
  actor.skills??={tracks:{},milestones:[],routes:[]};
  return actor.skills.tracks[skill]??={introduced:false,practice:[]};
}

function milestone(state,actor,skill,level,source){
  const label=skillNames[skill];
  actor.skills.milestones.push({id:crypto.randomUUID(),actor:actor.id,label,kind:'skill',status:skillLevels[level],
    text:level===1?'Became familiar with '+label.toLowerCase()+'.':'Reached '+skillLevels[level].toLowerCase()+' in '+label.toLowerCase()+'.',
    at:state.elapsed,timestamp:Date.now(),source});
}

export function introduceSkill(state,actor,skill,source){
  const before=skillProgress(actor,skill).level;
  const track=skillTrack(actor,skill);
  if(track.introduced)return;
  track.introduced=true;
  track.source=source;
  if(before<=1)milestone(state,actor,skill,1,source);
}

export function recordSkillSuccess(state,actor,skill,activity,context,technique=false,tipId){
  if(!activity?.id||activity.actor!==actor.id||!context)return false;
  const before=skillProgress(actor,skill).level;
  const track=skillTrack(actor,skill);
  if(technique)applySkillTip(state,actor,skill,tipId,activity);
  if(before===4||track.practice.some(item=>item.id===activity.id))return false;
  track.introduced=true;
  track.source=evidenceLink(activity);
  track.practice.push({id:activity.id,context,technique});
  const after=skillProgress(actor,skill).level;
  for(let level=before+1;level<=after;level++)milestone(state,actor,skill,level,track.source);
  return true;
}

export function availableTeaching(teacher,learner,topic){
  return Object.entries(techniques)
    .filter(([skill])=>{
      const known=learner.skills?.tracks[skill];
      return teacher.skills?.tracks[skill]?.practice.some(item=>item.technique)&&
        !known?.tip&&!known?.practice.some(item=>item.technique);
    })
    .sort(([,a],[,b])=>Number(b.topic===topic)-Number(a.topic===topic))
    .map(([skill,{text}])=>({skill,text}))[0];
}

export function rememberSkillTip(state,actor,skill,turn,conversationId){
  const track=skillTrack(actor,skill);
  if(track.tip)return false;
  track.tip={id:turn.id,conversationId,text:turn.text,teacher:turn.speaker};
  introduceSkill(state,actor,skill,{kind:'conversations',...track.tip});
  rememberTechniqueAdvice(actor,skill,turn,conversationId);
  return true;
}

function applySkillTip(state,actor,skill,tipId,activity){
  const tip=actor.skills?.tracks[skill]?.tip;
  if(!tipId||tip?.id!==tipId||tip.appliedActivityId)return;
  tip.appliedActivityId=activity.id;
  verifyTechniqueAdvice(state,actor,skill,tip,activity);
  const teacher=state.residents.find(item=>item.id===tip.teacher)?.name;
  recordMemory(state,actor,'Lesson','practice',teacher?
    'I put '+teacher+'’s '+skillNames[skill].toLowerCase()+' tip into practice.':
    'I put the '+skillNames[skill].toLowerCase()+' tip into practice.',
    {topic:'skill-tip:'+tip.id,evidence:'Experienced',conversationId:tip.conversationId,
      source:{kind:'conversations',id:tip.id,conversationId:tip.conversationId,text:tip.text}});
}

const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const pathLength=(origin,path)=>path.reduce((total,step,index)=>total+distance(index?path[index-1]:origin,step),0);
const travelConditions=climate=>climate?.rain?'rain':climate?.night?'night':'daylight';

export function recallRoute(actor,site,path,canStep,climate){
  if(!site.id||skillProgress(actor,'wayfinding').level<2&&!actor.skills?.tracks.wayfinding?.tip)return null;
  const route=actor.skills.routes.find(item=>item.destination===site.id&&item.conditions===travelConditions(climate)&&distance(actor,item.origin)<=3);
  if(!route||route.seconds>pathLength(actor,path)/2.8+2)return null;
  let last=actor;
  for(const step of route.path){
    const segments=Math.max(1,Math.ceil(distance(last,step)));
    const from=last;
    for(let i=1;i<=segments;i++){
      const next={x:from.x+(step.x-from.x)*i/segments,z:from.z+(step.z-from.z)*i/segments};
      if(!canStep(last.x,last.z,next.x,next.z))return null;
      last=next;
    }
  }
  if(distance(last,site)>.25)return null;
  return route.path.map(point=>({...point}));
}

export function recordRoute(state,actor,task,activity,climate){
  const trip=task.skillTrip;
  if(!trip||!task.arrivedAt||!activity||!task.site.id||task.site.frontier||pathLength(trip.origin,trip.path)<10)return;
  const seconds=task.arrivedAt-task.startedAt;
  if(seconds<=0)return;
  const conditions=travelConditions(climate);
  const context=Math.round(trip.origin.x/20)+','+Math.round(trip.origin.z/20)+' → '+task.site.id+' · '+conditions;
  recordSkillSuccess(state,actor,'wayfinding',activity,context,Boolean(task.routeRecalled||task.combinedRoute),
    task.routeRecalled?actor.skills?.tracks.wayfinding?.tip?.id:undefined);
  const routes=actor.skills.routes;
  const earlier=routes.findIndex(item=>item.destination===task.site.id&&item.conditions===conditions&&distance(item.origin,trip.origin)<=3);
  if(earlier<0||routes[earlier].seconds>seconds){
    if(earlier>=0)routes.splice(earlier,1);
    routes.push({destination:task.site.id,origin:trip.origin,path:trip.path,seconds,conditions});
    if(routes.length>24)routes.shift();
  }
}

export function skillOptions(actor,options){
  const {hunger,thirst,fatigue}=actor.needs;
  if(Math.max(hunger,thirst,fatigue)>=70)return [];
  const forage=options.filter(option=>option.kind==='forage'&&option.site.evidence!=='Heard');
  const water=options.find(option=>option.kind==='drink'&&option.site.evidence!=='Heard');
  const [food,alternate]=forage;
  const plans=[];
  const combineWater=food&&water&&thirst>=20&&skillProgress(actor,'wayfinding').level>=3&&
    distance(food.site,water.site)<160&&Math.min(distance(actor,food.site),distance(actor,water.site))<80;
  const tip=actor.skills?.tracks.foraging?.tip;
  if(food&&actor.food<5&&(tip||skillProgress(actor,'foraging').level>=2)){
    plans.push({...food,id:'skill:inspect:'+food.id,label:'Check ripeness at '+food.site.label,
      score:food.score+7+(tip?3:0),steps:[
        {...food,kind:'explore',inspect:true}, {...food,when:'ripe',skillPractice:true,skillTipId:tip?.id},
        ...(alternate?[{...alternate,when:'empty',skillPractice:true}]:[]),
        ...(combineWater&&(!alternate||distance(alternate.site,water.site)<160)?[{...water,combinedRoute:true}]:[]),
      ]});
  }
  if(combineWater){
    const stops=distance(actor,food.site)<=distance(actor,water.site)?[food,water]:[water,food];
    plans.push({...stops[0],id:'skill:combined:'+stops.map(stop=>stop.id).join(':'),
      label:'Visit '+stops[0].site.label+' and '+stops[1].site.label,score:Math.max(food.score,water.score)+9,
      steps:[stops[0],{...stops[1],combinedRoute:true}]});
  }
  return plans;
}

