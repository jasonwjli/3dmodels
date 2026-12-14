import assert from 'node:assert/strict';
import http from 'node:http';
import {once} from 'node:events';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {Box3,BoxGeometry,ConeGeometry,CylinderGeometry,DodecahedronGeometry,DirectionalLight,FogExp2,Frustum,Group,
  HemisphereLight,IcosahedronGeometry,Matrix4,Mesh,MeshBasicMaterial,PerspectiveCamera,Raycaster,Scene,ShaderLib,Vector3} from 'three';
import {valleyApi} from './valley-api.mjs';
import {createHandler} from './server/resident-ai/index.mjs';
import {createResidentAI,residentAIErrorMessage} from './src/valley-resident-ai.js';
import {localClimate,valleyCalendar,valleySkyCycle,valleyWeather,valleyWeatherIcon} from './src/valley-climate.js';
import {createValleyStorm} from './src/valley-storm.js';
import {createJournalIndex,entriesForResident,entriesOnJournalDays,journalAge,journalDay,journalEntryTime,recordActivity,shiftJournalDay} from './src/valley-journal.js';
import {createSaveQueue,journalCheckpoint,restoreStoredJournal,runValleySession} from './src/valley-storage.js';
import {adaptiveResolution,collectMaterials,createModelPool,residentDetail} from './src/valley-performance.js';
import {createValleyVegetationView} from './src/valley-vegetation-view.js';
import {createValleySky} from './src/valley-sky.js';
import {createPrecipitationView} from './src/valley-precipitation-view.js';
import {recallRoute,recordRoute,recordSkillSuccess,skillOptions,skillProgress} from './src/valley-skills.js';
import {relationshipTrust} from './src/valley-relationships.js';
import {growTime,planterBlueprint,reservePlanter} from './src/valley-crafting.js';
import {learnPlace,makeValleySight,residentKnowledge} from './src/valley-learning.js';
import {createValleyBackup,finishBackupProfiles,parseValleyBackup} from './src/valley-backup.js';
import {readProfiles,saveProfile} from './src/profile-store.js';
import {bindMinimapDrag,bindValleyStick,createResidentFollowGesture,lookInput,mountPanelControls,movementInput} from './src/valley-controls.js';
import {bindMapInspection,inspectMap} from './src/valley-inspection.js';
import {createWorldaDecisionClient} from './src/valley-worlda.js';
import {stockBuildings,valleyPropStyle} from './src/valley-buildings.js';
import {addDetailedProp,valleyPropMaterials} from './src/valley-prop-detail.js';
import {addResident,applyWorldUpdates,captureBuildings,changeOutfit,initializeStarterLayout,newValley,placeBuilding,resetValley,restoreValley,ValleySimulation} from './src/valley-sim.js';
import {bridgeCrossings,bridges,camp,campWood,canMove,makeNavigator,riverX,sites,surface,valleySites,valleyVegetation,worldSize} from './src/valley-terrain.js';

assert.equal(worldSize,1000);
assert.equal(residentDetail(400,false,false),false);
assert.equal(residentDetail(400,true,false),true);
assert.equal(residentDetail(50,false,false),false);
assert.equal(residentDetail(50,false,true),true);
assert.equal(residentDetail(60,false,true),false);
const mobileResolution=adaptiveResolution(3,true);
assert.equal(mobileResolution.ratio,1.25);
for(let i=0;i<119;i++)assert.equal(mobileResolution.sample(31),false);
assert.equal(mobileResolution.sample(31),true);
assert.equal(mobileResolution.ratio,1);
for(let i=0;i<299;i++)assert.equal(mobileResolution.sample(16),false);
assert.equal(mobileResolution.sample(16),true);
assert.equal(mobileResolution.ratio,1.25);
assert.equal(adaptiveResolution(3,false).ratio,1.5);
assert.equal(mobileResolution.reduced,false);
const materialSet=new Set(), disposableMaterial=new MeshBasicMaterial();
collectMaterials([disposableMaterial,[null,disposableMaterial,{isMaterial:true,dispose:'invalid'}],{geometry:{}}],materialSet);
assert.deepEqual([...materialSet],[disposableMaterial]);
disposableMaterial.dispose();

const skyScene=new Scene();
skyScene.fog=new FogExp2();
const {updateSky,fadeMapEdge}=createValleySky(skyScene);
const vegetationScene=new Scene(), vegetationView=createValleyVegetationView(vegetationScene,fadeMapEdge);
const cameraOverview=new PerspectiveCamera(46,16/9,.2,1800);
cameraOverview.position.set(-265,235,385);
cameraOverview.lookAt(0,8,-35);
cameraOverview.updateMatrixWorld();
const edgeShader={...ShaderLib.standard,uniforms:{}};
vegetationView.leaf.onBeforeCompile(edgeShader);
assert.equal(edgeShader.uniforms.valleyWind,vegetationView.wind);
assert.match(edgeShader.vertexShader,/valleyPosition=instanceMatrix\*valleyPosition/);
assert.match(edgeShader.fragmentShader,/#include <fog_fragment>\s+vec2 valleyEdge/);
assert.match(edgeShader.fragmentShader,/smoothstep\(410\.0,500\.0,valleyExtent\)/);
const skyUniforms=skyScene.children[0].children[0].material.uniforms;
assert.equal(edgeShader.uniforms.horizon,skyUniforms.horizon);
const ambient=new HemisphereLight(), directional=new DirectionalLight();
const clearNoon={light:1,hour:12,cloud:0};
updateSky(clearNoon,cameraOverview,ambient,directional,0);
const dayHorizon=edgeShader.uniforms.horizon.value.clone();
updateSky({...clearNoon,hour:0,light:0},cameraOverview,ambient,directional,0);
assert.ok(!dayHorizon.equals(edgeShader.uniforms.horizon.value));
assert.ok(skyScene.fog.color.equals(edgeShader.uniforms.horizon.value));
const viewFrustum=new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(cameraOverview.projectionMatrix,cameraOverview.matrixWorldInverse));
vegetationView.update(cameraOverview.position,viewFrustum,0);
const overviewPlants=vegetationView.stats();
const oldVegetation=valleyVegetation();
const oldPlantCount=oldVegetation.plants.length, oldTreeCount=oldVegetation.trees.length;
const oldGroups=[[new CylinderGeometry(.18,.27,4,7),oldTreeCount],[new IcosahedronGeometry(2.2,1),oldTreeCount],
  [new ConeGeometry(1.65,4.9,7),Math.ceil(oldTreeCount/3)],[new IcosahedronGeometry(.5),oldPlantCount],
  [new DodecahedronGeometry(1.2),Math.ceil(oldPlantCount/43)],[new IcosahedronGeometry(.21,1),Math.ceil(oldPlantCount/17)]];
const oldVegetationTriangles=oldGroups.reduce((count,[geometry,instances])=>{
  const triangles=(geometry.index?.count??geometry.attributes.position.count)/3;
  geometry.dispose();
  return count+triangles*instances;
},0);
assert.ok(overviewPlants.farVegetationTiles>0);
const maximumTerrainAndWater=(64*28*28+92*92)*2;
const sceneTriangleRatio=(overviewPlants.vegetationTriangles+maximumTerrainAndWater)/(oldVegetationTriangles+maximumTerrainAndWater);
assert.ok(sceneTriangleRatio<.75);
const overviewBufferBytes=vegetationScene.children.reduce((bytes,mesh)=>bytes+mesh.instanceMatrix.array.byteLength+mesh.instanceColor.array.byteLength,0);
const oldBufferBytes=oldGroups.reduce((sum,[,count])=>sum+count*(16+3)*4,0);
assert.ok(overviewBufferBytes<oldBufferBytes);
vegetationView.update(new Vector3(-60,4,65),{intersectsBox:()=>true},100);
assert.ok(vegetationView.stats().nearVegetationTiles>0);
vegetationView.update(cameraOverview.position,viewFrustum,200);
assert.equal(vegetationView.releaseDue(8200),true);
vegetationView.update(cameraOverview.position,viewFrustum,8200);
assert.equal(vegetationView.releaseDue(8200),false);
console.log('Overview geometry estimate:',oldVegetationTriangles,'→',overviewPlants.vegetationTriangles,
  'vegetation triangles;',oldBufferBytes,'→',overviewBufferBytes,'instancing bytes');

const particleScene=new Scene(), particleView=createPrecipitationView(particleScene);
const [rainMesh,snowMesh]=particleScene.children[0].children;
const seeds=rainMesh.geometry.getAttribute('seed');
const rainConditions={rain:true,snow:false,hail:false,precipitation:30,windX:1,windZ:0};
particleView.update(rainConditions,cameraOverview.position,.02,33,500,false);
assert.equal(rainMesh.geometry.drawRange.count,2);
assert.equal(particleView.count(),900);
particleView.update({...rainConditions,snow:true},cameraOverview.position,.02,33,500,true);
assert.equal(snowMesh.geometry.drawRange.count,1);
assert.equal(particleView.count(),450);
assert.equal(snowMesh.geometry.getAttribute('seed'),seeds);
assert.equal(seeds.version,0);
particleView.update({rain:false},cameraOverview.position,0,0,500,true);
assert.equal(particleView.count(),0);

const modelLoads=[], modelRetirements=[];
const modelPool=createModelPool(async key=>{modelLoads.push(key);return {key};},
  ({key})=>modelRetirements.push(key));
const firstLease=modelPool.acquire('shared'), secondLease=modelPool.acquire('shared');
assert.equal(await firstLease.ready,await secondLease.ready);
assert.deepEqual(modelLoads,['shared']);
firstLease.release();
assert.equal(modelPool.size,1);
secondLease.release();
secondLease.release();
assert.deepEqual(modelRetirements,['shared']);
const canceledLease=modelPool.acquire('canceled');
canceledLease.release();
await canceledLease.ready;
assert.equal(modelPool.size,0);
assert.deepEqual(modelRetirements,['shared','canceled']);

let checkpointVersion=1, finishWrite;
const checkpoints=[];
const checkpointsQueue=createSaveQueue(()=>new Promise(resolve=>{
  checkpoints.push(checkpointVersion);
  finishWrite=resolve;
}),()=>{});
checkpointsQueue.request();
for(checkpointVersion of [2,3,4])checkpointsQueue.request();
assert.deepEqual(checkpoints,[1]);
const initialDrain=checkpointsQueue.drain();
finishWrite();
await new Promise(resolve=>setImmediate(resolve));
assert.deepEqual(checkpoints,[1,4]);
finishWrite();
await initialDrain;

checkpointVersion=5;
checkpointsQueue.request();
const earlierWrite=finishWrite;
checkpointVersion=6;
checkpointsQueue.request();
const finalCheckpoint=checkpointsQueue.close();
assert.deepEqual(checkpoints,[1,4,5,6]);
assert.equal(checkpointsQueue.close(),finalCheckpoint);
checkpointsQueue.request();
earlierWrite();
finishWrite();
await Promise.all([checkpointsQueue.drain(),finalCheckpoint]);
assert.deepEqual(checkpoints,[1,4,5,6]);

let lockOwner=false;
const lockQueue=[];
const testLocks={request(name,{signal},open){
  assert.equal(name,'character-studio.valley');
  return new Promise((resolve,reject)=>{
    const cancel=()=>{
      const index=lockQueue.indexOf(acquire);
      if(index>=0)lockQueue.splice(index,1);
      reject(signal.reason);
    };
    const acquire=()=>{
      signal.removeEventListener('abort',cancel);
      lockOwner=true;
      Promise.resolve().then(open).then(resolve,reject).finally(()=>{
        lockOwner=false;
        lockQueue.shift()?.();
      });
    };
    if(lockOwner){
      signal.addEventListener('abort',cancel,{once:true});
      lockQueue.push(acquire);
    }else acquire();
  });
}};
const visits=[], firstVisit=new AbortController(), secondVisit=new AbortController();
const firstSession=runValleySession(testLocks,firstVisit.signal,()=>{visits.push('first');return true;});
const secondSession=runValleySession(testLocks,secondVisit.signal,()=>{visits.push('second');return true;});
await new Promise(resolve=>setImmediate(resolve));
assert.deepEqual(visits,['first']);
firstVisit.abort();
await firstSession;
await new Promise(resolve=>setImmediate(resolve));
assert.deepEqual(visits,['first','second']);
assert.equal(await runValleySession(testLocks,new AbortController().signal,()=>assert.fail('Concurrent save owner'),5),'busy');
secondVisit.abort();
await secondSession;
await runValleySession(testLocks,new AbortController().signal,()=>false);
await runValleySession(testLocks,new AbortController().signal,()=>{visits.push('retry');return false;});
assert.deepEqual(visits,['first','second','retry']);

const legacyJournal={events:Array.from({length:5000},(_,i)=>({id:'event-'+i})),conversations:[
  {id:'active',turns:[]},{id:'complete',turns:[],endedAt:2},
]};
assert.equal(restoreStoredJournal(legacyJournal,[],[]).state,legacyJournal);
const journalRows=new Map();
function persistJournal(checkpoint){
  for(const [[,kind,index],value] of checkpoint.writes)journalRows.set(kind+'/'+index,structuredClone(value));
}
function restoreCheckpoint(checkpoint){
  const rows=kind=>[...journalRows].filter(([key])=>key.startsWith(kind+'/')).sort(([a],[b])=>
    Number(a.split('/')[1])-Number(b.split('/')[1])).map(([,value])=>value);
  return restoreStoredJournal(structuredClone(checkpoint.main),rows('events'),rows('conversations'));
}
const migratedJournal=journalCheckpoint(legacyJournal);
persistJournal(migratedJournal);
assert.deepEqual(restoreCheckpoint(migratedJournal).state,legacyJournal);
assert.equal(journalCheckpoint(legacyJournal,migratedJournal.progress).writes.length,0);
legacyJournal.events.push({id:'latest-event'});
legacyJournal.conversations[0].endedAt=5;
const staged=journalCheckpoint(legacyJournal,migratedJournal.progress);
assert.equal(staged.writes.length,2);
assert.throws(()=>restoreCheckpoint(staged),/incomplete/);
const retried=journalCheckpoint(legacyJournal,migratedJournal.progress);
persistJournal(retried);
persistJournal(retried);
const reloaded=restoreCheckpoint(retried);
assert.deepEqual(reloaded.state,legacyJournal);
assert.equal(journalCheckpoint(reloaded.state,reloaded.progress).writes.length,0);

const journalIndexCheck=createJournalIndex(), indexedEntries=[];
const indexStart=Date.parse('2026-12-01T00:00:00Z');
for(let i=0;i<5000;i++)indexedEntries.push({actor:i%2?'ann':'lora',at:i*864,timestamp:indexStart+i*864000});
const indexDay='2027-01-10',indexZone='Asia/Hong_Kong';
const queryIndexed=()=>journalIndexCheck.range(indexedEntries,'ann',indexStart,indexZone,indexDay,indexDay,'events');
const queryExpected=()=>entriesOnJournalDays(indexedEntries.filter(entry=>entry.actor==='ann'),indexStart,indexZone,indexDay,indexDay);
assert.deepEqual(queryIndexed(),queryExpected());
indexedEntries.push({actor:'ann',at:0,timestamp:Date.parse(indexDay+'T03:00:00Z')});
assert.deepEqual(queryIndexed(),queryExpected());
assert.ok(journalIndexCheck.days(indexedEntries,'ann',indexStart,indexZone,'events').includes(indexDay));
assert.equal(canMove(499,0,501,0),false);
assert.ok(bridges.every(({x,z})=>surface(x,z).bridge&&!surface(x,z).swim));
const route=makeNavigator();
assert.ok(sites.every(site=>route(camp,site).length),'Every point of interest must be reachable from the camp');
const well=valleySites({campWellBuilt:true}).find(site=>site.feature==='well');
assert.equal(well.kind,'drink');
assert.ok(Math.hypot(well.x-camp.x,well.z-camp.z)<20);

const propsCatalog=[];
stockBuildings(propsCatalog);
assert.equal(new Set(propsCatalog.map(valleyPropStyle)).size,propsCatalog.length);
for(const site of sites.filter(item=>['forage','explore'].includes(item.kind))){
  const blueprint=propsCatalog.find(item=>item.id==='site:'+site.id);
  assert.equal(valleyPropStyle(site),valleyPropStyle(blueprint));
  assert.equal(valleyPropStyle({...blueprint,id:'build:test',blueprintId:blueprint.id}),valleyPropStyle(blueprint));
}
const propMaterials=valleyPropMaterials();
assert.ok(new Set(propMaterials.wood.map.image.data).size>15);
assert.notEqual(propMaterials.wood.map,propMaterials.stone.map);
assert.notEqual(propMaterials.canvas.map,propMaterials.stone.map);
const propSignature=style=>{
  const group=new Group();
  addDetailedProp(style,{x:0,z:0},(geometry,material,x,y,z)=>{
    const mesh=new Mesh(geometry,material);
    mesh.position.set(x,y,z);
    group.add(mesh);
    return mesh;
  },propMaterials);
  const size=new Box3().setFromObject(group).getSize(new Vector3());
  assert.ok(size.toArray().every(axis=>Number.isFinite(axis)&&axis>0));
  assert.ok(group.children.some(mesh=>mesh.material.map));
  return [group.children.length,...size.toArray().map(axis=>axis.toFixed(2))].join('/');
};
const detailedProps=['grove','meadow','orchard','shore','overlook','spring','bench','tree','pine','plant','flower','rock',
  'wood-pile','worksite','worksite-frame','planter','planter-ripe'];
