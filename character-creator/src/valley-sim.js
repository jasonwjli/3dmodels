import {getPersonalityDescription} from './profile-store.js';
import {buildingKinds,stockBuildings} from './valley-buildings.js';
import {journalVersion,migrateJournals,recordActivity,recordMemory} from './valley-journal.js';
import {addKnowledgeRevision,exploreNearby,learnedOptions,learnPlace,makeValleySight,markMissing,rememberOutcome,residentKnowledge} from './valley-learning.js';
import {ValleyConversations} from './valley-conversations.js';
import {recallRoute,recordRoute,recordSkillSuccess,skillOptions} from './valley-skills.js';
import {adviceForPlace,advicePressure,adviceTopic,adviceTopics,relationshipTrust,verifyAdvice} from './valley-relationships.js';
import {adoptGoal,goalCandidates,knownMethodOptions,proposedGoal,recordGoalResult} from './valley-goals.js';
import {localClimate} from './valley-climate.js';
import {cancelPlanter,comparePlanterHarvest,considerPlanter,deliverMaterials,growTime,hasMaterials,isBerrySource,materialsFor,planterBlueprint,planterRecipe,projectFor,sessionWork,suitableCampPlot,totalWork} from './valley-crafting.js';
import {bridgeCrossings,camp,campWood,canMove,makeNavigator,surface,valleySites,waterLevel,worldSize} from './valley-terrain.js';

export const maxResidents=6;
export const valleyNameLimit=48;
export const restTransitionSeconds={'Lie down':1.7,'Get up':1.7};
const near=(a,b,range)=>Math.hypot(a.x-b.x,a.z-b.z)<=range;
const clamp=(value)=>Math.min(100,Math.max(0,value));
const dryGround=({y,bridge})=>y>waterLevel+.25&&!bridge;
const sleepClearance=3.8;
const nearbyRestId='rest-here';
const actions={rest:'Rest',drink:'Drink',forage:'Forage',eat:'Eat',explore:'Explore',wish:'Make a wish',talk:'Talk',reply:'Reply',
  gather:'Gather fallen wood',deliver:'Deliver materials',construct:'Build berry planter',reflect:'Reflect without acting'};
const reflectionOption={id:'reflect',kind:'reflect',site:{label:'Quiet moment'}};
const describeEvidence=(entry,source='memory')=>({
  id:source+':'+entry.id,source,kind:entry.kind,label:entry.label,evidence:entry.evidence,
  text:entry.text.slice(0,180),
});
const reflectionDuration=12, reflectionInterval=120;
const urgent=({hunger,thirst,fatigue})=>Math.max(hunger,thirst,fatigue)>=70;
const gifts={food:'food supply',spring:'water source',bench:'resting spot'};
const wishTypeForUse={forage:'food',drink:'spring',rest:'bench'};
const durations={rest:15,drink:5,forage:8,eat:4,explore:12,wish:5,talk:5,reply:4,gather:6,deliver:3,construct:sessionWork};
const meals=[[7,9,'breakfast'],[12,14,'lunch'],[18,20,'dinner']];
const atBedtime=({hour})=>hour>=22||hour<7;
const mealNow=({day,hour})=>{
  const meal=meals.find(([start,end])=>hour>=start&&hour<end)?.[2];
  return day&&meal?{key:day+'/'+meal,name:meal}:null;
};
const adviceInterrupted=(actor,climate)=>{
  const meal=mealNow(climate);
  return urgent(actor.needs)||atBedtime(climate)||Boolean(meal&&actor.lastMeal!==meal.key);
};
const motives={rest:'I need to rest.',drink:'I need a drink.',forage:'I want to find food for my next meal.',
  eat:'I am hungry and have food with me.',explore:'I want to see what is nearby.',wish:'I want to ask for something I need.',
  talk:'I want to talk to someone nearby.',reply:'I want to reply to the conversation.',gather:'I’ll gather fallen branches.',
  deliver:'I’ll bring my materials to the work site.',construct:'I’ll work on the berry planter.'};
const preferences={
  Balanced:{drink:4,forage:4},Friendly:{talk:17,reply:8},Curious:{explore:14},
  Reserved:{rest:8,talk:-12},Bold:{explore:8,wish:9},
};

function playRestTransition(actor,clip){
  actor.restPose={clip,remaining:restTransitionSeconds[clip]};
}

function advanceRestPose(actor,wantsSleep,dt){
  const pose=actor.restPose;
  if(!pose){
    if(wantsSleep)playRestTransition(actor,'Lie down');
  }else if(pose.clip==='Sleep'){
    if(!wantsSleep)playRestTransition(actor,'Get up');
  }else if((pose.remaining-=dt)<=0){
    if(pose.clip==='Get up')delete actor.restPose;
    else if(wantsSleep)actor.restPose={clip:'Sleep'};
    else playRestTransition(actor,'Get up');
  }
}

export function newValley(){
  return {version:1,journalVersion,name:'Valley',beganAt:Date.now(),elapsed:0,residents:[],events:[],conversations:[],wishes:[],grants:[],resources:{},
    location:null,weather:null,campWellBuilt:false,starterLayout:[],starterMode:false,projects:[],woodReadyAt:0};
}

export function restoreValley(saved){
  if(!saved)return newValley();
  if(saved.version!==1)throw Error('Unsupported save');
  saved.campWellBuilt??=true;
  saved.name=typeof saved.name==='string'?saved.name.trim().slice(0,valleyNameLimit).trimEnd()||'Valley':'Valley';
  saved.beganAt??=Date.now();
  saved.conversations??=[];
  saved.projects??=[];
  saved.woodReadyAt??=0;
  migrateJournals(saved);
  return saved;
}

export function captureBuildings(library,state){
  stockBuildings(library);
  for(const grant of state.grants){
    if(grant.type==='planter'){
      if(!library.some(build=>build.id===planterBlueprint.id))library.push({...planterBlueprint,x:grant.x,z:grant.z});
      continue;
    }
    if(grant.blueprintId||library.some(build=>build.id==='grant:'+grant.id))continue;
    const {type,label,x,z}=grant;
    library.push({id:'grant:'+grant.id,type,label,x,z});
  }
}

export function placeBuilding(state,build,point=build,{starter=state.starterMode,replay=false,projectId,season}={}){
  const {type,label}=build;
  if(!Object.hasOwn(buildingKinds,type))return false;
  const spring=valleySites(state).find(site=>site.id==='spring');
  const campUpgrade=type==='well'&&(point.x==null||near(spring,point,3));
  const {x,z}=campUpgrade?spring:point;
  const blueprintId=build.blueprintId??build.id;
  if(!Number.isFinite(x)||!Number.isFinite(z)||Math.max(Math.abs(x),Math.abs(z))>worldSize/2-10)return false;
  if(campUpgrade&&state.campWellBuilt)return false;
  if(!campUpgrade&&!replay){
    const crossings=bridgeCrossings(state);
    const validGround=type==='bridge'?surface(x,z,crossings).swim&&
      dryGround(surface(x-27,z,crossings))&&dryGround(surface(x+27,z,crossings)):dryGround(surface(x,z,crossings));
    if(!validGround||[...valleySites(state),...state.grants].some(site=>near(site,point,3))||
      state.projects.some(site=>site.id!==projectId&&near(site,point,3.2)))return false;
  }
  if(starter){
    const existing=state.starterLayout.find(site=>near(site,{x,z},3));
    if(existing&&(existing.blueprintId!==blueprintId||existing.x!==x||existing.z!==z))return false;
    if(!existing)state.starterLayout.push({id:crypto.randomUUID(),blueprintId,type,label,x,z});
  }
  if(campUpgrade)state.campWellBuilt=true;
  else{
    const grant={id:'build:'+crypto.randomUUID(),blueprintId,type,label,x,z,...(type==='well'?{feature:'well'}:{})};
    state.grants.push(grant);
    if(type==='planter')state.resources[grant.id]=state.elapsed+growTime(season??localClimate(state).season);
  }
  return true;
}

