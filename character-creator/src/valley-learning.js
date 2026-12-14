import {recordMemory} from './valley-journal.js';
import {introduceSkill} from './valley-skills.js';
import {campTents,canMove,sites,surface,terrainHeight,valleyVegetation,wishTree,worldSize} from './valley-terrain.js';

const sightAngle=Math.cos(70*Math.PI/180);
const cellSize=12;
const evidenceOrder={Heard:1,Witnessed:2,Experienced:3};
const solidSizes={tent:[1.85,2.4],well:[1,2.5],tree:[.3,4],pine:[.45,5],'wish-tree':[.65,7],rock:[1,.95]};
const nearby=(a,b,range)=>Math.hypot(a.x-b.x,a.z-b.z)<=range;
const key=(x,z)=>x+','+z;
const cell=value=>Math.floor(value/cellSize);
let naturalSolids;

function solid(site,radius,height){
  return {id:site.id,x:site.x,z:site.z,y:site.y??terrainHeight(site.x,site.z),radius,height};
}

function terrainSolids(){
  if(!naturalSolids){
    const {trees,plants}=valleyVegetation();
    naturalSolids=[...trees.map(tree=>solid(tree,.24*tree.size,4*tree.size)),
      ...plants.filter((_,i)=>i%43===0).map(rock=>solid(rock,1.45*rock.size,1.25*rock.size)),
      ...campTents.map(tent=>solid(tent,...solidSizes.tent)),solid({...wishTree,id:'tree'},...solidSizes['wish-tree'])];
  }
  return naturalSolids;
}

export function makeValleySight(state,crossings){
  const obstacles=new Map();
  const add=block=>{
    for(let x=cell(block.x-block.radius);x<=cell(block.x+block.radius);x++){
      for(let z=cell(block.z-block.radius);z<=cell(block.z+block.radius);z++){
        const bucket=key(x,z);
        if(!obstacles.has(bucket))obstacles.set(bucket,[]);
        obstacles.get(bucket).push(block);
      }
    }
  };
  terrainSolids().forEach(add);
  for(const site of state.grants){
    if(solidSizes[site.type])add(solid(site,...solidSizes[site.type]));
  }
  if(state.campWellBuilt){
    const spring=sites.find(site=>site.id==='spring');
    add(solid({...spring,x:spring.x+1.7,z:spring.z-1.05},...solidSizes.well));
  }
  return (actor,target,climate)=>{
    if(actor.restPose?.clip==='Sleep')return false;
    const dx=target.x-actor.x,dz=target.z-actor.z;
    const distance=Math.hypot(dx,dz);
    const range=climate.night?15:climate.rain||(climate.light??1)<.6?25:55;
    if(distance>range)return false;
    if(!distance)return true;
    if(Math.sin(actor.yaw)*dx+Math.cos(actor.yaw)*dz<distance*sightAngle)return false;
    const ground=surface(actor.x,actor.z,crossings);
    const eye=ground.y+(ground.swim?1.18:1.6);
    const end=surface(target.x,target.z,crossings).y+(target.needs?1.25:1.05);
    const steps=Math.ceil(distance/1.5);
    for(let i=1;i<steps;i++){
      const t=i/steps,x=actor.x+t*dx,z=actor.z+t*dz,y=eye+t*(end-eye);
      if(terrainHeight(x,z)>y)return false;
    }
    const checked=new Set();
    for(let i=0;i<=steps;i++){
      const t=i/steps;
      for(const block of obstacles.get(key(cell(actor.x+t*dx),cell(actor.z+t*dz)))??[]){
        if(checked.has(block)||target.id&&block.id===target.id)continue;
        checked.add(block);
        const along=((block.x-actor.x)*dx+(block.z-actor.z)*dz)/(distance*distance);
        if(along<=0||along>=1||!nearby(block,{x:actor.x+along*dx,z:actor.z+along*dz},block.radius))continue;
        const y=eye+along*(end-eye);
        if(y>=block.y&&y<=block.y+block.height)return false;
      }
    }
    return true;
  };
}

export function residentKnowledge(actor){
  return actor.knowledge??={places:sites.filter(site=>site.id==='camp'||site.id==='spring')
    .map(site=>({...site,evidence:'Heard',outcomes:[]}))};
}

export function knowledgeStatus(place){
  if(place.missing)return 'Missing';
  if(place.evidence==='Heard')return 'Unverified lead';
  const latest=place.outcomes.at(-1);
  if(latest&&!latest.success)return 'Last attempt failed';
  return latest?.success?'Confirmed by use':'Seen firsthand';
}

export function addKnowledgeRevision(state,actor,place,evidence,text,source){
  const knowledge=residentKnowledge(actor);
  knowledge.revisions??=[];
  const revision={id:crypto.randomUUID(),factId:place.id,actor:actor.id,label:place.label,text,evidence,
    status:knowledgeStatus(place),at:state.elapsed,timestamp:Date.now(),source};
  knowledge.revisions.push(revision);
  place.lastRevisionId=revision.id;
  const reference={kind:'knowledge',id:revision.id,text};
  if(place.kind==='forage')introduceSkill(state,actor,'foraging',reference);
  if(evidence!=='Heard')introduceSkill(state,actor,'wayfinding',reference);
  return revision;
}

