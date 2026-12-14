import {
  BufferGeometry, CapsuleGeometry, CatmullRomCurve3, DoubleSide, Float32BufferAttribute,
  Group, Matrix4, Mesh, MeshStandardMaterial, SkinnedMesh, Uint16BufferAttribute, Vector3,
} from 'three';
import {fabric} from './fabrics.js';
import {crossbodyBackId,crossbodyHipId,wearables,wearableSelection} from './wearables.js';

export const propPoses = ['Standing', 'Kneeling', 'Prone'];
export const usesBackSlot = name => name === 'MP5' || name === 'Sniper';

export function restoreEquipment(saved,props) {
  const selected=wearableSelection(saved);
  const name=typeof saved==='string'?saved:saved?.weapon;
  return {wearables:selected,weapon:props.includes(name)&&!(selected.back&&usesBackSlot(name))?name:null};
}

export function equipmentAfterSelection(before,slot,name) {
  const selected={...before.wearables};
  let weapon=before.weapon;
  if(slot==='wearables'){
    if(name==='none')return {wearables:wearableSelection(),weapon};
    const mount=wearables[name].mount;
    selected[mount]=selected[mount]===name?null:name;
    if(name===crossbodyHipId&&selected.hip&&selected.back===crossbodyBackId)selected.back=null;
    if(selected.back===crossbodyBackId)selected.hip=null;
    if(selected.back&&usesBackSlot(weapon))weapon=null;
  }else{
    weapon=name==='none'||weapon===name?null:name;
    if(usesBackSlot(weapon))selected.back=null;
  }
  return {wearables:selected,weapon};
}

function makeSling(root, design, right, bone) {
  const scale=design.height/1.75;
  const inverse=root.matrixWorld.clone().invert();
  let body;
  root.traverse(mesh=>{
    if(mesh.isSkinnedMesh&&(!body||mesh.geometry.attributes.position.count>body.geometry.attributes.position.count))body=mesh;
  });
  const toRoot=inverse.clone().multiply(body.matrixWorld);
  const controls=[
    [.096,1.467,.035], [.087,1.416,.077], [.033,1.329,.105],
    [-.029,1.251,.099],[-.115,1.146,.078],[-.153,1.115,.027],
    [-.147,1.136,-.065],[-.067,1.230,-.096],[.018,1.335,-.094],
    [.081,1.414,-.075],[.096,1.466,-.036],
  ].map(([x,y,z])=>new Vector3(right*x*design.shoulders,y,z).multiplyScalar(scale));
  const surface=controls.map(point=>Math.max(0,Math.abs(point.z)-.022*scale));
  const positions=body.geometry.attributes.position;
  const sample=new Vector3();
  for(let i=0;i<positions.count;i++){
    sample.fromBufferAttribute(positions,i).applyMatrix4(toRoot);
    controls.forEach((point,index)=>{
      if(Math.abs(sample.x-point.x)<.020*scale&&Math.abs(sample.y-point.y)<.018*scale){
        surface[index]=Math.max(surface[index],sample.z*Math.sign(point.z));
      }
    });
  }
  controls.forEach((point,index)=>{
    point.z=Math.sign(point.z)*Math.max(Math.abs(point.z),(surface[index]+.023*scale));
  });

  const joints=['Hips','Spine','Spine1','Spine2'].map(name=>{
    const joint=bone(name);
    return {index:body.skeleton.bones.indexOf(joint),y:joint.getWorldPosition(new Vector3()).applyMatrix4(inverse).y};
  }).sort((a,b)=>a.y-b.y);
  const path=new CatmullRomCurve3(controls,true);
  const vertices=[], indices=[], weights=[], jointIndices=[], uv=[];
  const segments=64;
  for(let i=0;i<=segments;i++){
    const t=i/segments;
    const center=path.getPointAt(t);
    const outward=new Vector3(center.x*.5,Math.max(0,center.y-1.39*scale)*2,center.z);
    const edge=path.getTangentAt(t).cross(outward).normalize().multiplyScalar(.017*scale);
    const upper=joints.findIndex(joint=>joint.y>center.y);
    const a=joints[Math.max(0,upper===-1?joints.length-1:upper-1)];
    const b=joints[upper===-1?joints.length-1:upper];
    const blend=a===b?0:Math.max(0,Math.min(1,(center.y-a.y)/(b.y-a.y)));
    for(const sign of [-1,1]){
      vertices.push(...center.clone().addScaledVector(edge,sign).toArray());
      jointIndices.push(a.index,b.index,0,0);
      weights.push(1-blend,blend,0,0);
      uv.push((sign+1)/2,t*3);
    }
    if(i<segments){
      const v=i*2;
      indices.push(v,v+1,v+2,v+1,v+3,v+2);
    }
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(vertices,3));
  geometry.setAttribute('skinIndex',new Uint16BufferAttribute(jointIndices,4));
  geometry.setAttribute('skinWeight',new Float32BufferAttribute(weights,4));
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const sling=new SkinnedMesh(geometry,new MeshStandardMaterial({
    color:0x35392c,map:fabric('ripstop'),roughness:.92,side:DoubleSide,
  }));
  sling.name='Costume shoulder sling';
  sling.bind(body.skeleton,root.matrixWorld);
  sling.frustumCulled=false;
  sling.visible=false;
  root.add(sling);
  return sling;
}