export function initializeStarterLayout(state,buildings){
  if(!state.starterLayout){
    const legacy=newValley();
    for(const build of buildings)if(build.starter)placeBuilding(legacy,build,build,{starter:true,replay:true});
    state.starterLayout=legacy.starterLayout;
  }
  state.starterMode??=false;
  for(const build of buildings)delete build.starter;
}

export function resetValley(previous){
  const next={...newValley(),location:previous.location,weather:previous.weather,worldaQuota:previous.worldaQuota,
    name:previous.name??'Valley',
    starterMode:previous.starterMode??false,starterLayout:structuredClone(previous.starterLayout??[])};
  for(const build of next.starterLayout)placeBuilding(next,build,build,{starter:false,replay:true});
  return next;
}

function alreadyGrantedAt(wishes,actorId,siteId){
  return wishes.some(wish=>wish.actor===actorId&&wish.grant&&
    (wish.grantSiteId===siteId||wish.grant===siteId));
}

function outstandingWish(wishes,actor){
  return wishes.find(wish=>wish.actor===actor.id&&(!wish.grant||!actor.memory.some(entry=>entry.wishId===wish.id)));
}

function grantWishFromUse(state,actor,site){
  const source=state.grants.find(grant=>grant.id===site.id);
  if(!source)return;
  const type=wishTypeForUse[buildingKinds[source.type]];
  if(!type)return;
  const wish=state.wishes.find(item=>item.actor===actor.id&&!item.grant&&item.type===type);
  if(!wish||alreadyGrantedAt(state.wishes,actor.id,source.id))return;
  wish.grant='use:'+wish.id;
  wish.grantSiteId=source.id;
  wish.grantSiteLabel=source.label;
  recordMemory(state,actor,'Lesson','wish-granted','My wish for a new '+gifts[type]+' was granted at '+source.label+'.',
    {evidence:'Experienced',wishId:wish.id});
}

export function addResident(state,profile){
  if(state.residents.length>=maxResidents||!profile?.id||state.residents.some(actor=>actor.id===profile.id))return null;
  const starting={clothing:{...profile.clothing},accessories:{...profile.accessories}};
  const actor={id:profile.id,name:profile.name,character:profile.character,personality:profile.personality,
    description:getPersonalityDescription(profile),starting,outfit:structuredClone(starting),
    x:camp.x+(state.residents.length%3)*2,z:camp.z+Math.floor(state.residents.length/3)*2,
    yaw:0,needs:{hunger:19,thirst:22,fatigue:12,social:42},food:1,relationships:{},
    visited:{},memory:[],nextWish:0,inbox:null};
  state.residents.push(actor);
  recordActivity(state,actor,'arrival','Arrived at Valley Camp.');
  return actor;
}

export function applyWorldUpdates(state,data){
  let count=0;
  for(const update of Array.isArray(data?.updates)?data.updates:[]){
    if(!update||typeof update.id!=='string'||!update.id||state.grants.some(grant=>grant.id===update.id)||
       state.wishes.some(wish=>wish.grant===update.id))continue;
    const wish=state.wishes.find(item=>item.id===update.wishId&&!item.grant);
    if(!wish)continue;
    if(Object.hasOwn(update,'siteId')){
      let site=valleySites(state).find(place=>place.id===update.siteId&&place.kind==='drink');
      if(!site)continue;
      if(Object.hasOwn(update,'feature')){
        if(update.feature!=='well'||site.id!=='spring')continue;
        state.campWellBuilt=true;
        site=valleySites(state).find(place=>place.id===site.id);
      }
      wish.grantSiteId=site.id;
      wish.grantSiteLabel=site.label;
    }else{
      if(!Object.hasOwn(gifts,update.type)||valleySites(state).some(site=>site.id===update.id))continue;
      const {x,z}=update;
      if(!Number.isFinite(x)||!Number.isFinite(z)||Math.max(Math.abs(x),Math.abs(z))>worldSize/2-10||surface(x,z).swim)continue;
      const label=typeof update.label==='string'&&update.label.trim()?update.label.trim().slice(0,50):gifts[update.type];
      state.grants.push({id:update.id,wishId:wish.id,type:update.type,label,x,z});
      wish.grantSiteId=update.id;
      wish.grantSiteLabel=label;
    }
    wish.grant=update.id;
    count++;
  }
  return count;
}

export class ValleySimulation {
  constructor(state,navigate,ask,quotaRetryAt=()=>0){
    this.state=state;
    this.navigate=navigate;
    this.crossings=bridgeCrossings(state);
    this.ask=ask;
    this.quotaRetryAt=quotaRetryAt;
    this.poses=new Map();
    this.nextRequest=new Map();
    this.lastModelTurn=new Map();
    this.requests=new Map();
    this.nextObservation=new Map();
    this.nextLook=new Map();
    this.nextPlan=new Map();
    this.routeRetries=new Map();
    this.sleepRetries=new Map();
    this.possessed=null;
    this.dialogue=new ValleyConversations(state,this.canSee.bind(this),this.conversationReply.bind(this));
    const sleepers=[];
    for(const actor of state.residents){
      const task=actor.task;
      // A reopened save resumes the sleep pose as an ordinary AI rest.
      if(task?.manualSleep)delete task.manualSleep;
      if(task?.quotaRest)delete actor.task;
      if(task?.kind==='eat')task.site.label='Food on hand';
      if(!actor.restPose)continue;
      if(sleepers.some(other=>near(actor,other,sleepClearance))){
        const alternate=this.findSleepSpot(actor);
        if(!alternate){delete actor.restPose;continue;}
        Object.assign(actor,alternate.point);
        if(task?.kind==='rest'&&!task.path.length)task.sleepSpot=alternate.point;
      }
      sleepers.push(actor);
    }
  }

  get places(){
    return [...valleySites(this.state),...this.state.grants.map(grant=>({...grant,kind:buildingKinds[grant.type],
      ...(grant.type==='planter'?{ripe:(this.state.resources[grant.id]??0)<=this.state.elapsed}:{})}))];
  }

  get worksites(){return this.state.projects.map(project=>({...project,type:'worksite'}));}

  updateBridges(){
    this.sight=null;
    this.routeRetries.clear();
    const crossings=bridgeCrossings(this.state);
    if(crossings.length===this.crossings.length)return;
    this.crossings=crossings;
    this.navigate=makeNavigator(crossings);
  }

  isCustomBuild(id){
    if(!id)return false;
    if(this.state.projects.some(project=>project.id===id))return true;
    if(id==='spring')return this.state.campWellBuilt;
    return !valleySites(this.state).some(site=>site.id===id)&&this.state.grants.some(site=>site.id===id);
  }

  canSee(actor,target,climate){
    const version=this.state.grants.length+':'+this.state.campWellBuilt;
    if(!this.sight||this.sightVersion!==version){
      this.sightVersion=version;
      this.sight=makeValleySight(this.state,this.crossings);
    }
    return this.sight(actor,target,climate);
  }

