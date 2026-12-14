import * as T from 'three';
import {fabric} from './fabrics.js';

export const accessoryOptions = {
  hat: {cap: 'Baseball cap', beanie: 'Knit beanie', santa: 'Santa hat', patrol: 'Patrol cap',
    academy:'Academy beret','school-sport':'School sports cap',police:'Police peaked cap',military:'Military field cap'},
  eyewear: {clear: 'Clear-frame glasses', shades: 'Sunglasses', partyTint: 'Rose-tinted glasses', goggles: 'Field goggles'},
  wrist: {watch: 'Watch', band: 'Fabric wristband', cuff: 'Silver dress cuff'},
  belt: {canvas: 'Canvas belt', leather: 'Leather belt', webbing: 'Olive webbing belt',
    police:'Police duty belt',military:'Military field belt'},
  necklace: {chain: 'Short chain', pendant: 'Pendant', drop: 'Crystal drop necklace', silver: 'Silver party chain', snow: 'Snowflake pendant'},
  pouch: {police:'Police utility pouch',military:'Military canvas pouch'},
  vest: {police:'Police utility vest',military:'Military field vest'},
};

export function restoreAccessories(saved) {
  return Object.fromEntries(Object.entries(accessoryOptions).map(([slot, choices]) => [
    slot, Object.hasOwn(choices, saved?.[slot]) ? saved[slot] : 'none',
  ]));
}