assert.equal(new Set(detailedProps.map(propSignature)).size,detailedProps.length);

const world=newValley();
world.location={lat:-33.9,lon:151.2};
world.weather={timezone:'Australia/Sydney',sunrise:'2026-12-12T05:40',sunset:'2026-12-12T20:00',
  temperature_2m:26,precipitation:.25};
const climate=localClimate(world,new Date('2026-12-12T00:00:00Z'));
assert.equal(climate.clock,'11:00');
assert.equal(climate.season,'Summer');
assert.equal(climate.rain,true);
assert.equal(climate.night,false);
const sunriseSky=valleySkyCycle({...climate,hour:climate.sunrise});
const sunsetSky=valleySkyCycle({...climate,hour:climate.sunset});
assert.ok(sunriseSky.sun[0]>.99&&sunsetSky.sun[0]<-.99);
assert.ok(sunriseSky.twilight>.999&&sunsetSky.twilight>.999);
const clearNight={...climate,hour:0,light:0,moonPhase:.5,rain:false,cloud:0};
assert.ok(valleySkyCycle(clearNight).sun[1]<0);
assert.ok(valleySkyCycle(clearNight).moon[1]>0);
assert.equal(valleySkyCycle(clearNight).stars,1);
assert.equal(valleySkyCycle({...clearNight,cloud:100}).stars,0);
assert.equal(valleySkyCycle({...clearNight,polarDay:true}).twilight,0);
const thunderstorm=valleyWeather({weather_code:96,precipitation:1,interval:600,
  wind_speed_10m:23,wind_gusts_10m:51,wind_direction_10m:90},19);
assert.equal(thunderstorm.label,'Thunderstorm with hail');
assert.equal(thunderstorm.precipitation,6);
assert.equal(thunderstorm.windX,-1);
assert.equal(thunderstorm.gusts,51);
assert.ok(thunderstorm.hail&&thunderstorm.storm);
assert.equal(valleyWeather({weather_code:45},10).fog,true);
assert.equal(valleyWeather({weather_code:73},-2).snow,true);
assert.equal(valleyWeather({weather_code:51},10).label,'Drizzle');
assert.deepEqual([
  valleyWeatherIcon(thunderstorm),valleyWeatherIcon(valleyWeather({weather_code:45},10)),
  valleyWeatherIcon(valleyWeather({weather_code:73},-2)),valleyWeatherIcon(valleyWeather({weather_code:51},10)),
  valleyWeatherIcon({label:'Partly cloudy'}),valleyWeatherIcon({night:true}),valleyWeatherIcon({}),
],['storm','fog','snow','rain','cloud','sleep','wake']);
const stormSequence=createValleyStorm(()=>0);
assert.deepEqual(stormSequence(1,true),{flash:0,thunder:false});
assert.ok(stormSequence(1,true).flash>0);
assert.equal(stormSequence(1,true).thunder,false);
assert.equal(stormSequence(.5,true).thunder,true);
assert.deepEqual(stormSequence(3,false),{flash:0,thunder:false});
assert.deepEqual(valleyCalendar(Date.UTC(2026,11,10,14),climate),{number:2,date:'Dec 12, 2026'});
const timestamp=Date.UTC(2026,11,12);
assert.equal(journalAge({timestamp},0,timestamp+59999),'Just now');
assert.equal(journalAge({timestamp},0,timestamp+60000),'1 min ago');
assert.equal(journalAge({timestamp},0,timestamp+300000),'5 mins ago');
assert.equal(journalAge({timestamp},0,timestamp+3600000),'1 hour ago');
assert.equal(journalAge({timestamp},0,timestamp+7200000),'2 hours ago');
assert.equal(journalAge({timestamp},0,timestamp+86400000),'1 day ago');
assert.equal(journalAge({timestamp},0,timestamp+172800000),'2 days ago');
assert.equal(journalAge({at:65},260,timestamp),'3 mins ago');
const la='America/Los_Angeles';
const archiveStart=Date.parse('2026-03-05T08:00:00Z');
const historyRecords=[
  {text:'Legacy March 5 entry',at:120},
  {text:'After daylight saving starts',timestamp:Date.parse('2026-03-08T09:30:00Z')},
  {text:'One millisecond too early',timestamp:Date.parse('2026-03-06T07:59:59.999Z')},
  {text:'March 6 boundary',timestamp:Date.parse('2026-03-06T08:00:00Z')},
  {text:'Out-of-order March 8 entry',timestamp:Date.parse('2026-03-09T06:59:59.999Z')},
  {text:'March 9 boundary',timestamp:Date.parse('2026-03-09T07:00:00Z')},
  {text:'After the daylight saving jump',timestamp:Date.parse('2026-03-08T10:30:00Z')},
];
const selectDates=(start,end)=>entriesOnJournalDays(historyRecords,archiveStart,la,start,end).map(({entry})=>entry.text);
const historyToday=journalDay(Date.parse('2026-03-09T06:59:59.999Z'),la);
assert.equal(historyToday,'2026-03-08');
assert.equal(shiftJournalDay('2026-03-01',-2),'2026-02-27');
assert.deepEqual(selectDates(shiftJournalDay(historyToday,-2),historyToday),[
  'Out-of-order March 8 entry','After the daylight saving jump','After daylight saving starts','March 6 boundary',
]);
assert.deepEqual(selectDates('2026-03-05','2026-03-05'),['One millisecond too early','Legacy March 5 entry']);
assert.deepEqual(selectDates('2026-03-07','2026-03-07'),[]);
assert.equal(journalEntryTime(historyRecords[0],archiveStart),archiveStart+120000);
const annJournal={id:'ann',memory:[{id:'ann-memory'}],knowledge:{revisions:[{id:'ann-knowledge'}]}};
const loraJournal={id:'lora',memory:[{id:'lora-memory'}],knowledge:{revisions:[{id:'lora-knowledge'}]}};
const sharedEvents=[{actor:'ann',id:'ann-action'},{actor:'lora',id:'lora-action'},{actor:'kai',id:'kai-action'}];
const sharedWishes=[{actor:'ann',id:'ann-wish'},{actor:'lora',id:'lora-wish'}];
const sharedSpeech=[{speaker:'lora',listener:'ann',id:'ann-lora'},{speaker:'kai',listener:'lora',id:'lora-kai'}];
const ids=rows=>rows.map(row=>row.id);
for(const resident of [annJournal,loraJournal]){
  const {id}=resident;
  assert.deepEqual(ids(entriesForResident('memory',resident)),[id+'-memory']);
  assert.deepEqual(ids(entriesForResident('knowledge',resident)),[id+'-knowledge']);
  assert.deepEqual(ids(entriesForResident('events',resident,sharedEvents)),[id+'-action']);
  assert.deepEqual(ids(entriesForResident('wishes',resident,sharedWishes)),[id+'-wish']);
}
assert.deepEqual(ids(entriesForResident('conversations',annJournal,sharedSpeech)),['ann-lora']);
assert.deepEqual(ids(entriesForResident('conversations',loraJournal,sharedSpeech)),['ann-lora','lora-kai']);
assert.deepEqual(entriesForResident('events',null,sharedEvents),[]);
assert.deepEqual(lookInput(new Set(['KeyW','ArrowUp','ArrowRight']),{x:.6,y:0}),{x:1,y:-1});
assert.deepEqual(movementInput(new Set(['ArrowRight']),{x:0,y:0},0,false),{x:0,z:-0,run:false});
assert.equal(movementInput(new Set(),{x:0,y:-.5},0,false).z,-.5);
assert.ok(Math.abs(movementInput(new Set(['KeyW','KeyD']),{x:0,y:0},0,false).x-Math.SQRT1_2)<1e-9);

const stickBase=()=>{
  const handlers=new Map(), knob={offsetWidth:40,style:{}};
  let captured=null;
  return {handlers,knob,querySelector:()=>knob,getBoundingClientRect:()=>({left:0,top:0,width:100,height:100}),
    setPointerCapture:id=>{captured=id;},hasPointerCapture:id=>captured===id,releasePointerCapture:()=>{captured=null;},
    setAttribute(){},removeAttribute(){},addEventListener:(name,handler)=>handlers.set(name,handler)};
};
const leftBase=stickBase(),rightBase=stickBase();
const leftStick=bindValleyStick(leftBase,()=>true),rightStick=bindValleyStick(rightBase,()=>true);
const pointer=(pointerId,clientX,clientY)=>({pointerId,clientX,clientY,button:0,buttons:1,preventDefault(){}});
leftBase.handlers.get('pointerdown')(pointer(1,52,50));
assert.deepEqual(leftStick.axis,{x:0,y:0});
leftBase.handlers.get('pointermove')(pointer(1,50,35));
rightBase.handlers.get('pointerdown')(pointer(2,80,50));
assert.ok(Math.abs(leftStick.axis.y+(.5-.15)/.85)<1e-9);
assert.equal(rightStick.axis.x,1);
leftBase.handlers.get('pointercancel')(pointer(1,50,35));
assert.deepEqual(leftStick.axis,{x:0,y:0});
assert.equal(rightStick.axis.x,1);
rightBase.handlers.get('lostpointercapture')(pointer(2,80,50));
assert.deepEqual(rightStick.axis,{x:0,y:0});

const minimapInput=stickBase(), minimapMoves=[], minimapReleases=[];
const ignoreMinimapClick=bindMinimapDrag(minimapInput,event=>minimapMoves.push(event.clientX),
  event=>minimapReleases.push(event?.clientX??null));
const minimapPointer=(type,x,options={})=>minimapInput.handlers.get(type)({
  ...pointer(1,x,40), type,isPrimary:true,pointerType:'touch',...options,
});
minimapPointer('pointerdown',40);
minimapPointer('pointermove',43);
minimapPointer('pointerup',43);
assert.deepEqual(minimapReleases,[]);
assert.equal(ignoreMinimapClick({detail:1}),false);
minimapPointer('pointerdown',40);
minimapPointer('pointermove',56,{pointerId:2});
minimapPointer('pointermove',58);
minimapPointer('pointermove',62);
assert.deepEqual(minimapMoves,[58,62]);
assert.deepEqual(minimapReleases,[]);
minimapPointer('pointerup',66);
minimapPointer('lostpointercapture',66);
assert.deepEqual(minimapReleases,[66]);
assert.equal(ignoreMinimapClick({detail:0}),false);
assert.equal(ignoreMinimapClick({detail:1}),true);
minimapPointer('pointerdown',40);
minimapPointer('pointermove',62);
minimapPointer('pointercancel',62);
assert.deepEqual(minimapReleases,[66,null]);
minimapPointer('pointerdown',40,{pointerType:'mouse'});
minimapPointer('pointerup',52,{pointerType:'mouse'});
assert.equal(ignoreMinimapClick({detail:1}),false);
assert.deepEqual(minimapReleases,[66,null]);

const wellWorld=newValley();
wellWorld.campWellBuilt=true;
const thirsty=addResident(wellWorld,{id:'thirsty',name:'Thirsty resident'});
const visitor=addResident(wellWorld,{id:'visitor',name:'Nearby visitor'});
Object.assign(thirsty,{x:well.x,z:well.z});
Object.assign(visitor,{x:well.x+1,z:well.z});
thirsty.needs.thirst=80;
const wellSim=new ValleySimulation(wellWorld,route,null);
wellSim.takeControl(thirsty.id);
assert.equal(wellSim.playerAction(thirsty,climate),true);
assert.equal(thirsty.needs.thirst,8);
assert.equal(wellWorld.events.at(-1).text,'Drank water at Camp Well.');
assert.equal(thirsty.memory.at(-1).text,'I can get drinking water at Camp Well.');

const link={id:'link-camp-well',wishId:'water-wish',siteId:well.id};
const startingWellWorld=structuredClone(wellWorld);
assert.equal(applyWorldUpdates(wellWorld,{updates:[link]}),0);
assert.deepEqual(wellWorld,startingWellWorld);
const waterWish={id:'water-wish',actor:thirsty.id,text:'Could we have a well?',type:'food',grant:null};
const foodWish={id:'food-wish',actor:visitor.id,type:'food',grant:null};
wellWorld.wishes.push(waterWish,foodWish);
assert.equal(applyWorldUpdates(wellWorld,{updates:[{...link,siteId:'camp'}]}),0);
assert.equal(applyWorldUpdates(wellWorld,{updates:[link]}),1);
assert.equal(waterWish.grant,link.id);
assert.equal(waterWish.grantSiteId,well.id);
assert.ok(foodWish.grant===null&&wellWorld.grants.length===0);
assert.equal(wellSim.places.filter(site=>site.id===well.id).length,1);
assert.ok(!thirsty.memory.some(entry=>entry.kind==='wish-granted'));
wellSim.observe(thirsty,climate);
assert.ok(thirsty.memory.some(entry=>entry.wishId===waterWish.id&&entry.evidence==='Witnessed'));
const reloadedWellWorld=structuredClone(wellWorld);
assert.equal(applyWorldUpdates(reloadedWellWorld,{updates:[link,{...link,wishId:foodWish.id}]}),0);
assert.deepEqual(reloadedWellWorld,wellWorld);

const positionedThirsty={x:thirsty.x,z:thirsty.z,thirst:thirsty.needs.thirst};
assert.equal(wellSim.fastTravel({x:riverX(0),z:0}),false);
assert.equal(wellSim.fastTravel({x:501,z:0}),false);
assert.deepEqual({x:thirsty.x,z:thirsty.z,thirst:thirsty.needs.thirst},positionedThirsty);
assert.equal(wellSim.fastTravel(camp),true);
assert.deepEqual({x:thirsty.x,z:thirsty.z},camp);
assert.equal(thirsty.needs.thirst,positionedThirsty.thirst);
assert.equal(visitor.x,well.x+1);
wellSim.takeControl(null);
assert.equal(wellSim.fastTravel(well),false);

const motionWorld=newValley();
const walker=addResident(motionWorld,{id:'walker',name:'Walker'});
const motionSim=new ValleySimulation(motionWorld,route,null);
const still={x:0,z:0,run:false};
const forward={x:1,z:0,run:false};
motionSim.takeControl(walker.id);
motionSim.step(.1,climate,forward);
assert.equal(motionSim.poses.get(walker.id),'Walk in place');
const beforePartial=walker.x;
motionSim.step(.1,climate,{x:.5,z:0,run:false});
assert.ok(Math.abs(walker.x-beforePartial-.14)<1e-9);
const walkX=walker.x;
motionSim.step(.1,climate,{...forward,run:true});
assert.equal(motionSim.poses.get(walker.id),'Run in place');
assert.ok(walker.x-walkX>.4);
motionSim.step(.1,climate,still);
assert.equal(motionSim.poses.get(walker.id),'Idle');

assert.equal(motionSim.toggleSleep(walker),true);
motionSim.step(.1,climate,still);
assert.equal(motionSim.poses.get(walker.id),'Lie down');
for(let frame=0;frame<8;frame++)motionSim.step(.1,climate,still);
const sleepSave=structuredClone(motionWorld);
const resumed=sleepSave.residents[0];
const resumedSim=new ValleySimulation(sleepSave,route,null);
assert.equal(resumed.restPose.clip,'Lie down');
assert.equal(resumed.restPose.remaining,walker.restPose.remaining);
resumedSim.takeControl(resumed.id);
for(let frame=0;frame<20;frame++)resumedSim.step(.1,climate,still);
assert.equal(resumedSim.poses.get(resumed.id),'Sleep');
assert.ok(resumed.needs.fatigue<walker.needs.fatigue);
resumedSim.step(.1,climate,forward);
assert.equal(resumedSim.poses.get(resumed.id),'Get up');
assert.equal(resumed.x,walker.x);
for(let frame=0;frame<20;frame++)resumedSim.step(.1,climate,forward);
assert.equal(resumedSim.poses.get(resumed.id),'Walk in place');
assert.ok(resumed.x>walker.x);
assert.equal(resumedSim.toggleSleep(resumed),true);
for(let frame=0;frame<20;frame++)resumedSim.step(.1,climate,still);
assert.equal(resumedSim.toggleSleep(resumed),true);
resumedSim.step(.1,climate,still);
assert.equal(resumedSim.poses.get(resumed.id),'Get up');
assert.equal(resumedSim.fastTravel({x:riverX(0)-29,z:0}),true);
assert.equal(resumed.restPose,undefined);
for(let frame=0;frame<140&&!surface(resumed.x,resumed.z).swim;frame++)resumedSim.step(.1,climate,forward);
assert.equal(resumedSim.poses.get(resumed.id),'Swim breaststroke');
assert.equal(resumedSim.toggleSleep(resumed),false);
resumedSim.step(.1,climate,still);
assert.equal(resumedSim.poses.get(resumed.id),'Tread water');
for(let frame=0;frame<180&&surface(resumed.x,resumed.z).swim;frame++)resumedSim.step(.1,climate,forward);
assert.equal(resumedSim.poses.get(resumed.id),'Walk in place');

