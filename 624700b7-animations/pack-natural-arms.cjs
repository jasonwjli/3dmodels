const fs=require('node:fs');
const [input,data,output]=process.argv.slice(2);
const b=fs.readFileSync(input),size=b.readUInt32LE(12),g=JSON.parse(b.subarray(20,20+size)),bin=b.subarray(28+size);
const tracks=JSON.parse(fs.readFileSync(data,'utf8')),parts=[bin];
let length=bin.length;
function add(rows,type){
 const chunk=Buffer.alloc(rows.length*rows[0].length*4);
 rows.flat().forEach((x,i)=>chunk.writeFloatLE(x,i*4));
 const bufferView=g.bufferViews.push({buffer:0,byteOffset:length,byteLength:chunk.length})-1;
 parts.push(chunk);length+=chunk.length;
 return g.accessors.push({bufferView,componentType:5126,count:rows.length,type,
  ...(type==='SCALAR'?{min:rows[0],max:rows.at(-1)}:{})})-1;
}
for(const a of g.animations){
 const track=tracks[a.name];if(!track)continue;
 const input=add(track.times.map(x=>[x]),'SCALAR');
 for(const [name,rows] of Object.entries(track.tracks)){
  const offset=name.endsWith('Offset');
  const node=g.nodes.findIndex(n=>n.name==='mixamorig:'+(offset?name.slice(0,-6):name));
  const path=offset?'translation':'rotation';
  const channel=a.channels.find(c=>c.target.node===node&&c.target.path===path);
  const sampler=a.samplers.push({input,output:add(offset?rows.map(([x,y,z])=>[x+(name.startsWith('Left')?.033:-.033),y,z]):rows,offset?'VEC3':'VEC4'),interpolation:'LINEAR'})-1;
  if(channel)channel.sampler=sampler;
  else a.channels.push({sampler,target:{node,path}});
 }
 const used=[...new Set(a.channels.map(c=>c.sampler))];
 a.samplers=used.map(i=>a.samplers[i]);
 a.channels.forEach(c=>c.sampler=used.indexOf(c.sampler));

 console.log(a.name,track.times.length,'samples');
}
const walkIndex=g.animations.findIndex(a=>a.name==='Walk');
const walkOriginal=g.animations[walkIndex];
const inPlace=g.animations.find(a=>a.name==='Walk in place');
const merged=Buffer.concat(parts);
function bounds(clip){
 const refs=clip.samplers.map(s=>g.accessors[s.input]);
 return [Math.min(...refs.map(a=>a.min[0])),Math.max(...refs.map(a=>a.max[0]))];
}
const [oldStart,oldEnd]=bounds(walkOriginal);
const [newStart,newEnd]=bounds(inPlace);
const timing=new Map();
for(const {input} of inPlace.samplers){
 if(timing.has(input))continue;
 const a=g.accessors[input],v=g.bufferViews[a.bufferView];
 const offset=(v.byteOffset??0)+(a.byteOffset??0);
 const times=Array.from({length:a.count},(_,i)=>{
  const time=merged.readFloatLE(offset+i*(v.byteStride??4));
  return [oldStart+(time-newStart)*(oldEnd-oldStart)/(newEnd-newStart)];
 });
 timing.set(input,add(times,'SCALAR'));
}
g.animations[walkIndex]={...inPlace,name:'Walk',
 samplers:inPlace.samplers.map(s=>({...s,input:timing.get(s.input)}))};
g.buffers[0].byteLength=length;
const raw=Buffer.from(JSON.stringify(g)),pad=Buffer.alloc((4-raw.length%4)%4,32),head=Buffer.alloc(20),chunk=Buffer.alloc(8);
head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(28+raw.length+pad.length+length,8);
head.writeUInt32LE(raw.length+pad.length,12);head.write('JSON',16);
chunk.writeUInt32LE(length);chunk.write('BIN\0',4);
fs.writeFileSync(output,Buffer.concat([head,raw,pad,chunk,...parts]));