function uniformVestGeometry(torso,design){
  const {attributes,index}=torso.geometry;
  const {position,normal,uv,skinIndex,skinWeight}=attributes;
  const scale=design.height/1.75, margin=.026*scale;
  const positions=[], normals=[], coordinates=[], joints=[], weights=[], groups=[[],[]], vertices=new Map();
  const vertex=i=>{
    if(vertices.has(i))return vertices.get(i);
    const at=positions.length/3;
    vertices.set(i,at);
    const nx=normal.getX(i), ny=normal.getY(i), nz=normal.getZ(i);
    positions.push(position.getX(i)+nx*margin,position.getY(i)+ny*margin,position.getZ(i)+nz*margin);
    normals.push(nx,ny,nz);
    coordinates.push(uv.getX(i),uv.getY(i));
    for(let j=0;j<4;j++){
      joints.push(skinIndex.getComponent(i,j));
      weights.push(skinWeight.getComponent(i,j));
    }
    return at;
  };
  for(let i=0;i<index.count;i+=3){
    const a=index.getX(i), b=index.getX(i+1), c=index.getX(i+2);
    const x=Math.abs(position.getX(a)+position.getX(b)+position.getX(c))/(3*scale*design.shoulders);
    const y=(position.getY(a)+position.getY(b)+position.getY(c))/(3*scale);
    const z=(position.getZ(a)+position.getZ(b)+position.getZ(c))/(3*scale);
    if(y<1.084||y>1.463||x>.160||y>1.31&&x>.133&&Math.abs(z)<.053||
      y>1.355&&x<.052+(y-1.355)*.19&&z>.021||y>1.437&&x<.062)continue;
    const pocket=z>.04&&x>.04&&x<.117&&y>1.143&&y<1.241;
    const binding=y<1.105||x>.145||z>.043&&x<.007||z>.035&&y>1.35&&y<1.367;
    groups[Number(pocket||binding)].push(vertex(a),vertex(b),vertex(c));
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(coordinates,2));
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4));
  geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(weights,4));
  geometry.setIndex([...groups[0],...groups[1]]);
  geometry.addGroup(0,groups[0].length,0);
  geometry.addGroup(groups[0].length,groups[1].length,1);
  return geometry;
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
    const cap = ['cap','patrol','school-sport','police','military'].includes(id);
    const group = mount('hat',id,bone('Head'),new T.Vector3(0,bandY,centerZ));
    const clothMap=fabric(cap?'ripstop':id==='academy'?'wool':'knit');
    const cloth = matte({cap:0x283744,beanie:0x704449,patrol:0x4c5236,santa:0xae282d,academy:0x383854,
      'school-sport':0x355675,police:0x243149,military:0x626b4f}[id],
      {map:clothMap,bumpMap:clothMap,bumpScale:.0013});
    const dome = add(group,new T.SphereGeometry(1,36,18,0,Math.PI*2,0,Math.PI/2),cloth);
    dome.scale.set(xRadius*(id==='academy'?1.08:id==='police'?1.055:1),
      crownHeight+(id==='police'?.010*stature:cap?0:.003*stature),zRadius*(id==='military'?1.045:1));
    const trim=id==='santa'?matte(0xf3e7d4,{map:fabric('knit')}):
      id==='academy'?matte(0x252338):id==='police'?matte(0x151e2b):cloth;
    const band = add(group,new T.CylinderGeometry(1,1,(id==='santa'?.019:.010)*stature,36,1,true),trim,0,-.002*stature);
    band.scale.set(xRadius,1,zRadius);
    if (cap) {
      const brim = add(group,new T.CylinderGeometry(1,1,.0045,36),id==='police'?trim:cloth,0,-.004,zRadius*.98);
      brim.scale.set(xRadius*(id==='police'?.96:.88),1,zRadius*(id==='military'?.47:.57));
      brim.rotation.x=.09;
      const thread=matte(id==='patrol'||id==='military'?0x737c57:id==='school-sport'?0x94b8cf:0x697987);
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
    if(id==='police'||id==='academy'){
      const emblem=add(group,new T.CylinderGeometry(.0085*stature,.0085*stature,.002*stature,6),
        matte(id==='police'?0xb1a37b:0x9c7d6e,{metalness:.3}),0,.017*stature,zRadius*.98);
      emblem.rotation.x=Math.PI/2;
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
    const uniform=id==='police'||id==='military';
    const clearance=uniform?.010*stature:0;
    const material=matte({canvas:0x5d583e,leather:0x402c27,webbing:0x575741,police:0x21282e,military:0x616144}[id],
      {side:T.DoubleSide,map:uniform?fabric('ripstop'):null});
    const width=(uniform?.015:id==='leather'?.012:.014)*stature;
    const positions=[],indices=[],uv=[];
    for(let i=0;i<=segments;i++){
      const angle=i*Math.PI*2/segments,index=i%segments;
      const radius=(radii[(index+segments-1)%segments]+2*radii[index]+radii[(index+1)%segments])/4+clearance;
      const x=radius*Math.sin(angle),z=radius*Math.cos(angle);
      positions.push(x,-width/2,z,x,width/2,z);
      uv.push(i/segments,0,i/segments,1);
      if(i<segments)indices.push(2*i,2*i+2,2*i+1,2*i+2,2*i+3,2*i+1);
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    add(group,geometry,material);
    add(group,new T.BoxGeometry(.026*stature,width*.94,.004*stature),matte(0xa4a097,{metalness:.63}),
      0,0,radii[0]+clearance+.0025*stature);
    const stitch=matte(id==='leather'?0x7e6450:0x979277);
    for(const y of [-width*.32,width*.32]){
      const edges=Array.from({length:segments},(_,i)=>{
        const angle=i*Math.PI*2/segments;
        const radius=(radii[(i+segments-1)%segments]+2*radii[i]+radii[(i+1)%segments])/4+clearance+.0006*stature;
        return new T.Vector3(Math.sin(angle)*radius,y,Math.cos(angle)*radius);
      });
      loop(group,edges,.00047*stature,stitch);
    }
  }
  for(const id of Object.keys(accessoryOptions.pouch)){
    const angle=id==='police'?-1.00:1.03;
    const ring=(Math.round(angle/(2*Math.PI)*segments)+segments)%segments;
    const radius=radii[ring]+.036*stature;
    const group=mount('pouch',id,bone('Spine'),new T.Vector3(
      Math.sin(angle)*radius,waist-.045*stature,centerZBelt+Math.cos(angle)*radius));
    const pouch=new T.Group();
    pouch.rotation.y=angle;
    pouch.scale.setScalar(stature);
    group.add(pouch);
    const textile=fabric('ripstop');
    const cloth=matte(id==='police'?0x29333d:0x62684a,{map:textile,bumpMap:textile,bumpScale:.001});
    const binding=matte(id==='police'?0x151e26:0x353d2e);
    add(pouch,new T.BoxGeometry(.080,.087,.049),cloth);
    add(pouch,new T.BoxGeometry(.085,.016,.053),binding,0,.044,0);
    add(pouch,new T.BoxGeometry(.066,.033,.005),cloth,0,.028,.027);
    add(pouch,new T.BoxGeometry(.016,.023,.006),binding,0,.015,.030);
    for(const x of [-.033,.033])add(pouch,new T.BoxGeometry(.003,.061,.0025),binding,x,-.007,.025);
  }
  let vestGeometry;
  function makeVest(id){
    const group=new T.Group();
    group.name='vest-'+id;
    group.visible=false;
    (pieces.vest??={})[id]=group;
    torso.parent.add(group);
    const colors=id==='police'?[0x263441,0x3c4b57]:[0x525b3f,0x777557];
    const map=fabric('ripstop');
    const mesh=new T.SkinnedMesh(vestGeometry??=uniformVestGeometry(torso,design),
      colors.map(color=>matte(color,{map,bumpMap:map,bumpScale:.0014,side:T.DoubleSide})));
    mesh.position.copy(torso.position);
    mesh.quaternion.copy(torso.quaternion);
    mesh.scale.copy(torso.scale);
    mesh.bind(torso.skeleton,torso.bindMatrix);
    mesh.frustumCulled=false;
    group.add(mesh);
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
  return function applyAccessories(value) {
    const selected=restoreAccessories(value);
    if(selected.vest!=='none'&&!pieces.vest?.[selected.vest])makeVest(selected.vest);
    for(const [slot, options] of Object.entries(pieces)){
      for(const [id, group] of Object.entries(options))group.visible=id===selected[slot];
    }
    for(const [hair, visible] of hairs)hair.visible=selected.hat==='none'&&visible;
  };
}
