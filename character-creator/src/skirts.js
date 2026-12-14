import * as T from 'three';
import {fabric} from './fabrics.js';

export const skirtStyles = {
  'ballroom-skirt': {label:'Satin slit skirt',color:0x232d55,hem:.56,flare:.91,pleat:0},
  'party-skirt': {label:'Burgundy pleated skirt',color:0x762638,hem:.733,flare:1.10,pleat:.017},
  'aline-skirt': {label:'A-line skirt',color:0x655476,hem:.64,flare:.83,pleat:.002},
  'academy-skirt': {label:'Academy pleated skirt',color:0x3a4156,hem:.68,flare:.91,pleat:.013,textile:'wool'},
  'office-skirt': {label:'Office pencil skirt',color:0x343542,hem:.57,flare:.26,pleat:.001,textile:'wool',vent:true},
  'satin-dress': {label:'Midnight satin dress',color:0x202e57,hem:.57,flare:1.07,pleat:.003},
  'evening-dress': {label:'Burgundy evening dress',color:0x71243c,hem:.43,flare:1.15,pleat:0},
  tailcoat: {label:'Tailcoat tails',color:0x171921,hem:.72,flare:.48,pleat:.003,tails:true},
};
export const dresses=['satin-dress','evening-dress'];
export const separateBottoms=['ballroom-skirt','party-skirt','aline-skirt','academy-skirt','office-skirt'];

export function createSkirt(body, design, id) {
  const style=skirtStyles[id];
  const stature=design.height/1.75;
  const bones=body.skeleton.bones;
  const joint=name=>bones.findIndex(bone=>bone.name.endsWith(name));
  const hips=joint('Hips'), left=joint('LeftUpLeg'), right=joint('RightUpLeg');
  const points=body.geometry.attributes.position;
  let radiusX=.125*stature, radiusZ=.105*stature;
  const waistband=[];
  for(let i=0;i<points.count;i++){
    const x=points.getX(i),y=points.getY(i)/stature,z=points.getZ(i);
    if(Math.abs(y-1.026)>.023||Math.abs(x)>.25*stature)continue;
    radiusX=Math.max(radiusX,Math.abs(x)+.015*stature);
    radiusZ=Math.max(radiusZ,Math.abs(z)+.021*stature);
    if(Math.abs(y-1.033)<.012)waistband.push([x,z]);
  }
  const contourCenter=waistband.length
    ?(Math.max(...waistband.map(point=>point[1]))+Math.min(...waistband.map(point=>point[1])))*.5:0;
  const positions=[], indices=[], skinIndices=[], skinWeights=[], uv=[];
  const rings=12, segments=72;
  const radii=Array.from({length:segments},(_,i)=>{
    const angle=i/segments*Math.PI*2;
    const x=Math.sin(angle),z=Math.cos(angle);
    let depth=0;
    for(const [ax,az] of waistband){
      const shifted=az-contourCenter;
      const along=ax*x+shifted*z;
      if(along>0&&Math.abs(ax*z-shifted*x)<along*.16)depth=Math.max(along,depth);
    }
    return (depth||1/Math.hypot(x/radiusX,z/radiusZ))+.0035*stature;
  });
  for(let row=0;row<=rings;row++){
    const t=row/rings;
    for(let i=0;i<=segments;i++){
      const angle=i/segments*Math.PI*2;
      const x=Math.sin(angle), z=Math.cos(angle);
      const flare=(id==='aline-skirt'?t:Math.sin(t*Math.PI/2))*style.flare;
      const folds=id==='party-skirt'?Math.tanh(2.3*Math.cos(angle*18)):
        Math.cos(angle*(id==='satin-dress'?7:18));
      const pleat=folds*style.pleat*t*stature;
      const slit=style.pleat===0?.15*t**4*Math.max(0,1-Math.abs(angle-.67)/.26):0;
      const ring=i%segments;
      const fitted=(radii[(ring+segments-1)%segments]+2*radii[ring]+radii[(ring+1)%segments])*.25;
      const blend=T.MathUtils.smoothstep(t,0,.29);
      positions.push(x*T.MathUtils.lerp(fitted,radiusX+stature*.112*flare+pleat,blend),
        stature*(1.033+(style.hem-1.033)*t+slit),
        z*T.MathUtils.lerp(fitted,radiusZ+stature*.119*flare+pleat,blend)+contourCenter*(1-blend));
      const legWeight=.68*Math.min(1,t*1.35)*Math.abs(x)**.7;
      skinIndices.push(hips,x>=0?left:right,0,0);
      skinWeights.push(1-legWeight,legWeight,0,0);
      uv.push(i/segments,1-t);
      if(row===rings||i===segments)continue;
      if(style.tails && (i<20||i>=52||i===35||i===36))continue;
      if(style.vent&&t>.68&&(i===35||i===36))continue;
      const a=row*(segments+1)+i,b=a+segments+1;
      indices.push(a,b,a+1,b,b+1,a+1);
    }
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(skinIndices,4));
  geometry.setAttribute('skinWeight',new T.Float32BufferAttribute(skinWeights,4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const map=fabric(style.textile??(id==='tailcoat'||id==='aline-skirt'?'wool':'satin'));
  const material=new T.MeshStandardMaterial({color:style.color,map,bumpMap:map,bumpScale:.0007,
    roughness:id==='party-skirt'||id==='tailcoat'?.58:.35,side:T.DoubleSide});
  const skirt=new T.SkinnedMesh(geometry,material);
  skirt.name=id;
  skirt.position.copy(body.position);
  skirt.quaternion.copy(body.quaternion);
  skirt.scale.copy(body.scale);
  skirt.bind(body.skeleton,body.bindMatrix);
  skirt.frustumCulled=false;
  body.parent.add(skirt);
  return skirt;
}
