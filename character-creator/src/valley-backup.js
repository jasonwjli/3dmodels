import {buildingKinds} from './valley-buildings.js';
import {journalVersion} from './valley-journal.js';
import {mergeProfiles} from './profile-store.js';
import {initializeStarterLayout,maxResidents,restoreValley} from './valley-sim.js';
import {worldSize} from './valley-terrain.js';
import {skillNames,skillLevels} from './valley-skills.js';
import {planterRecipe,totalWork} from './valley-crafting.js';
import {adviceTopics,relationshipTopics} from './valley-relationships.js';

const format='character-studio.valley-backup';
const version=1;
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const text=value=>typeof value==='string';
const id=value=>text(value)&&value.length>0&&!['__proto__','constructor','prototype'].includes(value);
const between=(value,low,high)=>Number.isFinite(value)&&value>=low&&value<=high;
const nonnegative=value=>between(value,0,Number.MAX_VALUE);
const date=value=>between(value,0,8.64e15);
const adviceTopic=value=>Object.hasOwn(adviceTopics,value);
const optional=(value,validate)=>value==null||validate(value);
const each=(value,validate)=>Array.isArray(value)&&value.every(validate);
const unique=value=>new Set(value.map(item=>item.id)).size===value.length;
const point=value=>object(value)&&[value.x,value.z].every(axis=>between(axis,-worldSize/2,worldSize/2));
const entry=value=>object(value)&&id(value.actor)&&text(value.kind)&&text(value.text)&&
  nonnegative(value.at)&&optional(value.timestamp,date)&&optional(value.id,id);
const taskKinds=new Set(['eat','drink','forage','rest','explore','wish','talk','reply','gather','deliver','construct']);
const skillTrip=value=>object(value)&&point(value.origin)&&each(value.path,point);
const task=value=>object(value)&&taskKinds.has(value.kind)&&object(value.site)&&text(value.site.label)&&
  optional(value.site.id,id)&&each(value.path,point)&&
  (Number.isFinite(value.remaining)||(value.kind==='rest'&&(value.quotaRest===true||value.scheduledSleep===true)))&&
  optional(value.say,text)&&(!['talk','reply'].includes(value.kind)||id(value.peer))&&
  optional(value.adviceTopic,adviceTopic)&&optional(value.adviceId,id)&&optional(value.skillTipId,id)&&
  optional(value.sleepSpot,point)&&
  optional(value.goalId,id)&&optional(value.goalStep,index=>Number.isInteger(index)&&between(index,0,2))&&
  optional(value.skillTrip,skillTrip)&&optional(value.startedAt,nonnegative)&&optional(value.arrivedAt,nonnegative)&&optional(value.projectId,id);
const outfit=value=>object(value)&&optional(value.clothing,object)&&optional(value.accessories,object);
const evidence=value=>['Heard','Witnessed','Experienced'].includes(value);
const reference=value=>object(value)&&['memory','events','conversations','knowledge'].includes(value.kind)&&
  optional(value.id,id)&&optional(value.conversationId,id)&&text(value.text);
const revision=value=>object(value)&&id(value.id)&&id(value.actor)&&id(value.factId)&&text(value.label)&&text(value.text)&&
  text(value.status)&&evidence(value.evidence)&&nonnegative(value.at)&&date(value.timestamp)&&optional(value.source,reference);
const knowledge=value=>object(value)&&each(value.places,place=>point(place)&&id(place.id)&&text(place.label)&&
  ['rest','drink','forage','explore','wish','gather'].includes(place.kind)&&evidence(place.evidence)&&
  optional(place.witnessedUseAt,nonnegative)&&each(place.outcomes,outcome=>object(outcome)&&taskKinds.has(outcome.kind)&&
    typeof outcome.success==='boolean'&&nonnegative(outcome.at)&&nonnegative(outcome.benefit)&&nonnegative(outcome.travel)&&
    optional(outcome.season,text)))&&unique(value.places)&&optional(value.revisions,rows=>each(rows,revision)&&unique(rows));
const skills=value=>object(value)&&object(value.tracks)&&Object.entries(value.tracks).every(([key,track])=>
  Object.hasOwn(skillNames,key)&&object(track)&&typeof track.introduced==='boolean'&&optional(track.source,reference)&&
  optional(track.tip,tip=>object(tip)&&id(tip.id)&&id(tip.conversationId)&&text(tip.text)&&
    optional(tip.teacher,id)&&optional(tip.appliedActivityId,id))&&
  each(track.practice,item=>object(item)&&id(item.id)&&text(item.context)&&typeof item.technique==='boolean')&&unique(track.practice))&&
  each(value.milestones,item=>entry(item)&&id(item.id)&&text(item.label)&&skillLevels.includes(item.status)&&optional(item.source,reference))&&
  unique(value.milestones)&&each(value.routes,route=>object(route)&&id(route.destination)&&point(route.origin)&&
    each(route.path,point)&&nonnegative(route.seconds)&&['rain','night','daylight'].includes(route.conditions));
