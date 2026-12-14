import * as T from 'three';
import {terrainHeight,valleyRandom} from './valley-terrain.js';

function surfaceTexture(kind){
  const size=64, data=new Uint8Array(size*size*4), random=valleyRandom(915);
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const u=x/size*2*Math.PI,v=y/size*2*Math.PI;
    const variation=kind==='grain'?24*Math.sin(9*v+Math.sin(2*u+v)*1.3)+10*Math.sin(22*v+u):
      kind==='cloth'?12*(x%2+y%2-1)+6*Math.sin(3*u)*Math.sin(3*v):
      18*Math.sin(3*u+2*v)*Math.cos(2*u-4*v)+14*Math.sin(9*u-6*v);
    const shade=Math.min(255,Math.round(210+variation+24*(random()-.5)));
    const offset=(y*size+x)*4;
    data.set([shade,shade,shade,255],offset);
  }
  const texture=new T.DataTexture(data,size,size);
  texture.colorSpace=T.SRGBColorSpace;
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.magFilter=T.LinearFilter;
  texture.minFilter=T.LinearMipmapLinearFilter;
  texture.generateMipmaps=true;
  texture.needsUpdate=true;
  return texture;
}

let palette;
export function valleyPropMaterials(){
  if(palette)return palette;
  const grain=surfaceTexture('grain'), cloth=surfaceTexture('cloth'), stone=surfaceTexture('stone');
  const surface=(color,map,roughness=.87)=>new T.MeshStandardMaterial({color,map,roughness,flatShading:true});
  palette={
    timber:surface(0x76503c,grain), wood:surface(0xb58455,grain), darkWood:surface(0x593e2a,grain),
    canvas:surface(0xc7a977,cloth), canvasDark:surface(0x8b6a49,cloth), canvasEdge:surface(0xe4c38a,cloth),
    stone:surface(0x9da096,stone), stoneDark:surface(0x626861,stone), moss:surface(0x718357,stone),
    foliage:surface(0x526e38,stone), leafLight:surface(0x799652,stone), pine:surface(0x395e4c,stone),
    ochre:surface(0xb49a55,grain), straw:surface(0xdac178,grain), blooms:surface(0xe5b858,cloth),
    blossom:surface(0xd7a6d2,cloth), berry:surface(0xa23c58,null,.57), fruit:surface(0xe47e40,null,.59),
    ribbon:surface(0xad5f58,cloth), iron:surface(0x4e514d,null,.56),
    springWater:new T.MeshPhongMaterial({color:0x499d9c,shininess:93}), ripple:new T.MeshPhongMaterial({color:0x97c6b6,shininess:84}),
  };
  return palette;
}