const urgentWorld=newValley();
const urgent=addResident(urgentWorld,{id:'urgent',name:'Thirsty hiker'});
const urgentSim=new ValleySimulation(urgentWorld,route,null);
const spring=sites.find(site=>site.id==='spring');
urgent.needs.thirst=78;
urgent.task={kind:'drink',site:spring,path:[spring],remaining:5};
urgentSim.step(.1,climate,still);
assert.equal(urgentSim.poses.get(urgent.id),'Run in place');
urgent.needs.fatigue=65;
urgentSim.step(.1,climate,still);
assert.equal(urgentSim.poses.get(urgent.id),'Walk in place');
urgent.task={kind:'rest',site:sites.find(site=>site.id==='camp'),path:[],remaining:.2};
urgentSim.step(.1,climate,still);
assert.equal(urgentSim.poses.get(urgent.id),'Lie down');
for(let frame=0;frame<18;frame++)urgentSim.step(.1,climate,still);
assert.equal(urgentSim.poses.get(urgent.id),'Sleep');
for(let frame=0;frame<3;frame++)urgentSim.step(.1,climate,still);
assert.equal(urgentSim.poses.get(urgent.id),'Get up');

for(let i=0;i<6;i++)assert.ok(addResident(world,{id:'resident-'+i,name:'Resident '+i,personality:i%2?'Curious':'Friendly'}));
assert.equal(addResident(world,{id:'resident-6'}),null);
assert.equal(addResident(world,{id:'resident-0'}),null);
const actor=world.residents[0];
const sim=new ValleySimulation(world,route,null);
actor.yaw=Math.PI/2;
world.residents[1].yaw=-Math.PI/2;
assert.ok(sim.spots(actor,climate).find(option=>option.kind==='talk').score>
  sim.spots(world.residents[1],climate).find(option=>option.kind==='talk').score);
sim.takeControl(actor.id);
const before=actor.x;
sim.step(.1,climate,{x:1,z:0,run:false});
assert.ok(actor.x>before);
assert.equal(actor.task,undefined);
assert.ok(world.residents[1].task);
sim.takeControl(null);
for(let i=0;i<5000;i++)sim.step(.1,climate,{});
assert.ok(world.events.some(event=>event.kind==='dialogue'));
assert.ok(world.events.some(event=>event.kind==='drink'&&event.text==='Drank water at Camp Spring.'));
if(!world.wishes.length){
  const tree=sim.places.find(site=>site.kind==='wish');
  Object.assign(actor,{x:tree.x,z:tree.z});
  sim.complete(actor,{kind:'wish',site:tree},climate);
}
assert.ok(world.wishes.length);

const wish=world.wishes[0];
Object.assign(actor,camp);
const updates={updates:[{id:'supply-test',wishId:wish.id,type:'spring',label:'New spring',x:actor.x,z:actor.z}]};
assert.equal(applyWorldUpdates(world,updates),1);
assert.equal(applyWorldUpdates(world,updates),0);
sim.step(.1,climate,{});
assert.ok(actor.memory.some(event=>event.kind==='discovery'));
changeOutfit(world,actor,{clothing:{top:'casual'}});
assert.notEqual(actor.outfit.clothing.top,actor.starting.clothing.top);
const saved=JSON.parse(JSON.stringify(world));
assert.deepEqual(saved.residents[0].task,world.residents[0].task);
assert.equal(saved.residents[0].outfit.clothing.top,'casual');
assert.equal(saved.wishes[0].grant,'supply-test');

const oldSave=structuredClone(world);
delete oldSave.campWellBuilt;
delete oldSave.starterLayout;
delete oldSave.starterMode;
oldSave.worldaQuota={dailySent:23};
assert.equal(restoreValley(oldSave).campWellBuilt,true);
const buildingLibrary=[];
captureBuildings(buildingLibrary,oldSave);
captureBuildings(buildingLibrary,oldSave);
const placedWater=buildingLibrary.find(build=>build.id==='grant:supply-test');
const wellBuild=buildingLibrary.find(build=>build.id==='camp-well');
assert.ok(placedWater&&wellBuild);
for(const label of ['Camp Tent','Bridge','Wish Tree','Camp Spring','Tree','Pine Tree','Plant','Flower','Rock']){
  assert.ok(buildingLibrary.some(build=>build.label===label),label);
}
const fresh=resetValley(oldSave);
assert.equal(valleySites(fresh).find(site=>site.id==='spring').label,'Camp Spring');
assert.equal(fresh.residents.length+fresh.events.length+fresh.grants.length+fresh.wishes.length,0);
assert.equal(fresh.worldaQuota.dailySent,23);
assert.deepEqual(fresh.location,oldSave.location);
assert.equal(applyWorldUpdates(fresh,updates),0);
placedWater.starter=wellBuild.starter=true;
initializeStarterLayout(oldSave,buildingLibrary);
assert.equal(oldSave.starterLayout.length,2);
assert.equal(oldSave.starterMode,false);
assert.ok(buildingLibrary.every(build=>!Object.hasOwn(build,'starter')));
const legacyLayout=structuredClone(oldSave.starterLayout);
initializeStarterLayout(oldSave,buildingLibrary);
assert.deepEqual(oldSave.starterLayout,legacyLayout);
const withStarters=resetValley(oldSave);
assert.equal(withStarters.campWellBuilt,true);
assert.equal(withStarters.grants.length,1);
assert.equal(placeBuilding(fresh,placedWater,{x:riverX(0),z:0}),false);
assert.equal(placeBuilding(fresh,placedWater,{x:-155,z:65}),true);
assert.equal(placeBuilding(fresh,placedWater,{x:-155,z:65}),false);
const catalogCount=buildingLibrary.length;
const bridge=buildingLibrary.find(build=>build.type==='bridge');
assert.equal(placeBuilding(fresh,bridge),true);
assert.equal(surface(bridge.x,bridge.z,bridgeCrossings(fresh)).bridge,true);
captureBuildings(buildingLibrary,fresh);
assert.equal(buildingLibrary.length,catalogCount);
fresh.wishes.push({id:'fresh-wish',actor:'resident',type:'spring',grant:null});
assert.equal(applyWorldUpdates(fresh,{updates:[{id:'fresh-well',wishId:'fresh-wish',siteId:'spring',feature:'well'}]}),1);
assert.equal(valleySites(fresh).find(site=>site.id==='spring').label,'Camp Well');

const starterWorld=newValley();
const benchBuild=buildingLibrary.find(build=>build.type==='bench');
assert.equal(placeBuilding(starterWorld,benchBuild,{x:-155,z:65}),true);
starterWorld.starterMode=true;
assert.equal(placeBuilding(starterWorld,benchBuild,{x:-165,z:65}),true);
assert.equal(placeBuilding(starterWorld,benchBuild,{x:-175,z:65}),true);
assert.equal(placeBuilding(starterWorld,wellBuild),true);
assert.equal(placeBuilding(starterWorld,benchBuild,{x:-175,z:65}),false);
assert.deepEqual(starterWorld.starterLayout.filter(build=>build.type==='bench').map(build=>build.x),[-165,-175]);
const starterSim=new ValleySimulation(starterWorld,route,null);
assert.ok(sites.filter(site=>site.id!=='spring').every(site=>!starterSim.removeBuilding(site.id)));
assert.equal(starterSim.removeBuilding('spring'),true);
assert.equal(starterSim.removeBuilding('spring'),false);
const firstBench=starterWorld.grants.find(site=>site.x===-165);
assert.equal(starterSim.removeBuilding(firstBench.id),true);
assert.equal(placeBuilding(starterWorld,benchBuild,{x:-165,z:65}),true);
assert.equal(starterWorld.starterLayout.length,3);
assert.equal(starterSim.removeBuilding(starterWorld.grants.find(site=>site.x===-165).id),true);
starterWorld.starterMode=false;
const restarted=resetValley(starterWorld);
assert.equal(restarted.starterMode,false);
assert.deepEqual(restarted.grants.map(site=>site.x),[-165,-175]);
assert.equal(restarted.campWellBuilt,true);
const secondBench=starterWorld.grants.find(site=>site.x===-175);
starterWorld.starterLayout=starterWorld.starterLayout.filter(site=>site.x!==-175);
assert.equal(starterSim.isCustomBuild(secondBench.id),true);
assert.deepEqual(resetValley(starterWorld).grants.map(site=>site.x),[-165]);

const wishWorld=newValley();
const ann=addResident(wishWorld,{id:'ann',name:'Ann'});
const neighbor=addResident(wishWorld,{id:'neighbor',name:'Neighbor'});
const wishSim=new ValleySimulation(wishWorld,route,null);
const foodRequest={id:'ann-food',actor:ann.id,type:'food',grant:null};
wishWorld.wishes.push(foodRequest);
const originalGrove=sites.find(site=>site.kind==='forage');
Object.assign(ann,{x:originalGrove.x,z:originalGrove.z,food:0});
wishSim.takeControl(ann.id);
assert.equal(wishSim.playerAction(ann,climate),true);
assert.equal(ann.food,1);
assert.equal(foodRequest.grant,null);

assert.equal(placeBuilding(wishWorld,{id:'grove',label:'West Bank Berry Grove',type:'food'},{x:-155,z:65}),true);
const grove=wishSim.places.find(site=>site.blueprintId==='grove');
for(const actor of [ann,neighbor])Object.assign(actor,{x:grove.x,z:grove.z,food:0});
wishSim.step(.1,climate,still);
assert.ok(ann.memory.some(entry=>entry.kind==='discovery'&&entry.grant===grove.id));
assert.equal(foodRequest.grant,null);
wishSim.complete(neighbor,{kind:'forage',site:grove},climate);
assert.equal(neighbor.food,1);
assert.equal(wishSim.playerAction(ann,climate),true);
assert.equal(ann.food,0);
assert.equal(foodRequest.grant,null);

const ripeAt=wishWorld.resources[grove.id];
wishWorld.elapsed=ripeAt;
ann.food=5;
assert.equal(wishSim.playerAction(ann,climate),true);
assert.equal(wishWorld.resources[grove.id],ripeAt);
assert.equal(foodRequest.grant,null);
ann.food=1;
assert.equal(wishSim.playerAction(ann,climate),true);
assert.equal(ann.food,2);
assert.equal(foodRequest.grantSiteId,grove.id);
assert.equal(ann.memory.filter(entry=>entry.kind==='wish-granted').length,1);
assert.equal(restoreValley(structuredClone(wishWorld)).wishes[0].grantSiteId,grove.id);

const secondFoodRequest={id:'ann-second-food',actor:ann.id,type:'food',grant:null};
wishWorld.wishes.push(secondFoodRequest);
wishWorld.elapsed=wishWorld.resources[grove.id];
assert.equal(wishSim.playerAction(ann,climate),true);
assert.equal(ann.food,3);
assert.equal(secondFoodRequest.grant,null);

for(const [type,label,x,need,wishType] of [
  ['spring','West Bank Spring',-165,'thirst','spring'],
  ['bench','West Bank Rest Bench',-175,'fatigue','bench'],
]){
  assert.equal(placeBuilding(wishWorld,{id:type,label,type},{x,z:65}),true);
  const source=wishSim.places.find(site=>site.label===label);
  const request={id:'ann-'+type,actor:ann.id,type:wishType,grant:null};
  wishWorld.wishes.push(request);
  Object.assign(ann,{x:source.x,z:source.z});
  ann.needs[need]=80;
  assert.equal(wishSim.playerAction(ann,climate),true);
  if(type==='bench')for(let tick=0;tick<25;tick++)wishSim.step(.1,climate,still);
  assert.ok(ann.needs[need]<80);
  assert.equal(request.grantSiteId,source.id);
}
assert.equal(ann.memory.filter(entry=>entry.kind==='wish-granted').length,3);
ann.task={kind:'forage',site:grove,path:[],remaining:1};
assert.equal(wishSim.removeBuilding(grove.id),true);
assert.equal(ann.task.site.id,grove.id);
assert.equal(wishWorld.resources[grove.id],undefined);
assert.ok(!restoreValley(structuredClone(wishWorld)).grants.some(site=>site.id===grove.id));
assert.equal(foodRequest.grantSiteLabel,grove.label);
assert.equal(wishSim.removeBuilding(grove.id),false);
assert.equal(wishSim.removeBuilding(originalGrove.id),false);
const placedBridge=fresh.grants.find(site=>site.type==='bridge');
const removalSim=new ValleySimulation(fresh,route,null);
assert.equal(removalSim.removeBuilding(placedBridge.id),true);
assert.equal(removalSim.crossings.length,bridges.length);
assert.equal(removalSim.removeBuilding('spring'),true);
assert.equal(removalSim.places.find(site=>site.id==='spring').label,'Camp Spring');
assert.equal(removalSim.removeBuilding('spring'),false);

