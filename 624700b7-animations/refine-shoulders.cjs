const fs=require('node:fs');
const [input,output,mode='0']=process.argv.slice(2);
const b=fs.readFileSync(input),size=b.readUInt32LE(12);
const g=JSON.parse(b.subarray(20,20+size)),bin=Buffer.from(b.subarray(28+size));
const torso=g.nodes.find(n=>n.mesh!==undefined&&g.meshes[n.mesh].name==='Torso'), skin=g.skins[torso.skin];
const names=skin.joints.map(i=>g.nodes[i].name);
const id=n=>names.indexOf('mixamorig:'+n);
const params=[[.118,.250,1],[.105,.267,1],[.116,.245,.75],[.127,.253,1]][+mode];
function view(id,stride){
 const a=g.accessors[id],v=g.bufferViews[a.bufferView];
 return [a,(a.byteOffset??0)+(v.byteOffset??0),v.byteStride??stride];
}
const ease=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};
for(const p of g.meshes[torso.mesh].primitives){
 const [pos,P,ps]=view(p.attributes.POSITION,12);
 const [j,J,js]=view(p.attributes.JOINTS_0,g.accessors[p.attributes.JOINTS_0].componentType===5123?8:4);
 const [,W,ws]=view(p.attributes.WEIGHTS_0,16);
 const step=j.componentType===5123?2:1;
 for(let i=0;i<pos.count;i++){
  const o=P+i*ps,x=bin.readFloatLE(o),height=bin.readFloatLE(o+4);
  const z=bin.readFloatLE(o+8),a=Math.abs(x),s=x>0?'Left':'Right';
  const mask=ease((a-.075)/.035)*ease((.307-a)/.055)*ease((height-1.285)/.046)*ease((1.507-height)/.027)*params[2];
  if(mask<1e-5)continue;
  const arm=ease((a-params[0]-.030*ease((1.410-height)/.10)+.006*ease((height-1.425)/.035))/(params[1]-params[0]));
  const clav=ease((a-.095)/.10)*(.72+.23*ease((height-1.35)/.085));
  const values=new Map();
  function put(k,v){if(k<0)throw Error('Missing joint');values.set(k,(values.get(k)??0)+v);}
  for(let k=0;k<4;k++){
   const off=J+i*js+k*step;
   put(step===1?bin[off]:bin.readUInt16LE(off),bin.readFloatLE(W+i*ws+k*4)*(1-mask));
  }
  put(id(s+'Arm'),mask*arm);
  put(id(s+'Shoulder'),mask*(1-arm)*clav);
  put(id('Spine2'),mask*(1-arm)*(1-clav));
  const best=[...values].sort((l,r)=>r[1]-l[1]||l[0]-r[0]).slice(0,4);
  const total=best.reduce((n,p)=>n+p[1],0);
  for(let k=0;k<4;k++){
   const [bone,weight]=best[k]??[0,0];
   const off=J+i*js+k*step;
   if(step===1)bin[off]=bone;else bin.writeUInt16LE(bone,off);
   bin.writeFloatLE(weight/total,W+i*ws+k*4);
  }
 }
}
fs.writeFileSync(output,Buffer.concat([b.subarray(0,28+size),bin]));