export function addDetailedProp(style,site,mesh,p){
  const {x,z}=site, y=terrainHeight(x,z);
  const box=(w,h,d,mat,a,b,c)=>mesh(new T.BoxGeometry(w,h,d),mat,x+a,y+b,z+c);
  const rounded=(radius,mat,a,b,c,sx=1,sy=1,sz=1)=>{
    const part=mesh(new T.IcosahedronGeometry(radius,1),mat,x+a,y+b,z+c);
    part.scale.set(sx,sy,sz);
    return part;
  };
  const branch=(from,to,radius,mat)=>{
    const direction=new T.Vector3(...to).sub(new T.Vector3(...from));
    const midpoint=new T.Vector3(...from).addScaledVector(direction,.5);
    const stem=mesh(new T.CylinderGeometry(radius*.58,radius,direction.length(),6),mat,
      x+midpoint.x,y+midpoint.y,z+midpoint.z);
    stem.quaternion.setFromUnitVectors(new T.Vector3(0,1,0),direction.normalize());
  };
  const random=valleyRandom(112);
  if(style==='wood-pile'){
    for(let i=0;i<9;i++){
      const a=(random()-.5)*1.45,c=(random()-.5)*.9;
      branch([a-.49,.11+i*.022,c],[a+.49,.12+i*.022,c+.29*(random()-.5)],.065,i%2?p.timber:p.wood);
    }
  }else if(['worksite','worksite-frame','planter','planter-ripe'].includes(style)){
    const framed=style!=='worksite';
    const growing=style==='planter'||style==='planter-ripe';
    if(!framed){
      for(const a of [-1,1])for(const c of [-.62,.62]){
        box(.09,.44,.09,p.wood,a,.22,c);
        box(.16,.09,.11,p.canvasEdge,a,.39,c);
      }
      box(1.78,.045,.93,p.darkWood,0,.028,0);
      branch([-.91,.12,-.25],[.72,.13,.41],.055,p.timber);
    }else{
      box(1.83,growing?.14:.035,.86,p.darkWood,0,growing?.29:.055,0);
      for(const c of [-.5,.5]){
        box(2.08,.21,.12,p.wood,0,.145,c);
        if(growing)box(2.12,.095,.14,p.timber,0,.295,c);
      }
      for(const a of [-.98,.98]){
        box(.13,.22,.96,p.wood,a,.15,0);
        if(growing)box(.15,.095,1.06,p.timber,a,.3,0);
      }
      if(growing)for(const a of [-.56,0,.56]){
        const full=style==='planter-ripe';
        rounded(full?.27:.16,p.foliage,a,full?.61:.43,.09,1.14,1,.9);
        rounded(full?.2:.12,p.leafLight,a-.12,full?.71:.46,-.09,1.16,.68,.88);
        if(full)for(let i=0;i<6;i++){
          const angle=Math.PI*2*i/6;
          rounded(.056,p.berry,a+Math.cos(angle)*.235,.59+.15*random(),Math.sin(angle)*.2);
        }
      }
    }
  }else if(style==='grove'){
    for(const [a,c,scale] of [[-1.5,-.5,1],[-.2,-1.2,.9],[1.3,-.55,1.04],[.9,.88,.74],[-.85,1,.78]]){
      rounded(.68*scale,p.foliage,a,.49*scale,c,1.24,.82,1);
      rounded(.44*scale,p.leafLight,a-.22,.88*scale,c+.14,1.1,.7,.95);
      for(let n=0;n<7;n++){
        const t=random()*2*Math.PI, r=(.4+random()*.26)*scale;
        rounded(.095*scale,p.berry,a+Math.cos(t)*r,(.7+random()*.28)*scale,c+Math.sin(t)*r);
      }
    }
  }else if(style==='orchard'){
    for(const [a,c,h] of [[-2.1,.6,3.8],[1.7,.5,3.45],[.1,-2,3.6]]){
      branch([a,0,c],[a+.14,h*.82,c],.2,p.timber);
      for(const [dx,dz] of [[-.78,.18],[.74,.15],[.05,-.63]]){
        branch([a,h*.54,c],[a+dx,h*.86,c+dz],.105,p.wood);
        rounded(.91,p.foliage,a+dx,h*.86,c+dz,1,.84,1);
        rounded(.68,p.leafLight,a+dx*.8,h,c+dz,1.08,.82,1);
        for(let i=0;i<3;i++)rounded(.125,p.fruit,a+dx+(random()-.5)*1.25,h*.65+random()*.8,c+dz+.56);
      }
    }
  }else if(style==='meadow'||style==='plant'||style==='flower'){
    const meadow=style==='meadow', flower=style==='flower';
    const clusters=meadow?[[-1.6,-.75],[-.6,-1.15],[.5,-.63],[1.68,-.68],[-1,.62],[.7,.9]]:[[0,0]];
    for(const [a,c] of clusters){
      rounded(meadow?.7:.46,p.moss,a,.1,c,1.25,.36,1);
      const count=meadow?7:flower?5:6;
      for(let n=0;n<count;n++){
        const angle=random()*Math.PI*2, radius=(.12+random()*.4)*(meadow?1.4:1);
        const dx=Math.cos(angle)*radius,dz=Math.sin(angle)*radius,height=.38+random()*(meadow?1.05:.54);
        const tip=[a+dx,height,c+dz];
        branch([a+dx*.3,.04,c+dz*.3],tip,meadow?.025:.033,meadow?p.ochre:p.foliage);
        if(meadow)rounded(.13,p.straw,...tip,.46,1.75,.48);
        else if(flower){
          rounded(.083,p.blooms,...tip);
          for(let petal=0;petal<5;petal++){
            const phi=petal*Math.PI*2/5;
            rounded(.083,p.blossom,tip[0]+.105*Math.cos(phi),height,tip[2]+.105*Math.sin(phi),1,.5,1);
          }
        }else rounded(.19,p.leafLight,...tip,1.45,.36,.76).rotation.z=dx;
      }
    }
  }else if(style==='spring'){
    mesh(new T.CylinderGeometry(1.09,1.25,.22,14),p.stoneDark,x,y+.1,z);
    mesh(new T.CircleGeometry(.89,28).rotateX(-Math.PI/2),p.springWater,x,y+.253,z);
    for(let i=0;i<10;i++){
      const angle=i*Math.PI/5;
      box(.48,.2,.31,i%3?p.stone:p.moss,Math.sin(angle),.285,Math.cos(angle)).rotation.y=angle;
    }
    for(const radius of [.24,.47]){
      mesh(new T.RingGeometry(radius,radius+.013,28).rotateX(-Math.PI/2),p.ripple,x+.12,y+.257,z-.18);
    }
    box(.52,1,.49,p.stoneDark,0,.44,-.8);
    box(.15,.14,.54,p.iron,0,.76,-.54);
    box(.047,.46,.039,p.ripple,0,.5,-.29);
    rounded(.45,p.moss,-.89,.11,.26,1,.46,.75);
  }else if(style==='bench'){
    for(const a of [-.88,.88]){
      box(.18,.59,.7,p.darkWood,a,.295,0);
      box(.13,.79,.13,p.timber,a,.92,-.32);
    }
    for(const c of [-.23,0,.23])box(2.45,.105,.21,p.wood,0,.62,c);
    for(const height of [.96,1.2])box(2.45,.18,.1,p.wood,0,height,-.38);
    for(const a of [-.9,.9])for(const height of [.96,1.2])box(.07,.07,.04,p.iron,a,height,-.321);
  }else if(style==='overlook'){
    for(const a of [-1.92,1.92])for(const c of [-1.27,1.27])box(.22,1.03,.23,p.timber,a,.5,c);
    for(let i=0;i<10;i++)box(.44,.16,3.15,p.wood,(i-4.5)*.45,1.04,0);
    for(const a of [-2.04,0,2.04])box(.18,1,.18,p.timber,a,1.56,-1.44);
    for(const top of [1.51,2.01])box(4.46,.14,.17,p.wood,0,top,-1.44);
    for(const a of [-2.04,2.04])box(.16,.15,2.88,p.wood,a,2.01,-.03);
    for(let i=0;i<4;i++)box(1.35,.19,.33,p.darkWood,0,.16+i*.25,2.58-i*.34);
  }else if(style==='shore'){
    for(const [a,c,radius] of [[-1.7,-.32,.65],[-.75,-.18,.68],[.15,.12,.57],[1,.34,.55],[1.75,.72,.5]]){
      rounded(radius,p.stone,a,.28,c,1.12,.42,.84).rotation.y=random()*3;
      rounded(radius*.51,p.moss,a-.19,.39,c+.07,1,.28,.82);
    }
    branch([-1.85,.19,.82],[1.54,.52,-.91],.24,p.darkWood);
    for(const [a,c] of [[-1.6,-1.03],[.33,-.95],[1.65,1.2]])for(let i=0;i<5;i++){
      const dx=(random()-.5)*.64,dz=(random()-.5)*.54,h=.52+random()*.63;
      branch([a,.03,c],[a+dx,h,c+dz],.024,p.foliage);
      rounded(.13,p.ochre,a+dx,h,c+dz,.38,1.53,.4);
    }
  }else if(style==='tree'||style==='pine'){
    branch([0,0,0],[0,4.9,0],.32,p.timber);
    if(style==='pine'){
      for(const [height,radius,length] of [[2.53,1.83,2.7],[3.91,1.39,2.85],[5.12,1.03,2.7]]){
        mesh(new T.ConeGeometry(radius,length,9),p.pine,x,y+height,z).rotation.y=height;
      }
    }else{
      for(const [a,c] of [[1.02,.43],[-.97,.32],[.15,-.92]]){
        branch([0,2.3,0],[a,4.18,c],.115,p.wood);
        rounded(1.43,p.foliage,a,4.11,c,1.15,.95,1);
      }
      rounded(1.57,p.leafLight,0,5.12,0,1.12,.87,1.02);
    }
  }else{
    rounded(1.15,p.stone,-.14,.52,0,1.48,.82,1.09).rotation.y=.62;
    rounded(.61,p.stoneDark,.98,.31,.53,1.12,.72,.86);
    rounded(.78,p.moss,-.39,.91,-.18,1.3,.35,1.18);
  }
}
