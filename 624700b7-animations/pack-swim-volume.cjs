const fs=require('node:fs');
const [source,correction,output]=process.argv.slice(2);
const b=fs.readFileSync(source),n=b.readUInt32LE(12);
const g=JSON.parse(b.subarray(20,20+n)),bin=b.subarray(28+n);
const fixes=JSON.parse(fs.readFileSync(correction,'utf8'));
const node=g.nodes.findIndex(n=>n.mesh!==undefined&&g.meshes[n.mesh].name==='Torso');
const mesh=g.meshes[g.nodes[node].mesh],parts=[bin];
let length=bin.length;
function view(data){
  const index=g.bufferViews.push({buffer:0,byteOffset:length,byteLength:data.length})-1;
  const pad=Buffer.alloc((4-data.length%4)%4);
  parts.push(data,pad);length+=data.length+pad.length;
  return index;
}
function scalar(values,range=false){
  const raw=Buffer.alloc(values.length*4);
  values.forEach((x,i)=>raw.writeFloatLE(x,4*i));
  const accessor={bufferView:view(raw),componentType:5126,type:'SCALAR',count:values.length};
  if(range){accessor.min=[values[0]];accessor.max=[values.at(-1)];}
  return g.accessors.push(accessor)-1;
}
function read(id){
  const a=g.accessors[id],v=g.bufferViews[a.bufferView];
  const offset=(v.byteOffset??0)+(a.byteOffset??0);
  return Array.from({length:a.count},(_,i)=>bin.readFloatLE(offset+i*(v.byteStride??4)));
}
const original=mesh.weights.length, p=mesh.primitives[0];
const count=g.accessors[p.attributes.POSITION].count,slots={};
for(const [clip,rows] of Object.entries(fixes)){
  slots[clip]=[];
  for(const [index,{indices,values}] of rows.entries()){
    const idx=Buffer.alloc(indices.length*2),data=Buffer.alloc(indices.length*12);
    const min=[0,0,0],max=[0,0,0];
    indices.forEach((i,j)=>idx.writeUInt16LE(i,j*2));
    values.forEach((r,i)=>r.forEach((v,j)=>{
      data.writeFloatLE(v,(i*3+j)*4);min[j]=Math.min(min[j],v);max[j]=Math.max(max[j],v);
    }));
    const accessor=g.accessors.push({componentType:5126,count,type:'VEC3',min,max,
      sparse:{count:indices.length,indices:{bufferView:view(idx),componentType:5123},values:{bufferView:view(data)}}})-1;
    p.targets.push({POSITION:accessor});
    slots[clip].push(mesh.weights.length);
    mesh.weights.push(0);
    mesh.extras.targetNames.push(clip.replaceAll(' ','')+'Shoulder'+index);
  }
}
function at(times,values,t){
  if(t<=times[0])return values[0];
  if(t>=times.at(-1))return values.at(-1);
  const i=times.findIndex(x=>x>=t);
  return values[i-1]+(values[i]-values[i-1])*(t-times[i-1])/(times[i]-times[i-1]);
}
for(const a of g.animations){
  const refs=a.samplers.map(s=>g.accessors[s.input]);
  const start=Math.min(...refs.map(r=>r.min[0])),end=Math.max(...refs.map(r=>r.max[0]));
  const channel=a.channels.find(c=>c.target.node===node&&c.target.path==='weights');
  const old=channel?a.samplers[channel.sampler]:null;
  const mapping=slots[a.name];
  const oldTimes=old?read(old.input):[],oldWeights=old?read(old.output):[];
  const phases=mapping?mapping.map((_,i)=>start+(end-start)*i/mapping.length).concat(end):[start,end];
  const times=[...new Set([...phases,...oldTimes])].sort((a,b)=>a-b);
  const values=times.flatMap(t=>{
    const row=Array(mesh.weights.length).fill(0);
    if(old)for(let i=0;i<original;i++)row[i]=at(oldTimes,oldWeights.filter((_,j)=>j%original===i),t);
    if(mapping){
      const phase=(t-start)/(end-start)*mapping.length;
      const base=Math.min(mapping.length,Math.max(0,Math.floor(phase+1e-7)));
      const blend=Math.max(0,phase-base);
      row[mapping[base%mapping.length]]=1-blend;
      row[mapping[(base+1)%mapping.length]]=blend;
    }
    return row;
  });
  const sampler=a.samplers.push({input:scalar(times,true),output:scalar(values),interpolation:'LINEAR'})-1;
  if(channel)channel.sampler=sampler;
  else a.channels.push({sampler,target:{node,path:'weights'}});
  const used=[...new Set(a.channels.map(c=>c.sampler))];
  a.samplers=used.map(i=>a.samplers[i]);a.channels.forEach(c=>c.sampler=used.indexOf(c.sampler));
}
g.buffers[0].byteLength=length;
const raw=Buffer.from(JSON.stringify(g)),pad=Buffer.alloc((4-raw.length%4)%4,32),header=Buffer.alloc(20),chunk=Buffer.alloc(8);
header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+raw.length+pad.length+length,8);
header.writeUInt32LE(raw.length+pad.length,12);header.write('JSON',16);
chunk.writeUInt32LE(length);chunk.write('BIN\0',4);
fs.writeFileSync(output,Buffer.concat([header,raw,pad,chunk,...parts]));