  observe(actor,climate){
    const {state}=this;
    if(actor.restPose?.clip==='Sleep'||state.elapsed<(this.nextObservation.get(actor.id)??0))return;
    this.nextObservation.set(actor.id,state.elapsed+1);
    const places=this.places;
    const visible=places.filter(site=>site.kind!=='scenery'&&this.canSee(actor,site,climate));
    for(const site of visible)learnPlace(state,actor,site,'Witnessed');
    for(const known of residentKnowledge(actor).places){
      if(!known.missing&&!places.some(site=>site.id===known.id)&&this.canSee(actor,known,climate)){
        markMissing(state,actor,known);
        if(actor.task?.site.id===known.id){
          if(actor.task.skillPlanStep)delete actor.skillPlan;
          delete actor.task;
        }
      }
    }
    for(const wish of state.wishes){
      if(wish.actor!==actor.id||!wish.grant||actor.memory.some(entry=>entry.wishId===wish.id))continue;
      const site=visible.find(item=>item.id===(wish.grantSiteId??wish.grant)&&
        (!wish.grantSiteLabel||wish.grantSiteLabel===item.label));
      if(site)recordMemory(state,actor,'Lesson','wish-granted','I found the answer to my wish at '+site.label+'.',
        {evidence:'Witnessed',wishId:wish.id});
    }
  }

  removeBuilding(id){
    if(!this.isCustomBuild(id))return false;
    const {state}=this;
    const project=state.projects.find(item=>item.id===id);
    if(project)return cancelPlanter(state,project);
    if(id==='spring'){
      state.campWellBuilt=false;
    }else{
      const index=state.grants.findIndex(site=>site.id===id);
      const [site]=state.grants.splice(index,1);
      for(const wish of state.wishes){
        if(wish.grant&&(wish.grantSiteId??wish.grant)===id)wish.grantSiteLabel??=site.label;
      }
      delete state.resources[id];
    }
    this.updateBridges();
    return true;
  }

  takeControl(id){
    for(const actor of this.state.residents){
      if(actor.id!==this.possessed&&actor.id!==id)continue;
      this.trackMovement(actor,null,0);
      delete actor.task;
      delete actor.skillPlan;
      delete actor.reflectUntil;
      this.requests.delete(actor.id);
      const clip=actor.restPose?.clip;
      if(clip){
        if(actor.id===id&&clip!=='Get up')this.startPlayerSleep(actor);
        this.poses.set(actor.id,clip);
      }else this.poses.delete(actor.id);
    }
    this.possessed=id;
  }

  pauseDecisions(){
    this.requests.clear();
    this.dialogue.pause();
  }

  modelAvailable(actor,dialogue=false){
    const now=this.state.elapsed;
    if(!this.ask||this.requests.size||this.quotaRetryAt()||now<(this.nextRequest.get(actor.id)??0))return false;
    const actorTurn=this.lastModelTurn.get(actor.id)??-1;
    return !this.state.residents.some(other=>other!==actor&&other.id!==this.possessed&&!other.task&&!other.restPose&&
      !this.dialogue.get(other.id)&&!urgent(other.needs)&&now>=(this.nextRequest.get(other.id)??0)&&
      (dialogue||(this.lastModelTurn.get(other.id)??-1)<actorTurn));
  }

  conversationReply(actor,peer,conversation){
    if(!this.modelAvailable(actor,true))return null;
    const token={};
    const option='reply:'+peer.id;
    this.requests.set(actor.id,token);
    this.nextRequest.set(actor.id,this.state.elapsed+90);
    this.lastModelTurn.set(actor.id,this.state.elapsed);
    const recent=actor.memory.slice(-6).filter(entry=>entry.id).map(entry=>describeEvidence(entry));
    for(const place of residentKnowledge(actor).places.filter(place=>!place.missing&&place.kind===conversation.topic).slice(-3)){
      recent.push({id:'knowledge:'+place.id,source:'knowledge',label:'Lesson',evidence:place.evidence,text:place.label});
    }
    const exchange=conversation.turns.slice(-3).map(turn=>{
      const name=this.state.residents.find(resident=>resident.id===turn.speaker)?.name??'Resident';
      return name+': '+turn.text.slice(0,110);
    });
    const prompt=JSON.stringify({mode:'dialogue',name:actor.name,personality:actor.description,needs:actor.needs,climate:this.currentClimate,
      recent,goal:actor.goal?.label,theme:conversation.subject,relationship:actor.relationships[peer.id]??0,
      incoming:exchange.join('\n').slice(-360),options:[{id:option,kind:'reply',place:peer.name,action:'Reply to '+peer.name}]});
    return Promise.resolve().then(()=>this.ask(prompt)).then(result=>
      this.requests.get(actor.id)===token&&result?.option===option?result.say:undefined
    ).finally(()=>{if(this.requests.get(actor.id)===token)this.requests.delete(actor.id);});
  }

  finishMovement(){
    for(const actor of this.state.residents)this.trackMovement(actor,null,0);
  }

  sleepSpotClear(actor,point){
    return !this.state.residents.some(other=>other!==actor&&(
      (other.restPose&&near(other,point,sleepClearance))||
      (other.task?.sleepSpot&&near(other.task.sleepSpot,point,sleepClearance))));
  }

  sleepGround(point){
    if(Math.max(Math.abs(point.x),Math.abs(point.z))>worldSize/2-1)return false;
    const ground=surface(point.x,point.z,this.crossings);
    return dryGround(ground)&&[[1,0],[-1,0],[0,1],[0,-1]].every(([x,z])=>{
      const edge=surface(point.x+x,point.z+z,this.crossings);
      return dryGround(edge)&&Math.abs(edge.y-ground.y)<=.7;
    });
  }

  findSleepSpot(actor){
    for(const distance of [4,6,9,12,16,20,24]){
      for(let direction=0;direction<8;direction++){
        const angle=actor.yaw+direction*Math.PI/4;
        const point={x:actor.x+Math.sin(angle)*distance,z:actor.z+Math.cos(angle)*distance};
        if(!this.sleepGround(point)||!this.sleepSpotClear(actor,point))continue;
        const path=this.navigate(actor,point);
        if(path.length)return {point,path};
      }
    }
    return null;
  }

  nearbyRest(actor){
    const here={x:actor.x,z:actor.z};
    let spot;
    if(this.sleepGround(here)&&this.sleepSpotClear(actor,here))spot={point:here,path:[]};
    else if(this.state.elapsed>=(this.sleepRetries.get(actor.id)??0)){
      spot=this.findSleepSpot(actor);
      if(!spot)this.sleepRetries.set(actor.id,this.state.elapsed+2);
    }
    if(spot)return {id:nearbyRestId,kind:'rest',label:'Rest nearby',site:{...spot.point,label:'Nearby dry ground'},
      sleepSpot:spot.point,path:spot.path};
  }

  readyToSleep(actor,task){
    if(this.sleepGround(actor)&&(actor.restPose||this.sleepSpotClear(actor,actor))){
      task.sleepSpot={x:actor.x,z:actor.z};
      this.sleepRetries.delete(actor.id);
      return true;
    }
    if(actor.restPose)return false;
    if(this.state.elapsed<(this.sleepRetries.get(actor.id)??0))return false;
    const alternate=this.findSleepSpot(actor);
    if(alternate){
      task.sleepSpot=alternate.point;
      task.path=alternate.path;
    }else{
      delete task.sleepSpot;
      this.sleepRetries.set(actor.id,this.state.elapsed+2);
    }
    return false;
  }

  startPlayerSleep(actor,site={label:'Nearby dry ground'}){
    actor.task={kind:'rest',site,path:[],remaining:durations.rest,manualSleep:true};
  }

  toggleSleep(actor){
    if(actor.id!==this.possessed||!dryGround(surface(actor.x,actor.z,this.crossings)))return false;
    if(actor.task?.manualSleep)delete actor.task;
    else if(actor.restPose?.clip!=='Get up')this.startPlayerSleep(actor);
    return true;
  }

