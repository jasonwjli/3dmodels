import './style.css';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $=id=>document.getElementById(id);
const props=['Pistol','Rifle','MP5','MK4','Sniper'];
const equipmentOptions=['None','Field pack',...props];
const storage='character-studio.profile.v1';
const defaults={name:'',outfit:'trail',equipment:'None'};
function restore(){
  try {
    const v=JSON.parse(localStorage.getItem(storage));
    if(!v||v.version!==1)return {...defaults};
    const equipment=equipmentOptions.includes(v.equipment)?v.equipment:'None';
    return {name:typeof v.name==='string'?v.name.trim().slice(0,32):'',outfit:v.outfit==='training'?'training':'trail',equipment};
  } catch{return {...defaults};}
}
let state=restore(), current=null, ticket=0, paused=matchMedia('(prefers-reduced-motion: reduce)').matches;
const preview=$('viewport');
const scene=new T.Scene(), camera=new T.PerspectiveCamera(34,1,.04,60);
let faceView=false;
let renderer,controls;
try{
  renderer=new T.WebGLRenderer({antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,1.75));
  renderer.setClearColor(0,0);
  preview.append(renderer.domElement);
  controls=new OrbitControls(camera,renderer.domElement);
  controls.enablePan=false;controls.enableDamping=true;controls.minDistance=1.25;controls.maxDistance=7;
} catch{
  $('stage-status').textContent='3D preview is unavailable. Enable WebGL to preview your character.';
}
const studioLights=[new T.HemisphereLight(0xffffff,0x68735a,2.35)];
for(const [color,intensity,position] of [[0xffe3bc,2.3,[3,5,4]],[0xd9ffc8,1.8,[-3,3,-4]]]){
  const light=new T.DirectionalLight(color,intensity);light.position.set(...position);studioLights.push(light);
}
const faceLights=[
  new T.HemisphereLight(0xffffff,0x8c8c8c,.9),
  new T.DirectionalLight(0xffffff,1.3),
  new T.DirectionalLight(0xffffff,.25)
];
faceLights[1].position.set(2,1.5,3);faceLights[2].position.set(-3,1,1);
scene.add(...studioLights,...faceLights);
const plinth = new T.Mesh(new T.CylinderGeometry(.63,.72,.09,60),new T.MeshStandardMaterial({color:0x394439,roughness:.83}));
plinth.position.y=-.062;scene.add(plinth);
const loader=new GLTFLoader();
const modelUrl=file=>import.meta.env.BASE_URL+'models/'+file;
const walkColors={trail:[0x294635,0x323a31,0x242a25],training:[0x344d71,0x252e41,0xc5c8b6]};
function cloth(root,outfit){
  const meshes=[];root.traverse(o=>{if(o.isSkinnedMesh)meshes.push(o);});
  const body=meshes.sort((a,b)=>b.geometry.attributes.position.count-a.geometry.attributes.position.count)[0];
  const original=body.geometry, geometry=original.clone(), pos=geometry.attributes.position;
  const groups=[[],[],[],[]], training=outfit==='training';
  for(let i=0;i<original.index.count;i+=3){
    const k=[0,1,2].map(n=>original.index.getX(i+n));
    const average=field=>k.reduce((s,v)=>s+pos[field](v),0)/3;
    const y=average('getY'),x=Math.abs(average('getX'));
    const shirtTop=training&&x<.16?1.45:1.49;
    const group=y>.98&&y<shirtTop&&x<(training?.44:.60)?1:
      y<1.075&&y>(training?.48:.105)&&x<.23?2:y<=.105&&x<.23?3:0;
    groups[group].push(...k);
  }
  geometry.clearGroups();
  let cursor=0;
  groups.forEach((indices,i)=>{geometry.addGroup(cursor,indices.length,i);cursor+=indices.length;});
  geometry.setIndex(groups.flat());
  body.geometry=geometry;
  body.material=[Array.isArray(body.material)?body.material[0]:body.material,...walkColors[outfit].map(color=>new T.MeshStandardMaterial({color,roughness:.88}))];
}
function fieldPackMount(root){
  const rig=root.getObjectByName('mixamorigSpine2')??root.getObjectByName('mixamorig:Spine2');
  if(!rig)return null;
  root.updateMatrixWorld(true);
  const local=rig.matrixWorld.clone().invert().multiply(root.matrixWorld)
    .multiply(new T.Matrix4().makeTranslation(0,1.28,-.145));
  return {rig,local};
}
function empty(o){
  o.traverse(n=>{if(n.isMesh){n.geometry.dispose();for(const m of [n.material].flat())m.dispose();}});
}
function message(value,retry){
  const p=$('stage-status');p.textContent=value;
  if(retry){const button=document.createElement('button');button.textContent='Retry';button.onclick=retry;p.append(' ',button);}
}
async function loadFieldPack(owner){
  owner.packState='loading';
  message('Loading field pack…');
  let bag;
  try{
    ({scene:bag}=await loader.loadAsync(modelUrl('field-pack.glb')));
    if(current!==owner||owner.ticket!==ticket){empty(bag);return;}
    if(!owner.packMount)throw Error('Field Agent is missing the pack mount');
    const {rig,local}=owner.packMount;
    local.decompose(bag.position,bag.quaternion,bag.scale);
    rig.add(bag);
    owner.pack=bag;
    owner.packState='ready';
    message('');
    syncPack();
  }catch{
    if(bag)empty(bag);
    owner.packState='error';
    if(current===owner&&owner.ticket===ticket&&state.equipment==='Field pack'){
      message('Could not load the field pack.',()=>loadFieldPack(owner));
    }
  }
}
function syncPack(){
  const selected=state.equipment==='Field pack';
  if(current.pack)current.pack.visible=selected;
  if(current.ticket!==ticket)return;
  if(!selected){message('');return;}
  if(current.packState==='idle')loadFieldPack(current);
  else if(current.packState==='loading')message('Loading field pack…');
  else if(current.packState==='error')message('Could not load the field pack.',()=>loadFieldPack(current));
}
function fill(select,opts,value){
  select.replaceChildren(...opts.map(([key,label])=>new Option(label,key)));
  if(opts.some(([key])=>key===value))select.value=value;
}
function movementOptions(){
  const names=current?.clips??[];
  const choices=[['Idle','Idle']];
  for(const [keys,label] of [[['Walk','Walk in place'],'Walk'],[['Run in place','Run'],'Run'],[['Swim breaststroke'],'Swim'],[['Tread water'],'Tread water']]){
    const name=keys.find(k=>names.includes(k));if(name)choices.push([name,label]);
  }
  return choices;
}
function resetView(){
  $('full-view').setAttribute('aria-pressed',String(!faceView));
  $('face-view').setAttribute('aria-pressed',String(faceView));
  $('face-angle').hidden=!faceView;
  preview.parentElement.classList.toggle('face-view',faceView);
  studioLights.forEach(light=>light.visible=!faceView);
  faceLights.forEach(light=>light.visible=faceView);
  if(!controls)return;
  const tall=preview.clientHeight/Math.max(1,preview.clientWidth);
  controls.minDistance=faceView?.34:1.25;
  controls.maxDistance=faceView?1.5:7;
  if(faceView){
    const angle=T.MathUtils.degToRad(Number($('face-angle').value));
    const distance=.75*Math.max(1,tall);
    controls.target.set(0,1.63,.015);
    camera.position.set(Math.sin(angle)*distance,1.63,.015+Math.cos(angle)*distance);
  }else{
    camera.position.set(2.38,.99,3.05+Math.max(0,tall-1)*1.15);
    controls.target.set(0,.90,0);
  }
  controls.enableDamping=false;controls.update();controls.enableDamping=true;
}
function setFaceView(enabled){
  faceView=enabled;
  $('play').disabled=faceView;
  $('fire').disabled=faceView||!current;
  resetView();syncPlayback();
}
function options(){
  $('outfit').value=state.outfit;
  fill($('equipment'),equipmentOptions.map(k=>[k,k]),state.equipment);
  const armed=props.includes(state.equipment);
  $('prop-controls').hidden=!armed;$('movement').hidden=armed;
  fill($('animation'),movementOptions(),$('animation').value);
}
function play(name,once=false){
  if(!current)return;
  const clip=current.data.animations.find(a=>a.name===name);
  current.mixer.stopAllAction();
  if(clip){
    const action=current.mixer.clipAction(clip).reset();
    action.clampWhenFinished=once;action.setLoop(once?T.LoopOnce:T.LoopRepeat,once?1:Infinity);
    action.play();current.mixer.update(0);
  }
  $('clip-label').textContent=name;
}
function syncPlayback(){
  if(!current)return;
  syncPack();
  if(faceView){play('Neutral');return;}
  const armed=props.includes(state.equipment);
  play(armed?state.equipment+'-'+$('pose').value+'-Hold':$('animation').value||'Idle');
}
async function refresh(){
  options();if(!renderer)return;
  const key=++ticket, {outfit}=state;
  message('Loading character…');
  $('fire').disabled=true;
  let data;
  try{
    data=await loader.loadAsync(modelUrl('624700b7-female-animations.glb'));
    const root=data.scene;
    if(key!==ticket){empty(root);return;}
    cloth(root,outfit);
    if(current){scene.remove(current.data.scene);current.mixer.stopAllAction();empty(current.data.scene);}
    const mixer=new T.AnimationMixer(root);
    mixer.addEventListener('finished',()=>{if(current?.mixer===mixer)syncPlayback();});
    current={data,mixer,clips:data.animations.map(a=>a.name),ticket:key,pack:null,packState:'idle',packMount:fieldPackMount(root)};
    scene.add(root);message('');options();syncPlayback();$('fire').disabled=faceView;
  }catch{
    if(data)empty(data.scene);
    if(key===ticket)message('Could not load the preview.',refresh);
  }
}
$('name').value=state.name;
$('outfit').onchange=()=>{state.outfit=$('outfit').value;refresh();};
$('equipment').onchange=()=>{state.equipment=$('equipment').value;options();syncPlayback();};
$('animation').onchange=syncPlayback;$('pose').onchange=syncPlayback;
$('fire').onclick=()=>{if(current&&props.includes(state.equipment)){paused=false;updateButton();play(state.equipment+'-'+$('pose').value+'-Fire',true);}};
function updateButton(){$('play').textContent=paused?'Play':'Pause';$('play').setAttribute('aria-pressed',String(paused));}
$('play').onclick=()=>{paused=!paused;updateButton();};$('reset').onclick=resetView;
$('full-view').onclick=()=>setFaceView(false);
$('face-view').onclick=()=>setFaceView(true);
$('face-angle').onchange=resetView;
$('profile').onsubmit=e=>{
  e.preventDefault();const name=$('name').value.trim();
  if(!name){$('name').setCustomValidity('Enter a profile name.');$('name').reportValidity();return;}
  state.name=name;
  try{localStorage.setItem(storage,JSON.stringify({version:1,character:'field',...state}));$('save-status').textContent='Profile saved';}
  catch{$('save-status').textContent='Browser storage unavailable';}
};
$('name').oninput=()=>{$('name').setCustomValidity('');};
updateButton();
if(renderer){
  new ResizeObserver(()=>{
    if(!preview.clientWidth||!preview.clientHeight)return;
    renderer.setSize(preview.clientWidth,preview.clientHeight);
    camera.aspect=preview.clientWidth/preview.clientHeight;camera.updateProjectionMatrix();
  }).observe(preview);
  resetView();let last=performance.now();
  renderer.setAnimationLoop(now=>{
    const dt=Math.min(.05,(now-last)/1000);last=now;
    if(!paused)current?.mixer.update(dt);
    controls.update();renderer.render(scene,camera);
  });
}
refresh();