const profileStorage=()=>{
  const values=new Map();
  return {getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
};
const sourceProfiles=profileStorage();
const [sourceAnn]=saveProfile(sourceProfiles,{name:'Ann',character:'field',personality:'Curious',notes:'Watch the trees.'});
const [spareProfile]=saveProfile(sourceProfiles,{name:'Dara',character:'field',personality:'Friendly'});
const backupWorld=structuredClone(wishWorld);
backupWorld.name='Fern Hollow';
backupWorld.residents[0].id=sourceAnn.id;
backupWorld.residents[0].task={kind:'rest',site:{label:'Camp Bench'},path:[],remaining:4};
for(const wish of backupWorld.wishes)Object.assign(wish,{actor:sourceAnn.id,name:'Ann',text:'A wish for '+wish.type+'.'});
backupWorld.location=world.location;
backupWorld.weather=world.weather;
backupWorld.worldaQuota={dailySent:55};
const backupBuilds=[];
captureBuildings(backupBuilds,backupWorld);
backupWorld.starterLayout=structuredClone(starterWorld.starterLayout);
const archive=createValleyBackup(backupWorld,backupBuilds,readProfiles(sourceProfiles),timestamp);
const restoredBackup=parseValleyBackup(JSON.stringify(archive));
assert.deepEqual(restoredBackup,JSON.parse(JSON.stringify(archive)));
assert.equal(restoredBackup.world.worldaQuota,undefined);
assert.equal(restoredBackup.world.name,'Fern Hollow');
assert.equal(resetValley(restoredBackup.world).name,'Fern Hollow');
assert.equal(backupWorld.worldaQuota.dailySent,55);
assert.equal(resetValley(backupWorld).residents.length,0);
assert.ok(restoredBackup.world.wishes.some(wish=>wish.grant));
assert.equal(restoredBackup.world.residents[0].task.remaining,4);
assert.equal(restoredBackup.profiles.length,2);
assert.deepEqual(resetValley(restoredBackup.world).grants.map(site=>site.x),[-165]);
const legacyArchive=structuredClone(archive);
delete legacyArchive.world.starterLayout;
delete legacyArchive.world.starterMode;
legacyArchive.buildings.find(build=>build.type==='bench').starter=true;
const migratedBackup=parseValleyBackup(JSON.stringify(legacyArchive));
assert.equal(migratedBackup.world.starterLayout.length,1);
assert.deepEqual(parseValleyBackup(JSON.stringify(migratedBackup)),migratedBackup);
assert.throws(()=>parseValleyBackup('not json'),/valid Valley backup/);
assert.throws(()=>parseValleyBackup(JSON.stringify({...archive,version:99})),/version/);
assert.throws(()=>parseValleyBackup(JSON.stringify({...archive,world:{...archive.world,residents:[null]}})),/invalid/);
assert.throws(()=>parseValleyBackup(JSON.stringify({...archive,profiles:[sourceAnn,sourceAnn]})),/invalid/);

const destinationProfiles=profileStorage();
let pendingProfiles=[sourceAnn];
let rejectCleanup=false;
const restoreStore={readPendingProfiles:async()=>pendingProfiles,clearPendingProfiles:async()=>{
  if(rejectCleanup)throw Error('Interrupted after merging');
  pendingProfiles=undefined;
}};
assert.equal(await finishBackupProfiles(restoreStore,destinationProfiles),1);
saveProfile(destinationProfiles,{...sourceAnn,name:'Ann edited locally'});
pendingProfiles=restoredBackup.profiles;
await assert.rejects(finishBackupProfiles(restoreStore,{
  getItem:destinationProfiles.getItem,setItem(){throw Error('Storage is full');},
}),/Storage is full/);
assert.deepEqual(pendingProfiles,restoredBackup.profiles);
rejectCleanup=true;
await assert.rejects(finishBackupProfiles(restoreStore,destinationProfiles),/Interrupted/);
rejectCleanup=false;
assert.equal(await finishBackupProfiles(restoreStore,destinationProfiles),0);
assert.equal(await finishBackupProfiles(restoreStore,destinationProfiles),null);
assert.deepEqual(readProfiles(destinationProfiles).map(({id,name})=>[id,name]),
  [[sourceAnn.id,'Ann edited locally'],[spareProfile.id,'Dara']]);

const routineWorld=newValley();
const resident=addResident(routineWorld,{id:'routine',name:'Routine resident'});
Object.assign(resident,camp);
const routine=new ValleySimulation(routineWorld,route,null);
for(const [hour,meal] of [[8,'breakfast'],[13,'lunch'],[19,'dinner']]){
  delete resident.task;
  resident.food=2;
  for(let tick=0;tick<100;tick++)routine.step(.1,{...climate,hour},{});
  assert.equal(resident.food,1);
  assert.equal(routineWorld.events.filter(entry=>entry.text==='Ate '+meal+'.').length,1);
}
delete resident.task;
Object.assign(resident,camp);
for(let tick=0;tick<25;tick++)routine.step(.1,{...climate,hour:22,night:true},{});
assert.equal(routine.poses.get(resident.id),'Sleep');
routine.step(.1,{...climate,hour:7,night:false},{});
assert.equal(routine.poses.get(resident.id),'Get up');
assert.ok(routineWorld.events.some(entry=>entry.text==='Woke up in the morning.'));
assert.equal(routineWorld.events.filter(entry=>entry.kind==='sleep').length,1);

const scene=new Scene();
const group=new Group();
group.userData.mapLabel='Camp Well';
group.userData.mapSiteId='spring';
const stone=new Mesh(new BoxGeometry(1,1,1),new MeshBasicMaterial());
group.position.z=-3;
group.add(stone);
const ground=new Mesh(new BoxGeometry(2,2,1),new MeshBasicMaterial());
ground.position.z=-6;
ground.userData.mapLabel='Terrain';
scene.add(ground,group);
scene.updateMatrixWorld(true);
const ray=new Raycaster(new Vector3(),new Vector3(0,0,-1));
assert.deepEqual(inspectMap(ray,scene),{label:'Camp Well',siteId:'spring'});
stone.visible=false;
assert.equal(inspectMap(ray,scene).label,'Terrain');
ray.ray.direction.set(1,0,0);
assert.equal(inspectMap(ray,scene),null);

const gestures=new Map(), picks=[], doubles=[];
bindMapInspection({addEventListener:(name,handler)=>gestures.set(name,handler)},
  (x,y)=>{picks.push([x,y]);return {label:'Rest Bench',siteId:x<40?'bench-a':'bench-b'};},
  (target,x,y,double)=>{if(double)doubles.push(target.siteId);});
const tap={target:{tagName:'CANVAS'},isPrimary:true,button:0,pointerId:1,clientX:30,clientY:40};
gestures.get('pointerdown')(tap);
gestures.get('pointerup')(tap);
gestures.get('pointerdown')({...tap,pointerType:'touch'});
gestures.get('pointerup')({...tap,pointerType:'touch'});
gestures.get('pointerdown')(tap);
gestures.get('pointermove')({...tap,clientX:55});
gestures.get('pointerup')({...tap,clientX:55});
gestures.get('pointerdown')(tap);
gestures.get('pointerdown')({...tap,pointerId:2,isPrimary:false});
gestures.get('pointerup')(tap);
assert.deepEqual(picks,[[30,40],[30,40]]);
for(const pointerType of ['mouse','touch']){
  for(const timeStamp of [1000,1250]){
    const event={...tap,pointerType,timeStamp};
    gestures.get('pointerdown')(event);
    gestures.get('pointerup')(event);
  }
}
for(const [clientX,timeStamp] of [[36,2000],[44,2160],[44,2800]]){
  const event={...tap,pointerType:'touch',clientX,timeStamp};
  gestures.get('pointerdown')(event);
  gestures.get('pointerup')(event);
}
assert.deepEqual(doubles,['bench-a','bench-a']);

const bindResidentGesture=createResidentFollowGesture(), followed=[];
function residentTarget(name){
  const handlers=new Map();
  bindResidentGesture({addEventListener:(type,handler)=>handlers.set(type,handler)},()=>followed.push(name));
  return (type,timeStamp,options={})=>handlers.get(type)({timeStamp,pointerType:'touch',pointerId:1,isPrimary:true,
    button:0,clientX:10,clientY:20,preventDefault(){},...options});
}
const annTap=residentTarget('Ann'), loraTap=residentTarget('Lora');
function touchResident(target,time){target('pointerdown',time);target('pointerup',time+30);}
touchResident(annTap,1000);
assert.deepEqual(followed,[]);
touchResident(annTap,1250);
annTap('dblclick',1290);
assert.deepEqual(followed,['Ann']);
touchResident(annTap,2000);
touchResident(loraTap,2200);
assert.deepEqual(followed,['Ann']);
loraTap('pointerdown',2300);
loraTap('pointermove',2350,{clientX:40});
loraTap('pointerup',2400,{clientX:40});
touchResident(loraTap,2450);
loraTap('pointerdown',2650);
loraTap('pointercancel',2700);
touchResident(loraTap,2750);
assert.deepEqual(followed,['Ann']);
touchResident(loraTap,3000);
loraTap('dblclick',3100,{sourceCapabilities:{firesTouchEvents:true}});
annTap('dblclick',4000,{pointerType:'mouse'});
assert.deepEqual(followed,['Ann','Lora','Ann']);

const railChildren=['residents'], mounted=[];
const responsiveControls=['journals','history','tools'].map(name=>{
  const button={name,ownerDocument:{createComment:()=>({after:control=>mounted.push(control)})},before(){}};
  return button;
});
const placeResponsive=mountPanelControls({append:control=>railChildren.push(control.name)},responsiveControls);
placeResponsive(false);
placeResponsive(true);
placeResponsive(true);
assert.deepEqual(railChildren,['residents','journals','history','tools']);
placeResponsive(false);
placeResponsive(false);
assert.deepEqual(mounted,responsiveControls);

const decisionWorld=newValley();
const decisionActor=addResident(decisionWorld,{id:'agent',name:'Kai',personality:'Curious',notes:'Ask one focused question.'});
const decisionSim=new ValleySimulation(decisionWorld,route,async text=>{
  const prompt=JSON.parse(text);
  assert.equal(prompt.personality,'Ask one focused question.');
  return {option:'spring',reason:'I will refill my water.'};
});
decisionSim.step(.1,climate,{});
await new Promise(resolve=>setImmediate(resolve));
assert.equal(decisionActor.task.id,'spring');
assert.ok(decisionActor.memory.some(event=>event.kind==='decision'));
assert.ok(!decisionWorld.events.some(event=>event.kind==='decision'));

const reflectionWorld=newValley();
const thinker=addResident(reflectionWorld,{id:'thinker',name:'Ann'});
let reflectionCalls=0;
const reflectSim=new ValleySimulation(reflectionWorld,route,async prompt=>{
  reflectionCalls++;
  assert.ok(JSON.parse(prompt).options.some(option=>option.id==='reflect'));
  return {option:'reflect',reason:'I could look for berries later.',say:'This should stay unspoken.'};
});
reflectSim.step(.1,climate,still);
await new Promise(resolve=>setImmediate(resolve));
assert.equal(thinker.memory.at(-1).label,'Thought');
assert.equal(thinker.memory.at(-1).text,'I could look for berries later.');
assert.deepEqual(reflectionWorld.events.map(event=>event.kind),['arrival']);
assert.equal(thinker.task,undefined);
assert.ok(Math.abs(thinker.reflectUntil-reflectionWorld.elapsed-12)<1e-8);
reflectSim.step(1,climate,still);
assert.equal(thinker.task,undefined);
thinker.needs.thirst=75;
reflectSim.step(.1,climate,still);
assert.equal(thinker.task.kind,'drink');
assert.equal(thinker.reflectUntil,undefined);
assert.equal(reflectionCalls,1);
assert.deepEqual(reflectionWorld.events.map(event=>event.kind),['arrival']);
reflectSim.takeControl(thinker.id);
for(let tick=0;tick<32;tick++)reflectSim.step(.1,climate,forward);
reflectSim.step(.1,climate,still);
assert.equal(reflectionWorld.events.filter(event=>event.kind==='movement').length,1);
assert.ok(!thinker.memory.some(entry=>entry.kind==='movement'));

const bright={...climate,rain:false,night:false,light:1};
const learningWorld=newValley();
const student=addResident(learningWorld,{id:'student',name:'Ann'});
const witness=addResident(learningWorld,{id:'witness',name:'Kai'});
const absent=addResident(learningWorld,{id:'absent',name:'Dara'});
const learningSim=new ValleySimulation(learningWorld,route,null);
Object.assign(witness,{x:-60,z:65,yaw:0});
const clearSight=makeValleySight(learningWorld,bridges);
const north={x:-60,z:83};
assert.equal(clearSight(witness,north,bright),true);
assert.equal(clearSight({...witness,yaw:Math.PI},north,bright),false);
assert.equal(clearSight(witness,north,{...bright,night:true}),false);
assert.equal(clearSight(witness,{x:-60,z:96},{...bright,rain:true}),false);
assert.equal(clearSight({...witness,restPose:{clip:'Sleep'}},north,bright),false);
assert.equal(clearSight({...witness,x:-375,z:-205,yaw:Math.PI/2},{x:-325,z:-205},bright),false);
const blockedWorld=newValley();
assert.ok(placeBuilding(blockedWorld,{id:'tent',type:'tent',label:'Tent'},{x:-60,z:72}));
assert.equal(makeValleySight(blockedWorld,bridges)(witness,north,bright),false);

Object.assign(absent,{x:-60,z:105,yaw:0});
assert.ok(placeBuilding(learningWorld,{id:'berries',type:'food',label:'Near Grove'},{x:-60,z:78}));
assert.ok(placeBuilding(learningWorld,{id:'berries',type:'food',label:'Other Grove'},{x:-65,z:78}));
const [nearGrove,otherGrove]=learningSim.places.filter(site=>site.blueprintId==='berries');
assert.equal(learningSim.spots(absent,bright).some(option=>option.id===nearGrove.id),false);
Object.assign(student,{x:nearGrove.x,z:nearGrove.z,yaw:-Math.PI/2,food:0});
learningSim.observe(student,bright);
assert.ok(learningSim.spots(student,bright).some(option=>option.id===nearGrove.id));
learningWorld.resources[nearGrove.id]=50;
learningSim.complete(student,{kind:'forage',site:nearGrove},bright);
assert.equal(student.food,0);
const failedMemory=student.knowledge.places.find(place=>place.id===nearGrove.id);
assert.equal(failedMemory.evidence,'Experienced');
assert.equal(failedMemory.outcomes.at(-1).success,false);
assert.ok(!witness.memory.some(entry=>entry.kind==='observed'));
const choices=learningSim.spots(student,bright);
assert.ok(!choices.some(option=>option.id===nearGrove.id));
const fallback=choices.find(option=>option.id===otherGrove.id);
assert.match(fallback.strategy,/after finding Near Grove empty/);
assert.equal(learningSim.start(student,[fallback]),true);
assert.ok(student.memory.some(entry=>entry.kind==='strategy'&&entry.evidence==='Experienced'));

Object.assign(student,{x:otherGrove.x,z:otherGrove.z});
learningSim.complete(student,student.task,bright);
assert.equal(student.food,1);
assert.ok(witness.memory.some(entry=>entry.kind==='observed'&&entry.evidence==='Witnessed'));
assert.ok(!absent.memory.some(entry=>entry.kind==='observed'));
assert.equal(witness.knowledge.places.find(place=>place.id===otherGrove.id).outcomes.length,0);

learnPlace(learningWorld,absent,otherGrove,'Heard',witness);
assert.equal(residentKnowledge(absent).places.find(place=>place.id===otherGrove.id).evidence,'Heard');
assert.ok(absent.memory.some(entry=>entry.evidence==='Heard'&&entry.source===witness.id));
learningWorld.elapsed=80;
Object.assign(absent,{x:otherGrove.x,z:otherGrove.z});
learningSim.complete(absent,{kind:'forage',site:otherGrove},bright);
assert.equal(residentKnowledge(absent).places.find(place=>place.id===otherGrove.id).evidence,'Experienced');
assert.ok(learningSim.removeBuilding(otherGrove.id));
Object.assign(witness,{x:-60,z:65,yaw:Math.PI});
assert.equal(learningSim.spots(witness,bright).some(option=>option.id===otherGrove.id),true);
witness.yaw=0;
learningWorld.elapsed++;
assert.equal(learningSim.spots(witness,bright).some(option=>option.id===otherGrove.id),false);

Object.assign(student,{x:nearGrove.x,z:nearGrove.z,food:0});
learningSim.complete(student,{kind:'forage',site:nearGrove},bright);
assert.equal(failedMemory.outcomes.at(-1).success,true);
const restoredLearning=parseValleyBackup(JSON.stringify(createValleyBackup(learningWorld,[],[]))).world;
const resumedLearner=restoredLearning.residents.find(actor=>actor.id===student.id);
assert.deepEqual(resumedLearner.knowledge,JSON.parse(JSON.stringify(student.knowledge)));
const resumedLearningSim=new ValleySimulation(restoredLearning,route,null);
assert.equal(resumedLearningSim.ask,null);
assert.ok(resumedLearningSim.spots(resumedLearner,bright).some(option=>option.id===nearGrove.id));
for(let attempt=0;attempt<3;attempt++){
  learningWorld.elapsed+=90;
  student.food=0;
  learningSim.complete(student,{kind:'forage',site:nearGrove},bright);
}
assert.ok(failedMemory.outcomes.filter(outcome=>outcome.success).length>=3);
assert.match(learningSim.spots(student,bright).find(option=>option.id===nearGrove.id).strategy,/worked for me before/);

const skillWorld=newValley();
const skilled=addResident(skillWorld,{id:'skilled',name:'Ann'});
const apprentice=addResident(skillWorld,{id:'apprentice',name:'Lora'});
const skillSim=new ValleySimulation(skillWorld,route,null);
const practice=(skill,context,technique=false)=>{
  const event=recordActivity(skillWorld,skilled,'practice','Completed '+skill+' practice.');
  assert.equal(recordSkillSuccess(skillWorld,skilled,skill,event,context,technique),true);
  assert.equal(recordSkillSuccess(skillWorld,skilled,skill,event,context,technique),false);
  assert.equal(recordSkillSuccess(skillWorld,apprentice,skill,event,context,technique),false);
};
for(let i=0;i<12;i++)practice('foraging','same grove');
assert.equal(skillProgress(skilled,'foraging').level,1);
practice('foraging','second grove');
assert.equal(skillProgress(skilled,'foraging').level,2);
practice('foraging','second grove',true);
practice('foraging','third grove',true);
assert.equal(skillProgress(skilled,'foraging').level,4);
assert.deepEqual(skilled.skills.milestones.map(entry=>entry.status),['Introduced','Practiced','Proficient','Mastered']);

for(const [x,label] of [[-155,'Near Fern Grove'],[-165,'Reserve Fern Grove']]){
  assert.ok(placeBuilding(skillWorld,{id:'fern',label,type:'food'},{x,z:65}));
}
const [nearFern,reserveFern]=skillSim.places.filter(site=>site.blueprintId==='fern');
for(const grove of [nearFern,reserveFern])learnPlace(skillWorld,skilled,grove,'Witnessed');
Object.assign(skilled,{x:nearFern.x,z:nearFern.z,food:0});
skilled.needs.hunger=45;
const inspection=skillSim.decisionOptions(skilled,bright).find(option=>option.id==='skill:inspect:'+nearFern.id);
assert.ok(inspection);
assert.equal(skillSim.start(skilled,[inspection]),true);
skillWorld.resources[nearFern.id]=skillWorld.elapsed+100;
const inspectionTask=skilled.task;
skillSim.advanceTask(skilled,inspectionTask,bright,4);
assert.equal(skilled.skillPlan.result,'empty');
assert.equal(skillSim.continueSkillPlan(skilled),true);
assert.equal(skilled.task.site.id,reserveFern.id);
assert.equal(skilled.task.skillPractice,true);
const skillSnapshot=parseValleyBackup(JSON.stringify(createValleyBackup(skillWorld,[],[]))).world;
assert.deepEqual(skillSnapshot.residents[0].skills,JSON.parse(JSON.stringify(skilled.skills)));
assert.equal(skillSnapshot.residents[0].task.site.id,reserveFern.id);
skilled.needs.thirst=85;
skillSim.step(.1,bright,still);
assert.equal(skilled.skillPlan,undefined);
assert.notEqual(skilled.task?.site.id,reserveFern.id);

const trip={site:{id:'spring',x:-60,z:56},startedAt:1,arrivedAt:7,
  skillTrip:{origin:{x:-60,z:70},path:[{x:-60,z:63},{x:-60,z:56}]}};
for(let i=0;i<2;i++)practice('wayfinding','a different route');
recordRoute(skillWorld,skilled,trip,recordActivity(skillWorld,skilled,'travel','Reached the spring.'),bright);
assert.equal(skillProgress(skilled,'wayfinding').level,2);
Object.assign(skilled,trip.skillTrip.origin);
assert.deepEqual(recallRoute(skilled,trip.site,trip.skillTrip.path,()=>true,bright),trip.skillTrip.path);
assert.equal(recallRoute(skilled,trip.site,trip.skillTrip.path,()=>false,bright),null);
assert.equal(recallRoute(skilled,trip.site,trip.skillTrip.path,()=>true,{...bright,rain:true}),null);
for(let i=0;i<4;i++)practice('wayfinding','short route '+i%2,i<2);
assert.equal(skillProgress(skilled,'wayfinding').level,3);
const foodStop={id:nearFern.id,site:{...nearFern,evidence:'Experienced'},kind:'forage',score:49};
const waterStop={id:'spring',site:{...trip.site,label:'Spring',evidence:'Witnessed'},kind:'drink',score:37};
Object.assign(skilled,{x:-100,z:65});
Object.assign(skilled.needs,{hunger:43,thirst:40,fatigue:13});
const routesWithStops=skillOptions(skilled,[foodStop,waterStop]);
assert.ok(routesWithStops.some(plan=>plan.steps.at(-1).kind==='drink'&&plan.steps.length===3));
assert.ok(routesWithStops.some(plan=>plan.id.startsWith('skill:combined:')&&plan.steps.length===2));

for(let i=0;i<12;i++)practice('cooperation','partner '+i%3,i>=5);
assert.equal(skillProgress(skilled,'cooperation').level,4);
Object.assign(skilled,camp);
Object.assign(apprentice,{x:camp.x,z:camp.z+2});
Object.assign(skilled.needs,{hunger:45,thirst:28,fatigue:18});
assert.ok(skillSim.dialogue.start(skilled,apprentice,bright));
assert.equal(skillWorld.conversations.at(-1).turns[0].taughtSkill,'foraging');
assert.equal(skillProgress(apprentice,'foraging').level,1);
assert.equal(skillProgress(apprentice,'foraging').successes,0);
const teachingTurn=skillWorld.conversations.at(-1).turns[0];
skillSim.dialogue.finish(skillWorld.conversations.at(-1),'Interrupted');
Object.assign(apprentice,{x:nearFern.x,z:nearFern.z,food:0});
learnPlace(skillWorld,apprentice,nearFern,'Witnessed');
skillWorld.resources[nearFern.id]=skillWorld.elapsed;
const taughtInspection=skillSim.decisionOptions(apprentice,bright).find(option=>option.id==='skill:inspect:'+nearFern.id);
assert.equal(taughtInspection.steps.find(step=>step.when==='ripe').skillTipId,teachingTurn.id);
assert.equal(skillSim.start(apprentice,[taughtInspection]),true);
skillSim.advanceTask(apprentice,apprentice.task,bright,4);
assert.equal(skillSim.continueSkillPlan(apprentice),true);
skillSim.advanceTask(apprentice,apprentice.task,bright,9);
assert.equal(skillProgress(apprentice,'foraging').successes,1);
assert.equal(relationshipTrust(apprentice,skilled.id,'foraging'),1);
assert.ok(apprentice.skills.tracks.foraging.tip.appliedActivityId);
assert.equal(relationshipTrust(skilled,apprentice.id,'foraging'),0);
skillWorld.elapsed+=95;
Object.assign(skilled,camp);
Object.assign(apprentice,{x:camp.x,z:camp.z+2});
assert.ok(skillSim.dialogue.start(skilled,apprentice,bright));
const routeLesson=skillWorld.conversations.at(-1);
assert.equal(routeLesson.turns[0].taughtSkill,'wayfinding');
skillSim.dialogue.finish(routeLesson,'Interrupted');
assert.equal(relationshipTrust(apprentice,skilled.id,'wayfinding'),0);
recordRoute(skillWorld,apprentice,trip,recordActivity(skillWorld,apprentice,'travel','Reached the spring.'),bright);
assert.equal(skillProgress(apprentice,'wayfinding').level,1);
assert.deepEqual(recallRoute({...apprentice,...trip.skillTrip.origin},trip.site,trip.skillTrip.path,()=>true,bright),trip.skillTrip.path);
recordRoute(skillWorld,apprentice,{...trip,routeRecalled:true},
  recordActivity(skillWorld,apprentice,'travel','Reached the spring by the familiar route.'),bright);
assert.equal(relationshipTrust(apprentice,skilled.id,'wayfinding'),1);
assert.equal(resetValley(skillWorld).residents.length,0);

const craftWorld=newValley();
const planterBuilder=addResident(craftWorld,{id:'builder',name:'Ann'});
const woodSeeker=addResident(craftWorld,{id:'wood-seeker',name:'Lora'});
const craftSim=new ValleySimulation(craftWorld,route,null);
const berries=craftSim.places.find(site=>site.id==='grove');
for(let i=0;i<3;i++)recordSkillSuccess(craftWorld,planterBuilder,'foraging',
  recordActivity(craftWorld,planterBuilder,'forage','Gathered berries.'),'grove '+i%2);
Object.assign(planterBuilder,{x:berries.x,z:berries.z,food:0});
craftWorld.resources[berries.id]=100;
for(let i=0;i<2;i++)craftSim.complete(planterBuilder,{kind:'forage',site:berries},bright);
learnPlace(craftWorld,planterBuilder,campWood,'Witnessed');
Object.assign(planterBuilder,camp);
assert.equal(craftSim.startCrafting(planterBuilder,bright),true);
const [plot]=craftWorld.projects;
assert.equal(plot.builderId,planterBuilder.id);
assert.equal(reservePlanter(craftWorld,woodSeeker,plot),null);
assert.equal(placeBuilding(craftWorld,planterBlueprint,plot),false);
assert.equal(craftSim.removeBuilding(campWood.id),false);
assert.equal(planterBuilder.task.kind,'gather');
for(const resident of [planterBuilder,woodSeeker]){
  Object.assign(resident,{x:campWood.x,z:campWood.z});
  craftSim.complete(resident,{kind:'gather',site:campWood},bright);
}
assert.equal(planterBuilder.craftMaterials.wood,1);
assert.equal(woodSeeker.craftMaterials.wood,0);
craftWorld.elapsed=craftWorld.woodReadyAt;
craftSim.complete(planterBuilder,{kind:'gather',site:campWood},bright);
assert.equal(planterBuilder.craftMaterials.wood,2);
craftWorld.elapsed=craftWorld.resources[berries.id];
Object.assign(planterBuilder,{x:berries.x,z:berries.z});
craftSim.complete(planterBuilder,{kind:'forage',site:berries},bright);
assert.equal(planterBuilder.craftMaterials.seeds,1);

Object.assign(planterBuilder,{x:plot.x,z:plot.z});
assert.equal(craftSim.startCrafting(planterBuilder,bright),true);
assert.equal(planterBuilder.task.kind,'deliver');
craftSim.advanceTask(planterBuilder,planterBuilder.task,bright,3);
assert.deepEqual(plot.materials,{wood:2,seeds:1});
assert.deepEqual(planterBuilder.craftMaterials,{wood:0,seeds:0});
assert.equal(craftSim.startCrafting(planterBuilder,bright),true);
craftSim.advanceTask(planterBuilder,planterBuilder.task,bright,6);
assert.equal(plot.work,6);
planterBuilder.needs.hunger=80;
craftSim.step(.1,bright,still);
assert.equal(plot.work,6);
assert.notEqual(planterBuilder.task?.kind,'construct');
planterBuilder.needs.hunger=35;
assert.equal(craftSim.startCrafting(planterBuilder,bright),true);

const restoredCraft=parseValleyBackup(JSON.stringify(createValleyBackup(craftWorld,[],[]))).world;
const restoredCraftSim=new ValleySimulation(restoredCraft,route,null);
const [restoredBuilder,restoredWoodSeeker]=restoredCraft.residents;
const [restoredPlot]=restoredCraft.projects;
assert.equal(restoredPlot.work,6);
assert.equal(restoredBuilder.task.kind,'construct');
const canceledCraft=structuredClone(restoredCraft);
const canceledSim=new ValleySimulation(canceledCraft,route,null);
assert.equal(canceledSim.removeBuilding(restoredPlot.id),true);
assert.equal(canceledSim.removeBuilding(restoredPlot.id),false);
assert.deepEqual(canceledCraft.residents[0].craftMaterials,{wood:2,seeds:1});
assert.equal(canceledCraft.residents[0].task,undefined);

const planterWish={id:'plant-wish',actor:restoredBuilder.id,name:restoredBuilder.name,type:'food',text:'Another food source, please.',grant:null};
restoredCraft.wishes.push(planterWish);
restoredCraft.starterMode=true;
restoredCraftSim.advanceTask(restoredBuilder,restoredBuilder.task,bright,6);
assert.equal(restoredPlot.work,12);
assert.equal(restoredCraftSim.startCrafting(restoredBuilder,bright),false);
restoredCraft.elapsed=restoredPlot.resumeAt;
assert.equal(restoredCraftSim.startCrafting(restoredBuilder,bright),true);
restoredCraftSim.advanceTask(restoredBuilder,restoredBuilder.task,bright,12);
assert.equal(restoredCraft.projects.length,0);
assert.equal(restoredCraft.starterLayout.length,0);
assert.deepEqual(restoredBuilder.craftMaterials,{wood:0,seeds:0});
const planter=restoredCraftSim.places.find(site=>site.type==='planter');
const craftCatalog=[];
captureBuildings(craftCatalog,restoredCraft);
assert.ok(craftCatalog.some(build=>build.id===planterBlueprint.id));
assert.equal(growTime('Winter'),150);
assert.equal(restoredCraft.resources[planter.id]-restoredCraft.elapsed,growTime(bright.season));
assert.equal(planterWish.grant,null);
for(const resident of [restoredBuilder,restoredWoodSeeker])Object.assign(resident,{x:planter.x,z:planter.z,food:0});
restoredCraftSim.complete(restoredBuilder,{kind:'forage',site:planter},bright);
assert.equal(restoredBuilder.food,0);
restoredCraft.elapsed=restoredCraft.resources[planter.id];
assert.equal(valleyPropStyle(restoredCraftSim.places.find(site=>site.id===planter.id)),'planter-ripe');
restoredCraftSim.complete(restoredWoodSeeker,{kind:'forage',site:planter},bright);
assert.equal(restoredWoodSeeker.food,1);
assert.equal(planterWish.grant,null);
restoredCraft.elapsed=restoredCraft.resources[planter.id];
restoredCraftSim.complete(restoredBuilder,{kind:'forage',site:planter},bright);
assert.equal(restoredBuilder.food,1);
assert.equal(planterWish.grantSiteId,planter.id);
assert.ok(restoredBuilder.memory.some(entry=>entry.kind==='craft-harvest'));
assert.equal(restoredCraftSim.removeBuilding(planter.id),true);
assert.equal(restoredCraft.resources[planter.id],undefined);
assert.equal(placeBuilding(restoredCraft,craftCatalog.find(build=>build.id===planterBlueprint.id),planter),true);
assert.equal(restoredCraft.starterLayout.length,1);
const restartedCraft=resetValley(restoredCraft);
assert.equal(restartedCraft.projects.length,0);
const restartedPlanter=new ValleySimulation(restartedCraft,route,null).places.find(site=>site.type==='planter');
assert.equal(valleyPropStyle(restartedPlanter),'planter');
assert.ok(restartedCraft.resources[restartedPlanter.id]>0);

const legacy=newValley();
const legacyAnn=addResident(legacy,{id:'ann-old',name:'Ann'});
const legacyKai=addResident(legacy,{id:'kai-old',name:'Kai'});
delete legacy.journalVersion;
const remembered={actor:legacyAnn.id,kind:'dialogue',text:'Kai: I saw water by camp.',at:4,timestamp:timestamp};
const spoken={actor:legacyKai.id,kind:'dialogue',text:'To Ann: I saw water by camp.',at:4,timestamp:timestamp};
const intention={actor:legacyAnn.id,kind:'decision',text:'I might visit camp.',at:5,timestamp:timestamp};
legacyAnn.memory.push(remembered,intention);
legacyKai.memory.push(spoken);
legacy.events.push(remembered,spoken,intention);
const migrated=restoreValley(structuredClone(legacy));
assert.deepEqual(migrated.events.filter(event=>event.kind==='dialogue'),[spoken]);
assert.ok(!migrated.events.some(event=>event.kind==='decision'));
assert.deepEqual(migrated.residents[0].memory.map(entry=>[entry.label,entry.timestamp]),
  [['Lesson',timestamp],['Intention',timestamp]]);
assert.deepEqual(restoreValley(structuredClone(migrated)),migrated);

Object.assign(legacyKai,camp);
Object.assign(legacyAnn,camp);
const exchangeSim=new ValleySimulation(legacy,route,null);
const eventCount=legacy.events.length;
exchangeSim.complete(legacyKai,{kind:'talk',site:{label:'Ann'},peer:legacyAnn.id,say:'I saw a spring.'},climate);
assert.equal(legacy.events.length,eventCount+1);
assert.equal(legacyAnn.memory.at(-1).source,legacyKai.id);
assert.match(legacyAnn.memory.at(-1).text,/I heard Kai say/);

const conversationWorld=newValley();
const guide=addResident(conversationWorld,{id:'guide',name:'Kai'});
const learner=addResident(conversationWorld,{id:'learner',name:'Ann'});
const bystander=addResident(conversationWorld,{id:'bystander',name:'Dara'});
const conversationSim=new ValleySimulation(conversationWorld,route,null);
assert.ok(placeBuilding(conversationWorld,{id:'berries',type:'food',label:'Fern Grove'},{x:-60,z:78}));
const fernGrove=conversationSim.places.find(place=>place.label==='Fern Grove');
Object.assign(learner,{x:-60,z:50,yaw:Math.PI});
Object.assign(bystander,{x:-60,z:105,yaw:0});
Object.assign(guide,{x:fernGrove.x,z:fernGrove.z,food:0});
conversationSim.complete(guide,{kind:'forage',site:fernGrove},bright);
const firstHand=guide.knowledge.revisions.at(-1);
assert.equal(firstHand.evidence,'Experienced');
assert.equal(conversationWorld.events.find(item=>item.id===firstHand.source.id).kind,'forage');
Object.assign(guide,{x:-60,z:65,yaw:0});
Object.assign(learner,{x:-60,z:68,yaw:Math.PI});
guide.needs.hunger=48;
conversationSim.complete(guide,{kind:'talk',site:{label:learner.name},peer:learner.id},bright);
const [talk]=conversationWorld.conversations;
assert.equal(talk.turns.length,1);
assert.deepEqual(conversationSim.dialogue.speech().map(line=>[line.speaker,line.text]),[[guide.id,talk.turns[0].text]]);
assert.equal(talk.turns[0].factId,fernGrove.id);
assert.equal(learner.knowledge.places.find(place=>place.id===fernGrove.id).evidence,'Heard');
assert.equal(learner.knowledge.revisions.at(-1).source.id,talk.turns[0].id);
assert.ok(!bystander.knowledge?.places.some(place=>place.id===fernGrove.id));
assert.ok(conversationWorld.events.some(item=>item.conversationId===talk.id));
assert.equal(relationshipTrust(learner,guide.id,'forage'),0);
assert.equal(learner.relationships[guide.id],undefined);
conversationSim.dialogue.step(bright);
assert.equal(talk.turns.length,1);
conversationWorld.elapsed+=3;
conversationSim.dialogue.step(bright);
assert.equal(talk.turns[1].speaker,learner.id);
assert.ok(conversationSim.dialogue.speech().some(line=>line.id===talk.turns[1].id));

const resumedConversationWorld=parseValleyBackup(JSON.stringify(createValleyBackup(conversationWorld,[],[]))).world;
const resumedConversationSim=new ValleySimulation(resumedConversationWorld,route,null);
const [resumedTalk]=resumedConversationWorld.conversations;
assert.deepEqual(resumedTalk.turns,talk.turns);
assert.deepEqual(resumedConversationSim.dialogue.speech(),[]);
for(let index=2;index<6;index++){
  resumedConversationWorld.elapsed+=3;
  resumedConversationSim.dialogue.step(bright);
}
assert.equal(resumedTalk.endReason,'Completed');
assert.ok(resumedTalk.turns.length>=4&&resumedTalk.turns.length<=6);
assert.equal(new Set(resumedTalk.turns.map(turn=>turn.id)).size,resumedTalk.turns.length);
assert.ok(resumedConversationSim.dialogue.speech().some(line=>line.id===resumedTalk.turns.at(-1).id));
resumedConversationWorld.elapsed+=9;
assert.deepEqual(resumedConversationSim.dialogue.speech(),[]);
assert.ok(resumedTalk.turns.every((turn,index)=>turn.speaker===resumedTalk.participants[index%2]));
const [resumedGuide,resumedLearnerOfTalk]=resumedConversationWorld.residents;
assert.equal(resumedLearnerOfTalk.relationships[guide.id],1);
resumedConversationWorld.elapsed+=95;
assert.ok(resumedConversationSim.dialogue.start(resumedGuide,resumedLearnerOfTalk,bright));
resumedLearnerOfTalk.x=-110;
resumedConversationWorld.elapsed+=4;
resumedConversationSim.dialogue.step(bright);
const interrupted=resumedConversationWorld.conversations.at(-1);
assert.equal(interrupted.endReason,'Interrupted');
assert.equal(interrupted.turns.length,1);
Object.assign(resumedLearnerOfTalk,{x:fernGrove.x,z:fernGrove.z,food:0});
resumedConversationSim.complete(resumedLearnerOfTalk,{kind:'forage',site:fernGrove},bright);
assert.equal(resumedLearnerOfTalk.knowledge.places.find(place=>place.id===fernGrove.id).evidence,'Experienced');
assert.equal(resumedLearnerOfTalk.knowledge.revisions.at(-1).source.kind,'events');
assert.equal(relationshipTrust(resumedLearnerOfTalk,resumedGuide.id,'forage'),0);

const socialClimate={...bright,hour:15};
resumedConversationWorld.elapsed+=90;
resumedConversationWorld.resources[fernGrove.id]=resumedConversationWorld.elapsed+40;
const followLead=resumedConversationSim.spots(resumedLearnerOfTalk,socialClimate).find(option=>option.id===fernGrove.id);
assert.ok(resumedConversationSim.start(resumedLearnerOfTalk,[followLead]));
const advisedTrip=resumedLearnerOfTalk.task;
assert.equal(advisedTrip.adviceId,resumedTalk.turns[0].id);
resumedConversationSim.complete(resumedLearnerOfTalk,advisedTrip,socialClimate);
assert.equal(relationshipTrust(resumedLearnerOfTalk,resumedGuide.id,'forage'),0);
const trustSnapshot=parseValleyBackup(JSON.stringify(createValleyBackup(resumedConversationWorld,[],[]))).world;
const trustSim=new ValleySimulation(trustSnapshot,route,null);
const [trusted,adviceSeeker,otherAdviser]=trustSnapshot.residents;
trustSnapshot.elapsed=trustSnapshot.resources[fernGrove.id];
trustSim.complete(adviceSeeker,adviceSeeker.task,socialClimate);
assert.equal(relationshipTrust(adviceSeeker,trusted.id,'forage'),1);
trustSnapshot.elapsed=trustSnapshot.resources[fernGrove.id];
trustSim.complete(adviceSeeker,adviceSeeker.task,socialClimate);
assert.equal(relationshipTrust(adviceSeeker,trusted.id,'forage'),1);
assert.equal(relationshipTrust(trusted,adviceSeeker.id,'forage'),0);
assert.equal(relationshipTrust(adviceSeeker,trusted.id,'drink'),0);
assert.ok(trustSnapshot.events.some(event=>event.id===adviceSeeker.advice[0].outcome.id));

assert.ok(placeBuilding(trustSnapshot,{id:'second-spring',type:'spring',label:'Second Spring'},{x:-60,z:92}));
const secondSpring=trustSim.places.find(site=>site.label==='Second Spring');
Object.assign(otherAdviser,{x:secondSpring.x,z:secondSpring.z});
trustSim.complete(otherAdviser,{kind:'drink',site:secondSpring},socialClimate);
for(const actor of [trusted,adviceSeeker,otherAdviser]){
  Object.assign(actor,{x:-60,z:65,food:0});
  Object.assign(actor.needs,{hunger:45,thirst:45,fatigue:24});
}
trustSim.canSee=()=>true;
assert.ok(trustSim.dialogue.start(adviceSeeker,otherAdviser,socialClimate,undefined,'drink'));
const requestForWater=trustSnapshot.conversations.at(-1);
assert.match(requestForWater.turns[0].text,/water/);
trustSnapshot.elapsed+=3;
trustSim.dialogue.step(socialClimate);
assert.equal(requestForWater.turns[1].factId,secondSpring.id);
trustSim.dialogue.finish(requestForWater,'Interrupted');
Object.assign(adviceSeeker,{x:secondSpring.x,z:secondSpring.z});
const useSpring=trustSim.spots(adviceSeeker,socialClimate).find(option=>option.id===secondSpring.id);
assert.ok(trustSim.start(adviceSeeker,[useSpring]));
trustSim.complete(adviceSeeker,adviceSeeker.task,socialClimate);
assert.equal(relationshipTrust(adviceSeeker,otherAdviser.id,'drink'),1);
assert.equal(relationshipTrust(adviceSeeker,otherAdviser.id,'forage'),0);

trustSnapshot.elapsed+=100;
Object.assign(adviceSeeker,{x:-60,z:65,food:0,inbox:null});
Object.assign(adviceSeeker.needs,{hunger:50,thirst:40});
trustSnapshot.residents.reverse();
let advisers=trustSim.spots(adviceSeeker,socialClimate).filter(option=>option.adviceTopic);
assert.equal(advisers[0]?.peer,trusted.id);
Object.assign(adviceSeeker.needs,{hunger:40,thirst:55});
advisers=trustSim.spots(adviceSeeker,socialClimate).filter(option=>option.adviceTopic);
assert.equal(advisers[0]?.peer,otherAdviser.id);
assert.ok(!trustSim.spots(adviceSeeker,{...socialClimate,hour:23}).some(option=>option.adviceTopic));

const evolution=newValley();
const experimenter=addResident(evolution,{id:'experimenter',name:'Ann',personality:'Balanced'});
const studentResident=addResident(evolution,{id:'goal-student',name:'Lora',personality:'Balanced'});
const trialClimate={...bright,hour:15,night:false};
const trialSim=new ValleySimulation(evolution,route,async message=>{
  const prompt=JSON.parse(message);
  assert.equal(prompt.mode,'plan');
  assert.ok(prompt.recent.every(entry=>entry.id));
  const option=prompt.options.find(item=>item.kind==='forage'&&item.place==='Trial Grove');
  assert.ok(option);
  return {option:option.id,steps:[option.id],reason:'I want to test the grove before I depend on it.'};
});
assert.ok(placeBuilding(evolution,{id:'trial-food',type:'food',label:'Trial Grove'},{x:-60,z:78}));
const trialGrove=trialSim.places.find(site=>site.label==='Trial Grove');
Object.assign(experimenter,{x:trialGrove.x,z:trialGrove.z,food:0});
Object.assign(studentResident,{x:-71,z:110,yaw:0,food:0});
learnPlace(evolution,experimenter,trialGrove,'Witnessed');
assert.ok(!trialSim.decisionOptions(studentResident,trialClimate).some(option=>option.kind==='goal'&&option.site.id===trialGrove.id));
trialSim.plan(experimenter,trialClimate);
await new Promise(resolve=>setImmediate(resolve));
assert.equal(experimenter.decisionSource,'AI model');
assert.equal(experimenter.goal.samples.length,0);
assert.equal(experimenter.goal.steps[0].site.id,trialGrove.id);
assert.equal(experimenter.food,0);
const trialSave=parseValleyBackup(JSON.stringify(createValleyBackup(evolution,[],[]))).world;
const [researcher,studentOfMethod]=trialSave.residents;
const offlineTrialSim=new ValleySimulation(trialSave,route,null,()=>1e10);
offlineTrialSim.complete(researcher,researcher.task,trialClimate);
delete researcher.task;
assert.equal(researcher.goal.samples.length,1);
assert.equal(researcher.methods,undefined);
trialSave.elapsed=researcher.goal.readyAt;
offlineTrialSim.plan(researcher,trialClimate);
offlineTrialSim.complete(researcher,researcher.task,trialClimate);
delete researcher.task;
assert.equal(researcher.lastGoal.result,'Verified');
assert.equal(researcher.methods[0].verified,true);
trialSave.elapsed+=90;
Object.assign(researcher,{x:-60,z:65,yaw:0});
Object.assign(studentOfMethod,{x:-60,z:67,yaw:Math.PI});
offlineTrialSim.canSee=()=>true;
assert.ok(offlineTrialSim.dialogue.start(researcher,studentOfMethod,trialClimate));
assert.equal(studentOfMethod.methods[0].verified,false);
assert.equal(studentOfMethod.methods[0].teacher,researcher.id);
assert.match(trialSave.conversations.at(-1).turns[0].text,/Trial Grove/);
offlineTrialSim.dialogue.finish(trialSave.conversations.at(-1),'Interrupted');
offlineTrialSim.plan(studentOfMethod,trialClimate);
assert.equal(studentOfMethod.goal.key,researcher.methods[0].key);
assert.equal(studentOfMethod.decisionSource,'Local behavior · AI quota');
Object.assign(studentOfMethod,{x:trialGrove.x,z:trialGrove.z});
for(let attempt=0;attempt<2;attempt++){
  if(attempt){trialSave.elapsed=studentOfMethod.goal.readyAt;offlineTrialSim.plan(studentOfMethod,trialClimate);}
  offlineTrialSim.complete(studentOfMethod,studentOfMethod.task,trialClimate);
  delete studentOfMethod.task;
}
assert.equal(studentOfMethod.methods[0].verified,true);
parseValleyBackup(JSON.stringify(createValleyBackup(trialSave,[],[])));
const revisingResident=addResident(trialSave,{id:'revising-resident',name:'Dara',personality:'Balanced'});
Object.assign(revisingResident,{x:trialGrove.x,z:trialGrove.z,food:0});
learnPlace(trialSave,revisingResident,trialGrove,'Witnessed');
trialSave.elapsed+=100;
const failedApproach=offlineTrialSim.decisionOptions(revisingResident,trialClimate)
  .find(option=>option.kind==='goal'&&option.site.id===trialGrove.id&&option.steps.length===1);
assert.ok(offlineTrialSim.start(revisingResident,[failedApproach]));
for(let attempt=0;attempt<2;attempt++){
  if(attempt){trialSave.elapsed=revisingResident.goal.readyAt;offlineTrialSim.plan(revisingResident,trialClimate);}
  trialSave.resources[trialGrove.id]=trialSave.elapsed+20;
  offlineTrialSim.complete(revisingResident,revisingResident.task,trialClimate);
  delete revisingResident.task;
}
assert.equal(revisingResident.lastGoal.result,'Revising');
assert.equal(revisingResident.methods,undefined);
trialSave.elapsed=revisingResident.nextGoalAt;
assert.ok(!offlineTrialSim.decisionOptions(revisingResident,trialClimate).some(item=>item.key===failedApproach.key));
const reviewSim=new ValleySimulation(trialSave,route,async message=>{
  const prompt=JSON.parse(message);
  assert.equal(prompt.mode,'review');
  const emptyGrove=prompt.recent.find(entry=>entry.source==='events'&&/Trial Grove/.test(entry.text));
  assert.ok(emptyGrove);
  return {option:'reflect',reason:'I want to try a different grove next time.',
    nextObservation:'I’ll check for ripe berries before gathering.',evidence:[emptyGrove.id]};
});
reviewSim.plan(revisingResident,trialClimate);
await new Promise(resolve=>setImmediate(resolve));
assert.equal(revisingResident.lastGoal.reviewed,true);
assert.equal(revisingResident.memory.at(-1).sources[0].kind,'events');
assert.match(revisingResident.memory.at(-1).text,/ripe berries/);

const sharingBudget=newValley();
const waiters=Array.from({length:6},(_,index)=>addResident(sharingBudget,{id:'waiter-'+index,name:'Resident '+index}));
const budgetSim=new ValleySimulation(sharingBudget,route,async()=>null);
sharingBudget.elapsed=100;
budgetSim.lastModelTurn.set(waiters[0].id,0);
assert.equal(budgetSim.modelAvailable(waiters[0]),false);
assert.equal(budgetSim.modelAvailable(waiters[1],true),false);
for(const resident of waiters.slice(1)){
  assert.equal(budgetSim.modelAvailable(resident),true);
  budgetSim.lastModelTurn.set(resident.id,sharingBudget.elapsed);
  budgetSim.nextRequest.set(resident.id,sharingBudget.elapsed+90);
}
assert.equal(budgetSim.modelAvailable(waiters[0]),true);

const withDelayedReply=newValley();
const speaker=addResident(withDelayedReply,{id:'speaker',name:'Kai'});
const listener=addResident(withDelayedReply,{id:'listener',name:'Ann'});
let releaseReply;
const delayedReplySim=new ValleySimulation(withDelayedReply,route,
  ()=>new Promise(resolve=>{releaseReply=()=>resolve({option:'reply:'+speaker.id,say:'This arrives late.'});}));
assert.ok(delayedReplySim.dialogue.start(speaker,listener,bright,'How are you?'));
withDelayedReply.elapsed+=3;
delayedReplySim.currentClimate=bright;
delayedReplySim.dialogue.step(bright);
await new Promise(resolve=>setImmediate(resolve));
speaker.needs.thirst=90;
delayedReplySim.dialogue.step(bright);
releaseReply();
await new Promise(resolve=>setImmediate(resolve));
assert.equal(withDelayedReply.conversations[0].endReason,'Interrupted');
assert.equal(withDelayedReply.conversations[0].turns.length,1);

const sharedCamp=newValley();
const nightAtCamp={...climate,hour:23,night:true};
for(let i=0;i<6;i++){
  const resident=addResident(sharedCamp,{id:'camp-sleeper-'+i,name:'Sleeper '+i});
  Object.assign(resident,camp);
  resident.task={kind:'rest',site:{id:'camp',label:'Valley Camp'},path:[],scheduledSleep:true};
}
const campSleepSim=new ValleySimulation(sharedCamp,route,null);
campSleepSim.step(.1,nightAtCamp,still);
assert.equal(sharedCamp.residents.filter(actor=>actor.restPose?.clip==='Lie down').length,1);
assert.ok(sharedCamp.residents.slice(1).every(actor=>actor.task.sleepSpot&&actor.task.path.length));
const inTransitSleep=parseValleyBackup(JSON.stringify(createValleyBackup(sharedCamp,[],[]))).world;
const resumedCampSim=new ValleySimulation(inTransitSleep,route,null);
for(let tick=0;tick<160;tick++)resumedCampSim.step(.1,nightAtCamp,still);
function assertSpacedSleepers(residents){
  for(const [index,actor] of residents.entries()){
    assert.equal(actor.restPose?.clip,'Sleep');
    assert.ok(residents.slice(index+1).every(other=>Math.hypot(actor.x-other.x,actor.z-other.z)>3.6));
  }
}
assertSpacedSleepers(inTransitSleep.residents);
for(const actor of inTransitSleep.residents){
  Object.assign(actor,camp);
  delete actor.task.sleepSpot;
}
new ValleySimulation(inTransitSleep,route,null);
assertSpacedSleepers(inTransitSleep.residents);

const remoteGround={x:-330,z:-165};
const trailDay={...bright,hour:15,night:false};
const remoteWorld=newValley();
const hiker=addResident(remoteWorld,{id:'remote-hiker',name:'Hiker'});
Object.assign(hiker,remoteGround,{nextGoalAt:999,needs:{hunger:10,thirst:10,fatigue:59,social:10}});
const remoteSim=new ValleySimulation(remoteWorld,route,null);
remoteSim.step(.1,trailDay,still);
assert.equal(hiker.task.id,'rest-here');
assert.deepEqual(hiker.task.sleepSpot,remoteGround);
for(let tick=0;tick<200&&hiker.task?.kind==='rest';tick++)remoteSim.step(.1,trailDay,still);
assert.ok(hiker.needs.fatigue<10);
assert.ok(remoteWorld.events.some(event=>event.actor===hiker.id&&event.kind==='rest'));

const frontier={id:'search:remote-test',label:'Far hillside',x:-352,z:-175,frontier:true};
hiker.goal={id:'remote-goal',key:'remote-survey',label:'Survey the hillside',
  steps:[{kind:'explore',site:frontier}],index:0,samples:[],failures:0,readyAt:remoteWorld.elapsed,travel:0};
for(let tick=0;tick<40&&hiker.task?.goalId!==hiker.goal.id;tick++)remoteSim.step(.1,trailDay,still);
assert.equal(hiker.task.goalId,'remote-goal');
hiker.needs.fatigue=80;
for(let tick=0;tick<10&&hiker.task?.kind!=='rest';tick++)remoteSim.step(.1,trailDay,still);
assert.equal(hiker.task.id,'rest-here');
assert.equal(hiker.goal.id,'remote-goal');
for(let tick=0;tick<260&&hiker.task?.goalId!==hiker.goal.id;tick++)remoteSim.step(.1,trailDay,still);
assert.equal(hiker.task.goalId,'remote-goal');
assert.equal(hiker.task.site.id,frontier.id);
for(let tick=0;tick<300&&!hiker.visited[frontier.id];tick++)remoteSim.step(.1,trailDay,still);
assert.ok(hiker.visited[frontier.id]);
assert.ok(Math.hypot(hiker.x-frontier.x,hiker.z-frontier.z)<3);

const remoteSleepWorld=newValley();
for(const id of ['trail-sleeper-one','trail-sleeper-two']){
  const resident=addResident(remoteSleepWorld,{id,name:id});
  Object.assign(resident,remoteGround);
}
const remoteSleepSim=new ValleySimulation(remoteSleepWorld,route,null);
for(let tick=0;tick<150;tick++)remoteSleepSim.step(.1,nightAtCamp,still);
assertSpacedSleepers(remoteSleepWorld.residents);
assert.ok(remoteSleepWorld.residents.every(actor=>actor.task.scheduledSleep&&
  Math.hypot(actor.x-remoteGround.x,actor.z-remoteGround.z)<=24));

const shoreWorld=newValley();
const swimmer=addResident(shoreWorld,{id:'shore-sleeper',name:'Swimmer'});
Object.assign(swimmer,{x:riverX(0),z:0,needs:{hunger:10,thirst:10,fatigue:55,social:10}});
const shoreSim=new ValleySimulation(shoreWorld,route,null);
assert.equal(surface(swimmer.x,swimmer.z).swim,true);
shoreSim.step(.1,nightAtCamp,still);
assert.equal(swimmer.task.scheduledSleep,true);
assert.ok(swimmer.task.path.length);
assert.equal(swimmer.restPose,undefined);
assert.ok(Math.hypot(swimmer.x-swimmer.task.site.x,swimmer.z-swimmer.task.site.z)<=24);
for(let tick=0;tick<320&&swimmer.restPose?.clip!=='Sleep';tick++)shoreSim.step(.1,nightAtCamp,still);
assert.equal(swimmer.restPose?.clip,'Sleep');
assert.ok(shoreSim.sleepGround(swimmer));

const strandedWorld=newValley();
const stranded=addResident(strandedWorld,{id:'stranded-sleeper',name:'Stranded'});
Object.assign(stranded,{x:riverX(0),z:0});
const strandedSim=new ValleySimulation(strandedWorld,()=>[],null);
for(let tick=0;tick<200;tick++)strandedSim.step(.1,nightAtCamp,still);
assert.equal(stranded.restPose,undefined);
assert.ok(stranded.needs.fatigue>12);
assert.ok(!strandedWorld.events.some(event=>event.actor===stranded.id&&event.kind==='rest'));
const crossing={x:riverX(5),z:5,label:'Explore across the river'};
stranded.task={kind:'explore',site:crossing,path:[crossing],remaining:12,goalId:'unfinished-crossing'};
strandedSim.step(.1,nightAtCamp,still);
assert.equal(stranded.task.goalId,'unfinished-crossing');
assert.ok(stranded.z>0);

const modelRestWorld=newValley();
const modelHiker=addResident(modelRestWorld,{id:'model-hiker',name:'Model hiker'});
Object.assign(modelHiker,remoteGround,{needs:{hunger:10,thirst:10,fatigue:49,social:10}});
const modelRestSim=new ValleySimulation(modelRestWorld,route,async prompt=>{
  const rest=JSON.parse(prompt).options.find(option=>option.id==='rest-here');
  assert.equal(rest?.action,'Rest nearby');
  return {option:rest.id};
});
modelRestSim.step(.1,trailDay,still);
await new Promise(resolve=>setImmediate(resolve));
assert.equal(modelHiker.task.id,'rest-here');
assert.equal(modelHiker.decisionSource,'AI model');

const manualRestWorld=newValley();
const alreadySleeping=addResident(manualRestWorld,{id:'already-sleeping',name:'Ann'});
const tryingSleep=addResident(manualRestWorld,{id:'trying-sleep',name:'Lora'});
Object.assign(alreadySleeping,camp,{restPose:{clip:'Sleep'},
  task:{kind:'rest',site:{id:'camp',label:'Valley Camp'},path:[],scheduledSleep:true}});
Object.assign(tryingSleep,camp);
const manualRestSim=new ValleySimulation(manualRestWorld,route,null);
manualRestSim.takeControl(tryingSleep.id);
assert.equal(manualRestSim.toggleSleep(tryingSleep),true);
for(let tick=0;tick<130;tick++)manualRestSim.step(.1,nightAtCamp,still);
assertSpacedSleepers(manualRestWorld.residents);

const metabolismWorld=newValley();
const sleeper=addResident(metabolismWorld,{id:'sleeper',name:'Sleeper'});
const metabolismSim=new ValleySimulation(metabolismWorld,route,null);
metabolismSim.takeControl(sleeper.id);
const measureNeeds=()=>{
  const {hunger,thirst}=sleeper.needs;
  metabolismSim.step(1,climate,still);
  return [sleeper.needs.hunger-hunger,sleeper.needs.thirst-thirst];
};
const awakeNeeds=measureNeeds();
metabolismSim.toggleSleep(sleeper);
assert.deepEqual(measureNeeds(),awakeNeeds);
for(let tick=0;tick<20;tick++)metabolismSim.step(.1,climate,still);
assert.equal(sleeper.restPose.clip,'Sleep');
const sleptNeeds=measureNeeds();
assert.ok(sleptNeeds.every((value,index)=>Math.abs(value/awakeNeeds[index]-.25)<1e-9));
metabolismSim.toggleSleep(sleeper);
metabolismSim.step(.1,climate,still);
assert.equal(sleeper.restPose.clip,'Get up');
assert.deepEqual(measureNeeds(),awakeNeeds);

const longPersonality='Observe daily routines patiently. '.repeat(15).slice(0,500);
const companionPrompt=JSON.stringify({
  name:'Synthetic resident',personality:longPersonality,needs:decisionActor.needs,climate,
  recent:[{text:'Found clean water near the camp.'}],
  options:[{id:'spring',action:'Collect water',place:'Spring'},{id:'camp',action:'Rest',place:'Camp'}],
});
let requestCount=0;
let time=100000;
let mode='valid';
const {decide:companion}=createWorldaDecisionClient('https://example.com/api/companion/chat',{
  now:()=>time,fetchRequest:async(url,options)=>{
    requestCount++;
    assert.match(url,/\/api\/companion\/chat$/);
    assert.equal(options.credentials,'omit');
    assert.equal(options.signal.aborted,false);
    const body=JSON.parse(options.body);
    assert.equal(body.destination,'valley');
    assert.equal(body.trigger,'chat');
    assert.ok(body.message.length<=500);
    assert.ok(body.observations.length<=6&&body.observations.every(note=>note.length<=140));
    assert.equal(body.observations.filter(note=>note.startsWith('Resident guidance: '))
      .map(note=>note.slice('Resident guidance: '.length)).join(''),longPersonality);
    assert.deepEqual(body.activities.map(activity=>activity.id),['camp:valley-1','camp:valley-2']);
    assert.ok(body.activities.every(activity=>activity.label.length<=90));
    if(mode==='timeout')throw new DOMException('Timeout','TimeoutError');
    if(mode==='limit')return Response.json({error:'limit',resetAt:time+10000},{status:429});
    return Response.json({reply:'I will refresh my water.',action:{id:mode==='unknown'?'camp:unexpected':'camp:valley-1',role:'auto'}});
  },
});
assert.equal((await companion(companionPrompt)).option,'spring');

const reflectionClient=createWorldaDecisionClient('https://example.com/api/companion/chat',{
  fetchRequest:async(url,request)=>{
    const body=JSON.parse(request.body);
    assert.match(body.message,/think privately/);
    assert.match(body.activities[1].label,/Reflect without acting/);
    assert.ok(body.observations.some(note=>note.startsWith('Lesson: ')));
    return Response.json({reply:'I wonder what grows near the camp.',action:{id:body.activities[1].id,role:'auto'}});
  },
});
const reflectionPrompt=JSON.parse(companionPrompt);
reflectionPrompt.recent[0].label='Lesson';
reflectionPrompt.options[1]={id:'reflect',kind:'reflect',action:'Reflect without acting',place:'Quiet moment'};
assert.deepEqual(await reflectionClient.decide(JSON.stringify(reflectionPrompt)),
  {option:'reflect',reason:'I wonder what grows near the camp.'});

let quotaTime=Date.UTC(2026,11,12,23,0);
const quota={utcDay:Math.floor(quotaTime/86400000),dailySent:493};
const endpoint='https://example.com/api/companion/chat';
let outbound=0;
let persistedQuota;
let upstream;
const decisionOptions={
  now:()=>quotaTime,
  onQuotaChange:()=>{persistedQuota=JSON.stringify(quota);},
  fetchRequest:async()=>{
    outbound++;
    return upstream??Response.json({reply:'I will get water.',action:{id:'camp:valley-1',role:'auto'}});
  },
};
const budget=createWorldaDecisionClient(endpoint,{quota,...decisionOptions});
for(let index=0;index<6;index++)await budget.decide(companionPrompt);
assert.equal(budget.retryAt(),quotaTime+60000);
await assert.rejects(budget.decide(companionPrompt),error=>error.cause===429);
assert.equal(outbound,6);
quotaTime+=60000;
await budget.decide(companionPrompt);
const midnight=Date.UTC(2026,11,13);
assert.equal(budget.retryAt(),midnight);
const restored=createWorldaDecisionClient(endpoint,{...decisionOptions,quota:JSON.parse(persistedQuota)});
await assert.rejects(restored.decide(companionPrompt),error=>error.cause===429);
assert.equal(outbound,7);
quotaTime=midnight;
assert.equal((await budget.decide(companionPrompt)).option,'spring');
assert.equal(quota.dailySent,1);

upstream=Response.json({error:'limit'},{status:429,headers:{'Retry-After':'85'}});
await assert.rejects(budget.decide(companionPrompt),error=>error.cause===429);
assert.equal(budget.retryAt(),quotaTime+85000);
quotaTime+=85000;
upstream=Response.json({error:'limit'},{status:429});
await assert.rejects(budget.decide(companionPrompt),error=>error.cause===429);
assert.equal(budget.retryAt(),quotaTime+60000);
quotaTime+=60000;
const lambdaReset=quotaTime+4500;
upstream=Response.json({error:'limit',resetAt:lambdaReset},{status:429,headers:{'Retry-After':'85'}});
await assert.rejects(budget.decide(companionPrompt),error=>error.cause===429);
assert.equal(budget.retryAt(),lambdaReset);
const restoredCooldown=createWorldaDecisionClient(endpoint,{...decisionOptions,quota:JSON.parse(persistedQuota)});
assert.equal(restoredCooldown.retryAt(),lambdaReset);

const restingWorld=newValley();
const resting=addResident(restingWorld,{id:'resting',name:'Day hiker'});
const finishing=addResident(restingWorld,{id:'finishing',name:'Camp resident'});
finishing.task={kind:'eat',site:{label:'Food on hand'},path:[],remaining:.1};
let decisions=0;
const restSim=new ValleySimulation(restingWorld,route,async()=>{
  decisions++;
  return {option:'spring'};
},restoredCooldown.retryAt);
for(let index=0;index<3;index++)restSim.step(.1,climate,{});
assert.ok(resting.task&&!resting.task.quotaRest);
assert.equal(resting.decisionSource,'Local behavior · AI quota');
assert.ok(restingWorld.events.some(event=>event.actor===finishing.id&&event.kind==='eat'));
delete resting.task;
resting.needs.hunger=80;
resting.needs.thirst=80;
for(let index=0;index<600;index++)restSim.step(.1,climate,{});
assert.ok(restingWorld.events.some(event=>event.actor===resting.id&&event.kind==='eat'));
assert.ok(restingWorld.events.some(event=>event.actor===resting.id&&event.kind==='drink'));
assert.ok(!resting.task?.quotaRest);
assert.equal(decisions,0);
restSim.takeControl(resting.id);
const playerX=resting.x;
restSim.step(.1,climate,{x:1,z:0});
assert.ok(resting.x>playerX);
assert.equal(resting.task,undefined);
quotaTime=lambdaReset;
delete finishing.task;
delete finishing.restPose;
Object.assign(finishing.needs,{hunger:20,thirst:25,fatigue:15});
restSim.step(.1,climate,{x:0,z:0});
await new Promise(resolve=>setImmediate(resolve));
assert.equal(restSim.possessed,resting.id);
assert.equal(finishing.decisionSource,'AI model');
assert.equal(decisions,1);

mode='unknown';
await assert.rejects(companion(companionPrompt),/no usable decision/);
mode='timeout';
await assert.rejects(companion(companionPrompt),error=>error.name==='TimeoutError');
mode='limit';
await assert.rejects(companion(companionPrompt),error=>error.cause===429);
await assert.rejects(companion(companionPrompt),error=>error.cause===429);
assert.equal(requestCount,4);
time+=10001;
mode='valid';
assert.equal((await companion(companionPrompt)).option,'spring');
for(const ask of [async()=>({option:'unknown'}),async()=>{throw Error('offline');}]){
  delete decisionActor.task;
  const fallback=new ValleySimulation(decisionWorld,route,ask);
  fallback.step(.1,climate,{});
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(decisionActor.task);
}

const server=http.createServer();
server.listen(0,'127.0.0.1');
await once(server,'listening');
const origin='http://127.0.0.1:'+server.address().port;
let middleware,upstreamRequests=0;
const actualFetch=globalThis.fetch;
let sentModelInput, providerError, providerStatus=200, rawModelReply, providerDelay=0;
globalThis.fetch=(url,options)=>{
  if(new URL(url).hostname==='api.deepseek.com'){
    upstreamRequests++;
    assert.equal(options.headers.Authorization,'Bearer test-provider-secret');
    sentModelInput=options.body;
    if(providerError)return Promise.reject(providerError);
    const reply=()=>Response.json({choices:[{message:{content:rawModelReply}}]},{status:providerStatus});
    if(!providerDelay)return Promise.resolve(reply());
    return new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>resolve(reply()),providerDelay);
      options.signal.addEventListener('abort',()=>{clearTimeout(timer);reject(options.signal.reason);},{once:true});
    });
  }
  if(new URL(url).hostname==='api.open-meteo.com'){
    const params=new URL(url).searchParams;
    const fields=params.get('current').split(',');
    assert.ok(fields.includes('wind_direction_10m')&&fields.includes('wind_gusts_10m'));
    if(params.get('latitude')==='22.3')return Promise.reject(Error('Weather DNS is offline'));
    return Promise.resolve(Response.json({
      timezone:'Asia/Shanghai',
      current:{temperature_2m:19,precipitation:0,time:'2026-12-12T10:00',wind_direction_10m:230,wind_gusts_10m:25},
      daily:{sunrise:['2026-12-12T06:42'],sunset:['2026-12-12T17:08']},
    }));
  }
  return actualFetch(url,options);
};
const decisionBody={id:crypto.randomUUID(),mode:'review',context:{
  options:[{id:'reflect',kind:'reflect'},{id:'spring',kind:'drink'},{id:'grove',kind:'forage'}],
  recent:[{id:'events:water',text:'I found water here yesterday.'}],
}};
const invite={token_use:'access',sub:'invited-user',scope:'openid valley/decide'};
let reserved,quotaFailure,completionFailure,modelDecision={option:'spring',reason:'I’ll drink and check for food.',steps:['spring','grove'],
  evidence:['events:water'],nextObservation:'I’ll check how long the trip takes.'};
