import {CatmullRomCurve3,Group,Mesh,MeshStandardMaterial,TubeGeometry,Vector3} from 'three';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
import {fabric} from './fabrics.js';

export const fieldPackId='Field pack';
export const crossbodyHipId='crossbody-bag';
export const crossbodyBackId='crossbody-back';
const crossbody={size:[.19,.138,.065],colors:[0x704f3f,0x402d29,0xbb9a71],weave:'leather',shape:'flap'};

export const wearables={
  [fieldPackId]:{label:'Field Pack',mount:'back'},
  'academy-pack':{label:'Academy Backpack',mount:'back',size:[.25,.30,.105],colors:[0x374563,0x322a2a,0xb09265],weave:'canvas',shape:'flap'},
  'commuter-pack':{label:'Commuter Backpack',mount:'back',size:[.26,.34,.095],colors:[0x3e5156,0x202b30,0x788689],weave:'ripstop',shape:'roll'},
  'hiking-pack':{label:'Hiking Backpack',mount:'back',size:[.29,.42,.16],colors:[0x8b563b,0x3c4847,0xa4a094],weave:'ripstop',shape:'trail'},
  'duty-pack':{label:'Duty Backpack',mount:'back',size:[.28,.36,.135],colors:[0x555b43,0x2c332b,0x7b8169],weave:'ripstop',shape:'webbing'},
  [crossbodyHipId]:{...crossbody,label:'Crossbody Bag · Hip',mount:'hip'},
  [crossbodyBackId]:{...crossbody,label:'Crossbody Bag · Back',mount:'back'},
  'chest-pack':{label:'Chest Pack',mount:'chest',size:[.203,.128,.058],colors:[0x425b55,0x263735,0xa3a791],weave:'ripstop',shape:'webbing'},
  'waist-pack':{label:'Waist Pack',mount:'waist',size:[.205,.092,.055],colors:[0x4a4157,0x2f2739,0xa68daa],weave:'ripstop',shape:'waist'},
};

export function wearableSelection(saved){
  const at=(mount,value)=>Object.hasOwn(wearables,value)&&wearables[value].mount===mount?value:null;
  const items=saved?.wearables;
  const back=at('back',items?.back??(saved===fieldPackId||saved?.pack===true?fieldPackId:null));
  return {
    back,
    chest:at('chest',items?.chest),
    waist:at('waist',items?.waist),
    hip:back===crossbodyBackId?null:at('hip',items?.hip??(items?.chest===crossbodyHipId?crossbodyHipId:null)),
  };
}

