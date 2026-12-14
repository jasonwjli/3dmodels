import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {AnimationMixer,Box3,BufferGeometry,DoubleSide,Float32BufferAttribute,Group,LoopOnce,Mesh,
  MeshBasicMaterial,Raycaster,Vector3} from 'three';
import {characters} from './src/characters.js';
import {fieldPackMount} from './src/field-pack.js';
import {blendNeckSkin} from './src/neck-blend.js';
import {isolateWardrobeItem} from './src/wardrobe-thumbnails.js';
import {ConvexHull} from 'three/addons/math/ConvexHull.js';
import {OBB} from 'three/addons/math/OBB.js';
import {clothingChoices,fitWardrobe,outfitPresets,outfits,resolveOutfit,restoreClothing,wardrobeBody} from './src/outfits.js';
import {accessoryOptions, fitAccessories, restoreAccessories} from './src/accessories.js';
import {dresses, separateBottoms, skirtStyles} from './src/skirts.js';
import {fitHeels, sportShoes} from './src/heels.js';
import {isWebAnimation,movementNames,webPropNames} from './retarget-movement.mjs';
import {generatedModels,generatedPublic} from './asset-paths.mjs';
import {equipmentAfterSelection,makeStowMounts,placeWeapon,restoreEquipment} from './src/equipment-preview.js';
import {createWearable,crossbodyBackId,crossbodyHipId,fieldPackId,wearables} from './src/wearables.js';

globalThis.self=globalThis;
globalThis.createImageBitmap=async()=>({width:1,height:1});
const equipped=restoreEquipment({pack:true,weapon:'Pistol'},webPropNames);
assert.deepEqual(equipped,{wearables:{back:fieldPackId,chest:null,waist:null,hip:null},weapon:'Pistol'});
assert.deepEqual(restoreEquipment(fieldPackId,webPropNames).wearables,equipped.wearables);
let gear=equipped;
for(const id of ['academy-pack',crossbodyHipId,'waist-pack'])gear=equipmentAfterSelection(gear,'wearables',id);
assert.deepEqual(gear,{wearables:{back:'academy-pack',chest:null,waist:'waist-pack',hip:crossbodyHipId},weapon:'Pistol'});
assert.deepEqual(restoreEquipment(JSON.parse(JSON.stringify(gear)),webPropNames),gear);
assert.deepEqual(restoreEquipment({wearables:{back:'academy-pack',chest:crossbodyHipId,waist:'waist-pack'},weapon:'Pistol'},webPropNames),gear);
const chestPack=equipmentAfterSelection(gear,'wearables','chest-pack');
assert.deepEqual(chestPack,{...gear,wearables:{...gear.wearables,chest:'chest-pack'}});
assert.deepEqual(equipmentAfterSelection(chestPack,'wearables','chest-pack').wearables,{...gear.wearables,chest:null});
assert.deepEqual(equipmentAfterSelection(gear,'wearables','none'),restoreEquipment('Pistol',webPropNames));
assert.deepEqual(equipmentAfterSelection(gear,'weapons','none'),{...gear,weapon:null});
const stowed=equipmentAfterSelection(gear,'weapons','MP5');
assert.deepEqual(stowed,{wearables:{...gear.wearables,back:null},weapon:'MP5'});
assert.deepEqual(equipmentAfterSelection(stowed,'wearables','hiking-pack'),{wearables:{...gear.wearables,back:'hiking-pack'},weapon:null});
const rearBag=equipmentAfterSelection(chestPack,'wearables',crossbodyBackId);
assert.deepEqual(rearBag,{...chestPack,wearables:{...chestPack.wearables,back:crossbodyBackId,hip:null}});
assert.deepEqual(equipmentAfterSelection(rearBag,'wearables',crossbodyHipId).wearables,{...chestPack.wearables,back:null});
assert.deepEqual(equipmentAfterSelection(rearBag,'wearables','academy-pack').wearables,{...rearBag.wearables,back:'academy-pack'});
assert.deepEqual(restoreEquipment(JSON.parse(JSON.stringify(rearBag)),webPropNames),rearBag);
assert.equal(resolveOutfit('training'),'training');
assert.equal(resolveOutfit('tracksuit'),'tracksuit');
assert.equal(resolveOutfit('missing'),'trail');
assert.deepEqual(restoreClothing(null,'training'),{top:'training',bottom:'training',footwear:'training'});
assert.deepEqual(restoreClothing({top:'christmas',bottom:'party-skirt',footwear:'field'}),
  {top:'christmas',bottom:'party-skirt',footwear:'field'});
