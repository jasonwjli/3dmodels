import {DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, SRGBColorSpace} from 'three';

const cache=new Map();
const weave={
  jersey:(x,y)=>Math.cos(x*1.57)*Math.sin(y*1.57),
  cotton:(x,y)=>.34*(Math.cos(x*Math.PI/2)+Math.sin(y*Math.PI/2)),
  knit:(x,y)=>.65*Math.sin(x*Math.PI/4)+.35*Math.cos((y+x*.4)*Math.PI/3),
  denim:(x,y)=>Math.sin((x+y*2)*Math.PI/4),
  ripstop:(x,y)=>x%8===0||y%8===0?.8:-.3,
  satin:(x,y)=>Math.sin((x+y*.46)*Math.PI/5)*.3,
  leather:(x,y)=>Math.sin(x*2.9+y*.77)*Math.cos(y*2.23-x*.41),
  wool:(x,y)=>Math.cos((x+(y<16?y:-y))*Math.PI/3)*.75,
  rubber:(x,y)=>Math.cos(x*Math.PI/4)*Math.cos(y*Math.PI/4),
};

export function fabric(name){
  if(cache.has(name))return cache.get(name);
  const size=32, pixels=new Uint8Array(size*size*4);
  const pattern=weave[name];
  for(let y=0;y<size;y++)for(let x=0;x<size;x++){
    const index=(y*size+x)*4;
    const light=Math.round(231+pattern(x,y)*17);
    pixels.set([light,light,light,255],index);
  }
  const map=new DataTexture(pixels,size,size);
  map.wrapS=map.wrapT=RepeatWrapping;
  map.repeat.set(18,18);
  map.colorSpace=SRGBColorSpace;
  map.anisotropy=4;
  map.generateMipmaps=true;
  map.magFilter=LinearFilter;
  map.minFilter=LinearMipmapLinearFilter;
  map.needsUpdate=true;
  cache.set(name,map);
  return map;
}
