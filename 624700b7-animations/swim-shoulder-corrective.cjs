const fs=require('node:fs');
const [source,output]=process.argv.slice(2);
const b=fs.readFileSync(source),size=b.readUInt32LE(12),g=JSON.parse(b.subarray(20,20+size)),bin=b.subarray(28+size);
const node=g.nodes.findIndex(n=>n.mesh!==undefined&&g.meshes[n.mesh].name==='Torso');
const mesh=g.meshes[g.nodes[node].mesh],parts=[bin];
let length=bin.length;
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
mesh.weights=[0];mesh.extras={...mesh.extras,targetNames:['SwimShoulderVolume']};
for(const p of mesh.primitives){
 const a=g.accessors[p.attributes.POSITION],v=g.bufferViews[a.bufferView],start=(v.byteOffset??0)+(a.byteOffset??0);
 const rows=Array.from({length:a.count},(_,i)=>{
  const at=start+i*(v.byteStride??12),x=Math.abs(bin.readFloatLE(at)),dy=bin.readFloatLE(at+4)-1.412,dz=bin.readFloatLE(at+8)-.007;
  const radius=Math.hypot(dy,dz);
  if(x<.105||x>.267||radius>.092)return [0,0,0];
  const falloff=Math.exp(-((x-.174)**2)/.00155)*Math.max(0,1-(radius/.092)**4);
  const weight=.013*falloff/Math.max(.038,radius);
  return [0,dy*weight,dz*weight];
 });
 p.targets=[{POSITION:append(rows,'VEC3',34962)}];
}
for(const a of g.animations){
 if(a.name!=='Swim breaststroke')continue;
 const refs=a.samplers.map(s=>g.accessors[s.input]);
 const start=Math.min(...refs.map(r=>r.min[0])),end=Math.max(...refs.map(r=>r.max[0]));
 const keys=[[0,.82],[.13,1],[.25,.77],[.43,.28],[.57,.4],[.73,.81],[.90,.98],[1,.82]];
 const sampler=a.samplers.push({input:append(keys.map(([f])=>[start+(end-start)*f]),'SCALAR'),output:append(keys.map(([,v])=>[v]),'SCALAR'),interpolation:'LINEAR'})-1;
 a.channels.push({sampler,target:{node,path:'weights'}});
}
g.buffers[0].byteLength=length;
const json=Buffer.from(JSON.stringify(g)), pad=Buffer.alloc((4-json.length%4)%4,32),header=Buffer.alloc(20),chunk=Buffer.alloc(8);
header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+json.length+pad.length+length,8);header.writeUInt32LE(json.length+pad.length,12);header.write('JSON',16);
chunk.writeUInt32LE(length);chunk.write('BIN\0',4);
fs.writeFileSync(output,Buffer.concat([header,json,pad,chunk,...parts]));