assert.deepEqual(restoreClothing({top:'casual',bottom:'missing',footwear:'workwear'}),{top:'casual',bottom:'trail',footwear:'workwear'});
assert.equal(restoreAccessories({hat:'missing',wrist:'watch'}).wrist,'watch');
assert.equal(restoreAccessories({hat:'missing'}).hat,'none');
const uniformSets=['academy','school-sport','office','police','military'];
for(const id of uniformSets){
  assert.ok(outfitPresets[id]);
  for(const slot of ['top','bottom','footwear']){
    assert.equal(restoreClothing(null,id)[slot],id);
    assert.ok(clothingChoices(slot).some(([item,label])=>item===id&&label));
  }
}
assert.deepEqual(restoreClothing(null,'office-skirt-set'),{top:'office',bottom:'office-skirt',footwear:'office'});
assert.deepEqual(restoreClothing(null,'academy-skirt-set'),{top:'academy',bottom:'academy-skirt',footwear:'academy'});
const loader=new GLTFLoader();
async function load(file){
  const data=await fs.readFile(file instanceof URL?file:new URL(file,generatedModels));
  return loader.parseAsync(data.buffer.slice(data.byteOffset,data.byteOffset+data.byteLength),'');
}
const field=await load('624700b7-female-animations.glb');
const fieldFile='624700b7-female-animations.glb';
const master=await fs.readFile(new URL('../624700b7-animations/'+fieldFile,import.meta.url));
const browserAsset=await fs.readFile(new URL(fieldFile,generatedModels));
const glbJson=b=>JSON.parse(b.subarray(20,20+b.readUInt32LE(12)));
assert.deepEqual(glbJson(browserAsset).animations,glbJson(master).animations.filter(clip=>isWebAnimation(clip.name)),
  'Field Agent retains the published canonical animation channels');
function bodyPositions(file,name){
  const json=glbJson(file);
  const node=json.nodes.find(entry=>entry.name===name);
  const accessor=json.accessors[json.meshes[node.mesh].primitives[0].attributes.POSITION];
  const view=json.bufferViews[accessor.bufferView];
  const start=28+file.readUInt32LE(12)+(view.byteOffset??0)+(accessor.byteOffset??0);
  return file.subarray(start,start+accessor.count*12);
}
{
  const donor=await fs.readFile(new URL('../HumanModels/624700b7/624700b7.glb',import.meta.url));
  assert(bodyPositions(browserAsset,'Continuous body').equals(bodyPositions(donor,'Torso')),
    'Field Agent uses the latest body positions');
}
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
const props=webPropNames;
for(const name of ['rifle','mk4']){
  await assert.rejects(fs.access(new URL(name+'.glb',generatedModels)),{code:'ENOENT'});
  await assert.rejects(fs.access(new URL('wardrobe-equipment/'+name+'.png',generatedPublic)),{code:'ENOENT'});
}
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
  const lazy=await load(name.toLowerCase()+'.glb');
  assert.deepEqual(meshSignatures(lazy.scene),signatures,name+' deferred model retains materials and geometry');
  assert.deepEqual(meshSignatures(mounted),[],name+' mesh is deferred in the web preview');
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
console.log(props.length*3+' prop/pose combinations, Fire completion, and prop cleanup passed.');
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

function posedSurface(source,appearance){
  const geometry=new BufferGeometry().setIndex(source.geometry.index);
  const positions=new Float32BufferAttribute(new Float32Array(source.geometry.attributes.position.count*3),3);
  geometry.setAttribute('position',positions);
  const mesh=new Mesh(geometry,appearance), point=new Vector3();
  return {mesh,update(){
    for(let i=0;i<positions.count;i++){
      source.getVertexPosition(i,point).applyMatrix4(source.matrixWorld);
      positions.setXYZ(i,point.x,point.y,point.z);
    }
    geometry.computeBoundingSphere();
  }};
}

const rayMaterial=new MeshBasicMaterial({side:DoubleSide});
const ray=new Raycaster(), towardBody=new Vector3(0,0,-1);
const strapCenter=(strap,row)=>strap.getVertexPosition(row*9,new Vector3())
  .add(strap.getVertexPosition(row*9+4,new Vector3())).multiplyScalar(.5).applyMatrix4(strap.matrixWorld);
