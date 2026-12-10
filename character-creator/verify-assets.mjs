import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {AnimationMixer, Box3, LoopOnce, Vector3} from 'three';

globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:1,height:1});
const loader=new GLTFLoader();
async function load(file){
  const data=await fs.readFile(new URL('./public/models/'+file,import.meta.url));
  return loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
}
const field=await load('624700b7-female-animations.glb');
const fieldFile='624700b7-female-animations.glb';
const master=await fs.readFile(new URL('../624700b7-animations/'+fieldFile,import.meta.url));
const browserAsset=await fs.readFile(new URL('./public/models/'+fieldFile,import.meta.url));
assert(master.equals(browserAsset),'Character Creator must use the canonical 624700b7 GLB');
const head=field.scene.getObjectByName('Head');
const faceMeshes=[];
head.traverse(mesh=>{if(mesh.morphTargetDictionary)faceMeshes.push(mesh);});
assert(faceMeshes.length>0);
assert(faceMeshes.some(mesh=>mesh.material.name==='Skin • three-view portrait'&&mesh.material.map),
  'Reference portrait geometry and texture are loaded');
for(const mesh of faceMeshes){
  assert.deepEqual(Object.keys(mesh.morphTargetDictionary),['BlinkLeft','BlinkRight','JawOpen','Smile']);
  assert.deepEqual(mesh.morphTargetInfluences,[0,0,0,0]);
  const positions=mesh.geometry.attributes.position;
  for(const morph of mesh.geometry.morphAttributes.position.slice(2)){
    for(let i=0;i<positions.count;i++){
      if(positions.getY(i)<1.585)continue;
      assert(Math.hypot(morph.getX(i),morph.getY(i),morph.getZ(i))<1e-5,'Mouth morph stays out of eye region');
    }
  }
}
const props=['Pistol','Rifle','MP5','MK4','Sniper'];
for(const name of props){
  const url=new URL('../624700b7-animations/Equipment/'+name.toLowerCase()+'.glb',import.meta.url);
  const data=await fs.readFile(url);
  const standalone=await loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
  const meshSignatures=root=>{
    const signatures=[];
    root.traverse(mesh=>{
      if(mesh.isMesh){
        assert(mesh.geometry.attributes.uv,name+' texture coordinates');
        assert(mesh.material.map&&mesh.material.normalMap&&mesh.material.roughnessMap&&mesh.material.metalnessMap,
          name+' PBR texture maps');
        signatures.push([mesh.material.name,mesh.geometry.attributes.position.count]);
      }
    });
    return signatures;
  };
  let mounted;
  field.scene.traverse(node=>{if(node.name.replace(/[_ ]/g,'')===name+'Prop')mounted=node;});
  assert(mounted,name+' mount');
  const signatures=meshSignatures(standalone.scene);
  assert(signatures.length>=3,name+' standalone materials');
  assert.deepEqual(signatures,meshSignatures(mounted),name+' embedded model');
}
const mixer=new AnimationMixer(field.scene);
const action=name=>mixer.clipAction(field.animations.find(x=>x.name===name));
const select=name=>{mixer.stopAllAction();const a=action(name).reset().play();mixer.update(0);return a;};
const shown=()=>props.filter(p=>{let hit;field.scene.traverse(o=>{if(o.name.replace(/[_ ]/g,'')===p+'Prop')hit=o;});return hit?.scale.x>.5;});
for(const prop of props)for(const pose of ['Standing','Kneeling','Prone']){
  const hold=prop+'-'+pose+'-Hold',fire=prop+'-'+pose+'-Fire';
  for(const name of [hold,fire]){
    const clip=field.animations.find(clip=>clip.name===name);
    for(const hand of ['Left','Right']){
      for(const digit of ['Thumb','Index','Middle','Ring','Pinky']){
        assert(clip.tracks.some(track=>track.name.replace(/[:_]/g,'')
          .includes('mixamorig'+hand+'Hand'+digit+'1.quaternion')),name+' '+hand+' '+digit);
      }
    }
  }
  select(hold);assert.deepEqual(shown(),[prop]);
  let completed=false;
  const onFinish=()=>{completed=true;};
  mixer.addEventListener('finished',onFinish);
  const a=select(fire);a.clampWhenFinished=true;a.setLoop(LoopOnce,1);
  mixer.update(a.getClip().duration+.02);
  assert(completed,fire);mixer.removeEventListener('finished',onFinish);
  select(hold);assert.deepEqual(shown(),[prop]);
  select('Walk');assert.deepEqual(shown(),[]);
}
console.log('15 prop/pose combinations, Fire completion, and prop cleanup passed.');
const pack=(await load('field-pack.glb')).scene;
const spine=field.scene.getObjectByName('mixamorigSpine2')??field.scene.getObjectByName('mixamorig:Spine2');
assert(spine,'Pack attachment bone');
const materials=new Set();
pack.traverse(node=>{if(node.isMesh)materials.add(node.material);});
for(const name of ['Olive ripstop nylon','Charcoal spacer mesh']){
  const material=[...materials].find(item=>item.name===name);
  assert(material?.map&&material.normalMap&&material.roughnessMap,name+' embedded PBR maps');
}
const extent=new Box3().setFromObject(pack).getSize(new Vector3());
assert(extent.x>.2&&extent.x<.32&&extent.y>.32&&extent.y<.45,'Pack dimensions in meters');
mixer.stopAllAction();
field.scene.add(pack);
pack.position.set(0,1.28,-.145);
field.scene.updateMatrixWorld(true);
spine.attach(pack);
const local=pack.position.clone();
for(const clip of ['Idle','Walk','Run in place','Swim breaststroke','Tread water']){
  const playing=select(clip);
  mixer.update(playing.getClip().duration*.4);
  assert(pack.parent===spine&&pack.position.equals(local),clip+' pack mount');
  assert(pack.getWorldPosition(new Vector3()).toArray().every(Number.isFinite),clip+' pack position');
}
console.log('Field pack dimensions, PBR maps, and attachment through five previews passed.');
const shoulders=['LeftArm','RightArm'].map(name=>field.scene.getObjectByName('mixamorig'+name) ??
  field.scene.getObjectByName('mixamorig:'+name));