  fastTravel(point){
    const resident=this.state.residents.find(actor=>actor.id===this.possessed);
    const {x,z}=point;
    if(!resident||!Number.isFinite(x)||!Number.isFinite(z)||Math.max(Math.abs(x),Math.abs(z))>worldSize/2-2)return false;
    const ground=surface(x,z,this.crossings);
    if(!dryGround(ground))return false;
    if(![[x+1,z],[x-1,z],[x,z+1],[x,z-1]].every(([nx,nz])=>canMove(x,z,nx,nz,this.crossings)))return false;
    this.trackMovement(resident,null,0);
    resident.x=x;
    resident.z=z;
    delete resident.task;
    delete resident.skillPlan;
    delete resident.restPose;
    this.poses.delete(resident.id);
    recordActivity(this.state,resident,'travel','Traveled to a new location in the Valley.');
    return true;
  }

  action(actor){
    if(this.dialogue.get(actor.id))return 'In conversation';
    const task=actor.task;
    if(task?.inspect)return 'Checking ripeness · '+task.site.label;
    const restStatus={'Lie down':'Lying down','Sleep':'Sleeping','Get up':'Getting up'}[actor.restPose?.clip];
    if(restStatus)return restStatus;
    return task?actions[task.kind]+' · '+task.site.label:
      this.requests.has(actor.id)||actor.reflectUntil>this.state.elapsed?'Considering next steps':'Free time';
  }

  move(actor,x,z,distance){
    const length=Math.hypot(x,z);
    if(length<.001)return false;
    const nx=actor.x+x/length*distance,nz=actor.z+z/length*distance;
    if(!canMove(actor.x,actor.z,nx,nz,this.crossings))return false;
    actor.x=nx;actor.z=nz;actor.yaw=Math.atan2(x,z);
    return true;
  }

  trackMovement(actor,mode,dt){
    const segment=actor.movement;
    if(segment&&segment.mode!==mode){
      if(segment.seconds>=3-1e-8)recordActivity(this.state,actor,'movement',
        segment.mode+' for '+Math.round(segment.seconds)+' seconds.');
      delete actor.movement;
    }
    if(mode){
      actor.movement??={mode,seconds:0};
      actor.movement.seconds+=dt;
    }
  }

  spots(actor,climate){
    this.observe(actor,climate);
    const options=[];
    const {hunger,thirst,fatigue,social}=actor.needs;
    const {elapsed,residents,wishes}=this.state;
    const pending=outstandingWish(wishes,actor);
    for(const {site,bonus,strategy,defer} of learnedOptions(actor,elapsed,climate)){
      const kind=site.kind;
      const distance=Math.hypot(actor.x-site.x,actor.z-site.z);
      let score;
      if(kind==='drink')score=thirst+10;
      if(kind==='rest')score=fatigue+(climate.night?13:0)+(climate.rain?9:0);
      if(kind==='forage'&&actor.food<5&&(!defer||(hunger>=70&&!actor.food)))score=hunger+(actor.food===0?18:-15);
      if(kind==='explore')score=53-(climate.rain?15:0)-(climate.night?10:0)-(elapsed-(actor.visited[site.id]??-999)<120?26:0);
      if(kind==='wish'&&elapsed>=actor.nextWish&&!pending&&
          (elapsed>65||Math.max(hunger,thirst,fatigue)>60))score=56+Math.max(hunger,thirst,fatigue)*.25;
      if(score!==undefined){
        const helpsWish=pending&&pending.type===wishTypeForUse[kind]&&site.custom&&!alreadyGrantedAt(wishes,actor.id,site.id);
        const advice=adviceForPlace(actor,site);
        const travelCost=distance*(kind==='rest'?.30:.045);
        options.push({id:site.id,site,kind,strategy,score:score+bonus+(helpsWish?22:0)-travelCost,
          ...(advice?{label:'Try '+site.label+' on advice'}:{})});
      }
    }
    if(fatigue>=45){
      const rest=this.nearbyRest(actor);
      if(rest)options.push({...rest,score:fatigue-2+(climate.rain?9:0)-Math.hypot(actor.x-rest.site.x,actor.z-rest.site.z)*.30});
    }
    if(actor.food&&hunger>=25)options.push({id:'eat',site:{x:actor.x,z:actor.z,label:'Food on hand'},kind:'eat',score:hunger+25});
    const topic=adviceInterrupted(actor,climate)?undefined:adviceTopic(actor,true);
    const hasSource=topic&&options.some(option=>option.kind===topic&&option.site.outcomes?.at(-1)?.success);
    for(const other of residents){
      if(other.id===actor.id||!this.dialogue.available(actor,other)||!this.dialogue.eligible(actor,other,climate)||
        !this.canSee(actor,other,climate))continue;
      const kind=actor.inbox?.speaker===other.id?'reply':'talk';
      const familiarity=Math.min(6,Math.max(0,Number(actor.relationships[other.id])||0)*.12);
      const ask=kind==='talk'&&topic;
      const trust=ask?relationshipTrust(actor,other.id,topic):0;
      const generalTrust=relationshipTrust(actor,other.id)-trust;
      const score=ask?Math.max(social+15,advicePressure(actor,topic)+(hasSource?8:24))+
        Math.min(18,trust*6)+Math.min(3,generalTrust):social+15;
      options.push({id:kind+':'+other.id,site:{x:other.x,z:other.z,label:other.name},kind,peer:other.id,
        ...(ask?{adviceTopic:topic,label:'Ask '+other.name+' about '+adviceTopics[topic]+(trust?' (trusted advice)':'')}:{}),
        score:kind==='reply'?115:score+familiarity});
    }
    const search=exploreNearby(actor,this.canSee.bind(this),climate,this.crossings)
      .sort((a,b)=>(actor.visited[a.id]??-1)-(actor.visited[b.id]??-1));
    const frontier=search[0];
    if(frontier&&!climate.night)options.push({id:frontier.id,kind:'explore',site:frontier,
      score:(actor.food===0?(hunger>=70?78:52):34)-(elapsed-(actor.visited[frontier.id]??-120)<120?18:0)});
    const bias=preferences[actor.personality]??{};
    for(const option of options)option.score+=bias[option.kind]??0;
    return options.sort((a,b)=>b.score-a.score);
  }

  start(actor,options,reply){
    const chosen=options.find(option=>option.id===reply?.option);
    for(const option of chosen?[chosen,...options.filter(item=>item!==chosen)]:options){
      if(option.kind==='goal'){
        adoptGoal(this.state,actor,option,option===chosen&&typeof reply.reason==='string'?reply.reason.trim().slice(0,160):'',
          option===chosen?reply.sources:undefined);
        this.continueGoal(actor,this.currentClimate);
        actor.decisionSource=option===chosen?'AI model':this.localDecisionSource();
        return true;
      }
      const step=option.steps?.[0]??option;
      const routeKey=actor.id+'/'+step.id;
      if(this.state.elapsed<(this.routeRetries.get(routeKey)??0))continue;
      if(step.sleepSpot&&(!this.sleepGround(step.sleepSpot)||!this.sleepSpotClear(actor,step.sleepSpot)))continue;
      let path=step.sleepSpot?step.path:near(actor,step.site,3)?[]:this.navigate(actor,step.site);
      if(!path.length&&!near(actor,step.site,3)){
        this.routeRetries.set(routeKey,this.state.elapsed+25);
        continue;
      }
      const recalled=!step.sleepSpot&&path.length&&recallRoute(actor,step.site,path,(...point)=>canMove(...point,this.crossings),this.currentClimate);
      if(recalled)path=recalled;
      const reason=option===chosen&&typeof reply.reason==='string'?reply.reason.trim().slice(0,160):'';
      const speaks=['talk','reply','wish'].includes(option.kind);
      const say=speaks&&option===chosen&&typeof reply.say==='string'?reply.say.trim().slice(0,200):'';
      if(actor.lastDecision!==option.id){
        const summary=reason||(option.label?'I’ll '+option.label[0].toLowerCase()+option.label.slice(1)+'.':motives[option.kind]);
        recordMemory(this.state,actor,'Intention','decision',summary,option===chosen&&reply.sources?.length?{sources:reply.sources}:{});
        actor.lastDecision=option.id;
      }
      if(option.strategy)recordMemory(this.state,actor,'Lesson','strategy',option.strategy,
        {topic:'strategy:'+option.kind,evidence:'Experienced'});
      if(option.steps)actor.skillPlan={label:option.label,steps:option.steps.slice(1)};
      if(option.methodKey){
        const method=actor.methods?.find(item=>item.key===option.methodKey);
        if(method)method.usedAt=this.state.elapsed;
      }
      const advice=step.site.kind===step.kind?adviceForPlace(actor,step.site):undefined;
      actor.task={...step,path,remaining:step.inspect?3:durations[step.kind],say,startedAt:this.state.elapsed,
        ...(advice?{adviceId:advice.id}:{}),
        ...(path.length?{skillTrip:{origin:{x:actor.x,z:actor.z},path:path.map(({x,z})=>({x,z}))}}:{}),
        ...(recalled?{routeRecalled:true}:{}),
        ...(option.steps||step.skillPlanStep?{skillPlanStep:true}:{}),
        ...(path.length?{}:{arrivedAt:this.state.elapsed})};
      if(!step.goalId)actor.decisionSource=option===chosen?'AI model':this.localDecisionSource();
      return true;
    }
    return false;
  }