export function makeStowMounts(root, design) {
  const scale = design.height / 1.75;
  const bone = name => root.getObjectByName('mixamorig'+name) ?? root.getObjectByName('mixamorig:'+name);
  root.updateMatrixWorld(true);
  const right=Math.sign(root.worldToLocal(bone('RightUpLeg').getWorldPosition(new Vector3())).x);
  function mount(name, joint, position) {
    if (!joint) throw Error('Missing bone for '+name);
    const group = new Group();
    group.name = name;
    const local = joint.matrixWorld.clone().invert().multiply(root.matrixWorld)
      .multiply(new Matrix4().makeTranslation(...position.map(value=>value*scale)));
    local.decompose(group.position,group.quaternion,group.scale);
    joint.add(group);
    group.visible=false;
    return group;
  }

  const hip=mount('Stowed pistol',bone('Hips'),[right*.172*design.pelvis,.988,0]);
  const back=mount('Stowed long prop',bone('Spine2'),[right*.045*design.shoulders,1.30,-.185]);
  const holster=new Mesh(new CapsuleGeometry(.027,.086,8,16),
    new MeshStandardMaterial({color:0x292b23,roughness:.88}));
  holster.name='Costume holster';
  holster.position.copy(new Vector3(0,-.100,.035));
  holster.scale.set(1,1,1.34);
  hip.add(holster);
  return {hip,back,right,sling:makeSling(root,design,right,bone)};
}

export function placeWeapon(owner, name, held) {
  const active=owner.props.get(name);
  owner.stow.hip.visible=Boolean(active&&name==='Pistol');
  owner.stow.back.visible=Boolean(active&&!held&&usesBackSlot(name));
  owner.stow.sling.visible=owner.stow.back.visible;
  for (const [key, prop] of owner.props) prop.visible=key===name;
  if (!active) return;
  const mount=held
    ? owner.character==='field'
      ? owner.propMount.children.find(child=>child.name.replace(/[_ ]/g,'')===name+'Prop')
      : owner.propMount
    : name==='Pistol'?owner.stow.hip:owner.stow.back;
  if (!mount) throw Error('Missing mount for '+name);
  if(active.parent!==mount)mount.add(active);
  active.position.set(0,0,0);
  active.quaternion.identity();
  if(!held){
    const diagonal=name==='MP5'?.64:name==='Sniper'?.37:0;
    active.rotateZ(Math.PI-owner.stow.right*diagonal);
  }
}