function compartmentBounds(model){
  const compartment=model.getObjectByName('Main compartment');
  if(!compartment.geometry.boundingBox)compartment.geometry.computeBoundingBox();
  return new OBB().fromBox3(compartment.geometry.boundingBox).applyMatrix4(compartment.matrixWorld);
}
for(const design of Object.values(characters)){
  const {scene:root,animations}=await load(design.file);
  const body=wardrobeBody(root), apply=fitWardrobe(root,design);
  const accessories=fitAccessories(root,design);
  const cloth=root.getObjectByName('Fitted garment layers');
  const mount=fieldPackMount(root,design), {scene:bag}=await load('field-pack.glb');
  mount.local.decompose(bag.position,bag.quaternion,bag.scale);
  mount.rig.add(bag);
  const {harness,refit}=mount.attach(bag);
  assert.equal(harness.children.length,2);
  const player=new AnimationMixer(root);
  const generated=[];
  for(const [id,item] of Object.entries(wearables)){
    if(id===fieldPackId)continue;
    const model=createWearable(id);
    let fit;
    if(id===crossbodyHipId||id===crossbodyBackId)fit=mount.attachCrossbody(model,id===crossbodyBackId);
    else if(item.mount==='back'){
      mount.local.decompose(model.position,model.quaternion,model.scale);
      mount.rig.add(model);
      fit=mount.attach(model);
    }else fit=mount.attachFront(model,id);
    generated.push({id,item,model,...fit});
  }
  const findModel=id=>generated.find(piece=>piece.id===id).model;
  const hipBag=findModel(crossbodyHipId), waistBag=findModel('waist-pack'), chestBag=findModel('chest-pack');
  const joint=name=>body.skeleton.bones.find(bone=>bone.name.replace(/[:_]/g,'')==='mixamorig'+name);
  const forearm=joint('LeftForeArm'), hand=joint('LeftHand'), fingers=joint('LeftHandMiddle2');
  const surfaces=[posedSurface(body,rayMaterial),posedSurface(cloth,rayMaterial)];
  for(const outfit of ['training','jacket','police']){
    const clothing=restoreClothing(null,outfit);
    apply(clothing);
    const gear=outfit==='police'?{vest:'police'}:{};
    accessories(gear);
    refit(clothing,gear);
    for(const piece of generated)piece.refit(clothing,gear,true);
    if(gear.vest)surfaces.push(posedSurface(root.getObjectByName('vest-'+gear.vest).children[0],rayMaterial));
    player.stopAllAction();
    root.updateMatrixWorld(true);
    for(const surface of surfaces)surface.update();
    const torsoMeshes=surfaces.map(item=>item.mesh);
    for(const strap of harness.children){
      const sign=strap.name.includes('left')?1:-1;
      const crest=strapCenter(strap,17), flank=strapCenter(strap,54);
      ray.set(new Vector3(crest.x,crest.y+.2,crest.z),new Vector3(0,-1,0));
      const shoulderSurface=ray.intersectObjects(torsoMeshes,false)[0];
      assert.ok(shoulderSurface&&crest.y>=shoulderSurface.point.y,
        design.label+' '+outfit+' strap passes over the shoulder');
      ray.set(new Vector3(flank.x+sign*.3,flank.y,flank.z),new Vector3(-sign,0,0));
      const sideSurface=ray.intersectObjects(torsoMeshes,false)[0];
      assert.ok(!sideSurface||(flank.x-sideSurface.point.x)*sign>=-.004,
        design.label+' '+outfit+' strap wraps around the side');
    }
    for(const clip of ['Idle','Walk','Run in place']){
      player.stopAllAction();
      const action=player.clipAction(animations.find(animation=>animation.name===clip)).reset().play();
      for(let frame=0;frame<3;frame++){
        player.update(action.getClip().duration/3);
        root.updateMatrixWorld(true);
        for(const surface of surfaces)surface.update();
        for(const strap of harness.children){
          const sign=strap.name.includes('left')?1:-1;
          assert.ok(strapCenter(strap,0).distanceTo(bag.localToWorld(new Vector3(sign*.063,.092,.035)))<.001);
          assert.ok(strapCenter(strap,64).distanceTo(bag.localToWorld(new Vector3(sign*.106,-.175,.033)))<.001);
          for(const row of [33,38,42]){
            const point=strapCenter(strap,row);
            ray.set(new Vector3(point.x,point.y,point.z+.5),towardBody);
            const surface=ray.intersectObjects(torsoMeshes,false)[0];
            assert.ok(!surface||point.z>=surface.point.z-.004,
              design.label+' '+outfit+' '+clip+' front shoulder strap stays visible');
          }
        }
        for(const {id,item,model,harness:strap} of generated){
          const bounds=new Box3().setFromObject(model);
          assert.ok(!bounds.isEmpty(),id+' has wearable geometry');
          assert.ok(bounds.min.toArray().every(Number.isFinite),id+' follows the rig');
          if(id===crossbodyHipId||id===crossbodyBackId){
            const ends=[strapCenter(strap,0),strapCenter(strap,64)];
            for(const sign of [-1,1]){
              const anchor=model.localToWorld(new Vector3(sign*.076,.047,.006));
              assert.ok(Math.min(...ends.map(point=>point.distanceTo(anchor)))<.001,
                design.label+' '+clip+' '+id+' strap stays attached at both ends');
            }
          }else if(item.mount==='back'){
            for(const piece of strap.children){
              const sign=piece.name.includes('left')?1:-1;
              assert.ok(strapCenter(piece,0).distanceTo(model.localToWorld(new Vector3(sign*.063,.092,.035)))<.001);
            }
          }else{
            for(const row of item.mount==='waist'?[0,4,60]:[51,57,64]){
              const point=strapCenter(strap,row);
              ray.set(new Vector3(point.x,point.y,point.z+.5),towardBody);
              const surface=ray.intersectObjects(torsoMeshes,false)[0];
              assert.ok(!surface||point.z>=surface.point.z-.010,
                design.label+' '+outfit+' '+clip+' '+id+' front strap stays outside the torso');
            }
          }
        }
        const hipBounds=compartmentBounds(hipBag);
        const waistBounds=compartmentBounds(waistBag);
        const chestBounds=compartmentBounds(chestBag);
        assert.ok(!hipBounds.intersectsOBB(waistBounds)&&!hipBounds.intersectsOBB(chestBounds),
          design.label+' '+outfit+' '+clip+' hip bag clears the waist and chest packs');
        assert.ok(!chestBounds.intersectsOBB(waistBounds),design.label+' '+outfit+' '+clip+' chest pack clears the waist pack');
        const wrist=hand.getWorldPosition(new Vector3());
        for(const point of [forearm.getWorldPosition(new Vector3()).lerp(wrist,.7),wrist,fingers.getWorldPosition(new Vector3())]){
          assert.ok(hipBounds.clampPoint(point,new Vector3()).distanceTo(point)>.025,
            design.label+' '+outfit+' '+clip+' hip bag clears the arm swing');
        }
      }
    }
  }
  for(const surface of surfaces)surface.mesh.geometry.dispose();
}
rayMaterial.dispose();
console.log('Both Field Pack straps stay attached on four characters through three motions, including over the police vest.');
console.log('Wearables, including both crossbody placements, follow all four rigs through Idle, Walk, and Run.');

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
const wrists=['LeftHand','RightHand'].map(name=>field.scene.getObjectByName('mixamorig'+name) ??
  field.scene.getObjectByName('mixamorig:'+name));