  decisionOptions(actor,climate){
    const options=this.spots(actor,climate);
    const goals=climate.night?[]:goalCandidates(actor,options,this.state.elapsed);
    return [...options,...skillOptions(actor,options),...goals,...knownMethodOptions(actor,options,climate,this.state.elapsed)]
      .sort((a,b)=>b.score-a.score);
  }

  localDecisionSource(){
    return this.quotaRetryAt()?'Local behavior · AI quota':'Local behavior';
  }

  continueGoal(actor,climate){
    const goal=actor.goal;
    if(!goal||!climate||climate.night||this.state.elapsed<goal.readyAt)return false;
    const step=goal.steps[goal.index];
    if(step.kind==='forage'&&actor.food>=5)return false;
    const site=step.site.frontier?step.site:residentKnowledge(actor).places.find(place=>place.id===step.site.id&&!place.missing);
    const option={...step,id:'trial:'+step.site.id,site,goalId:goal.id,goalStep:goal.index};
    if(site&&this.start(actor,[option]))return true;
    const activity=recordActivity(this.state,actor,'travel','Could not reach '+step.site.label+' for the trial.');
    recordGoalResult(this.state,actor,option,climate,false,activity);
    return false;
  }

  continueSkillPlan(actor){
    const plan=actor.skillPlan;
    if(!plan)return false;
    while(plan.steps.length){
      const step=plan.steps.shift();
      if(step.when&&step.when!==plan.result||step.kind==='forage'&&actor.food>=5)continue;
      const place=residentKnowledge(actor).places.find(site=>site.id===step.site.id&&!site.missing);
      if(place&&this.start(actor,[{...step,site:place,skillPlanStep:true}]))return true;
    }
    delete actor.skillPlan;
    return false;
  }

  startCrafting(actor,climate){
    if(urgent(actor.needs)||atBedtime(climate)||climate.night)return false;
    const {state}=this, {places}=residentKnowledge(actor);
    const project=projectFor(state,actor)??considerPlanter(state,actor,places,this.navigate);
    if(!project||state.elapsed<project.resumeAt)return false;
    const held=materialsFor(actor);
    const capableKind=hasMaterials(project.materials)?'construct':
      Object.keys(planterRecipe).every(kind=>held[kind]+project.materials[kind]>=planterRecipe[kind])?'deliver':null;
    if(capableKind)return this.start(actor,[{id:capableKind+':'+project.id,kind:capableKind,site:project,projectId:project.id}]);
    if(held.seeds+project.materials.seeds<planterRecipe.seeds){
      const choices=this.spots(actor,climate).filter(option=>isBerrySource(option.site));
      if(this.start(actor,choices.map(option=>({...option,projectId:project.id}))))return true;
    }
    if(held.wood+project.materials.wood<planterRecipe.wood&&state.elapsed>=(actor.woodRetryAt??0)){
      const branch=places.find(site=>site.id===campWood.id&&!site.missing);
      if(branch)return this.start(actor,[{id:branch.id,kind:'gather',site:branch,projectId:project.id}]);
      if(!near(actor,camp,12))return this.start(actor,[{id:'find-branches',kind:'explore',
        site:valleySites(state).find(site=>site.id==='camp'),projectId:project.id}]);
    }
    return false;
  }

  startEssentials(actor,climate){
    const {hunger,thirst,fatigue}=actor.needs;
    if(hunger>=70||thirst>=70){
      const essentials=this.spots(actor,climate).filter(({kind})=>
        kind==='drink'?thirst>=70:kind===(actor.food?'eat':'forage')&&hunger>=70);
      if(this.start(actor,essentials))return true;
    }
    return fatigue>=75&&!atBedtime(climate)&&!actor.restPose&&this.startRest(actor);
  }

  startRest(actor,reason){
    const rest=this.nearbyRest(actor);
    if(!rest)return false;
    const site=residentKnowledge(actor).places.find(place=>place.kind==='rest'&&!place.missing&&near(rest.sleepSpot,place,3));
    if(site)rest.site=site;
    if(reason)rest[reason]=true;
    return this.start(actor,[rest]);
  }

  followRoutine(actor,climate){
    if(atBedtime(climate))return this.startRest(actor,'scheduledSleep');
    return this.startMeal(actor,climate);
  }

  startMeal(actor,climate){
    const meal=mealNow(climate);
    if(!meal||actor.lastMeal===meal.key)return false;
    if(actor.food>0){
      const site={x:actor.x,z:actor.z,label:'Food on hand'};
      return this.start(actor,[{id:'meal:'+meal.key,site,kind:'eat'}]);
    }
    return this.start(actor,this.spots(actor,climate).filter(option=>option.kind==='forage'));
  }

  canReflect(actor,climate){
    const meal=mealNow(climate);
    return this.state.elapsed>=(actor.nextReflection??0)&&!urgent(actor.needs)&&!atBedtime(climate)&&
      (!meal||actor.lastMeal===meal.key)&&
      !surface(actor.x,actor.z,this.crossings).swim;
  }

  reflect(actor,text,sources){
    if(this.state.elapsed<(actor.nextReflection??0))return;
    if(!text){
      const goal=actor.goal, step=goal?.steps[goal.index];
      const lastGoal=actor.lastGoal;
      const site=residentKnowledge(actor).places.findLast(place=>!place.missing&&place.evidence!=='Heard'&&place.outcomes?.length);
      text=goal?.samples.length?'My first trial went well. I want to compare it with another visit to '+step.site.label+'.':
        goal?'I’ll see what I can learn on my next trip to '+step.site.label+'.':
        lastGoal&&this.state.elapsed-lastGoal.at<150?lastGoal.text:
        site?(site.outcomes.at(-1).success?'I found a place worth returning to at ':'I should try a different route next time I go to ')+site.label+'.':
        actor.needs.thirst>45?'I should keep track of where I can find water.':
        actor.needs.hunger>45?'I could save a portion for later.':
        actor.needs.fatigue>45?'I could use a quiet break.':actor.personality==='Friendly'?
          'I’d like to hear what someone else has learned today.':'I wonder what else I’ll discover in the Valley.';
    }
    recordMemory(this.state,actor,'Thought','reflection',text,{topic:'reflection',...(sources?.length?{sources}:{})});
    actor.nextReflection=this.state.elapsed+reflectionInterval;
  }