rawModelReply=JSON.stringify(modelDecision);
const logs=[], reservations=[], completedAudits=[];
const handler=createHandler({clock:()=>Date.UTC(2026,11,12,15),log:entry=>logs.push(entry),
  env:{QUOTA_TABLE:'mock-table',DECISION_AUDIT_TABLE:'mock-audit',DEEPSEEK_MODEL:'test-model',
    DEEPSEEK_API_KEY:'test-provider-secret',ACCOUNT_MINUTE:6,ACCOUNT_DAY:120,GLOBAL_DAY:500},
  reserve:transaction=>{
    if(quotaFailure)throw quotaFailure;
    reserved=transaction;
    reservations.push(transaction.TransactItems.at(-1).Put);
  },
  finishAudit:update=>{
    if(completionFailure)throw completionFailure;
    completedAudits.push(update);
  },
});
const gatewayEvent=(claims,body=decisionBody)=>({
  requestContext:{authorizer:{jwt:{claims}}},headers:{'content-type':'application/json'},body:JSON.stringify(body),
});
assert.equal((await handler(gatewayEvent(null))).statusCode,403);
assert.equal((await handler(gatewayEvent({...invite,token_use:'id'}))).statusCode,403);
assert.equal((await handler(gatewayEvent({...invite,scope:'openid'}))).statusCode,403);
assert.equal((await handler(gatewayEvent(invite,{...decisionBody,mode:'invalid'}))).statusCode,400);
assert.equal(upstreamRequests,0);
assert.equal(reservations.length,0);

