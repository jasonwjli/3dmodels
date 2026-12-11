import './style.css';
import {clothingChoices, clothingSlots, fitWardrobe, outfits, restoreClothing} from './outfits.js';
import {accessoryOptions, fitAccessories, restoreAccessories} from './accessories.js';
import {dresses,skirtStyles} from './skirts.js';
import {fitHeels} from './heels.js';
import {bindWardrobeGallery} from './wardrobe-gallery.js';
import {captureIdlePose,createWardrobeThumbnails} from './wardrobe-thumbnails.js';
import {blendNeckSkin} from './neck-blend.js';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import modelVersions from './model-versions.generated.json';
import {movementNames,webPropNames as props} from '../retarget-movement.mjs';
import {equipmentAfterSelection,makeStowMounts,placeWeapon,propPoses,usesBackSlot} from './equipment-preview.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const $=id=>document.getElementById(id);
const equipmentSlots=['wearables','weapons'];
const characters={
  field:{label:'624700b7 · Slim athletic · 175 cm',file:'624700b7-female-animations.glb',height:1.75,shoulders:1,pelvis:1},
  '60171efe':{label:'60171efe · Athletic · 183 cm',file:'60171efe.glb',height:1.83,shoulders:1.16,pelvis:.99,eyewearLift:.015},
  '894b7e6b':{label:'894b7e6b · Lean · 166 cm',file:'894b7e6b.glb',height:1.66,shoulders:.96,pelvis:.93,eyewearLift:.015},
  '97861c5c':{label:'97861c5c · Stocky · 179 cm',file:'97861c5c.glb',height:1.79,shoulders:1.26,pelvis:1.10,eyewearLift:.015}
};
const storage='character-studio.profile.v1';
const emptyEquipment=()=>({pack:false,weapon:null});
const defaults={name:'',character:'field',clothing:restoreClothing(),accessories:restoreAccessories(),equipment:emptyEquipment()};
function restoreEquipment(saved){
  const weapon=typeof saved==='string'?saved:saved?.weapon;
  const pack=saved==='Field pack'||saved?.pack===true;
  return {
    pack,
    weapon:props.includes(weapon)&&!(pack&&usesBackSlot(weapon))?weapon:null,
  };
}
function restore(){
  try {
    const v=JSON.parse(localStorage.getItem(storage));
    if(!v||v.version!==1)return {...defaults};
    const character=Object.hasOwn(characters,v.character)?v.character:'field';
    const equipment=restoreEquipment(v.equipment);
    return {name:typeof v.name==='string'?v.name.trim().slice(0,32):'',character,
      clothing:restoreClothing(v.clothing,v.outfit),accessories:restoreAccessories(v.accessories),equipment};
  } catch{return {...defaults};}
}
let state=restore(), current=null, ticket=0, paused=matchMedia('(prefers-reduced-motion: reduce)').matches;
let lastMovement='Idle';
const preview=$('viewport');
const compactScreen=matchMedia('(max-width: 760px)');
let invalidatePreview=()=>{};
const scene=new T.Scene(), camera=new T.PerspectiveCamera(34,1,.04,60);
let faceView=false;
let drewModel=false;
let renderer,controls;
try{
  renderer=new T.WebGLRenderer({antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,compactScreen.matches?1:1.75));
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
function modelUrl(file,versioned=true){
  const version=modelVersions[file];
  if(versioned&&version&&import.meta.env.PROD)file=file.replace(/\.[^.]+$/,extension=>'.'+version+extension);
  const url=new URL(import.meta.env.BASE_URL+'models/'+file,document.baseURI);
  if(versioned&&version&&!import.meta.env.PROD)url.searchParams.set('v',version);
  return url;
}
async function fetchCharacterModel(url,signal,cache,onProgress){
  const response=await fetch(url,{signal,cache});
  if(!response.ok)throw new Error(`Model request failed: ${response.status} (${url.pathname})`);
  const length=Number(response.headers.get('Content-Length'));
  let bytes;
  if(length>0&&response.body&&!response.headers.get('Content-Encoding')&&onProgress){
    const reader=response.body.getReader();
    const output=new Uint8Array(length);
    let used=0;
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      output.set(value,used);used+=value.length;
      onProgress(Math.floor(used/length*100));
    }
    bytes=used===length?output.buffer:output.buffer.slice(0,used);
  }else bytes=await response.arrayBuffer();
  if(bytes.byteLength<12||new DataView(bytes).getUint32(0,false)!==0x676c5446){
    throw new Error(`Expected a GLB model at ${url.pathname}`);
  }
  return bytes;
}
let pendingCharacter;
function loadCharacter(file){
  if(pendingCharacter?.file===file)return pendingCharacter;
  pendingCharacter?.controller.abort();
  const controller=new AbortController();
  const request={file,controller};
  request.promise=(async()=>{
    const url=modelUrl(file);
    const progress=percent=>{
      if(pendingCharacter===request&&percent!==request.progress){
        request.progress=percent;
        message(percent<100?`Loading character… ${percent}%`:'Preparing 3D preview…');
      }
    };
    let bytes;
    if(modelVersions[file]){
      try{bytes=await fetchCharacterModel(url,controller.signal,'force-cache',progress);}
      catch(error){if(controller.signal.aborted)throw error;}
    }
    bytes??=await fetchCharacterModel(modelUrl(file,false),controller.signal,'reload',progress);
    if(controller.signal.aborted)throw controller.signal.reason;
    return loader.parseAsync(bytes,new URL('.',url).href);
  })().finally(()=>{if(pendingCharacter===request)pendingCharacter=null;});
  pendingCharacter=request;
  return request;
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
  const resources=new Set();
  o.traverse(node=>{
    if(!node.isMesh)return;
    resources.add(node.geometry);
    if(node.isSkinnedMesh)resources.add(node.skeleton);
    const materials=Array.isArray(node.material)?node.material.flat(Infinity):[node.material];
    for(const material of materials)resources.add(material);
  });
  for(const resource of resources){
    if(typeof resource?.dispose==='function')resource.dispose();
  }
  releaseImages(ownedImages(o));
}
function ownedImages(root){
  const textures=new Set();
  root.traverse(node=>{
    for(const material of [node.material].flat()){
      for(const value of Object.values(material??{}))if(value?.isTexture&&!value.isDataTexture)textures.add(value);
    }
  });
  return textures;
}
function releaseImages(textures){
  const images=new Set();
  for(const texture of textures){
    texture.dispose();
    if(texture.image?.close)images.add(texture.image);
  }
  for(const image of images)image.close();
}
function message(value,retry){
  const p=$('stage-status');p.textContent=value;
  if(retry){const button=document.createElement('button');button.textContent='Retry';button.onclick=retry;p.append(' ',button);}
}
async function loadFieldPack(owner){
  owner.packState='loading';
  showEquipmentStatus(owner);
  let bag;
  try{
    ({scene:bag}=await loader.loadAsync(modelUrl('field-pack.glb').href));
    if(current!==owner||owner.ticket!==ticket){empty(bag);return;}
    if(!owner.packMount)throw Error('Field Agent is missing the pack mount');
    const {rig,local}=owner.packMount;
    local.decompose(bag.position,bag.quaternion,bag.scale);
    rig.add(bag);
    owner.pack=bag;
    owner.packState='ready';
    syncPack();
  }catch{
    if(bag)empty(bag);
    owner.packState='error';
    showEquipmentStatus(owner);
  }
}
function syncPack(){
  invalidatePreview();
  const selected=state.equipment.pack;
  if(current.pack)current.pack.visible=selected;
  if(current.ticket!==ticket)return;
  if(selected&&current.packState==='idle')loadFieldPack(current);
  else showEquipmentStatus(current);
}
function visibleWeapon(){
  return faceView?null:state.equipment.weapon;
}
function selectedPropPose(){
  const pose=$('animation').value;
  const weapon=state.equipment.weapon;
  if(!weapon||wearingHeels()||!propPoses.includes(pose))return null;
  return current?.clips.includes(weapon+'-'+pose+'-Hold')&&current.clips.includes(weapon+'-'+pose+'-Fire')?pose:null;
}
function updateFire(){
  const available=!faceView&&selectedPropPose();
  $('fire').hidden=!available;
  $('fire').disabled=!available||current?.ticket!==ticket||!current.props.has(state.equipment.weapon);
}
function showEquipmentStatus(owner){
  if(current!==owner||owner.ticket!==ticket)return;
  const weapon=visibleWeapon();
  if(state.equipment.pack&&owner.packState==='error')return message('Could not load the field pack.',()=>loadFieldPack(owner));
  if(owner.failedProps.has(weapon))return message('Could not load '+weapon+'.',()=>{
    owner.failedProps.delete(weapon);
    syncProp();
  });
  if(state.equipment.pack&&owner.packState==='loading')return message('Loading field pack…');
  if(owner.pendingProps.has(weapon))return message('Loading '+weapon+'…');
  message('');
}
function syncProp(){
  const owner=current;
  const name=visibleWeapon();
  placeWeapon(owner,name,Boolean(selectedPropPose()&&name));
  updateFire();
  invalidatePreview();
  if(!name||owner.props.has(name)||owner.pendingProps.has(name)||owner.failedProps.has(name)){
    showEquipmentStatus(owner);
    return;
  }
  owner.pendingProps.add(name);
  showEquipmentStatus(owner);
  const url=modelUrl(name.toLowerCase()+'.glb');
  loader.loadAsync(url.href).then(({scene:prop})=>{
    if(current!==owner||owner.ticket!==ticket){empty(prop);return;}
    owner.props.set(name,prop);
    // Keep cached props in the scene tree so they are disposed on character changes.
    owner.stow.back.add(prop);
    try{placeWeapon(owner,visibleWeapon(),Boolean(selectedPropPose()&&!faceView));}
    catch(error){owner.props.delete(name);prop.removeFromParent();empty(prop);throw error;}
    updateFire();
    invalidatePreview();
  }).catch(error=>{
    if(current!==owner||owner.ticket!==ticket)return;
    console.error('Equipment preview failed to load',name,error);
    owner.failedProps.add(name);
  }).finally(()=>{
    owner.pendingProps.delete(name);
    showEquipmentStatus(owner);
  });
}
function fill(select,opts,value,fallback){
  select.replaceChildren(...opts.map(([key,label])=>new Option(label,key)));
  if(opts.some(([key])=>key===value))select.value=value;
  else if(opts.some(([key])=>key===fallback))select.value=fallback;
}
function movementOptions(){
  const names=current?.clips??[];
  const options=movementNames.filter(name=>name==='Idle'||(names.includes(name)&&(!wearingHeels()||name==='Walk')))
    .map(name=>[name,({'Run in place':'Run','Swim breaststroke':'Swim'})[name]??name]);
  const weapon=state.equipment.weapon;
  if(weapon&&!wearingHeels()){
    for(const pose of propPoses){
      const prefix=weapon+'-'+pose;
      if(names.includes(prefix+'-Hold')&&names.includes(prefix+'-Fire')){
        options.push([pose,pose+' · Weapon']);
      }
    }
  }
  return options;
}
function resetView(){
  $('full-view').setAttribute('aria-pressed',String(!faceView));
  $('face-view').setAttribute('aria-pressed',String(faceView));
  $('face-angle').hidden=!faceView;
  $('angle-cycle').hidden=!faceView;
  const toggleLabel=faceView?'Full body view':'Face view';
  $('view-toggle').setAttribute('aria-label',toggleLabel);
  $('view-toggle').title=toggleLabel;
  $('view-toggle').querySelector('use').setAttribute('href',faceView?'#icon-person':'#icon-face');
  $('angle-cycle').title='Face angle: '+$('face-angle').selectedOptions[0].textContent;
  preview.parentElement.classList.toggle('face-view',faceView);
  studioLights.forEach(light=>light.visible=!faceView);
  faceLights.forEach(light=>light.visible=faceView);
  if(!controls)return;
  renderer.setPixelRatio(Math.min(devicePixelRatio,compactScreen.matches&&!faceView?1:1.75));
  const tall=preview.clientHeight/Math.max(1,preview.clientWidth);
  const stature=characters[state.character].height/1.75;
  controls.minDistance=faceView?.34:1.25;
  controls.maxDistance=faceView?1.5:7;
  if(faceView){
    const angle=T.MathUtils.degToRad(Number($('face-angle').value));
    const distance=.75*Math.max(1,tall);
    controls.target.set(0,1.63*stature,.015);
    camera.position.set(Math.sin(angle)*distance,1.63*stature,.015+Math.cos(angle)*distance);
  }else{
    camera.position.set(2.38*stature,.99*stature,(3.05+Math.max(0,tall-1)*1.15)*stature);
    controls.target.set(0,.90*stature,0);
  }
  controls.enableDamping=false;controls.update();controls.enableDamping=true;
  invalidatePreview();
}
function setFaceView(enabled){
  faceView=enabled;
  $('play').disabled=faceView;
  $('fire').disabled=faceView||!current;
  resetView();options();syncPlayback();
}
function options(){
  $('avatar-label').textContent=characters[state.character].label;
  wardrobeOptions();
  $('heel-note').hidden=!wearingHeels();
  fill($('animation'),movementOptions(),$('animation').value,lastMovement);
  updateFire();
}
function wardrobeOptions(){
  refreshInventory();
}
function applyWardrobe(){
  invalidatePreview();
  wardrobeOptions();
  if(current?.character!==state.character)return;
  current.applyOutfit(state.clothing);
  current.applyAccessories(state.accessories);
  current.heels.select(state.clothing.footwear);
  if(current.heelMode!==wearingHeels()){
    current.heelMode=wearingHeels();
    options();
    syncPlayback();
  }
}
$('reset-wardrobe').onclick=()=>{
  state.clothing=restoreClothing();
  state.accessories=restoreAccessories();
  applyWardrobe();
};
function wearingHeels(){return state.clothing.footwear==='heels';}
function play(name,once=false){
  if(!current)return;
  current.heels.restore();
  const clip=current.data.animations.find(a=>a.name===name);
  const cinematicPose=clip&&/^(?:(?:MP5|Sniper)-Standing|Sniper-Prone)-(?:Hold|Fire)$/.test(name)&&name.split('-')[1];
  if(cinematicPose&&cinematicPose!==current.cinematicPose&&!paused){
    renderer.domElement.animate({opacity:[.5,1]},{duration:180,easing:'ease-out'});
  }
  current.cinematicPose=cinematicPose;
  const previous=current.previewAction;
  const returningToHold=clip&&name.endsWith('-Hold')&&previous?.paused&&
    previous.getClip().name===name.replace(/-Hold$/,'-Fire');
  if(!returningToHold)current.mixer.stopAllAction();
  current.previewAction=null;
  if(clip){
    const action=current.mixer.clipAction(clip).reset();
    action.clampWhenFinished=once;action.setLoop(once?T.LoopOnce:T.LoopRepeat,once?1:Infinity);
    if(returningToHold)action.crossFadeFrom(previous,cinematicPose ? .18 : .12,false);
    current.previewAction=action.play();
    current.mixer.update(0);
  }
  $('clip-label').textContent=name;
  invalidatePreview();
}
function syncPlayback(){
  if(!current||current.character!==state.character||current.ticket!==ticket)return;
  syncPack();
  syncProp();
  const pose=selectedPropPose();
  const name=faceView?(wearingHeels()?'Idle':'Neutral'):
    pose?state.equipment.weapon+'-'+pose+'-Hold':$('animation').value||'Idle';
  if(!faceView&&!pose)lastMovement=name;
  if(current.previewAction?.getClip().name!==name)play(name,name==='Lie down'||name==='Get up');
}
async function refresh(){
  options();
  if(!renderer)return;
  const key=++ticket, {character}=state;
  const requestedAt=performance.now();
  message('Loading character…');
  $('fire').disabled=true;
  let data;
  try{
    const design=characters[character];
    const request=loadCharacter(design.file);
    request.ticket=key;
    data=await request.promise;
    const root=data.scene;
    if(key!==ticket){if(request.ticket===key)empty(root);return;}
    try{blendNeckSkin(root,design.height);}
    catch(error){console.warn('Neck color matching skipped',error);}
    const applyOutfit=fitWardrobe(root,design);
    const applyAccessories=fitAccessories(root,design);
    const heels=fitHeels(root,design);
    const thumbnailPose=captureIdlePose(root,data.animations);
    applyOutfit(state.clothing);
    applyAccessories(state.accessories);
    heels.select(state.clothing.footwear);
    if(current){
      const old=current.data.scene;
      scene.remove(old);
      current.mixer.stopAllAction();
      current.mixer.uncacheRoot(old);
      empty(old);
    }
    const mixer=new T.AnimationMixer(root);
    mixer.addEventListener('finished',({action})=>{
      if(current?.mixer!==mixer)return;
      const next=({'Lie down':'Sleep','Get up':'Idle'})[action.getClip().name];
      if(next)$('animation').value=next;
      syncPlayback();
    });
    const propMount=root.getObjectByName('mixamorigRightHand');
    const stow=makeStowMounts(root,design);
    current={data,mixer,character,applyOutfit,applyAccessories,heels,thumbnailPose,heelMode:wearingHeels(),clips:data.animations.map(a=>a.name),ticket:key,requestedAt,pack:null,packState:'idle',packMount:fieldPackMount(root),propMount,stow,props:new Map(),pendingProps:new Set(),failedProps:new Set()};
    scene.add(root);message('');options();syncPlayback();
    invalidatePreview();
  }catch(error){
    if(data)empty(data.scene);
    if(key===ticket){
      console.error('Character preview failed to load',character,error);
      message('Could not load the preview.',refresh);
    }
  }
}
$('name').value=state.name;
fill($('character'),Object.entries(characters).map(([id,design])=>[id,design.label]),state.character);
$('character').onchange=()=>{
  state.character=$('character').value;
  normalizeWardrobe();
  resetView();refresh();
};
const presetIds=Object.keys(outfits);
const menswear=['tailcoat','suit','jacket'];
const womenswear=['aline-skirt','heels'];
const hasDressSlot=()=>['field','894b7e6b'].includes(state.character);
const availablePiece=id=>hasDressSlot()?!menswear.includes(id):!womenswear.includes(id);
function normalizeWardrobe(){
  if(!hasDressSlot())delete state.clothing.dress;
  for(const slot of clothingSlots){
    if(!availablePiece(state.clothing[slot]))state.clothing[slot]='trail';
  }
}
function inventoryItems(slot){
  if(slot==='wearables')return [['none','Clear equipment'],['Field pack','Field pack']];
  if(slot==='weapons')return [['none','Clear equipment'],...props.map(name=>[name,name])];
  if(slot==='outfit')return presetIds.filter(availablePiece).map(id=>[id,outfits[id].label]);
  if(slot==='dress')return [['none','No dress'],...dresses.map(id=>[id,skirtStyles[id].label])];
  if(Object.hasOwn(accessoryOptions,slot))return [['none','None'],...Object.entries(accessoryOptions[slot])];
  return clothingChoices(slot).filter(([id])=>availablePiece(id));
}
function equippedItem(slot){
  if(slot==='outfit'){
    const {top,bottom,footwear,dress}=state.clothing;
    return !dress&&top===bottom&&bottom===footwear?top:null;
  }
  if(Object.hasOwn(accessoryOptions,slot))return state.accessories[slot];
  return state.clothing[slot]??'none';
}
function equipItem(slot,id){
  if(equipmentSlots.includes(slot)){selectEquipment(id);return;}
  if(equippedItem(slot)===id)return;
  if(slot==='outfit')state.clothing=restoreClothing(null,id);
  else if(slot==='dress'&&id==='none')delete state.clothing.dress;
  else if(Object.hasOwn(accessoryOptions,slot))state.accessories[slot]=id;
  else state.clothing[slot]=id;
  applyWardrobe();
}
normalizeWardrobe();
const refreshInventory=bindWardrobeGallery({
  clothing:()=>['outfit','top','bottom','footwear',...(hasDressSlot()?['dress']:[])],
  accessories:Object.keys(accessoryOptions),
  equipment:equipmentSlots,
  items:inventoryItems,
  equipped:(slot,id)=>slot==='wearables'
    ? id==='Field pack'&&state.equipment.pack
    : slot==='weapons'?state.equipment.weapon===id
    : equippedItem(slot)===id,
  equip:equipItem,
  blocked:slot=>{
    if(state.clothing.dress&&(slot==='top'||slot==='bottom'))return 'Remove the dress to change this piece.';
    return '';
  },
  thumbnail:(slot,id)=>equipmentSlots.includes(slot)&&id!=='none'
    ? import.meta.env.BASE_URL+'wardrobe-equipment/'+id.toLowerCase().replace(' ','-')+'.png'
    : '',
});
function selectEquipment(name){
  const before=state.equipment;
  if(name!=='none'&&name!=='Field pack'&&!props.includes(name))return;
  state.equipment=equipmentAfterSelection(before,name);
  options();
  if(before.weapon!==state.equipment.weapon)syncPlayback();
  else if(current?.character===state.character&&current.ticket===ticket)syncPack();
  if(name==='Field pack'&&before.weapon&&!state.equipment.weapon){
    $('save-status').textContent=before.weapon+' removed to equip the pack';
  }else if(usesBackSlot(name)&&before.pack&&!state.equipment.pack){
    $('save-status').textContent='Field pack removed to equip '+name;
  }
}
$('animation').onchange=syncPlayback;
$('fire').onclick=()=>{
  const weapon=visibleWeapon();
  const pose=selectedPropPose();
  if(!weapon||!pose||current?.character!==state.character||current.ticket!==ticket||!current.props.has(weapon))return;
  paused=false;updateButton();play(weapon+'-'+pose+'-Fire',true);
};
function updateButton(){
  const label=paused?'Play':'Pause';
  $('play').querySelector('.button-copy').textContent=label;
  $('play').querySelector('use').setAttribute('href',paused?'#icon-play':'#icon-pause');
  $('play').setAttribute('aria-label',label);
  $('play').title=label;
  $('play').setAttribute('aria-pressed',String(paused));
}
$('play').onclick=()=>{paused=!paused;updateButton();invalidatePreview();};$('reset').onclick=resetView;
$('full-view').onclick=()=>setFaceView(false);
$('face-view').onclick=()=>setFaceView(true);
$('face-angle').onchange=resetView;
$('view-toggle').onclick=()=>setFaceView(!faceView);
$('angle-cycle').onclick=()=>{
  const angle=$('face-angle');
  angle.selectedIndex=(angle.selectedIndex+1)%angle.options.length;
  resetView();
};
$('profile').onsubmit=e=>{
  e.preventDefault();const name=$('name').value.trim();
  if(!name){$('name').setCustomValidity('Enter a profile name.');$('name').reportValidity();return;}
  state.name=name;
  try{localStorage.setItem(storage,JSON.stringify({version:1,...state}));$('save-status').textContent='Profile saved';}
  catch{$('save-status').textContent='Browser storage unavailable';}
};
$('name').oninput=()=>{$('name').setCustomValidity('');};
updateButton();
if(renderer){
  const renderThumbnails=createWardrobeThumbnails(renderer,scene,studioLights,faceLights,plinth,()=>invalidatePreview());
  let frame=0,last=null;
  invalidatePreview=()=>{
    if(!frame&&!document.hidden)frame=requestAnimationFrame(draw);
  };
  function draw(now){
    frame=0;
    if(document.hidden)return;
    const dt=last===null?0:Math.min(.05,(now-last)/1000);
    current?.heels.restore();
    if(!paused)current?.mixer.update(dt);
    const firstFrame=current&&!current.rendered;
    const moreThumbnails=current?.rendered&&renderThumbnails(current,state);
    current?.heels.apply(current.heelMode);
    controls.update(dt);
    renderer.render(scene,camera);
    if(firstFrame){
      const name=drewModel?'character-switch-to-frame':'character-navigation-to-frame';
      performance.clearMeasures(name);
      performance.measure(name,{start:drewModel?current.requestedAt:0,detail:current.character});
      drewModel=true;
    }
    if(current)current.rendered=true;
    if((current&&!paused)||firstFrame||moreThumbnails||frame){
      last=now;
      invalidatePreview();
    }else last=null;
  }
  controls.addEventListener('change',invalidatePreview);
  compactScreen.addEventListener('change',resetView);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden){
      cancelAnimationFrame(frame);frame=0;last=null;
    }else invalidatePreview();
  });
  new MutationObserver(invalidatePreview).observe($('wardrobe-panel'),{childList:true,subtree:true});
  new ResizeObserver(()=>{
    if(!preview.clientWidth||!preview.clientHeight)return;
    renderer.setSize(preview.clientWidth,preview.clientHeight);
    camera.aspect=preview.clientWidth/preview.clientHeight;camera.updateProjectionMatrix();
    invalidatePreview();
  }).observe(preview);
  resetView();
}
refresh();