export function createWearable(id,preview=false){
  const design=wearables[id];
  const {mount,size,colors,weave,shape}=design;
  const [width,height,depth]=size;
  const back=mount==='back'&&id!==crossbodyBackId;
  const outside=back?-1:1;
  const centerY=back?-.027:0;
  const centerZ=back?.038-depth/2:depth/2;
  const face=centerZ+outside*depth/2;
  const textile=fabric(weave==='canvas'?'cotton':weave);
  const cloth=new MeshStandardMaterial({color:colors[0],map:textile,bumpMap:textile,bumpScale:.0008,roughness:.87});
  const trim=new MeshStandardMaterial({color:colors[1],map:textile,roughness:.91});
  const hardware=new MeshStandardMaterial({color:colors[2],metalness:.48,roughness:.47});
  const group=new Group();
  group.name='Wearable '+id;
  const box=(name,material,w,h,d,x,y,z,r=.009)=>{
    const mesh=new Mesh(new RoundedBoxGeometry(w,h,d,2,Math.min(r,w*.45,h*.45,d*.45)),material);
    mesh.name=name;
    mesh.position.set(x,y,z);
    group.add(mesh);
    return mesh;
  };
  box('Main compartment',cloth,width,height,depth,0,centerY,centerZ,back?.033:.025);
  box('Reinforced base',trim,width*.90,height*.15,depth*.96,0,centerY-height*.40,centerZ);
  if(shape==='flap'){
    box('Folded flap',cloth,width*.96,height*.42,.026,0,centerY+height*.24,face+outside*.008,.020);
    const fasteners=back?[-width*.24,width*.24]:[0];
    for(const x of fasteners){
      box('Leather keeper',trim,.022,height*.55,.011,x,centerY+height*.11,face+outside*.023);
      box('Brushed buckle',hardware,.027,.021,.009,x,centerY-height*.08,face+outside*.030);
    }
  }else{
    const y=centerY+height*(shape==='roll'?.32:.12);
    box('Zipper tape',trim,width*.80,.011,.010,0,y,face+outside*.005);
    for(const x of [-.25,.25])box('Zipper pull',hardware,.012,.021,.010,width*x,y-.008,face+outside*.011);
  }
  if(shape==='roll')box('Rolled closure',trim,width*.93,.058,depth*.85,0,centerY+height*.45,centerZ);
  if(shape==='trail'||shape==='flap'&&back){
    box('Exterior pocket',cloth,width*.70,height*.32,.032,0,centerY-height*.24,face+outside*.011,.017);
    box('Pocket zipper',trim,width*.54,.009,.006,0,centerY-height*.13,face+outside*.030);
  }
  if(shape==='trail')for(const sign of [-1,1]){
    box('Stretch side pocket',trim,.043,.137,depth*.75,sign*width*.47,centerY-height*.22,centerZ,.017);
    box('Compression strap buckle',hardware,.018,.019,.021,sign*width*.43,centerY+height*.10,face);
  }
  if(shape==='webbing')for(let row=0;row<(back?4:2);row++){
    const y=centerY-height*.17-row*.024;
    box('Utility webbing',trim,width*.80,.015,.011,0,y,face+outside*.007);
    for(let stitch=-2;stitch<=2;stitch++)box('Bar tack',hardware,.002,.012,.002,stitch*width*.125,y,face+outside*.013);
  }
  const strap=(name,material,points,radius)=>{
    const curve=new CatmullRomCurve3(points.map(point=>new Vector3(...point)));
    const mesh=new Mesh(new TubeGeometry(curve,24,radius,6),material);
    mesh.name=name;
    group.add(mesh);
  };
  if(back){
    strap('Carry handle',trim,[[-.041,centerY+height*.46,centerZ],[-.027,centerY+height*.57,centerZ],[.027,centerY+height*.57,centerZ],[.041,centerY+height*.46,centerZ]],.008);
    for(const sign of [-1,1]){
      strap('Padded shoulder strap',cloth,[[sign*.063,.092,.038],[sign*.075,.110,.082],[sign*.099,-.063,.105]],.014);
      strap('Shoulder adjustment webbing',trim,[[sign*.099,-.063,.105],[sign*.124,-.133,.071],[sign*.106,-.175,.038]],.008);
      box('Strap adjuster',hardware,.023,.023,.013,sign*.101,-.073,.105);
    }
  }else if(preview){
    const points=mount==='waist'
      ? [[-.09,0,.015],[-.15,0,-.022],[-.11,0,-.084],[0,0,-.107],[.11,0,-.084],[.15,0,-.022],[.09,0,.015]]
      : id===crossbodyBackId
        ? [[-.076,.047,.006],[-.11,.106,-.041],[.021,.252,-.109],[.120,.247,-.022],[.117,.143,.008],[.076,.047,.006]]
        : id===crossbodyHipId
          ? [[-.076,.047,.006],[-.052,.115,-.054],[.086,.255,-.077],[.163,.232,-.026],[.146,.149,.007],[.076,.047,.006]]
          : [[-.07,-.028,.013],[-.13,.029,-.027],[-.026,.19,-.048],[.090,.226,-.018],[.139,.16,.004],[.079,.045,.014]];
    strap('Shoulder or waist webbing',trim,points,.009);
    if(id===crossbodyBackId)group.rotation.y=Math.PI;
  }
  group.userData.strapMaterial=trim;
  return group;
}
