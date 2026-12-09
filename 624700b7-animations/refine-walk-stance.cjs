const fs=require('node:fs');
const [source,output]=process.argv.slice(2),b=fs.readFileSync(source),size=b.readUInt32LE(12);
const g=JSON.parse(b.subarray(20,20+size)),bin=b.subarray(28+size),parts=[bin];
let length=bin.length;
function read(id,k){
 const a=g.accessors[id],v=g.bufferViews[a.bufferView],start=(v.byteOffset??0)+(a.byteOffset??0);
 return Array.from({length:a.count},(_,i)=>Array.from({length:k},(_,j)=>bin.readFloatLE(start+i*(v.byteStride??k*4)+j*4)));
}
function append(rows,type,target){
 const data=Buffer.alloc(rows.length*rows[0].length*4);
 rows.flat().forEach((v,i)=>data.writeFloatLE(v,4*i));
 const bufferView=g.bufferViews.push({buffer:0,byteOffset:length,byteLength:data.length,...(target?{target}:{})})-1;
 parts.push(data);length+=data.length;
 const a={bufferView,componentType:5126,count:rows.length,type};
 if(type==='SCALAR'){a.min=[Math.min(...rows.flat())];a.max=[Math.max(...rows.flat())];}
 else {a.min=[0,1,2].map(j=>Math.min(...rows.map(r=>r[j])));a.max=[0,1,2].map(j=>Math.max(...rows.map(r=>r[j])));}
 return g.accessors.push(a)-1;
}
const smooth=x=>{x=Math.max(0,Math.min(1,x));return x*x*(3-2*x);};
const node=g.nodes.findIndex(n=>n.mesh!==undefined&&g.meshes[n.mesh].name==='Torso');
const mesh=g.meshes[g.nodes[node].mesh];
mesh.weights.push(0);mesh.extras.targetNames.push('WalkUnderarmClearance');
for(const p of mesh.primitives){
 const rows=read(p.attributes.POSITION,3).map(([x,y,z])=>{
  const a=Math.abs(x);
  const inner=smooth((a-.204)/.045)*smooth((.389-a)/.077)*smooth((1.428-y)/.066)*smooth((y-1.306)/.047);
  const rib=smooth((a-.115)/.045)*smooth((.203-a)/.030)*smooth((y-1.249)/.061)*smooth((1.434-y)/.049);
  return [-Math.sign(x)*.013*rib,.034*inner,0];
 });
 p.targets.push({POSITION:append(rows,'VEC3',34962)});
}
for(const clip of g.animations){
 const walk=['Walk','Walk in place'].includes(clip.name);
 const refs=clip.samplers.map(s=>g.accessors[s.input]);
 const lo=Math.min(...refs.map(x=>x.min[0])),hi=Math.max(...refs.map(x=>x.max[0]));
 const time=append([[lo],[hi]],'SCALAR');
 const c=clip.channels.find(c=>c.target.node===node&&c.target.path==='weights');
 if(c){
  const prior=clip.samplers[c.sampler];
  const sampler=clip.samplers.push({...prior,output:append(read(prior.output,1).flatMap(([w])=>[[w],[0]]),'SCALAR')})-1;
  c.sampler=sampler;
 }else{
  const sampler=clip.samplers.push({input:time,output:append([[0],[+walk],[0],[+walk]],'SCALAR'),interpolation:'STEP'})-1;
  clip.channels.push({sampler,target:{node,path:'weights'}});
 }
 if(!walk)continue;
 for(const side of ['Left','Right']){
  const s=side==='Left'?1:-1;
  for(const [suffix,offset] of [['Shoulder',-.010],['UpLeg',-.040]]){
   const n=g.nodes.findIndex(n=>n.name==='mixamorig:'+side+suffix);
   const channel=clip.channels.find(c=>c.target.node===n&&c.target.path==='translation');
   const prior=channel?clip.samplers[channel.sampler]:null;
   const values=prior?read(prior.output,3):[g.nodes[n].translation,g.nodes[n].translation];
   const sampler=clip.samplers.push({input:prior?.input??time,output:append(values.map(([x,y,z])=>[x+s*offset,y,z]),'VEC3'),interpolation:prior?.interpolation??'LINEAR'})-1;
   if(channel)channel.sampler=sampler;else clip.channels.push({sampler,target:{node:n,path:'translation'}});
  }
 }
}
g.buffers[0].byteLength=length;
const json=Buffer.from(JSON.stringify(g)),pad=Buffer.alloc((4-json.length%4)%4,32),head=Buffer.alloc(20),chunk=Buffer.alloc(8);
head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(28+json.length+pad.length+length,8);head.writeUInt32LE(json.length+pad.length,12);head.write('JSON',16);
chunk.writeUInt32LE(length);chunk.write('BIN\0',4);
fs.writeFileSync(output,Buffer.concat([head,json,pad,chunk,...parts]));