const skillPlan=value=>object(value)&&text(value.label)&&optional(value.result,result=>['ripe','empty'].includes(result))&&
  each(value.steps,step=>object(step)&&id(step.id)&&['explore','forage','drink'].includes(step.kind)&&point(step.site)&&
    id(step.site.id)&&text(step.site.label)&&optional(step.adviceId,id)&&optional(step.skillTipId,id)&&
    optional(step.when,when=>['ripe','empty'].includes(when)))&&value.steps.length<=3;
const advice=value=>object(value)&&id(value.id)&&id(value.adviser)&&id(value.conversationId)&&
  Object.hasOwn(relationshipTopics,value.topic)&&text(value.text)&&
  (value.turnId!=null?id(value.turnId)&&Object.hasOwn(skillNames,value.topic):id(value.siteId)&&text(value.siteLabel))&&
  optional(value.outcome,result=>
    object(result)&&id(result.id)&&text(result.text)&&nonnegative(result.at));
const methodSteps=steps=>each(steps,step=>object(step)&&['explore','forage','drink'].includes(step.kind)&&
  point(step.site)&&id(step.site.id)&&text(step.site.label))&&steps.length>=1&&steps.length<=3;
const goal=value=>object(value)&&id(value.id)&&text(value.key)&&text(value.label)&&methodSteps(value.steps)&&
  Number.isInteger(value.index)&&between(value.index,0,value.steps.length-1)&&nonnegative(value.readyAt)&&
  nonnegative(value.failures)&&nonnegative(value.travel)&&optional(value.teacher,id)&&optional(value.context,text)&&
  each(value.samples,sample=>object(sample)&&text(sample.context)&&nonnegative(sample.travel)&&optional(sample.activityId,id))&&
  value.samples.length<=5;
const method=value=>object(value)&&text(value.key)&&text(value.label)&&methodSteps(value.steps)&&typeof value.verified==='boolean'&&
  optional(value.teacher,id)&&optional(value.turnId,id)&&optional(value.context,text)&&optional(value.averageTravel,nonnegative)&&
  optional(value.usedAt,nonnegative);
const conversation=value=>object(value)&&id(value.id)&&each(value.participants,id)&&value.participants.length===2&&
  value.participants[0]!==value.participants[1]&&adviceTopic(value.topic)&&optional(value.requested,flag=>typeof flag==='boolean')&&
  optional(value.subject,text)&&
  nonnegative(value.at)&&date(value.timestamp)&&nonnegative(value.nextAt)&&optional(value.endedAt,nonnegative)&&
  optional(value.endReason,text)&&each(value.turns,(turn,index)=>object(turn)&&id(turn.id)&&
    turn.speaker===value.participants[index%2]&&turn.listener===value.participants[1-index%2]&&
    text(turn.text)&&nonnegative(turn.at)&&date(turn.timestamp)&&optional(turn.factId,id)&&
    optional(turn.methodKey,text)&&optional(turn.outcomeSite,id)&&
    optional(turn.taughtSkill,skill=>Object.hasOwn(skillNames,skill)))&&
  value.turns.length>0&&value.turns.length<=6&&unique(value.turns);
const materials=value=>object(value)&&Object.entries(planterRecipe).every(([key,max])=>
  Number.isInteger(value[key])&&between(value[key],0,max));
const project=value=>point(value)&&id(value.id)&&id(value.builderId)&&text(value.label)&&materials(value.materials)&&
  between(value.work,0,totalWork)&&nonnegative(value.resumeAt);
const resident=value=>point(value)&&id(value.id)&&text(value.name)&&text(value.description)&&
  optional(value.character,id)&&Number.isFinite(value.yaw)&&between(value.food,0,5)&&
  object(value.needs)&&['hunger','thirst','fatigue','social'].every(key=>between(value.needs[key],0,100))&&
  object(value.visited)&&object(value.relationships)&&outfit(value.outfit)&&outfit(value.starting)&&
  optional(value.inbox,inbox=>object(inbox)&&id(inbox.speaker)&&text(inbox.text))&&
  optional(value.restPose,pose=>object(pose)&&['Lie down','Sleep','Get up'].includes(pose.clip)&&
    (pose.clip==='Sleep'||Number.isFinite(pose.remaining)))&&each(value.memory,entry)&&optional(value.task,task)&&
  optional(value.knowledge,knowledge)&&optional(value.skills,skills)&&optional(value.skillPlan,skillPlan)&&
  optional(value.goal,goal)&&optional(value.nextGoalAt,nonnegative)&&optional(value.decisionSource,text)&&
  optional(value.lastGoal,last=>object(last)&&text(last.key)&&text(last.label)&&text(last.result)&&text(last.text)&&nonnegative(last.at))&&
  optional(value.methods,list=>each(list,method)&&list.length<=24)&&
  optional(value.advice,list=>each(list,advice)&&unique(list)&&list.every(item=>item.adviser!==value.id))&&
  optional(value.craftMaterials,materials)&&optional(value.woodRetryAt,nonnegative)&&optional(value.nextCraftAt,nonnegative);
