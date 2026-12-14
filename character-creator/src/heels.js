import * as T from 'three';
import {ConvexGeometry} from 'three/addons/geometries/ConvexGeometry.js';
import {fabric} from './fabrics.js';

export const sportShoes={
  'nike-runner':{label:'Nike-style road runner',upper:0x23272d,sole:0xebe9e1,accent:0xf56339,runner:true,stripes:false},
  'nike-trainer':{label:'Nike-style court sneaker',upper:0xf2ebe2,sole:0xd5cdbf,accent:0x263048,runner:false,stripes:false},
  'adidas-runner':{label:'Adidas-style distance runner',upper:0x304964,sole:0xe7e6df,accent:0xf5f2e8,runner:true,stripes:true},
  'adidas-trainer':{label:'Adidas-style terrace sneaker',upper:0xe9e6d8,sole:0xaa7848,accent:0x245444,runner:false,stripes:true},
};

const shoeShapes={
  trail:[.008,.014,.043,.037,.34,0x2e3029],training:[.014,.019,.035,.043,.57,0xe3ddcf],
  casual:[.011,.014,.043,.040,.52,0xe7dfc8],street:[.019,.022,.046,.045,.63,0x4b4557],
  workwear:[.020,.050,.046,.047,.77,0x5d432e],tracksuit:[.018,.022,.037,.047,.62,0xabc3b6],
  ballroom:[.007,.013,.027,.035,.21,0x22202a],party:[.017,.033,.037,.044,.49,0x3f283a],
  christmas:[.021,.045,.045,.046,.80,0x704c35],field:[.022,.057,.044,.045,.76,0x33332a],
  tailcoat:[.009,.012,.027,.034,.24,0x211e23],suit:[.009,.013,.035,.036,.31,0x292324],
  jacket:[.014,.018,.038,.041,.46,0x50382b],
  academy:[.009,.012,.033,.039,.43,0x342930],
  office:[.008,.010,.028,.035,.34,0x2d2a31],
  police:[.018,.061,.040,.044,.54,0x23272c],
  military:[.023,.075,.047,.047,.79,0x735d43],
};
const schoolTrainer={upper:0xe2e2d9,sole:0xcbc7bb,accent:0x3d6284,runner:false,stripes:false};

