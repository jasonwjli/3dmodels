import * as T from 'three';
import {fabric} from './fabrics.js';

export const accessoryOptions = {
  hat: {cap: 'Baseball cap', beanie: 'Knit beanie', santa: 'Santa hat', patrol: 'Patrol cap'},
  eyewear: {clear: 'Clear-frame glasses', shades: 'Sunglasses', partyTint: 'Rose-tinted glasses', goggles: 'Field goggles'},
  wrist: {watch: 'Watch', band: 'Fabric wristband', cuff: 'Silver dress cuff'},
  belt: {canvas: 'Canvas belt', leather: 'Leather belt', webbing: 'Olive webbing belt'},
  necklace: {chain: 'Short chain', pendant: 'Pendant', drop: 'Crystal drop necklace', silver: 'Silver party chain', snow: 'Snowflake pendant'},
};

export function restoreAccessories(saved) {
  return Object.fromEntries(Object.entries(accessoryOptions).map(([slot, choices]) => [
    slot, Object.hasOwn(choices, saved?.[slot]) ? saved[slot] : 'none',
  ]));
}

export function fitAccessories(root, design) {
  const head = root.getObjectByName('Head');
  const bone = name => head.skeleton.bones.find(entry => entry.name.endsWith('mixamorig' + name) || entry.name.endsWith(':' + name));
  const stature = design.height / 1.75;
  root.updateMatrixWorld(true);
  head.geometry.computeBoundingBox();
  const {min, max} = head.geometry.boundingBox;
  const width = (max.x - min.x) / 2;
  const depth = (max.z - min.z) / 2;
  const eyeY = max.y - .145 * stature + (design.eyewearLift ?? 0);
  const bandY = max.y - .057 * stature;
  const headPoints = head.geometry.attributes.position;
  const crown = [], face = [];
  const waist = 1.037 * stature;
  let torso;
  root.traverse(object=>{
    if(object.isSkinnedMesh&&(!torso||object.geometry.attributes.position.count>torso.geometry.attributes.position.count))torso=object;
  });
  const pieces = {};
  const hairs = [];
  root.traverse(object => {
    if (object.isMesh && /flyaways/i.test(object.name)) hairs.push([object, object.visible]);
    if (!object.isMesh || (object !== head && !/hair|tapered locks/i.test(object.name.replace(/_/g,' ')))) return;
    const points = object.geometry.attributes.position;
    const toRoot = root.matrixWorld.clone().invert().multiply(object.matrixWorld);
    const point = new T.Vector3();
    for (let i = 0; i < points.count; i++) {
      point.fromBufferAttribute(points,i).applyMatrix4(toRoot);
      if (point.y >= bandY - .004 && Math.abs(point.x) < width * 1.16) crown.push(point.clone());
    }
  });
  for (let i = 0; i < headPoints.count; i++) {
    const x = headPoints.getX(i), y = headPoints.getY(i), z = headPoints.getZ(i);
    if (z > 0 && Math.abs(y - eyeY) < .023 * stature) face.push({x,y,z});
  }
  const xRadius = (Math.max(width * .93,...crown.map(point=>Math.abs(point.x))) + .0035 * stature) * 1.035;
  const front = Math.max(...crown.map(point=>point.z));
  const back = Math.min(...crown.map(point=>point.z));
  const centerZ = (front + back) / 2;
  const zRadius = ((front - back) / 2 + .004 * stature) * 1.035;
  const crownHeight = (Math.max(...crown.map(point=>point.y)) - bandY + .006 * stature) * 1.04;

  function mount(slot, id, joint, position) {
    const group = new T.Group();
    group.name = slot + '-' + id;
    group.position.copy(position);
    group.updateMatrix();
    const local = joint.matrixWorld.clone().invert().multiply(root.matrixWorld).multiply(group.matrix);
    local.decompose(group.position, group.quaternion, group.scale);
    joint.add(group);
    group.visible = false;
    (pieces[slot] ??= {})[id] = group;
    return group;
  }
  const matte = (color, extra={}) => new T.MeshStandardMaterial({color, roughness:.62, ...extra});
  function add(group, geometry, material, x=0, y=0, z=0) {
    const mesh = new T.Mesh(geometry, material);
    mesh.position.set(x,y,z);
    group.add(mesh);
    return mesh;
  }
  function loop(group, points, radius, material, closed=true) {
    const curve = new T.CatmullRomCurve3(points, closed);
    add(group, new T.TubeGeometry(curve, 48, radius, 6, closed), material);
  }
  function ellipse(rx, ry, z) {
    return Array.from({length:24}, (_, i) => {
      const angle = i * Math.PI / 12;
      return new T.Vector3(rx*Math.cos(angle),ry*Math.sin(angle),z);
    });
  }

  for (const id of Object.keys(accessoryOptions.hat)) {
    const cap = id === 'cap' || id === 'patrol';
    const group = mount('hat',id,bone('Head'),new T.Vector3(0,bandY,centerZ));
    const clothMap=fabric(cap?'ripstop':'knit');
    const cloth = matte({cap:0x283744,beanie:0x704449,patrol:0x4c5236,santa:0xae282d}[id],
      {map:clothMap,bumpMap:clothMap,bumpScale:.0013});
    const dome = add(group,new T.SphereGeometry(1,36,18,0,Math.PI*2,0,Math.PI/2),cloth);
    dome.scale.set(xRadius,crownHeight+(cap?0:.003*stature),zRadius);
    const trim=id==='santa'?matte(0xf3e7d4,{map:fabric('knit')}):cloth;
    const band = add(group,new T.CylinderGeometry(1,1,(id==='santa'?.019:.010)*stature,36,1,true),trim,0,-.002*stature);
    band.scale.set(xRadius,1,zRadius);
    if (cap) {
      const brim = add(group,new T.CylinderGeometry(1,1,.0045,36),cloth,0,-.004,zRadius*.98);
      brim.scale.set(xRadius*.88,1,zRadius*.57);
      brim.rotation.x=.09;
      const thread=matte(id==='patrol'?0x737c57:0x697987);
      for(let panel=0;panel<6;panel++){
        const azimuth=panel*Math.PI/3;
        const seam=Array.from({length:9},(_,i)=>{
          const angle=i*Math.PI/18;
          return new T.Vector3(Math.sin(angle)*Math.sin(azimuth)*(xRadius+.001),
            Math.cos(angle)*(crownHeight+.001),Math.sin(angle)*Math.cos(azimuth)*(zRadius+.001));
        });
        loop(group,seam,.00065*stature,thread,false);
      }
      add(group,new T.SphereGeometry(.006*stature,12,8),thread,0,crownHeight,0);
    }
    if(id==='santa'){
      const tip=add(group,new T.ConeGeometry(.048*stature,.079*stature,28),fabric,.020*stature,crownHeight*.93,-.013*stature);
      tip.rotation.z=-.60;
      add(group,new T.SphereGeometry(.016*stature,18,12),trim,.044*stature,crownHeight*1.32,-.013*stature);
    }
  }
  for (const id of Object.keys(accessoryOptions.eyewear)) {
    const faceZ = Math.max(...face.filter(point=>Math.abs(point.x)>width*.22).map(point=>point.z));
    const lensZ=faceZ+.007*stature;
    const group=mount('eyewear',id,bone('Head'),new T.Vector3(0,eyeY,lensZ));
    const frame=matte({clear:0x939d9e,shades:0x191c22,partyTint:0xb38c65,goggles:0x363c33}[id]);
    const lens=matte({clear:0xd9edf3,shades:0x313d48,partyTint:0xa74979,goggles:0x867345}[id],
      {transparent:true,opacity:{clear:.18,shades:.85,partyTint:.46,goggles:.61}[id],depthWrite:false});
    for(const side of [-1,1]){
      const x=side*width*.42, rx=width*.34, ry=(id==='goggles'?.021:.016)*stature;
      const tilt=side*.11;
      const exponent={clear:.57,shades:.63,partyTint:.88,goggles:.42}[id];
      const outline=ellipse(1,1,0).map(({x,y})=>new T.Vector3(rx*Math.sign(x)*Math.abs(x)**exponent,
        ry*Math.sign(y)*Math.abs(y)**exponent+(id==='partyTint'?side*x*.003:0),0));
      loop(group,outline.map(point=>point.clone().applyAxisAngle(new T.Vector3(0,1,0),tilt).add(new T.Vector3(x,0,0))),id==='goggles'?.0036:.0017,frame);
      const glass=add(group,new T.ShapeGeometry(new T.Shape(outline.map(point=>new T.Vector2(point.x,point.y)))),lens,x,0,-.001);
      glass.material.side=T.DoubleSide;
      glass.rotation.y=tilt;
      add(group,new T.BoxGeometry(.004,.004,.007),frame,x+side*rx,.003,-.004);
      loop(group,[new T.Vector3(x+side*rx,.003,-.003),
        new T.Vector3(side*width*1.01,.004,-.024),
        new T.Vector3(side*width*1.02,.002,-depth*.86),
        new T.Vector3(side*width*.96,-.011,-depth*1.04)],.00165,frame,false);
    }
    const bridgeZ = Math.max(0,...face.filter(point=>Math.abs(point.x)<width*.13&&point.y>eyeY+.006&&point.y<eyeY+.014)
      .map(point=>point.z-lensZ+.003));
    loop(group,[new T.Vector3(-width*.095,.006,.003),new T.Vector3(0,.011,bridgeZ),
      new T.Vector3(width*.095,.006,.003)],.0018,frame,false);
  }
  const wrist=bone('LeftHand');
  const wristOrigin=root.worldToLocal(wrist.getWorldPosition(new T.Vector3()));
  for (const id of Object.keys(accessoryOptions.wrist)) {
    const group=mount('wrist',id,wrist,wristOrigin.clone().add(new T.Vector3(-.019*stature,0,0)));
    const strap=matte({watch:0x24272b,band:0x94463d,cuff:0xb7b7c4}[id],{side:T.DoubleSide,metalness:id==='cuff'?.76:0});
    const band=add(group,new T.CylinderGeometry(.029*stature,.029*stature,(id==='cuff'?.011:.021)*stature,32,1,true),strap);
    band.rotation.z=Math.PI/2;
    band.scale.x=1.14;
    if(id==='watch'){
      add(group,new T.BoxGeometry(.028,.028,.009),matte(0x8b969d,{metalness:.55}),0,0,.034*stature);
      add(group,new T.BoxGeometry(.022,.022,.002),matte(0x263a3a,{roughness:.24}),0,0,.039*stature);
      add(group,new T.BoxGeometry(.011,.002,.002),matte(0x95aca6),0,.003,.040*stature);
    }
  }
  const bodyPoints=torso.geometry.attributes.position;
  const crossSection=[];
  for(let i=0;i<bodyPoints.count;i++){
    const x=bodyPoints.getX(i),z=bodyPoints.getZ(i);
    if(Math.abs(bodyPoints.getY(i)-waist)<.010*stature&&Math.abs(x)<.21*stature)crossSection.push([x,z]);
  }
  const lowZ=Math.min(...crossSection.map(point=>point[1]));
  const highZ=Math.max(...crossSection.map(point=>point[1]));
  const centerZBelt=crossSection.length?(lowZ+highZ)/2:0;
  const segments=64;
  const radii=Array.from({length:segments},(_,index)=>{
    const angle=index*Math.PI*2/segments,x=Math.sin(angle),z=Math.cos(angle);
    let radius=0;
    for(const [px,pz] of crossSection){
      const depth=pz-centerZBelt, along=px*x+depth*z;
      if(along>0&&Math.abs(px*z-depth*x)<along*.19)radius=Math.max(radius,along);
    }
    return (radius||.095*stature)+.0045*stature;
  });
  for (const id of Object.keys(accessoryOptions.belt)) {
    const group=mount('belt',id,bone('Spine'),new T.Vector3(0,waist,centerZBelt));
    const material=matte({canvas:0x5d583e,leather:0x402c27,webbing:0x575741}[id],{side:T.DoubleSide});
    const width=(id==='leather'?.012:.014)*stature;
    const positions=[],indices=[];
    for(let i=0;i<=segments;i++){
      const angle=i*Math.PI*2/segments,index=i%segments;
      const radius=(radii[(index+segments-1)%segments]+2*radii[index]+radii[(index+1)%segments])/4;
      const x=radius*Math.sin(angle),z=radius*Math.cos(angle);
      positions.push(x,-width/2,z,x,width/2,z);
      if(i<segments)indices.push(2*i,2*i+2,2*i+1,2*i+2,2*i+3,2*i+1);
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    add(group,geometry,material);
    add(group,new T.BoxGeometry(.026*stature,width*.94,.004*stature),matte(0xa4a097,{metalness:.63}),
      0,0,radii[0]+.0025*stature);
    const stitch=matte(id==='leather'?0x7e6450:0x979277);
    for(const y of [-width*.32,width*.32]){
      const edges=Array.from({length:segments},(_,i)=>{
        const angle=i*Math.PI*2/segments;
        const radius=(radii[(i+segments-1)%segments]+2*radii[i]+radii[(i+1)%segments])/4+.0006*stature;
        return new T.Vector3(Math.sin(angle)*radius,y,Math.cos(angle)*radius);
      });
      loop(group,edges,.00047*stature,stitch);
    }
  }
  for (const id of Object.keys(accessoryOptions.necklace)) {
    const group=mount('necklace',id,bone('Spine2'),new T.Vector3(0,1.475*stature,.014));
    const metal=matte(id==='pendant'?0xbfa16a:0xb2b7b6,{metalness:.72,roughness:.31});
    const points=ellipse(.079*stature,.055*stature,0).map((point,i)=>{
      const front=Math.sin(i*Math.PI/12);
      return new T.Vector3(point.x,-Math.max(front,0)*.084*stature,front*.091*stature);
    });
    loop(group,points,id==='silver'?.0029:.0018,metal);
    if(id==='pendant')add(group,new T.SphereGeometry(.007,14,8),metal,0,-.093*stature,.092*stature);
    if(id==='drop'){
      const gem=add(group,new T.OctahedronGeometry(.009),matte(0x9ec8d6,{roughness:.24}),0,-.093*stature,.092*stature);
      gem.scale.set(.68,1.3,.45);
    }
    if(id==='snow'){
      for(let arm=0;arm<3;arm++){
        const crystal=add(group,new T.BoxGeometry(.024,.0024,.0022),metal,0,-.093*stature,.092*stature);
        crystal.rotation.z=arm*Math.PI/3;
      }
    }
  }
  const helmet=mount('hat','preview-helmet',bone('Head'),new T.Vector3(0,bandY,centerZ));
  const helmetCloth=fabric('ripstop');
  const helmetShell=matte(0x515849,{map:helmetCloth,bumpMap:helmetCloth,bumpScale:.001,roughness:.84});
  const dome=add(helmet,new T.SphereGeometry(1,36,18,0,Math.PI*2,0,Math.PI/2),helmetShell);
  dome.scale.set(xRadius+.005*stature,crownHeight+.010*stature,zRadius+.006*stature);
  const rim=Array.from({length:32},(_,i)=>{
    const angle=i*Math.PI/16;
    return new T.Vector3(dome.scale.x*Math.cos(angle),-.003*stature,dome.scale.z*Math.sin(angle));
  });
  loop(helmet,rim,.003*stature,matte(0x383d33,{roughness:.93}));

  return function applyAccessories(value, previewStyle='') {
    const selected=restoreAccessories(value);
    if(previewStyle==='carrier')selected.hat='preview-helmet';
    for(const [slot, options] of Object.entries(pieces)){
      for(const [id, group] of Object.entries(options))group.visible=id===selected[slot];
    }
    for(const [hair, visible] of hairs)hair.visible=selected.hat==='none'&&visible;
  };
}
