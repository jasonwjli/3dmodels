const fs=require('node:fs');
const [input,analysis,out]=process.argv.slice(2);
const b=fs.readFileSync(input), size=b.readUInt32LE(12), bin=Buffer.from(b.subarray(28+size));
const g=JSON.parse(b.subarray(20,20+size));
const skin=g.skins[0],head=g.nodes.findIndex(n=>n.name==='mixamorig:Head');
const headIndex=skin.joints.indexOf(head), idx=skin.joints.length;
const invBind=g.accessors[skin.inverseBindMatrices], ibv=g.bufferViews[invBind.bufferView];
const invStart=(ibv.byteOffset??0)+(invBind.byteOffset??0);
const last=Array.from({length:16},(_,i)=>bin.readFloatLE(invStart+headIndex*64+i*4));
const pivot=[0,1.553,-.091];
const local=[0,1,2].map(i=>last[i]*pivot[0]+last[i+4]*pivot[1]+last[i+8]*pivot[2]+last[i+12]);
const axis=[last[0],last[1],last[2]];
const len=Math.hypot(...axis);
const joint=g.nodes.push({name:'Ponytail',translation:local})-1;
(g.nodes[head].children??=[]).push(joint);
skin.joints.push(joint);
const oldMatrices=Buffer.from(bin.subarray(invStart,invStart+invBind.count*64));
for(let i=0;i<3;i++)last[i+12]-=local[i];
const parts=[bin];
let bytes=bin.length;
function addBuffer(buffer){
 const view=g.bufferViews.push({buffer:0,byteOffset:bytes,byteLength:buffer.length})-1;
 bytes+=buffer.length;parts.push(buffer);return view;
}
function append(rows,type){
 const buf=Buffer.alloc(rows.length*rows[0].length*4);
 rows.flat().forEach((n,i)=>buf.writeFloatLE(n,4*i));
 const a={bufferView:addBuffer(buf),componentType:5126,count:rows.length,type};
 if(type==='SCALAR'){a.min=rows[0];a.max=rows.at(-1);}
 return g.accessors.push(a)-1;
}
const newMatrix=Buffer.alloc(64);last.forEach((v,i)=>newMatrix.writeFloatLE(v,i*4));
skin.inverseBindMatrices=g.accessors.push({bufferView:addBuffer(Buffer.concat([oldMatrices,newMatrix])),componentType:5126,count:idx+1,type:'MAT4'})-1;
function layout(id,size){
 const a=g.accessors[id],v=g.bufferViews[a.bufferView];
 return {offset:(v.byteOffset??0)+(a.byteOffset??0),stride:v.byteStride??size,count:a.count,type:a.componentType};
}
for(const n of g.nodes.filter(n=>n.name==='Tied hair'||n.name==='Tapered locks and flyaways')){
 let moved=0;
 for(const p of g.meshes[n.mesh].primitives){
  const pos=layout(p.attributes.POSITION,12);
  const a=g.accessors[p.attributes.JOINTS_0], step=a.componentType===5123?2:1;
  const joints=layout(p.attributes.JOINTS_0,4*step);
  const weights=layout(p.attributes.WEIGHTS_0,16);
  for(let i=0;i<pos.count;i++){
   const off=pos.offset+i*pos.stride;
   const y=bin.readFloatLE(off+4),z=bin.readFloatLE(off+8);
   if(n.name==='Tapered locks and flyaways' && !(y<1.554 && z<-.065))continue;
   const at=joints.offset+i*joints.stride;
   const original=step===2?bin.readUInt16LE(at):bin[at];
   if(original!==headIndex)throw Error('Expected rigid head weights');
   const t=Math.max(0,Math.min(1,(1.583-y)/.032));
   const weight=t*t*(3-2*t);
   if(weight===0)continue;
   if(step===2)bin.writeUInt16LE(idx,at+step);else bin[at+step]=idx;
   const weightAt=weights.offset+i*weights.stride;
   bin.writeFloatLE(1-weight,weightAt);bin.writeFloatLE(weight,weightAt+4);
   moved++;
  }
 }
 if(moved===0)throw Error('No ponytail vertices for '+n.name);
 console.log(n.name,moved,'vertices bound to Ponytail');
}
const sampled=JSON.parse(fs.readFileSync(analysis,'utf8'));
const extended=JSON.parse(fs.readFileSync(process.argv[5],'utf8'));
sampled['Swim breaststroke']=extended['Swim breaststroke'];
for(const [name,frames] of Object.entries(sampled)){
 const a=g.animations.find(c=>c.name===name);
 const choices=Object.keys(frames[0].scores).map(Number).sort((a,b)=>Math.abs(a)-Math.abs(b));
 const min=(deg)=>Math.min(...frames.map(f=>f.scores[String(deg)]));
 const before=min(0);
 if(before>=.003){console.log(name,'already clear',before);continue;}
 const best=choices.find(c=>min(c)>=(name==='Swim breaststroke'?.009:.003));
 if(best===undefined)throw Error('No constant clear angle for '+name);
 const angle=best*Math.PI/180;
 const q=[...axis.map(v=>v/len*Math.sin(angle/2)),Math.cos(angle/2)];
 const sampler=a.samplers.push({input:append([[0],[g.accessors[a.samplers[0].input].max[0]]],'SCALAR'),output:append([q,q],'VEC4'),interpolation:'LINEAR'})-1;
 a.channels.push({sampler,target:{node:joint,path:'rotation'}});
 if(name==='Swim breaststroke'){
  // Raise the lock at the base near the nape; the tie remains fully Head-weighted.
  const delta=[0,.012,-.0055];
  const easedPivot=[0,1,2].map(i=>local[i]+last[i]*delta[0]+last[i+4]*delta[1]+last[i+8]*delta[2]);
  const lift=a.samplers.push({input:a.samplers[sampler].input,
    output:append([easedPivot,easedPivot],'VEC3'),interpolation:'LINEAR'})-1;
  a.channels.push({sampler:lift,target:{node:joint,path:'translation'}});
 }
 console.log(name,best+' degrees','estimated sampled clearance',min(best));
}
g.buffers[0].byteLength=bytes;
const raw=Buffer.from(JSON.stringify(g)),pad=Buffer.alloc((4-raw.length%4)%4,32);
const header=Buffer.alloc(20),chunk=Buffer.alloc(8);
header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+raw.length+pad.length+bytes,8);
header.writeUInt32LE(raw.length+pad.length,12);header.write('JSON',16);
chunk.writeUInt32LE(bytes);chunk.write('BIN\0',4);
fs.writeFileSync(out,Buffer.concat([header,raw,pad,chunk,...parts]));