  plan(actor,climate){
    this.currentClimate=climate;
    if(this.startEssentials(actor,climate)||this.followRoutine(actor,climate)){
      delete actor.reflectUntil;
      delete actor.skillPlan;
      return;
    }
    if(actor.reflectUntil>this.state.elapsed&&!urgent(actor.needs))return;
    delete actor.reflectUntil;
    if(urgent(actor.needs))delete actor.skillPlan;
    if(this.continueGoal(actor,climate)||this.continueSkillPlan(actor)||this.startCrafting(actor,climate))return;
    const options=this.decisionOptions(actor,climate);
    if(!options.length)return;
    if(!this.modelAvailable(actor)){
      if((!this.ask||this.quotaRetryAt())&&this.canReflect(actor,climate))this.reflect(actor);
      this.start(actor,options);
      return;
    }
    this.nextRequest.set(actor.id,this.state.elapsed+90);
    this.lastModelTurn.set(actor.id,this.state.elapsed);
    const token={};
    this.requests.set(actor.id,token);
    const grounded=actor.memory.filter(entry=>!['discovery','wish-granted'].includes(entry.kind)||entry.evidence);
    const recent=grounded.slice(-7);
    const relevant=grounded.slice(0,-7).filter(entry=>entry.label==='Lesson'||entry.kind==='wish').slice(-2);
    const facts=residentKnowledge(actor).places.filter(place=>!place.missing&&place.outcomes?.length)
      .sort((a,b)=>b.outcomes.at(-1).at-a.outcomes.at(-1).at).slice(0,3);
    const evidence=[
      ...[...relevant,...recent].filter(entry=>entry.id).map(entry=>describeEvidence(entry)),
      ...this.state.events.slice(-120).filter(entry=>entry.id&&entry.actor===actor.id).slice(-4)
        .map(entry=>({...describeEvidence(entry,'events'),evidence:'Experienced'})),
      ...facts.map(fact=>({id:'knowledge:'+fact.id,source:'knowledge',label:'Knowledge',evidence:fact.evidence,
        text:fact.label+(fact.outcomes.at(-1).success?' worked on my last visit.':' did not work on my last visit.')})),
    ];
    const reviewed=actor.lastGoal&&!actor.lastGoal.reviewed&&this.state.elapsed-actor.lastGoal.at<300?actor.lastGoal:null;
    const goals=options.filter(option=>option.kind==='goal');
    const ordinary=options.filter(option=>option.kind!=='goal');
    const mode=reviewed?'review':goals.length?'plan':'action';
    const nearbyRest=ordinary.find(option=>option.id===nearbyRestId);
    const ordinaryChoices=ordinary.slice(0,8);
    if(nearbyRest&&!ordinaryChoices.includes(nearbyRest))ordinaryChoices[7]=nearbyRest;
    const allowed=[...goals.slice(0,5),...ordinaryChoices];
    if(mode!=='action'){
      for(const kind of ['forage','drink','explore']){
        const option=ordinary.find(option=>option.kind===kind&&!option.steps&&!allowed.includes(option));
        if(option)allowed.push(option);
      }
    }
    if(this.canReflect(actor,climate))allowed.push(reflectionOption);
    const prompt=JSON.stringify({
      mode,name:actor.name,personality:actor.description,needs:actor.needs,climate,recent:evidence,
      goal:actor.goal?.label,lastResult:actor.lastGoal?.text,
      incoming:actor.inbox?.text,options:allowed.map(({id,site,kind,label})=>({id,kind,place:site.label,action:label??actions[kind]})),
    });
    const finish=(result)=>{
      if(this.requests.get(actor.id)!==token)return;
      this.requests.delete(actor.id);
      if(this.dialogue.get(actor.id))return;
      const currentClimate=this.currentClimate??climate;
      if(this.startEssentials(actor,currentClimate)||this.followRoutine(actor,currentClimate))return;
      const feasible=this.decisionOptions(actor,currentClimate);
      const sources=Array.isArray(result?.evidence)?result.evidence.flatMap(id=>{
        const entry=evidence.find(item=>item.id===id);
        return entry?[{kind:entry.source,id:id.slice(entry.source.length+1),text:entry.text}]:[];
      }):[];
      if(result?.option===reflectionOption.id&&allowed.includes(reflectionOption)){
        if(this.canReflect(actor,currentClimate)){
          if(reviewed&&actor.lastGoal===reviewed)reviewed.reviewed=true;
          this.reflect(actor,[result.reason,result.nextObservation].filter(value=>typeof value==='string').join(' ').slice(0,280),sources);
          actor.decisionSource='AI model';
          actor.reflectUntil=this.state.elapsed+reflectionDuration;
          return;
        }
        this.start(actor,feasible);
        return;
      }
      const permitted=allowed.some(option=>option.id===result?.option)&&feasible.some(option=>option.id===result?.option);
      if(!permitted){
        if(this.canReflect(actor,currentClimate))this.reflect(actor);
        this.start(actor,feasible);
        return;
      }
      const proposed=!currentClimate.night&&result.steps?.length&&result.steps[0]===result.option&&
        result.steps.every(id=>allowed.some(option=>option.id===id))?
        proposedGoal(actor,feasible,result.steps,this.state.elapsed):null;
      if(reviewed&&actor.lastGoal===reviewed){
        reviewed.reviewed=true;
        if(result.nextObservation)recordMemory(this.state,actor,'Thought','goal-review',result.nextObservation,{sources});
      }
      this.start(actor,proposed?[proposed,...feasible]:feasible,{...result,option:proposed?.id??result.option,sources});
    };
    Promise.resolve().then(()=>this.ask(prompt)).then(finish,()=>finish(null));
  }