assert(shoulders.every(Boolean),'Shoulder measurements require both upper arm joints');
const shoulderWidth=()=>shoulders[0].getWorldPosition(new Vector3())
  .distanceTo(shoulders[1].getWorldPosition(new Vector3()));
select('Idle');
const standingWidth=shoulderWidth();
for(const clip of ['Walk','Walk in place','Run in place']){
  const anim=select(clip);
  const step=anim.getClip().duration/16;
  for(let frame=0;frame<16;frame++){
    assert(Math.abs(shoulderWidth()-standingWidth)<.012,clip+' shoulder width matches standing');
    mixer.update(step);
  }
}
console.log('Walk and Run shoulder width stays within 12 mm of Idle.');
const ankles=['LeftFoot','RightFoot'].map(name=>field.scene.getObjectByName('mixamorig'+name) ??
  field.scene.getObjectByName('mixamorig:'+name));
assert(ankles.every(Boolean),'Running stance requires both ankle joints');
const ankleWidth=()=>Math.abs(ankles[0].getWorldPosition(new Vector3()).x-
  ankles[1].getWorldPosition(new Vector3()).x);
select('Idle');
const idleStance=ankleWidth();
const run=select('Run in place');
for(let frame=0;frame<24;frame++){
  assert(Math.abs(ankleWidth()-idleStance)<.012,'Running ankle width matches standing');
  mixer.update(run.getClip().duration/24);
}
console.log('Running ankle width stays within 12 mm of Idle.');
function hair(name){
  let result;
  field.scene.traverse(node=>{if(node.name.replace(/[ _]/g,'')===name)result=node;});
  assert(result?.morphTargetInfluences,name+' swim morph');
  return result;
}
const tail=hair('Tiedhair'), bun=hair('Coiledswimbun');
select('Idle');
assert.deepEqual([tail.morphTargetInfluences[0],bun.morphTargetInfluences[0]],[0,1]);
select('Swim breaststroke');
assert.deepEqual([tail.morphTargetInfluences[0],bun.morphTargetInfluences[0]],[1,0]);
console.log('Reference ponytail and swim bun switch correctly.');