valleyApi({VALLEY_DECISION_UPSTREAM:origin+'/mock'})
  .configureServer({middlewares:{use(fn){middleware=fn;}}});
server.on('request',async(req,res)=>{
  if(req.url==='/mock'){
    assert.equal(req.headers.authorization,'Bearer mock-access-token');
    const chunks=[];
    for await(const chunk of req)chunks.push(chunk);
    const result=await handler(gatewayEvent(invite,JSON.parse(Buffer.concat(chunks))));
    res.writeHead(result.statusCode,result.headers);
    res.end(result.body);
    return;
  }
  middleware(req,res,()=>{res.statusCode=404;res.end();});
});
try{
  const request=(path,options)=>fetch(origin+'/api/valley/'+path,options);
  assert.equal((await request('weather?lat=91&lon=0')).status,400);
  const weather=await request('weather?lat=31.23&lon=121.47').then(response=>response.json());
  assert.equal(weather.timezone,'Asia/Shanghai');
  assert.equal(weather.sunset,'2026-12-12T17:08');
  assert.equal(weather.wind_direction_10m,230);
  assert.equal(weather.wind_gusts_10m,25);
  const weatherUnavailable=await request('weather?lat=22.3&lon=114.17');
  assert.equal(weatherUnavailable.status,200);
  assert.deepEqual(await weatherUnavailable.json(),{available:false});
  assert.equal((await request('updates',{headers:{Origin:'https://example.com'}})).status,403);
  assert.equal((await request('updates')).status,200);
  const decide=(authorization=true,body=decisionBody)=>fetch(origin+'/valley/api/decide',{method:'POST',
    headers:{'Content-Type':'application/json',...(authorization?{Authorization:'Bearer mock-access-token'}:{})},
    body:JSON.stringify(body)});
  const unsigned=await decide(false);
  assert.equal(unsigned.status,401);
  assert.equal((await unsigned.json()).code,'sign_in_required');
  const result=await decide();
  assert.equal(result.status,200);
  assert.deepEqual(await result.json(),{id:decisionBody.id,...modelDecision});
  assert.equal(reserved.TransactItems.length,5);
  const {ConditionExpression,ExpressionAttributeNames}=reserved.TransactItems[0].Put;
  assert.equal(ConditionExpression,'attribute_not_exists(#bucket)');
  assert.deepEqual(ExpressionAttributeNames,{'#bucket':'bucket'});
  assert.deepEqual(reserved.TransactItems.slice(1,4).map(({Update})=>Update.ExpressionAttributeValues[':limit'].N),['6','120','500']);
  const pendingAudit=reservations[0];
  assert.equal(pendingAudit.TableName,'mock-audit');
  assert.equal(pendingAudit.Item.outcome.S,'pending');
  assert.equal(pendingAudit.Item.auditDay.S,'2026-12-12');
  assert.equal(pendingAudit.Item.requestId.S,decisionBody.id);
  assert.equal(Number(pendingAudit.Item.expiresAt.N),Date.UTC(2027,0,11,15)/1000);
  assert.equal(pendingAudit.Item.input.S,sentModelInput);
  const sentMessages=JSON.parse(sentModelInput).messages;
  assert.equal(sentMessages[0].role,'system');
  assert.deepEqual(JSON.parse(sentMessages[1].content),{...decisionBody.context,mode:'review'});
  const auditUpdate=completedAudits[0];
  assert.equal(auditUpdate.TableName,'mock-audit');
  assert.equal(auditUpdate.Key.auditEntry.S,pendingAudit.Item.auditEntry.S);
  assert.equal(auditUpdate.ExpressionAttributeValues[':outcome'].S,'success');
  assert.equal(auditUpdate.ExpressionAttributeValues[':result'].M.output.S,rawModelReply);
  assert.deepEqual(JSON.parse(auditUpdate.ExpressionAttributeValues[':result'].M.decision.S),modelDecision);
  const verifyError=async(status,code,body)=>{
    const response=await decide(true,body);
    assert.equal(response.status,status);
    assert.equal((await response.json()).code,code);
  };
  quotaFailure={CancellationReasons:[{Code:'ConditionalCheckFailed'}]};
  await verifyError(409,'duplicate_request');
  quotaFailure={CancellationReasons:[{Code:'None'},{Code:'ConditionalCheckFailed'},{Code:'None'},{Code:'ConditionalCheckFailed'}]};
  const limited=await decide();
  assert.equal(limited.status,429);
  assert.equal(limited.headers.get('Retry-After'),'32400');
  assert.equal((await limited.json()).code,'quota_reached');
  quotaFailure=Error('Audit reservation failed');
  await verifyError(503,'audit_unavailable');
  assert.equal(upstreamRequests,1);
  assert.equal(reservations.length,1);
  quotaFailure=null;
  rawModelReply=JSON.stringify({...modelDecision,evidence:['unknown']});
  await verifyError(502,'invalid_decision');
  assert.equal(completedAudits.at(-1).ExpressionAttributeValues[':outcome'].S,'invalid_output');
  assert.equal(completedAudits.at(-1).ExpressionAttributeValues[':result'].M.output.S,rawModelReply);
  assert.equal(completedAudits.at(-1).ExpressionAttributeValues[':result'].M.decision,undefined);
  assert.equal(completedAudits.at(-1).ExpressionAttributeValues[':result'].M.reason.S,'invalid_decision');
  rawModelReply='not a JSON decision';
  await verifyError(502,'malformed_reply');
  assert.equal(completedAudits.at(-1).ExpressionAttributeValues[':result'].M.output.S,rawModelReply);
  assert.equal(completedAudits.at(-1).ExpressionAttributeValues[':result'].M.reason.S,'malformed_reply');
  rawModelReply='   ';
  await verifyError(502,'empty_reply');
  assert.equal(completedAudits.at(-1).ExpressionAttributeValues[':result'].M.reason.S,'empty_reply');
  providerError=new DOMException('Request timed out','TimeoutError');
  await verifyError(502,'timeout');
  assert.equal(completedAudits.at(-1).ExpressionAttributeValues[':outcome'].S,'timeout');
  providerError=null;
  providerStatus=503;
  await verifyError(502,'provider_error');
  assert.equal(completedAudits.at(-1).ExpressionAttributeValues[':outcome'].S,'provider_error');
  assert.equal(completedAudits.at(-1).ExpressionAttributeValues[':result'].M.providerStatus.N,'503');
  providerStatus=200;
  rawModelReply=JSON.stringify(modelDecision);
  completionFailure=Error('Audit completion failed');
  await verifyError(503,'audit_unavailable');
  assert.equal(reservations.length,completedAudits.length+1);
  completionFailure=null;
  providerDelay=16_200;
  const slowDecision=await decide();
  assert.equal(slowDecision.status,200,'a valid decision can exceed the old provider deadline');
  assert.deepEqual(await slowDecision.json(),{id:decisionBody.id,...modelDecision});
  providerDelay=0;
  const singleAction={...decisionBody,id:crypto.randomUUID(),mode:'action'};
  const reply={type:'json_object',option:'spring',reason:'I’ll drink at the spring.',steps:['spring'],
    evidence:['events:water'],say:'I’ll drink first.'};
  rawModelReply=JSON.stringify(reply);
  const singleResult=await decide(true,singleAction);
  assert.equal(singleResult.status,200);
  const accepted=await singleResult.json();
  assert.deepEqual(accepted,{id:singleAction.id,option:'spring',reason:reply.reason,steps:[],evidence:reply.evidence});
  const singleAudit=completedAudits.at(-1).ExpressionAttributeValues;
  assert.equal(singleAudit[':outcome'].S,'success');
  assert.equal(singleAudit[':result'].M.output.S,rawModelReply);
  const {id,...normalized}=accepted;
  assert.deepEqual(JSON.parse(singleAudit[':result'].M.decision.S),normalized);
  for(const rejected of [{steps:['spring','grove']},{steps:['grove']},
    {option:'unknown',steps:['unknown']},{evidence:['unknown']}]){
    rawModelReply=JSON.stringify({...reply,...rejected});
    await verifyError(502,'invalid_decision',{...singleAction,id:crypto.randomUUID()});
  }
  const stored=JSON.stringify({reservations,completedAudits,logs});
  assert.ok(!stored.includes('invited-user')&&!stored.includes('mock-access-token')&&!stored.includes('test-provider-secret'));
}finally{
  globalThis.fetch=actualFetch;
  server.closeAllConnections();
  await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()));
}
const viewerSource=await readFile(new URL('./server/valley-viewer-request.js',import.meta.url),'utf8');
const viewerRequest=runInNewContext(viewerSource+'\nhandler');
const callbackQuery={code:{value:'mock-grant'},state:{value:'mock-state'}};
for(const uri of ['/valley','/valley/valley.html']){
  const redirect=viewerRequest({request:{uri,querystring:callbackQuery}});
  assert.equal(redirect.statusCode,308);
  assert.equal(redirect.headers.location.value,'/valley/?code=mock-grant&state=mock-state');
}
for(const querystring of [{},callbackQuery]){
  const request=viewerRequest({request:{uri:'/valley/',querystring}});
  assert.equal(request.uri,'/valley/valley.html');
  assert.equal(request.querystring,querystring);
}
assert.equal(viewerRequest({request:{uri:'/valley/index.html'}}).uri,'/valley/index.html');
assert.equal(viewerRequest({request:{uri:'/valley/api/decide'}}).uri,'/valley/api/decide');