  complete(actor,task,climate){
    const {kind}=task;
    let {site}=task;
    const {state}=this;
    if(kind==='gather'){
      if(site.id!==campWood.id||!near(actor,campWood,6))return;
      const held=materialsFor(actor);
      const reserved=projectFor(state,actor)?.materials.wood??0;
      if(held.wood+reserved>=planterRecipe.wood)return;
      if(state.woodReadyAt>state.elapsed){
        actor.woodRetryAt=state.elapsed+28;
        recordActivity(state,actor,'craft','Checked the branch pile and found no loose wood.');
      }else{
        held.wood++;
        state.woodReadyAt=state.elapsed+38;
        actor.woodRetryAt=state.elapsed+38;
        const activity=recordActivity(state,actor,'craft','Gathered a bundle of fallen wood near camp.');
        verifyAdvice(state,actor,task,activity);
      }
      return;
    }
    if(kind==='deliver'){
      const project=projectFor(state,actor);
      if(project?.id===task.projectId&&near(actor,project,3.1)&&deliverMaterials(project,actor)){
        recordActivity(state,actor,'craft','Delivered materials to the berry planter work site.');
      }
      return;
    }
    if(site.id&&!site.frontier){
      const current=this.places.find(place=>place.id===site.id);
      if(!current&&near(actor,site,6)){
        if(task.skillPlanStep)delete actor.skillPlan;
        const activity=recordActivity(state,actor,kind,'Reached the former site of '+site.label+'.');
        markMissing(state,actor,residentKnowledge(actor).places.find(place=>place.id===site.id),activity);
        return;
      }
      if(!current||!near(actor,current,6)){
        if(task.skillPlanStep)delete actor.skillPlan;
        return;
      }
      site=current;
    }
    if(task.inspect){
      if(!actor.skillPlan||!near(actor,site,3.1))return;
      const ripe=(state.resources[site.id]??0)<=state.elapsed;
      actor.skillPlan.result=ripe?'ripe':'empty';
      const activity=recordActivity(state,actor,'explore','Inspected '+site.label+(ripe?' and found ripe food.':' and found nothing ripe.'));
      const known=learnPlace(state,actor,site,'Experienced');
      addKnowledgeRevision(state,actor,known,'Experienced',activity.text,{kind:'events',id:activity.id,text:activity.text});
      recordRoute(state,actor,task,activity,climate);
      return;
    }
    let text, lesson, benefit=0, usedSource=false, tried=false;
    if(kind==='rest'){
      benefit=Math.min(actor.needs.fatigue,62);
      usedSource=benefit>0;
      actor.needs.fatigue=clamp(actor.needs.fatigue-62);
      text='Rested at '+site.label+'.';
      if(usedSource)lesson='I can recover my energy at '+site.label+'.';
    }
    if(kind==='drink'){
      benefit=Math.min(actor.needs.thirst,72);
      usedSource=benefit>0;
      actor.needs.thirst=clamp(actor.needs.thirst-72);
      text='Drank water at '+site.label+'.';
      if(usedSource)lesson='I can get drinking water at '+site.label+'.';
    }
    if(kind==='eat'&&actor.food>0){
      actor.food--;
      actor.needs.hunger=clamp(actor.needs.hunger-58);
      const meal=mealNow(climate);
      if(meal)actor.lastMeal=meal.key;
      text=meal?'Ate '+meal.name+'.':'Ate a portion of food.';
    }
    if(kind==='forage'){
      if(actor.food>=5){text='Already carrying enough food.';}
      else if((state.resources[site.id]??0)<=state.elapsed){
        actor.food++;
        benefit=1;
        usedSource=true;
        state.resources[site.id]=state.elapsed+(site.type==='planter'?growTime(climate.season):climate.season==='Winter'?135:65);
        text='Gathered a portion of food at '+site.label+'.';
        if(isBerrySource(site)){
          const held=materialsFor(actor), reserved=projectFor(state,actor)?.materials.seeds??0;
          if(held.seeds+reserved<planterRecipe.seeds){
            held.seeds++;
            text+=' Saved a packet of seeds.';
          }
        }
        if(site.type==='planter')comparePlanterHarvest(state,actor,site,task);
        lesson='I can gather food at '+site.label+' when it’s ripe.';
      }else{
        tried=true;
        text='Looked for food at '+site.label+' and found nothing ripe.';
        lesson='I should give the food at '+site.label+' time to ripen.';
      }
    }
    if(kind==='explore'){
      actor.visited[site.id]=state.elapsed;
      text='Explored '+site.label+'.';
    }
    if(kind==='wish'){
      if(outstandingWish(state.wishes,actor))return;
      const type=actor.needs.thirst>50?'spring':actor.needs.fatigue>45?'bench':'food';
      const wish=task.say||'I wish we had another '+gifts[type]+' in the Valley.';
      state.wishes.push({id:crypto.randomUUID(),actor:actor.id,name:actor.name,text:wish,type,at:state.elapsed,grant:null});
      recordMemory(state,actor,'Thought','wish','I’m hoping for another '+gifts[type]+' in the Valley.');
      text='Made a wish at the Wish Tree for a new '+gifts[type]+'.';
      actor.nextWish=state.elapsed+160;
    }
    if(kind==='talk'||kind==='reply'){
      const peer=state.residents.find(other=>other.id===task.peer);
      if(!peer||!this.canSee(actor,peer,climate)||!this.dialogue.start(actor,peer,climate,task.say,task.adviceTopic)){
        recordActivity(state,actor,'dialogue','Tried to speak with '+site.label+' but couldn’t reach them.');
      }
      return;
    }
    const activity=text&&recordActivity(state,actor,kind,text);
    if(activity)recordRoute(state,actor,task,activity,climate);
    if(task.goalId&&activity)recordGoalResult(state,actor,task,climate,usedSource||kind==='explore',activity);
    if(kind==='forage'&&usedSource)recordSkillSuccess(state,actor,'foraging',activity,
      site.id+' · '+climate.season,Boolean(task.skillPractice),task.skillTipId);
    if(lesson)recordMemory(state,actor,'Lesson','experience',lesson,{topic:kind+':'+(site.id??'outdoors'),evidence:'Experienced'});
    if(usedSource||tried||kind==='explore'&&!site.frontier){
      const source=activity?{kind:'events',id:activity.id,text:activity.text}:undefined;
      rememberOutcome(state,actor,{...task,site},climate,usedSource||kind==='explore',benefit,source);
      if(usedSource||kind==='explore')verifyAdvice(state,actor,{...task,site},activity);
    }
    if(usedSource){
      grantWishFromUse(state,actor,site);
      this.witnessUse(actor,site,kind,climate);
    }
  }

  witnessUse(actor,site,kind,climate){
    if(!site.id)return;
    const verbs={forage:'gather food',drink:'drink',rest:'rest'};
    for(const other of this.state.residents){
      if(other===actor||!this.canSee(other,actor,climate)||!this.canSee(other,site,climate))continue;
      const fact=learnPlace(this.state,other,site,'Witnessed');
      fact.witnessedUseAt=this.state.elapsed;
      const memory=recordMemory(this.state,other,'Lesson','observed','I saw '+actor.name+' '+verbs[kind]+' at '+site.label+'.',
        {topic:'observed:'+kind+':'+site.id,evidence:'Witnessed',source:actor.id});
      if(!other.knowledge.revisions?.some(revision=>revision.source?.id===memory.id)){
        addKnowledgeRevision(this.state,other,fact,'Witnessed',memory.text,{kind:'memory',id:memory.id,text:memory.text});
      }
    }
  }

  playerAction(actor,climate){
    if(actor.restPose||this.dialogue.get(actor.id))return false;
    const facing=target=>Math.atan2(target.x-actor.x,target.z-actor.z);
    const reachable=target=>this.canSee({...actor,yaw:facing(target)},target,climate);
    const peer=this.state.residents.find(other=>actor.id!==other.id&&other.restPose?.clip!=='Sleep'&&near(actor,other,4)&&reachable(other));
    const site=this.places.filter(place=>place.kind!=='scenery'&&near(actor,place,6)&&reachable(place))
      .sort((a,b)=>Math.hypot(actor.x-a.x,actor.z-a.z)-Math.hypot(actor.x-b.x,actor.z-b.z))[0];
    const usingSource=site?.id==='spring'||(site&&(wishTypeForUse[site.kind]||site.kind==='gather')&&near(actor,site,3));
    if(peer&&!usingSource){
      actor.yaw=facing(peer);
      this.complete(actor,{kind:'talk',site:{label:peer.name},peer:peer.id},climate);
    }
    else if(site?.kind==='rest'){
      if(!dryGround(surface(actor.x,actor.z,this.crossings))||actor.task?.manualSleep)return false;
      this.startPlayerSleep(actor,site);
    }
    else if(site)this.complete(actor,{kind:site.kind,site},climate);
    else if(actor.food&&actor.needs.hunger>20)this.complete(actor,{kind:'eat',site:{label:'Food on hand'}},climate);
    else return false;
    return true;
  }

  advanceTask(actor,task,climate,dt){
    if(task.kind==='construct'){
      this.advanceConstruction(actor,task,climate,dt);
      return;
    }
    task.arrivedAt??=this.state.elapsed;
    const restSite=task.kind==='rest'&&task.site.id&&this.places.find(site=>site.id===task.site.id);
    if(task.kind==='rest'&&task.site.id&&!restSite){
      this.complete(actor,task,climate);
      delete actor.task;
      return;
    }
    if(task.manualSleep||task.scheduledSleep){
      const before=actor.needs.fatigue;
      actor.needs.fatigue=clamp(before-dt*(task.manualSleep||task.scheduledSleep||climate.night?4:2));
      if(actor.needs.fatigue<before){
        if(!task.recovered){
          task.recovered=true;
          const activity=recordActivity(this.state,actor,'rest','Rested at '+task.site.label+'.');
          if(restSite){
            recordMemory(this.state,actor,'Lesson','experience','I can recover my energy at '+restSite.label+'.',
              {topic:'rest:'+restSite.id,evidence:'Experienced'});
            rememberOutcome(this.state,actor,{...task,site:restSite},climate,true,before-actor.needs.fatigue,
              {kind:'events',id:activity.id,text:activity.text});
            verifyAdvice(this.state,actor,{...task,site:restSite},activity);
            this.witnessUse(actor,restSite,'rest',climate);
          }
        }
        grantWishFromUse(this.state,actor,task.site);
      }
    }else if((task.remaining-=dt)<=0){
      this.complete(actor,task,climate);
      delete actor.task;
    }
  }