function sculptedSole(length,width,height,runner){
  const positions=[],indices=[];
  const segments=48;
  const layers=[[.95,0],[1,.16],[1,.82],[.96,1]];
  for(const [radius,level] of layers){
    for(let i=0;i<segments;i++){
      const angle=i*2*Math.PI/segments;
      const fore=Math.cos(angle);
      const taper=fore<0?1+fore*.22:1+fore*.035;
      const rocker=runner?height*(.42*Math.max(0,fore)**4+.19*Math.max(0,-fore)**5):height*.16*Math.abs(fore)**5;
      const stack=height*(1-.30*Math.max(0,fore));
      positions.push(radius*1.045*width*Math.sin(angle)*taper,
        rocker+level*(stack-rocker),radius*1.02*length*fore);
    }
  }
  for(let layer=0;layer<layers.length-1;layer++){
    for(let i=0;i<segments;i++){
      const a=layer*segments+i,b=layer*segments+(i+1)%segments;
      indices.push(a,b,a+segments,b,b+segments,a+segments);
    }
  }
  const top=(layers.length-1)*segments;
  for(let i=1;i<segments-1;i++)indices.push(0,i+1,i,top,top+i,top+i+1);
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function fittedToeCap(points,x,center,length,width,stature){
  const profile=new T.SphereGeometry(1,24,12);
  const positions=profile.attributes.position;
  const original=[];
  const origin=new T.Vector3(x,.029*stature,center+length*.44);
  for(let i=0;i<positions.count;i++){
    const point=new T.Vector3(positions.getX(i)*width*.94*stature,
      positions.getY(i)*.021*stature,positions.getZ(i)*length*.55);
    original.push(point.add(origin));
  }
  profile.dispose();
  const fit=points.map(coords=>{
    const point=new T.Vector3(...coords);
    const direction=point.clone().sub(origin).normalize();
    direction.y=Math.max(direction.y,0);
    return point.addScaledVector(direction,.0025*stature);
  });
  const geometry=new ConvexGeometry([...original,...fit,...points.map(p=>new T.Vector3(...p))]);
  const vertices=geometry.attributes.position,normals=geometry.attributes.normal;
  const shared=new Map();
  for(let i=0;i<vertices.count;i++){
    const key=[vertices.getX(i),vertices.getY(i),vertices.getZ(i)].join('/');
    const sum=shared.get(key)??new T.Vector3();
    sum.add(new T.Vector3().fromBufferAttribute(normals,i));
    shared.set(key,sum);
  }
  for(let i=0;i<vertices.count;i++){
    const key=[vertices.getX(i),vertices.getY(i),vertices.getZ(i)].join('/');
    const {x,y,z}=shared.get(key).normalize();
    normals.setXYZ(i,x,y,z);
  }
  return geometry;
}

export function fitHeels(root, design) {
  const head=root.getObjectByName('Head');
  const stature=design.height/1.75;
  const feet=[];
  let body;
  root.traverse(mesh=>{
    if(mesh.isSkinnedMesh&&(!body||mesh.geometry.attributes.position.count>body.geometry.attributes.position.count))body=mesh;
  });
  const surface=body.geometry.attributes.position;
  root.updateMatrixWorld(true);
  for(const side of ['Left','Right']){
    const foot=head.skeleton.bones.find(bone=>bone.name.endsWith(side+'Foot'));
    const toe=head.skeleton.bones.find(bone=>bone.name.endsWith(side+'ToeBase'));
    const joint=root.worldToLocal(foot.getWorldPosition(new T.Vector3()));
    const toes=root.worldToLocal(toe.getWorldPosition(new T.Vector3()));
    const toePoints=[];
    for(let i=0;i<surface.count;i++){
      const x=surface.getX(i),y=surface.getY(i),z=surface.getZ(i);
      if(Math.sign(x)===Math.sign(joint.x)&&y<.081*stature&&z>toes.z-.020*stature)toePoints.push([x,y,z]);
    }
    const local=point=>foot.worldToLocal(root.localToWorld(point.clone()));
    const axis=local(new T.Vector3(1,0,0)).sub(local(new T.Vector3())).normalize();
    const group=new T.Group();
    group.userData.wardrobeFootwear='heels';
    const matrix=foot.matrixWorld.clone().invert().multiply(root.matrixWorld);
    matrix.decompose(group.position,group.quaternion,group.scale);
    const material=new T.MeshStandardMaterial({color:0x251d25,roughness:.32,map:fabric('leather')});
    const sole=new T.MeshStandardMaterial({color:0x171417,roughness:.65});
    function add(shape,finish,x,y,z){
      const mesh=new T.Mesh(shape,finish);
      mesh.position.set(x,y,z);
      group.add(mesh);
      return mesh;
    }
    const front=toes.z+.034*stature, back=joint.z-.022*stature;
    const vamp=add(new T.SphereGeometry(1,24,12),material,toes.x,.036*stature,front-.026*stature);
    vamp.scale.set(.040*stature,.026*stature,.065*stature);
    const pad=add(new T.BoxGeometry(.071*stature,.010*stature,.067*stature),sole,toes.x,.008*stature,front-.025*stature);
    pad.rotation.y=(side==='Left'?1:-1)*.07;
    add(new T.CylinderGeometry(.017*stature,.010*stature,.05,18),sole,joint.x,-.014*stature,back);
    foot.add(group);
    group.visible=false;
    const pitch=Math.atan2(.05,Math.max(.10,front-back));
    feet.push({foot,group,matrix,joint,toes,toePoints,shoes:new Map(),rotation:new T.Quaternion().setFromAxisAngle(axis,pitch),
      contacts:[local(new T.Vector3(toes.x,.003*stature,front)),local(new T.Vector3(joint.x,-.014*stature-.025,back))]});
  }
  let applied=false;
  let footwear;
  const baseY=root.position.y;
  return {
    select(id){
      if(footwear===id)return;
      for(const entry of feet){
        for(const [key,shoe] of entry.shoes)shoe.visible=key===id;
        if((Object.hasOwn(shoeShapes,id)||Object.hasOwn(sportShoes,id)||id==='school-sport')&&!entry.shoes.has(id)){
          const {foot,matrix,joint,toes,toePoints}=entry;
          const sport=sportShoes[id]??(id==='school-sport'?schoolTrainer:null);
          const [thick,cuff,nose,width,roughness,color]=sport
            ?[sport.runner?.023:.012,sport.runner?.017:.022,sport.runner?.048:.036,sport.runner?.044:.047,sport.runner?.82:.47,sport.upper]
            :shoeShapes[id];
          const group=new T.Group();
          group.name=id+'-'+foot.name;
          group.userData.wardrobeFootwear=id;
          matrix.decompose(group.position,group.quaternion,group.scale);
          const meshFinish=fabric(sport?.runner?'jersey':'leather');
          const leather=new T.MeshStandardMaterial({color,roughness,map:meshFinish,bumpMap:meshFinish,bumpScale:.001});
          const rubber=new T.MeshStandardMaterial({color:sport?.sole??0x242222,roughness:.82});
          const trim=new T.MeshStandardMaterial({color:sport?.accent??(id==='training'||id==='casual'?0xf6eee1:0x766353),roughness:.58});
          const terrace=id==='adidas-trainer';
          const center=(toes.z+joint.z)/2+nose*.19, length=(Math.abs(toes.z-joint.z)+nose+.060)*.5;
          const s=(shape,material,x,y,z)=>{
            const mesh=new T.Mesh(shape,material);
            mesh.position.set(x,y,z);
            group.add(mesh);
            return mesh;
          };
          const upper=s(new T.SphereGeometry(1,24,14),leather,toes.x,(.033+cuff*.18)*stature,center);
          upper.scale.set(width*stature,(.032+cuff*.46)*stature,length);
          if(sport){
            const cap=terrace?fittedToeCap(toePoints,toes.x,center,length,width,stature):null;
            cap?.computeBoundingBox();
            const front=Math.max(center+length,cap?.boundingBox.max.z??0);
            const back=center-length;
            s(sculptedSole((front-back)/2,width*stature,thick*stature,sport.runner),rubber,toes.x,.002*stature,(front+back)/2);
            const heelMaterial=new T.MeshStandardMaterial({
              color:new T.Color(color).lerp(new T.Color(sport.accent),sport.runner?.28:.12),roughness:.63,
            });
            const heel=s(new T.SphereGeometry(1,24,14),heelMaterial,toes.x,
              (.040+(sport.runner?.006:.003))*stature,center-length*.53);
            heel.scale.set(width*.74*stature,.031*stature,length*.44);
            if(cap){
              s(cap,rubber,0,0,0).name='Fitted toe box';
            }else if(!sport.runner){
              const toeCap=s(new T.SphereGeometry(1,24,12),rubber,toes.x,.029*stature,center+length*.44);
              toeCap.scale.set(width*.94*stature,.021*stature,length*.55);
            }
            for(const side of [-1,1]){
              if(sport.stripes){
                for(let i=0;i<3;i++){
                  const stripe=s(new T.BoxGeometry(.003,.021*stature,.005*stature),trim,
                    toes.x+side*width*.965*stature,.033*stature,center+(i-1)*.010*stature);
                  stripe.rotation.x=-.46;
                }
              }else{
                const stroke=new T.CatmullRomCurve3([
                  new T.Vector3(toes.x+side*width*.88*stature,.046*stature,center-length*.48),
                  new T.Vector3(toes.x+side*width*stature,.032*stature,center-length*.14),
                  new T.Vector3(toes.x+side*width*.9*stature,.038*stature,center+length*.38),
                ]);
                s(new T.TubeGeometry(stroke,12,.0023*stature,5,false),trim,0,0,0);
              }
            }
          }else{
            s(sculptedSole(length,width*stature,thick*stature,id==='trail'||id==='tracksuit'),
              rubber,toes.x,.002*stature,center);
          }
          if(cuff>.029){
            const shaft=s(new T.CylinderGeometry(1,1,cuff*1.7*stature,24,1,true),leather,joint.x,(.058+cuff*.5)*stature,joint.z-.005);
            shaft.scale.set(width*.89*stature,1,width*1.12*stature);
          }
          if(id==='academy'){
            const saddle=s(new T.SphereGeometry(1,20,10),trim,toes.x,.051*stature,center+.013*stature);
            saddle.scale.set(width*.92*stature,.010*stature,.017*stature);
            s(new T.BoxGeometry(.020*stature,.003*stature,.003*stature),leather,toes.x,.061*stature,center+.014*stature);
          }
          if(id==='office'){
            const heel=s(new T.CylinderGeometry(.017*stature,.014*stature,.011*stature,12),rubber,
              toes.x,.0055*stature,center-length*.62);
            heel.scale.set(1,1,.87);
          }
          const laceCount=id==='academy'||id==='office'?0:cuff>.029?5:3;
          for(let lace=0;lace<laceCount;lace++){
            const line=s(new T.CylinderGeometry(.0016,.0016,width*.89,8),trim,toes.x,
              (.058+cuff*.50-lace*.0024)*stature,center+.007*lace);
            line.rotation.z=Math.PI/2;
          }
          const heelLoop=s(new T.TorusGeometry(.007*stature,.0018*stature,6,12),trim,toes.x,
            (.058+cuff*.23)*stature,center-length*.76);
          heelLoop.scale.y=.64;
          if(sport?.runner||['trail','field','workwear','police','military'].includes(id)){
            const tread=new T.MeshStandardMaterial({color:0x242222,roughness:.95});
            for(let i=0;i<4;i++){
              const lug=s(new T.BoxGeometry(width*1.29*stature,.004*stature,.010*stature),
                tread,toes.x,.003*stature,center+length*(i*.36-.54));
              lug.rotation.y=(i%2===0?.20:-.20);
            }
          }
          foot.add(group);
          entry.shoes.set(id,group);
        }
      }
      footwear=id;
    },
    restore(){
      if(!applied)return;
      for(const {foot,base} of feet)foot.quaternion.copy(base);
      root.position.y=baseY;
      applied=false;
    },
    apply(enabled){
      for(const entry of feet)entry.group.visible=enabled;
      if(!enabled)return;
      for(const entry of feet){
        entry.base=entry.foot.quaternion.clone();
        entry.foot.quaternion.multiply(entry.rotation);
      }
      root.updateMatrixWorld(true);
      const floor=Math.min(...feet.flatMap(({foot,contacts})=>contacts.map(point=>foot.localToWorld(point.clone()).y)));
      root.position.y=baseY-floor;
      applied=true;
    },
  };
}