export function learnPlace(state,actor,site,evidence,source,reference){
  if(!site.id||site.frontier)return;
  const {places}=residentKnowledge(actor);
  let known=places.find(place=>place.id===site.id);
  const moved=known&&(known.x!==site.x||known.z!==site.z);
  if(known&&evidenceOrder[evidence]<evidenceOrder[known.evidence]&&
      (evidence==='Heard'||!known.missing&&!moved&&known.label===site.label))return known;
  const discovered=!known||known.missing||moved||known.label!==site.label||evidenceOrder[evidence]>evidenceOrder[known.evidence];
  if(!known){known={outcomes:[]};places.push(known);}
  const {id,label,x,z,kind}=site;
  if(known.label&&known.label!==label)known.outcomes=[];
  Object.assign(known,{id,label,x,z,kind,evidence,custom:Boolean(site.custom||site.type||site.feature),missing:false});
  if(discovered&&evidence!=='Experienced'){
    const text=evidence==='Heard'?source.name+' told me about '+label+'. I still need to check it.':
      'I found '+label+(moved?' in a different spot.':'.');
    const memory=recordMemory(state,actor,'Lesson','discovery',text,{topic:'seen:'+id,grant:id,evidence,source:source?.id});
    addKnowledgeRevision(state,actor,known,evidence,text,reference??{kind:'memory',id:memory.id,text:memory.text});
  }
  return known;
}

export function markMissing(state,actor,place,activity){
  if(!place||place.missing)return;
  place.missing=true;
  const memory=recordMemory(state,actor,'Lesson','discovery',place.label+' is gone from the spot I knew.',
    {topic:'seen:'+place.id,evidence:'Witnessed'});
  const source=activity?{kind:'events',id:activity.id,text:activity.text}:{kind:'memory',id:memory.id,text:memory.text};
  addKnowledgeRevision(state,actor,place,'Witnessed',memory.text,source);
}

export function rememberOutcome(state,actor,task,climate,success,benefit=0,source){
  const known=learnPlace(state,actor,task.site,'Experienced');
  if(!known)return;
  const {outcomes}=known;
  outcomes.push({kind:task.kind,success,benefit,at:state.elapsed,season:climate.season,
    travel:Math.max(0,(task.arrivedAt??state.elapsed)-(task.startedAt??state.elapsed))});
  if(outcomes.length>8)outcomes.shift();
  const text=success?'Using '+known.label+' worked.':'My last attempt at '+known.label+' did not work.';
  addKnowledgeRevision(state,actor,known,'Experienced',text,source);
}

export function learnedOptions(actor,elapsed,climate){
  const {places}=residentKnowledge(actor);
  const known=places.filter(site=>!site.missing);
  const failed=known.filter(site=>site.kind==='forage'&&site.outcomes.some(outcome=>outcome.kind==='forage'))
    .map(site=>({site,outcome:site.outcomes.findLast(item=>item.kind==='forage')}))
    .sort((a,b)=>b.outcome.at-a.outcome.at)[0];
  const mealSoon=[8,13,19].some(hour=>climate.hour>=hour-1.5&&climate.hour<hour);
  const forageFailures=known.reduce((total,site)=>total+site.outcomes.filter(item=>item.kind==='forage'&&!item.success).length,0);
  return known.map(site=>{
    const outcomes=site.outcomes.filter(item=>item.kind===site.kind&&item.season===climate.season);
    const last=outcomes.at(-1);
    const successes=outcomes.filter(item=>item.success);
    const delay=last?.success?35:28;
    const recentForage=site.kind==='forage'&&last&&elapsed-last.at<delay;
    const switched=site.kind==='forage'&&failed&&!failed.outcome.success&&site.id!==failed.site.id&&elapsed-failed.outcome.at<90;
    const prepare=site.kind==='forage'&&mealSoon&&actor.food===0&&forageFailures>=2;
    const efficient=successes.length>=2;
    const averageTravel=efficient?successes.reduce((total,item)=>total+item.travel,0)/successes.length:0;
    const averageBenefit=efficient&&site.kind!=='forage'?
      successes.reduce((total,item)=>total+item.benefit,0)/successes.length:0;
    const confidence=site.evidence==='Heard'?-7:site.witnessedUseAt!=null?5:0;
    const bonus=confidence+(outcomes.length?(successes.length/outcomes.length-.5)*24:0)+
      Math.min(8,averageBenefit*.12)-Math.min(12,averageTravel*.15);
    return {site,defer:recentForage&&!last.success,bonus:bonus+(recentForage?-32:0)+(switched?18:0)+(prepare?32:0),
      strategy:switched?'I’ll try '+site.label+' after finding '+failed.site.label+' empty.':
        prepare?'I’ll gather food before my usual meal, while I have time.':
        efficient?'I’ll return to '+site.label+' because it has worked for me before.':null};
  });
}

export function exploreNearby(actor,canSee,climate,crossings){
  const half=worldSize/2-2;
  return [0,1,-1,2,-2,3,-3,4].map(offset=>{
    const heading=actor.yaw+offset*Math.PI/4;
    const range=climate.night?11:climate.rain||(climate.light??1)<.6?22:37;
    const x=Math.max(-half,Math.min(half,actor.x+Math.sin(heading)*range));
    const z=Math.max(-half,Math.min(half,actor.z+Math.cos(heading)*range));
    return {id:'search:'+Math.round(x/20)+','+Math.round(z/20),label:'Nearby terrain',x,z,kind:'explore',frontier:true,heading};
  }).filter(site=>{
    if(nearby(actor,site,5))return false;
    const dx=site.x-actor.x,dz=site.z-actor.z,steps=Math.ceil(Math.hypot(dx,dz)/3);
    for(let i=0;i<steps;i++){
      if(!canMove(actor.x+i*dx/steps,actor.z+i*dz/steps,actor.x+(i+1)*dx/steps,actor.z+(i+1)*dz/steps,crossings))return false;
    }
    return canSee({...actor,yaw:site.heading},site,climate);
  });
}