assert(wrists.every(Boolean),'Walking grip checks require both wrist joints');
for(const name of ['Walk','Walk in place']){
  const walking=select(name);
  for(let frame=0;frame<32;frame++){
    const width=Math.abs(wrists[0].getWorldPosition(new Vector3()).x-wrists[1].getWorldPosition(new Vector3()).x);
    assert(width<.575,name+' keeps both hands close to the sides');
    mixer.update(walking.getClip().duration/32);
  }
}
console.log('Walking wrist spread stays below 57.5 cm.');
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

function verifyWardrobe(root,body,design,mixer,clips){
  const portrait=root.getObjectByName('Head');
  const headColors=portrait.geometry.attributes.color;
  const headTint=portrait.material.vertexColors;
  const oldBodyColors=body.geometry.attributes.color;
  let image;
  globalThis.document={createElement:()=>({getContext:()=>({
    drawImage(source){image=source;},
    getImageData(){
      const pixel=image===portrait.material.map?.image?[211,161,115,255]:[150,101,79,255];
      return {data:new Uint8ClampedArray(pixel)};
    },
  })})};
  try{blendNeckSkin(root,design.height);}finally{delete globalThis.document;}
  assert.equal(portrait.geometry.attributes.color,headColors,'skin matching preserves the face vertex colors');
  assert.equal(portrait.material.vertexColors,headTint,'skin matching preserves the face material');
  assert(body.material.vertexColors&&body.geometry.attributes.color,'body tint uses standard vertex colors');
  assert(body.geometry.attributes.color.array.every(Number.isFinite),'body tint contains finite colors');
  const bodyColors=body.geometry.attributes.color, positions=body.geometry.attributes.position;
  let correctedLeg=false;
  for(let i=0;i<positions.count;i++){
    if(positions.getY(i)>.70*design.height/1.75)continue;
    if(Math.abs(bodyColors.getX(i)-(oldBodyColors?.getX(i)??1))>.001){
      correctedLeg=true;
      break;
    }
  }
  assert(correctedLeg,'skin correction reaches the legs');
  const vertexIds=body.geometry.index.array.slice().sort();
  const outfit=fitWardrobe(root,design);
  const garment=root.getObjectByName('Fitted garment layers');
  assert(garment?.isSkinnedMesh&&garment.skeleton===body.skeleton,'garment layers follow the body rig');
  const accessories=fitAccessories(root,design);
  outfit('trail');
  assert(garment.material.slice(1).every(material=>!material.vertexColors),'skin tint leaves the clothing unchanged');
  accessories({eyewear:'clear'});
  root.updateMatrixWorld(true);
  const isolated=isolateWardrobeItem(root,'eyewear','clear',restoreClothing());
  assert(!body.visible&&!root.getObjectByName('Head').visible&&
    root.getObjectByName('eyewear-clear').children.every(mesh=>mesh.visible),'thumbnail shows eyewear alone');
  assert(!isolated.bounds.isEmpty());
  isolated.restore();
  assert(body.visible&&root.getObjectByName('Head').visible,'thumbnail restores the live character');
  accessories({});
  const shoes=fitHeels(root,design);
  for(const id of Object.keys(sportShoes)){
    assert.equal(restoreClothing({footwear:id}).footwear,id,'sport shoe restores from profile');
    outfit({top:'training',bottom:'training',footwear:id});
    shoes.select(id);
    const pair=[];
    root.traverse(node=>{if(node.name.startsWith(id+'-'))pair.push(node);});
    assert.equal(pair.length,2,id+' includes both shoes');
    assert(pair.every(shoe=>shoe.parent.isBone&&shoe.visible&&shoe.children.length>=7),
      id+' styled shoe geometry is mounted and visible');
    for(const shoe of pair){
      if(id==='adidas-trainer'){
        const cap=shoe.getObjectByName('Fitted toe box');
        assert(cap,'Terrace Sneaker has a fitted toe box');
        const foot=shoe.parent;
        const toe=foot.skeleton?.bones.find(bone=>bone.name===foot.name.replace(/Foot$/,'ToeBase'))
          ??body.skeleton.bones.find(bone=>bone.name===foot.name.replace(/Foot$/,'ToeBase'));
        root.updateMatrixWorld(true);
        const fore=root.worldToLocal(toe.getWorldPosition(new Vector3()));
        const side=root.worldToLocal(foot.getWorldPosition(new Vector3())).x;
        const vertices=body.geometry.attributes.position;
        const capVertices=cap.geometry.attributes.position;
        const hull=new ConvexHull().setFromPoints(Array.from({length:capVertices.count},
          (_,i)=>new Vector3().fromBufferAttribute(capVertices,i)));
        let count=0;
        for(let i=0;i<vertices.count;i++){
          const vertex=new Vector3().fromBufferAttribute(vertices,i);
          if(Math.sign(vertex.x)!==Math.sign(side)||vertex.y>=.081*design.height/1.75||
             vertex.z<=fore.z-.020*design.height/1.75)continue;
          count++;
          const point=cap.worldToLocal(body.localToWorld(vertex));
          assert(hull.faces.every(face=>face.distanceToPoint(point)<.00002),'Terrace toe box encloses the model toes');
        }
        assert(count>0,'Terrace toe fit tested against foot geometry');
      }
      const outline=shoe.children[1].geometry.attributes.position;
      let front=0,back=0,span=0;
      for(let i=0;i<outline.count;i++){
        front=Math.max(front,outline.getZ(i));
        back=Math.min(back,outline.getZ(i));
        span=Math.max(span,Math.abs(outline.getX(i)));
      }
      for(let i=0;i<outline.count;i++){
        if(outline.getZ(i)>front*.96||outline.getZ(i)<back*.96){
          assert(Math.abs(outline.getX(i))<span*.35,id+' has rounded toes and heels');
        }
      }
    }
  }
  root.updateMatrixWorld(true);
  const head=root.getObjectByName('Head');
  head.geometry.computeBoundingBox();
  const {min,max}=head.geometry.boundingBox;
  const oldLensZ=max.z+.006*design.height/1.75;
  const waistVertices=body.geometry.attributes.position;
  const stature=design.height/1.75;
  let waistWidth=0;
  for(let i=0;i<waistVertices.count;i++){
    if(Math.abs(waistVertices.getY(i)-1.037*stature)<.010*stature&&Math.abs(waistVertices.getX(i))<.21*stature){
      waistWidth=Math.max(waistWidth,Math.abs(waistVertices.getX(i)));
    }
  }
  for(const id of Object.keys(accessoryOptions.belt)){
    const band=root.getObjectByName('belt-'+id).children[0].geometry;
    band.computeBoundingBox();
    const box=band.boundingBox;
    assert(box.max.y-box.min.y<.016*stature,id+' slim belt band');
    assert(waistWidth>0&&Math.abs(box.max.x-waistWidth)<.016*stature,id+' follows torso width');
  }
  for(const name of ['clear','shades']){
    const frame=root.getObjectByName('eyewear-'+name);
    const point=root.worldToLocal(frame.getWorldPosition(new Vector3()));
    assert(oldLensZ-point.z>.006,'glasses stay close to the head');
    assert(Math.abs(point.y-(max.y-.145*design.height/1.75+(design.eyewearLift??0)))<1e-6,
      'glasses use the character-specific eye height');
  }
  for(const name of ['cap','beanie']){
    const dome=root.getObjectByName('hat-'+name).children[0];
    assert(dome.scale.x<(max.x-min.x)*.63&&dome.scale.z<(max.z-min.z)*.645,
      'hat crown is smaller than the original fit');
  }
  const bone=body.skeleton.bones.find(entry=>entry.name.endsWith('LeftForeArm'));
  for(const name of ['Idle','Walk','Run in place']){
    mixer.stopAllAction();
    const clip=clips.find(entry=>entry.name===name);
    const action=mixer.clipAction(clip).play();
    mixer.update(clip.duration*.34);
    root.updateMatrixWorld(true);
    const before=bone.getWorldPosition(new Vector3());
    const time=action.time;
    for(const id of Object.keys(outfits)){
      outfit(id);
      assert.equal(action.time,time);
      assert(garment.material[1].map&&garment.geometry.groups.some(group=>group.materialIndex===1),
        id+' textured shell renders');
      assert(bone.getWorldPosition(new Vector3()).equals(before));
      assert([1,2,3].every(slot=>body.geometry.groups.some(group=>group.materialIndex===slot&&group.count>0)),
        id+' top, bottom and footwear render');
      if(uniformSets.includes(id)){
        assert.ok(garment.geometry.groups.some(group=>group.materialIndex===7&&group.count),
          id+' uniform trim is modeled');
        shoes.select(id);
        const thumbnail=isolateWardrobeItem(root,'footwear',id,restoreClothing(null,id));
        assert.ok(!thumbnail.bounds.isEmpty(),id+' has isolated shoe geometry for the thumbnail');
        thumbnail.restore();
      }
    }
    outfit({top:'street',bottom:'training',footwear:'workwear'});
    assert.equal(action.time,time);
    for(const id of Object.keys(skirtStyles)){
      outfit({top:id==='tailcoat'?'tailcoat':'ballroom',bottom:separateBottoms.includes(id)?id:'ballroom',
        dress:dresses.includes(id)?id:undefined,footwear:'party'});
      const skirt=root.getObjectByName(id);
      assert(skirt?.visible&&skirt.isSkinnedMesh&&skirt.skeleton===body.skeleton,id+' rigged skirt');
      root.updateMatrixWorld(true);
      const tip=skirt.getVertexPosition(skirt.geometry.attributes.position.count-12,new Vector3());
      assert([tip.x,tip.y,tip.z].every(Number.isFinite),id+' skinned preview frame');
      for(const other of Object.keys(skirtStyles)){
        if(other!==id)assert(!root.getObjectByName(other)?.visible);
      }
      assert.equal(action.time,time,id+' preserves playback');
    }
    shoes.select('workwear');
    if(name!=='Run in place'){
      shoes.select('heels');
      const y=root.position.y;
      shoes.apply(true);
      assert(Number.isFinite(root.position.y),'finite heel ground correction');
      shoes.restore();
      assert.equal(root.position.y,y,'heel correction restores the root');
      shoes.apply(false);
    }
    for(const [slot,choices] of Object.entries(accessoryOptions)){
      for(const option of Object.keys(choices)){
        accessories({[slot]:option});
        const attached=root.getObjectByName(slot+'-'+option);
        assert(attached?.visible);
        if(slot==='vest')assert(attached.children.some(mesh=>mesh.isSkinnedMesh&&mesh.skeleton===body.skeleton));
        else assert(attached.parent.isBone);
        assert.equal(action.time,time);
        assert(bone.getWorldPosition(new Vector3()).equals(before));
      }
    }
  }
  accessories({});
  for(const [slot,choices] of Object.entries(accessoryOptions)){
    for(const option of Object.keys(choices))assert.equal(root.getObjectByName(slot+'-'+option).visible,false);
  }
  outfit('trail');
  for(const id of Object.keys(skirtStyles))assert.equal(root.getObjectByName(id).visible,false);
  assert.deepEqual(body.geometry.index.array.slice().sort(),vertexIds,'wardrobe preserves all triangle indices');
  mixer.stopAllAction();
}
for(const [id,height,weight,shoulders,pelvis] of [
  ['60171efe',1.83,81,1.16,.99],['624700b7',1.75,62,1,1],
  ['894b7e6b',1.66,57,.96,.93],['97861c5c',1.79,93,1.26,1.10],
]){
  if(id!=='624700b7'){
    const latest=await fs.readFile(new URL('../HumanModels/'+id+'/'+id+'.glb',import.meta.url));
    const preview=await fs.readFile(new URL(id+'.glb',generatedModels));
    assert(bodyPositions(latest,'Torso').equals(bodyPositions(preview,'Torso')),id+' preview uses the latest body');
  }
  const file=new URL('../HumanModels/'+id+'/'+id+'.glb',import.meta.url);
  const created=await load(file);
  assert.deepEqual(created.animations.map(clip=>clip.name).sort(),['Idle','Run in place','Walk']);
  if(id!=='624700b7'){
    const web=await load(id+'.glb');
    const equipment=field.animations.filter(clip=>props.some(prop=>clip.name.startsWith(prop+'-')));
    assert.deepEqual(web.animations.map(clip=>clip.name),[...movementNames,...equipment.map(clip=>clip.name)]);
    assert(web.scene.getObjectByName('mixamorigRightHand'),id+' prop mount');
    assert(web.scene.getObjectByName('mixamorigSpine2'),id+' pack mount');
    const mixer=new AnimationMixer(web.scene);
    for(const clip of web.animations){
      assert(Math.abs(clip.duration-field.animations.find(item=>item.name===clip.name).duration)<.001,clip.name);
      mixer.clipAction(clip).play();
      mixer.setTime(clip.duration/2);
      assert(clip.tracks.every(track=>track.values.every(Number.isFinite)),clip.name);
      mixer.stopAllAction();
    }
  }
  const body=created.scene.getObjectByName('Torso');
  assert(body?.isSkinnedMesh&&body.geometry.index,id+' indexed skinned body');
  if(id==='894b7e6b'){
    const position=body.geometry.attributes.position;
    for(const name of ['ChestSupine','ChestMotion']){
      const target=body.geometry.morphAttributes.position[body.morphTargetDictionary[name]];
      assert(target,id+' '+name+' morph exists');
      for(let i=0;i<position.count;i++){
        if(position.getY(i)>1.42){
          assert(Math.hypot(target.getX(i),target.getY(i),target.getZ(i))<1e-5,
            id+' '+name+' leaves the neck stationary relative to its bones');
        }
      }
    }
  }
  const mesh=created.scene.getObjectByName('Head');
  assert(mesh?.material.map,id+' portrait atlas');
  assert.deepEqual(Object.keys(mesh.morphTargetDictionary),['BlinkLeft','BlinkRight','JawOpen','Smile']);
  let spec, triangles=0;
  created.scene.traverse(node=>{
    if(node.userData.character_id===id)spec=node.userData;
    if(node.isMesh)triangles+=(node.geometry.index?.count??node.geometry.attributes.position.count)/3;
  });
  assert.equal(spec?.design_weight_kg,weight);
  assert.equal(spec?.height_m,height);
  assert(triangles>=50000&&triangles<=150000,id+' triangle budget');
  const extents=new Box3().setFromObject(created.scene);
  assert(Math.abs(extents.min.y)<.04&&Math.abs(extents.max.y-height)<.035,id+' height and ground origin');
  const localMixer=new AnimationMixer(created.scene);
  const foot=created.scene.getObjectByName('mixamorigLeftFoot')??created.scene.getObjectByName('mixamorig:LeftFoot');
  assert(foot,id+' foot joint');
  for(const clip of created.animations){
    localMixer.stopAllAction();
    localMixer.clipAction(clip).play();
    localMixer.update(0);
    const start=foot.getWorldPosition(new Vector3());
    if(clip.name==='Idle')continue;
    localMixer.update(clip.duration*.31);
    assert(foot.getWorldPosition(new Vector3()).distanceTo(start)>.003,id+' '+clip.name+' moves the rig');
  }
  localMixer.stopAllAction();
  const preview=id==='624700b7'?field:created;
  const previewBody=id==='624700b7'?preview.scene.getObjectByName('Continuous_body'):body;
  const design={height,shoulders,pelvis,eyewearLift:id==='624700b7'?0:.015};
  verifyWardrobe(preview.scene,previewBody,design,new AnimationMixer(preview.scene),preview.animations);
  const owner={
    character:id==='624700b7'?'field':id,
    propMount:preview.scene.getObjectByName('mixamorigRightHand'),
    stow:makeStowMounts(preview.scene,design),
    props:new Map(['Pistol','MP5','Sniper'].map(name=>[name,new Group()])),
  };
  preview.scene.updateMatrixWorld(true);
  const toLocal=node=>preview.scene.worldToLocal(node.getWorldPosition(new Vector3()));
  const rightLeg=preview.scene.getObjectByName('mixamorigRightUpLeg')??preview.scene.getObjectByName('mixamorig:RightUpLeg');
  assert.equal(Math.sign(toLocal(owner.stow.hip).x),Math.sign(toLocal(rightLeg).x),id+' holster is on the right');
  const sling=owner.stow.sling;
  const slingSkin=sling.geometry.attributes.skinWeight;
  for(let i=0;i<slingSkin.count;i++){
    assert(Math.abs(slingSkin.getX(i)+slingSkin.getY(i)-1)<1e-6,id+' sling has normalized weights');
  }
  const backAngles=new Map();
  for(const [name,prop] of owner.props){
    const stow=name==='Pistol'?owner.stow.hip:owner.stow.back;
    placeWeapon(owner,name,false);
    assert.equal(prop.parent,stow,id+' '+name+' stowed');
    assert(stow.visible&&prop.visible);
    assert.equal(sling.visible,name!=='Pistol');
    if(name!=='Pistol')backAngles.set(name,Math.abs(new Vector3(0,1,0).applyQuaternion(prop.quaternion).x));
    placeWeapon(owner,name,true);
    assert.equal(prop.parent,owner.character==='field'
      ? owner.propMount.children.find(child=>child.name.replace(/[_ ]/g,'')===name+'Prop')
      : owner.propMount,id+' '+name+' held mount');
    assert(!stow.children.includes(prop),id+' '+name+' only has one mount');
    assert(!sling.visible,id+' sling hidden in hand preview');
    placeWeapon(owner,null,false);
    assert(!prop.visible&&!owner.stow.hip.visible&&!owner.stow.back.visible);
  }
  assert(backAngles.get('MP5')>backAngles.get('Sniper')&&backAngles.get('Sniper')>.25,id+' distinct diagonal angles');
  placeWeapon(owner,'MP5',false);
  const slingMixer=new AnimationMixer(preview.scene);
  for(const clip of preview.animations.filter(clip=>['Idle','Walk','Run in place'].includes(clip.name))){
    slingMixer.stopAllAction();
    slingMixer.clipAction(clip).play();
    slingMixer.update(clip.duration*.37);
    preview.scene.updateMatrixWorld(true);
    assert(sling.getVertexPosition(18,new Vector3()).toArray().every(Number.isFinite),id+' '+clip.name+' sling deforms');
  }
  slingMixer.stopAllAction();
  placeWeapon(owner,null,false);
  console.log(id+' portrait, morphology, scale, locomotion, and outfits verified');
}

