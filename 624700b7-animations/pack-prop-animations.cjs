const fs=require('node:fs');
const [input,tracks,output]=process.argv.slice(2);
const b=fs.readFileSync(input),n=b.readUInt32LE(12),g=JSON.parse(b.subarray(20,20+n)),bin=b.subarray(28+n);
const baked=JSON.parse(fs.readFileSync(tracks,'utf8')),parts=[bin];
let length=bin.length;
function add(rows,type,target){
  const data=Buffer.alloc(rows.length*rows[0].length*4);
  rows.flat().forEach((x,i)=>data.writeFloatLE(x,i*4));
  const bufferView=g.bufferViews.push({buffer:0,byteOffset:length,byteLength:data.length,...(target?{target}:{})})-1;
  parts.push(data);length+=data.length;
  const a={bufferView,componentType:5126,count:rows.length,type};
  if(type==='SCALAR'||type==='VEC3'){
    a.min=rows[0].map((_,i)=>Math.min(...rows.map(r=>r[i])));
    a.max=rows[0].map((_,i)=>Math.max(...rows.map(r=>r[i])));
  }
  return g.accessors.push(a)-1;
}
const material=(name,baseColorFactor)=>g.materials.push({name,pbrMetallicRoughness:{baseColorFactor,metallicFactor:0,roughnessFactor:.73}})-1;
const accent=material('Prop contrast orange',[.93,.29,.055,1]);
const colors={
  Pistol:[.13,.23,.31,1], Rifle:[.27,.34,.16,1],
  MP5:[.32,.15,.37,1], MK4:[.12,.35,.34,1]
};
const hand=g.nodes.findIndex(n=>n.name==='mixamorig:RightHand');
const hips=g.nodes.findIndex(n=>n.name==='mixamorig:Hips');
const names=new Map(g.nodes.map((v,i)=>[v.name,i]));
const shapes={
  Pistol:[[0,.081,.034,.036,.148,.038],[0,.047,.003,.028,.032,.057],[0,.148,.034,.037,.021,.04,1]],
  Rifle:[[0,.176,.049,.055,.31,.06],[0,.047,.001,.036,.04,.065],[0,.018,.051,.053,.081,.051],[0,.33,.05,.059,.036,.064,1]],
  MP5:[[0,.132,.047,.062,.227,.063],[0,.045,.003,.035,.037,.066],[0,.087,.005,.033,.052,.044],[0,.248,.049,.065,.038,.067,1]],
  MK4:[[0,.155,.055,.070,.252,.074],[0,.050,.005,.04,.045,.07],[0,.179,.090,.045,.095,.016],[0,.287,.055,.073,.039,.075,1]]
};
function geometry(boxes,mat){
  const positions=[],normals=[];
  for(const [x,y,z,w,d,h] of boxes){
    const v=Array.from({length:8},(_,i)=>[x+(i&1?w/2:-w/2),y+(i&2?d/2:-d/2),z+(i&4?h/2:-h/2)]);
    for(const [face,q] of [
      [[0,4,6,2],[-1,0,0]],[[1,3,7,5],[1,0,0]],[[0,1,5,4],[0,-1,0]],
      [[2,6,7,3],[0,1,0]],[[0,2,3,1],[0,0,-1]],[[4,5,7,6],[0,0,1]]
    ])for(const j of [0,1,2,0,2,3]){positions.push(v[face[j]]);normals.push(q);}
  }
  return {attributes:{POSITION:add(positions,'VEC3',34962),NORMAL:add(normals,'VEC3',34962)},material:mat};
}
const props={};
for(const [name,boxes] of Object.entries(shapes)){
  const mesh=g.meshes.push({name:name+' stylized prop',primitives:[
    geometry(boxes.filter(a=>!a[6]),material(name+' prop shell',colors[name])),
    geometry(boxes.filter(a=>a[6]),accent)
  ]})-1;
  props[name]=g.nodes.push({name:name+' Prop',mesh,rotation:baked.mount,scale:[0,0,0]})-1;
  (g.nodes[hand].children??=[]).push(props[name]);
}
function channel(clip,node,path,input,data,interpolation='LINEAR'){
  const sampler=clip.samplers.push({input,output:data,interpolation})-1;
  clip.channels.push({sampler,target:{node,path}});
}
function visibility(clip,visible,t0,t1){
  const time=add([[t0],[t1]],'SCALAR');
  for(const [name,node] of Object.entries(props)){
    const v=visible===name?1:0;
    channel(clip,node,'scale',time,add([[v,v,v],[v,v,v]],'VEC3'),'STEP');
  }
}
for(const clip of g.animations){
  const refs=clip.samplers.map(s=>g.accessors[s.input]);
  visibility(clip,null,Math.min(...refs.map(a=>a.min[0])),Math.max(...refs.map(a=>a.max[0])));
}
for(const [name,entry] of Object.entries(baked.clips)){
  const clip={name,channels:[],samplers:[]};
  const input=add(entry.times.map(t=>[t]),'SCALAR');
  channel(clip,hips,'translation',input,add(entry.hips,'VEC3'));
  for(const [bone,rows] of Object.entries(entry.rotations))channel(clip,names.get('mixamorig:'+bone),'rotation',input,add(rows,'VEC4'));
  visibility(clip,entry.prop,0,entry.times.at(-1));
  const prone=name.includes('-Prone-');
  const holdTime=add([[0],[entry.times.at(-1)]],'SCALAR');
  for(const [target,value] of [
    ['Tied hair',+prone],['Ponytail tie',+prone],
    ['Tapered locks and flyaways',+prone],['Coiled swim bun',+!prone]
  ]) channel(clip,names.get(target),'weights',holdTime,add([[value],[value]],'SCALAR'),'STEP');
  g.animations.push(clip);
}
g.buffers[0].byteLength=length;
const raw=Buffer.from(JSON.stringify(g)),pad=Buffer.alloc((4-raw.length%4)%4,32),header=Buffer.alloc(20),chunk=Buffer.alloc(8);
header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+raw.length+pad.length+length,8);
header.writeUInt32LE(raw.length+pad.length,12);header.write('JSON',16);
chunk.writeUInt32LE(length);chunk.write('BIN\0',4);
fs.writeFileSync(output,Buffer.concat([header,raw,pad,chunk,...parts]));
console.log('Total clips:',g.animations.length);