  advanceConstruction(actor,task,climate,dt){
    const {state}=this;
    const project=projectFor(state,actor);
    if(!project||project.id!==task.projectId||!near(actor,project,3.1)||!hasMaterials(project.materials)){
      delete actor.task;
      return;
    }
    const goal=project.work<sessionWork?sessionWork:totalWork;
    project.work=Math.min(goal,project.work+dt);
    if(goal-project.work>1e-7)return;
    project.work=goal;
    delete actor.task;
    if(goal===sessionWork){
      project.resumeAt=state.elapsed+5;
      recordActivity(state,actor,'craft','Assembled the berry planter frame.');
      return;
    }
    if(!suitableCampPlot(state,project,project.id)||!placeBuilding(state,planterBlueprint,project,
        {starter:false,projectId:project.id,season:climate.season})){
      cancelPlanter(state,project,'The planter site is blocked. I recovered the materials.');
      return;
    }
    const planter=state.grants.at(-1);
    planter.builderId=actor.id;
    state.projects=state.projects.filter(item=>item!==project);
    learnPlace(state,actor,{...planter,kind:'forage'},'Experienced');
    recordActivity(state,actor,'craft','Finished the berry planter. The berries need time to grow.');
  }

  step(dt,climate,controls){
    this.currentClimate=climate;
    this.state.elapsed+=dt;
    for(const actor of this.state.residents){
      const {needs}=actor;
      const metabolism=actor.restPose?.clip==='Sleep'?.25:1;
      needs.hunger=clamp(needs.hunger+dt*.24*metabolism);
      needs.thirst=clamp(needs.thirst+dt*(climate.temperature>28?.48:.33)*metabolism);
      needs.fatigue=clamp(needs.fatigue+dt*.18);
      needs.social=clamp(needs.social+dt*.16);
      if(actor.skillPlan&&urgent(needs)){
        delete actor.skillPlan;
        if(actor.task?.skillPlanStep)delete actor.task;
      }
      if(actor.task?.projectId&&(urgent(needs)||atBedtime(climate)||mealNow(climate)&&actor.food>0))delete actor.task;
      const meal=mealNow(climate);
      const goalInterrupted=actor.task?.goalId&&(needs.hunger>=70||needs.thirst>=70||needs.fatigue>=75||
        atBedtime(climate)||meal&&actor.lastMeal!==meal.key);
      if(goalInterrupted&&actor.task.kind!=='explore')delete actor.task;
      if(adviceInterrupted(actor,climate)){
        if(actor.task?.adviceTopic)delete actor.task;
        const conversation=this.dialogue.get(actor.id);
        if(conversation?.requested)this.dialogue.finish(conversation,'Interrupted');
      }
      this.observe(actor,climate);
      const ground=surface(actor.x,actor.z,this.crossings);
      const controlled=actor.id===this.possessed;
      if(!controlled&&actor.task?.kind==='explore'&&(goalInterrupted||needs.fatigue>=75||atBedtime(climate))){
        this.startEssentials(actor,climate)||this.followRoutine(actor,climate);
      }
      const morningWake=actor.task?.scheduledSleep&&!atBedtime(climate);
      if(controlled&&actor.task?.manualSleep&&Math.hypot(controls.x,controls.z)>.001)delete actor.task;
      if(actor.task?.scheduledSleep){
        if(!atBedtime(climate)){
          delete actor.task;
        }else this.startEssentials(actor,climate);
      }
      const task=actor.task;
      const readyToRest=task?.kind==='rest'&&!task.path.length&&
        (!task.site.id||this.places.some(site=>site.id===task.site.id));
      const wantsSleep=readyToRest&&this.readyToSleep(actor,task);
      const wasSleeping=actor.restPose?.clip==='Sleep';
      advanceRestPose(actor,wantsSleep,dt);
      const sleeping=actor.restPose?.clip==='Sleep';
      if(sleeping&&!wasSleeping)recordActivity(this.state,actor,'sleep','Fell asleep at '+task.site.label+'.');
      if(wasSleeping&&!sleeping)recordActivity(this.state,actor,'wake',morningWake?'Woke up in the morning.':'Woke up.');
      if(actor.restPose){
        this.trackMovement(actor,null,0);
        if(sleeping)this.advanceTask(actor,task,climate,dt);
        this.poses.set(actor.id,actor.restPose.clip);
        continue;
      }

      let moving=false;
      let fast=false;
      if(controlled&&!(task?.sleepSpot&&task.path.length)){
        fast=controls.run;
        const x=controls.x??0,z=controls.z??0;
        const strength=Math.min(1,Math.hypot(x,z));
        moving=dt>0&&this.move(actor,x,z,dt*strength*(ground.swim?2:fast?5:2.8));
      }else if(this.dialogue.get(actor.id)){
        // The conversation scheduler advances both participants together.
      }else if(task?.path.length){
        const next=task.path[0], dx=next.x-actor.x, dz=next.z-actor.z;
        const distance=Math.hypot(dx,dz);
        if(distance<.08){
          task.path.shift();
          if(!task.path.length)task.arrivedAt=this.state.elapsed;
        }
        else{
          fast=!ground.swim&&needs.fatigue<60&&
            ((task.kind==='drink'&&needs.thirst>=70)||(task.kind==='forage'&&needs.hunger>=70));
          moving=this.move(actor,dx,dz,Math.min(distance,dt*(ground.swim?1.5:fast?5:2.8)));
          if(dt>0&&!moving){
            const activity=recordActivity(this.state,actor,'travel','Tried to reach '+task.site.label+' but the route was blocked.');
            recordGoalResult(this.state,actor,task,climate,false,activity);
            this.routeRetries.set(actor.id+'/'+(task.id??task.site.id),this.state.elapsed+25);
            delete actor.task;
            if(task.skillPlanStep)delete actor.skillPlan;
          }
        }
      }else if(task&&!readyToRest){
        this.advanceTask(actor,task,climate,dt);
      }else if(!task&&!this.requests.has(actor.id)&&(this.state.elapsed>=(this.nextPlan.get(actor.id)??0)||
          actor.reflectUntil>this.state.elapsed&&urgent(needs))){
        this.nextPlan.set(actor.id,this.state.elapsed+.5);
        if(!actor.reflectUntil&&this.state.elapsed>=(this.nextLook.get(actor.id)??0)){
          this.nextLook.set(actor.id,this.state.elapsed+3);
          if(this.state.elapsed>3)actor.yaw+=Math.PI/3;
        }
        this.plan(actor,climate);
      }
      const swimming=surface(actor.x,actor.z,this.crossings).swim;
      this.trackMovement(actor,moving?(swimming?'Swam':fast?'Ran':'Walked'):null,dt);
      if(moving&&fast&&!swimming){
        needs.fatigue=clamp(needs.fatigue+dt*.55);
        needs.thirst=clamp(needs.thirst+dt*.25);
      }
      this.poses.set(actor.id,swimming?(moving?'Swim breaststroke':'Tread water'):
        moving?(fast?'Run in place':'Walk in place'):'Idle');
    }
    this.dialogue.step(climate);
  }
}

export function changeOutfit(state,actor,outfit){
  actor.outfit=structuredClone(outfit);
  recordActivity(state,actor,'outfit','Changed clothes at Valley Camp.');
}

export function atCamp(actor){
  return near(actor,camp,12);
}
