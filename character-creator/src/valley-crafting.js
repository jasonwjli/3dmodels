import {valleyPropStyle} from './valley-buildings.js';
import {recordActivity,recordMemory} from './valley-journal.js';
import {skillProgress} from './valley-skills.js';
import {bridgeCrossings,camp,campTents,surface,valleySites,waterLevel} from './valley-terrain.js';

export const planterBlueprint={id:'berry-planter',label:'Berry Planter',type:'planter'};
export const planterRecipe={wood:2,seeds:1};
export const sessionWork=12,totalWork=2*sessionWork;
export const growTime=season=>season==='Winter'?150:90;
export const projectFor=(state,actor)=>state.projects.find(project=>project.builderId===actor.id);
export const materialsFor=actor=>actor.craftMaterials??={wood:0,seeds:0};
export const isBerrySource=site=>site.kind==='forage'&&['grove','planter','planter-ripe'].includes(valleyPropStyle(site));
export const hasMaterials=store=>Object.keys(planterRecipe).every(material=>store[material]>=planterRecipe[material]);
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);

export function suitableCampPlot(state,point,projectId){
  if(distance(camp,point)>18)return false;
  const nearby=[...valleySites(state),...campTents,...state.grants,...state.projects.filter(project=>project.id!==projectId)];
  if(nearby.some(site=>distance(site,point)<=3.2))return false;
  const crossings=bridgeCrossings(state),{x,z}=point;
  const heights=[[x,z],[x+1,z],[x-1,z],[x,z+1],[x,z-1]].map(([a,b])=>surface(a,b,crossings));
  return heights.every(ground=>ground.y>waterLevel+.25&&!ground.bridge)&&
    Math.max(...heights.map(ground=>ground.y))-Math.min(...heights.map(ground=>ground.y))<.8;
}

export function reservePlanter(state,actor,point){
  if(projectFor(state,actor)||!suitableCampPlot(state,point))return null;
  const project={id:'project:'+crypto.randomUUID(),builderId:actor.id,label:'Berry Planter work site',
    x:point.x,z:point.z,materials:{wood:0,seeds:0},work:0,resumeAt:0};
  state.projects.push(project);
  recordActivity(state,actor,'craft','Reserved a spot near camp for a berry planter.');
  return project;
}

export function considerPlanter(state,actor,places,navigate){
  if(skillProgress(actor,'foraging').level<2||projectFor(state,actor)||state.elapsed<(actor.nextCraftAt??0)||
      state.grants.some(grant=>grant.type==='planter'&&grant.builderId===actor.id))return null;
  const berrySources=places.filter(place=>isBerrySource(place)&&!place.missing&&place.evidence!=='Heard');
  const failed=berrySources.flatMap(place=>place.outcomes)
    .filter(outcome=>outcome.kind==='forage'&&!outcome.success&&state.elapsed-outcome.at<=900).length;
  if(!berrySources.length||failed<2)return null;
  const plots=[10,14,17].flatMap(radius=>Array.from({length:12},(_,index)=>{
    const angle=index*Math.PI/6;
    return {x:camp.x+Math.cos(angle)*radius,z:camp.z+Math.sin(angle)*radius};
  }));
  const plot=plots.find(point=>suitableCampPlot(state,point)&&(distance(actor,point)<3||navigate(actor,point).length));
  if(!plot){actor.nextCraftAt=state.elapsed+120;return null;}
  recordMemory(state,actor,'Intention','craft-plan','Two harvests came up empty. I’ll try growing berries closer to camp.');
  return reservePlanter(state,actor,plot);
}

export function deliverMaterials(project,actor){
  const held=materialsFor(actor);
  let delivered=0;
  for(const [kind,count] of Object.entries(planterRecipe)){
    const amount=Math.min(held[kind],count-project.materials[kind]);
    project.materials[kind]+=amount;
    held[kind]-=amount;
    delivered+=amount;
  }
  return delivered;
}

export function cancelPlanter(state,project,reason='Canceled the berry planter project and recovered its materials.'){
  const index=state.projects.indexOf(project);
  if(index<0)return false;
  const actor=state.residents.find(resident=>resident.id===project.builderId);
  if(actor){
    const held=materialsFor(actor);
    for(const kind of Object.keys(planterRecipe))held[kind]+=project.materials[kind];
    if(actor.task?.projectId===project.id)delete actor.task;
    actor.nextCraftAt=state.elapsed+120;
    recordActivity(state,actor,'craft',reason);
  }
  state.projects.splice(index,1);
  return true;
}

export function comparePlanterHarvest(state,actor,site,task){
  const grant=state.grants.find(item=>item.id===site.id);
  if(grant?.builderId!==actor.id||grant.harvestCompared)return;
  grant.harvestCompared=true;
  const trips=(actor.knowledge?.places??[]).filter(place=>place.id!==grant.id&&place.kind==='forage')
    .flatMap(place=>place.outcomes).filter(outcome=>outcome.success&&outcome.travel>0);
  const travel=task.arrivedAt-task.startedAt;
  const average=trips.length?trips.reduce((sum,item)=>sum+item.travel,0)/trips.length:0;
  const result=Number.isFinite(travel)&&average>0?' The trip took about '+Math.round(travel)+' seconds. My earlier harvest trips averaged '+
    Math.round(average)+' seconds.':' I’ll compare the travel time on future trips.';
  recordMemory(state,actor,'Lesson','craft-harvest','The planter produced my first crop.'+result,{evidence:'Experienced'});
}