const loginOrigin='https://login.example.test';
let callback='http://localhost:4173/valley.html';
let browserURL=new URL(callback),navigation,oauthCalls=0,decisionCalls=0,revokeCalls=0;
let refreshStatus=200,decisionReply;
const oauthStorage=new Map();
const browserGlobals={
  location:{get href(){return browserURL.href;},get origin(){return browserURL.origin;},
    get pathname(){return browserURL.pathname;},assign(url){navigation=new URL(url);}},
  history:{replaceState(_state,_title,url){browserURL=new URL(url);}},
  sessionStorage:{getItem:key=>oauthStorage.get(key),setItem:(key,value)=>oauthStorage.set(key,value),removeItem:key=>oauthStorage.delete(key)},
};
const descriptors=Object.fromEntries(Object.keys(browserGlobals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
for(const [key,value] of Object.entries(browserGlobals))Object.defineProperty(globalThis,key,{value,configurable:true});
try{
  globalThis.fetch=async(url,options)=>{
    if(url.pathname==='/oauth2/token'){
      oauthCalls++;
      if(oauthCalls===1){
        assert.equal(options.body.get('grant_type'),'authorization_code');
        assert.equal(options.body.get('redirect_uri'),callback);
        assert.equal(options.body.get('code_verifier').length,43);
        return Response.json({access_token:'first-access',refresh_token:'first-refresh',expires_in:5});
      }
      assert.equal(options.body.get('grant_type'),'refresh_token');
      assert.equal(options.body.get('refresh_token'),'first-refresh');
      if(refreshStatus!==200)return Response.json({}, {status:refreshStatus});
      return Response.json({access_token:'new-access',refresh_token:'new-refresh',expires_in:600});
    }
    if(url.pathname==='/oauth2/revoke'){
      revokeCalls++;
      assert.equal(options.body.get('token'),'new-refresh');
      assert.equal(oauthStorage.size,0);
      return new Response(null,{status:200});
    }
    decisionCalls++;
    assert.equal(url,'/valley/api/decide');
    assert.equal(options.headers.Authorization,'Bearer new-access');
    if(decisionCalls===2)return Response.json({error:'AI quota reached'},{status:429,headers:{'Retry-After':'60'}});
    if(decisionReply)return decisionReply();
    const body=JSON.parse(options.body);
    return Response.json({id:body.id,option:'spring',reason:'I’ll drink.',evidence:['events:water']});
  };
  const client=createResidentAI({origin:loginOrigin,clientId:'test-client',endpoint:'/valley/api/decide'});
  const prompt=JSON.stringify({mode:decisionBody.mode,...decisionBody.context});
  assert.equal(await client.decide(prompt),null);
  assert.equal(decisionCalls,0);
  await client.signIn();
  assert.equal(navigation.searchParams.get('code_challenge_method'),'S256');
  browserURL=new URL(callback+'?code=unused&state=wrong');
  await assert.rejects(client.completeSignIn(),/not completed/);
  assert.equal(oauthCalls,0);
  await client.signIn();
  browserURL=new URL(callback+'?code=mock-grant&state='+navigation.searchParams.get('state'));
  await client.completeSignIn();
  assert.equal(browserURL.href,callback);
  assert.equal(oauthStorage.has('valley.ai.oauth'),false);
  assert.ok(client.signedIn());
  browserURL=new URL('index.html',callback);
  assert.equal(JSON.parse(oauthStorage.get('valley.ai.session')).refresh,'first-refresh');
  browserURL=new URL(callback);
  const returnedClient=createResidentAI({origin:loginOrigin,clientId:'test-client',endpoint:'/valley/api/decide'});
  await returnedClient.completeSignIn();
  assert.ok(returnedClient.signedIn());
  assert.equal(JSON.parse(oauthStorage.get('valley.ai.session')).refresh,'new-refresh');
  const reloadedClient=createResidentAI({origin:loginOrigin,clientId:'test-client',endpoint:'/valley/api/decide'});
  await reloadedClient.completeSignIn();
  assert.equal((await reloadedClient.decide(prompt)).option,'spring');
  assert.equal(oauthCalls,2);
  await assert.rejects(reloadedClient.decide(prompt),/429/);
  assert.ok(reloadedClient.retryAt()>Date.now());
  for(const [code,status,message] of [
    ['timeout',502,'AI response timed out'],['empty_reply',502,'AI returned an empty reply'],
    ['malformed_reply',502,'AI returned unreadable JSON'],['invalid_decision',502,'AI returned an invalid decision'],
    ['provider_error',502,'AI provider unavailable'],['audit_unavailable',503,'AI logging or quota service unavailable'],
    ['invalid_request',400,'AI request rejected'],['duplicate_request',409,'AI request already submitted'],
    ['quota_reached',429,'AI rate limit'],
  ]){
    decisionReply=()=>Response.json({code,error:'provider details must not reach the UI'},{status});
    await assert.rejects(reloadedClient.decide(prompt),error=>error.code===code&&residentAIErrorMessage(error)===message);
  }
  decisionReply=()=>new Response('<html>Gateway problem</html>',{status:502});
  await assert.rejects(reloadedClient.decide(prompt),error=>residentAIErrorMessage(error)==='Couldn’t reach the AI service');
  decisionReply=()=>Response.json({error:'AI decision unavailable'},{status:502});
  await assert.rejects(reloadedClient.decide(prompt),error=>residentAIErrorMessage(error)==='AI decision unavailable');
  decisionReply=()=>{throw new DOMException('Browser timed out','TimeoutError');};
  await assert.rejects(reloadedClient.decide(prompt),error=>residentAIErrorMessage(error)==='AI response timed out');
  decisionReply=null;
  assert.equal((await reloadedClient.decide(prompt)).option,'spring');
  const rejectedClient=createResidentAI({origin:loginOrigin,clientId:'test-client',endpoint:'/valley/api/decide'});
  decisionReply=()=>Response.json({message:'Forbidden'},{status:403});
  await assert.rejects(rejectedClient.decide(prompt),error=>residentAIErrorMessage(error)==='AI sign-in required');
  assert.equal(rejectedClient.signedIn(),false);
  decisionReply=null;
  await reloadedClient.signOut();
  assert.equal(revokeCalls,1);
  assert.equal(navigation.pathname,'/logout');
  assert.equal(reloadedClient.signedIn(),false);
  assert.equal(createResidentAI({origin:loginOrigin,clientId:'test-client'}).signedIn(),false);

  callback='https://helixstar.xyz/valley/';
  browserURL=new URL(callback);
  oauthCalls=0;
  const hostedClient=createResidentAI({origin:loginOrigin,clientId:'test-client',endpoint:'/valley/api/decide'});
  await hostedClient.signIn();
  assert.equal(navigation.searchParams.get('redirect_uri'),callback);
  browserURL.search=new URLSearchParams({code:'mock-grant',state:navigation.searchParams.get('state')});
  const hostedRequest=viewerRequest({request:{uri:browserURL.pathname,querystring:callbackQuery}});
  assert.equal(hostedRequest.uri,'/valley/valley.html');
  await hostedClient.completeSignIn();
  assert.equal(oauthCalls,1);
  assert.equal(browserURL.href,callback);
  assert.equal(hostedClient.signedIn(),true);
  refreshStatus=503;
  const recoveringClient=createResidentAI({origin:loginOrigin,clientId:'test-client'});
  await assert.rejects(recoveringClient.completeSignIn(),/unavailable/);
  assert.equal(recoveringClient.signedIn(),true);
  assert.ok(oauthStorage.has('valley.ai.session'));
  refreshStatus=400;
  await recoveringClient.completeSignIn();
  assert.equal(recoveringClient.signedIn(),false);
  assert.equal(oauthStorage.has('valley.ai.session'),false);
}finally{
  globalThis.fetch=actualFetch;
  for(const [key,descriptor] of Object.entries(descriptors)){
    if(descriptor)Object.defineProperty(globalThis,key,descriptor);
    else delete globalThis[key];
  }
}
console.log('Valley sight, learning, journals, movement, saves, wishes, and AI quota verified.');