const build=value=>object(value)&&id(value.id)&&text(value.label)&&Object.hasOwn(buildingKinds,value.type);
const boolean=value=>typeof value==='boolean';
const blueprint=value=>build(value)&&optional(value.starter,boolean)&&
  (point(value)||(value.type==='well'&&value.x==null&&value.z==null));
const starter=value=>build(value)&&id(value.blueprintId)&&point(value)&&
  Math.max(Math.abs(value.x),Math.abs(value.z))<=worldSize/2-10;
const profile=value=>object(value)&&id(value.id)&&text(value.name)&&value.name.trim().length>0&&
  id(value.character)&&text(value.personality)&&text(value.notes)&&outfit(value)&&optional(value.equipment,object)&&
  optional(value.updatedAt,date);
const wish=value=>object(value)&&id(value.id)&&id(value.actor)&&text(value.text)&&
  ['food','spring','bench'].includes(value.type)&&optional(value.grant,id)&&optional(value.grantSiteId,id)&&
  optional(value.grantSiteLabel,text);
const location=value=>object(value)&&between(value.lat,-90,90)&&between(value.lon,-180,180);

function weather(value){
  if(!object(value)||!['time','sunrise','sunset'].every(key=>optional(value[key],text))||
    !['temperature_2m','precipitation','weather_code','cloud_cover','wind_speed_10m','wind_gusts_10m','wind_direction_10m','interval','is_day','fetchedAt']
      .every(key=>optional(value[key],Number.isFinite)))return false;
  if(value.timezone==null)return true;
  if(!text(value.timezone))return false;
  try{new Intl.DateTimeFormat('en',{timeZone:value.timezone});return true;}catch{return false;}
}

export function createValleyBackup(state,buildings,profiles,exportedAt=Date.now()){
  const world={...state};
  delete world.worldaQuota;
  return {format,version,exportedAt,world,buildings,profiles};
}

export function parseValleyBackup(contents){
  let backup;
  try{
    backup=JSON.parse(contents,(key,value)=>{
      if(key==='__proto__')throw Error('Invalid property');
      return value;
    });
  }catch{throw Error('This file is not a valid Valley backup.');}
  if(backup?.format!==format)throw Error('Choose a Valley backup JSON file.');
  if(backup.version!==version)throw Error('This version of the Valley cannot open that backup.');
  const {world,buildings,profiles,exportedAt}=backup;
  if(!object(world)||world.version!==1||(world.journalVersion!=null&&world.journalVersion!==journalVersion)||
      !optional(world.beganAt,date)||!date(exportedAt)||!nonnegative(world.elapsed)||
      !optional(world.name,text)||!optional(world.campWellBuilt,boolean)||!optional(world.starterMode,boolean)||!optional(world.location,location)||
      !optional(world.weather,weather)||!object(world.resources)||!Object.values(world.resources).every(nonnegative)){
    throw Error('This backup contains invalid or incomplete Valley data.');
  }
  if(!each(world.residents,resident)||world.residents.length>maxResidents||!unique(world.residents))
    throw Error('This backup contains invalid resident data.');
  if(!each(world.events,entry)||!each(world.wishes,wish)||!unique(world.wishes))
    throw Error('This backup contains invalid journal or wish data.');
  if(!optional(world.conversations,items=>each(items,conversation)&&unique(items)))
    throw Error('This backup contains invalid conversation data.');
  if(!each(world.grants,grant=>build(grant)&&point(grant))||!unique(world.grants)||!each(buildings,blueprint)||!unique(buildings))
    throw Error('This backup contains invalid build data.');
  if(!optional(world.starterLayout,layout=>each(layout,starter)&&unique(layout)))
    throw Error('This backup contains an invalid starter layout.');
  if(!optional(world.woodReadyAt,nonnegative)||!optional(world.projects,list=>each(list,project)&&unique(list)&&
      new Set(list.map(item=>item.builderId)).size===list.length&&list.every(item=>world.residents.some(actor=>actor.id===item.builderId))))
    throw Error('This backup contains invalid crafting data.');
  if(!each(profiles,profile)||!unique(profiles))throw Error('This backup contains invalid character profiles.');
  restoreValley(world);
  initializeStarterLayout(world,buildings);
  return createValleyBackup(world,buildings,profiles,exportedAt);
}

export async function finishBackupProfiles(storage,profileStorage,departure){
  const profiles=await storage.readPendingProfiles();
  if(!profiles||departure?.aborted)return null;
  const added=mergeProfiles(profileStorage,profiles);
  await storage.clearPendingProfiles();
  return added;
}
