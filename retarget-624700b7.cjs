const fs = require('node:fs');
const path = require('node:path');

function readGlb(filename) {
  const file = fs.readFileSync(filename);
  const size = file.readUInt32LE(12);
  return {json: JSON.parse(file.subarray(20, 20 + size)), bin: file.subarray(28 + size)};
}
function writeGlb(filename, json, buffer) {
  const data = Buffer.from(JSON.stringify(json));
  const pad = Buffer.alloc((4 - data.length % 4) % 4, 32);
  const header = Buffer.alloc(20), chunk = Buffer.alloc(8);
  header.write('glTF'); header.writeUInt32LE(2, 4);
  header.writeUInt32LE(28 + data.length + pad.length + buffer.length, 8);
  header.writeUInt32LE(data.length + pad.length, 12); header.write('JSON', 16);
  chunk.writeUInt32LE(buffer.length); chunk.write('BIN\0', 4);
  fs.writeFileSync(filename, Buffer.concat([header, data, pad, chunk, buffer]));
}
const identity = [0, 0, 0, 1];
const zero = [0, 0, 0];
const add = (a, b) => a.map((v, i) => v + b[i]);
const sub = (a, b) => a.map((v, i) => v - b[i]);
const mul = (a, n) => a.map(v => v * n);
const dot = (a, b) => a.reduce((v, x, i) => v + x * b[i], 0);
const norm = a => mul(a, 1 / Math.hypot(...a));
const cross = ([x,y,z], [a,b,c]) => [y*c-z*b, z*a-x*c, x*b-y*a];
const inv = ([x,y,z,w]) => [-x,-y,-z,w];
function compose(a, b) {
  return [...add(add(mul(a.slice(0,3), b[3]), mul(b.slice(0,3), a[3])), cross(a,b)),
    a[3]*b[3] - dot(a.slice(0,3), b)];
}
const rotate = (q, v) => compose(compose(q, [...v,0]), inv(q)).slice(0,3);
function shortest(a, b) {
  const v = norm(a), w = norm(b), d = dot(v,w);
  if (d < -.99999) return [...norm(cross(v, Math.abs(v[0]) < .8 ? [1,0,0] : [0,1,0])), 0];
  return norm([...cross(v,w), 1+d]);
}
function blend(a, b, t, rotation) {
  if (!rotation) return add(a,mul(sub(b,a),t));
  const signed = dot(a,b) < 0 ? mul(b,-1) : b;
  const c = Math.max(-1,Math.min(1,dot(a,signed)));
  if (c > .9995) return norm(add(a,mul(sub(signed,a),t)));
  const angle = Math.acos(c);
  return norm(add(mul(a,Math.sin((1-t)*angle)),mul(signed,Math.sin(t*angle))));
}
function accessor(file, id) {
  const a = file.json.accessors[id], v = file.json.bufferViews[a.bufferView];
  const size = {SCALAR:1,VEC3:3,VEC4:4}[a.type];
  if (a.componentType !== 5126 || !size || a.sparse) throw Error('Unsupported animation accessor');
  const base = (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
  return Array.from({length:a.count}, (_, i) =>
    Array.from({length:size}, (_, k) => file.bin.readFloatLE(base+i*(v.byteStride ?? size*4)+k*4)));
}
function evaluator(file, channel, animation) {
  const s = animation.samplers[channel.sampler];
  const times = accessor(file,s.input).flat();
  const values = accessor(file,s.output);
  const mode = s.interpolation ?? 'LINEAR';
  if (!['LINEAR','STEP'].includes(mode)) throw Error('Unsupported interpolation '+mode);
  return {times, sample(time) {
    if (time <= times[0]) return values[0];
    if (time >= times.at(-1)) return values.at(-1);
    let l=0,r=times.length-1;
    while (r-l>1) {const m=(l+r)>>1; if(times[m]<=time) l=m;else r=m;}
    return mode === 'STEP' ? values[l] :
      blend(values[l], values[r], (time-times[l])/(times[r]-times[l]), channel.target.path==='rotation');
  }};
}
function rig(j) {
  const parent = [];
  const names = new Map(j.nodes.map((n,i)=>[n.name,i]));
  j.nodes.forEach((n,i)=>(n.children??[]).forEach(k=>parent[k]=i));
  const rest = world();
  function world(rotations = new Map(), translations = new Map()) {
    const state=[];
    function visit(i) {
      if(state[i])return state[i];
      const n=j.nodes[i];
      if(n.matrix)throw Error('Matrix node in skeleton '+n.name);
      const p=parent[i]===undefined ? {q:identity,p:zero} : visit(parent[i]);
      const q=rotations.get(i)??n.rotation??identity;
      const t=translations.get(i)??n.translation??zero;
      return state[i]={q:norm(compose(p.q,q)),p:add(p.p,rotate(p.q,t))};
    }
    return {visit};
  }
  return {parent,names,rest};
}
const src = readGlb(process.argv[2]);
const dst = readGlb(process.argv[3]);
const source=rig(src.json), target=rig(dst.json);
const mappings = [
  ['Hips','Hips'], ['Spine','Spine'], ['Chest','Spine2'], ['Neck','Neck'], ['Head','Head'],
];
for (const [s,t] of [['Left','Right'],['Right','Left']]) {
  for(const [from,to] of [
    ['Shoulder','Shoulder'],['Upper Arm','Arm'],['Forearm','ForeArm'],['Hand','Hand'],
    ['Thigh','UpLeg'],['Shin','Leg'],['Foot','Foot'],['Toes','ToeBase'],
  ]) mappings.push([s+' '+from,t+to]);
}
const targetName=name=>'mixamorig:'+name;
const targetHip=target.names.get(targetName('Hips'));
const sourceHip=source.names.get('Hips');
const ratio=target.rest.visit(targetHip).p[1]/source.rest.visit(sourceHip).p[1];
const sourceDirection = (name, i) => {
  const n=src.json.nodes[i];
  if (name.endsWith('Hand')) return sub(source.rest.visit(i).p,source.rest.visit(source.parent[i]).p);
  if (name==='Hips'||name==='Head'||name.endsWith('Toes')) return null;
  const child=n.children?.[0];
  return child===undefined ? null : sub(source.rest.visit(child).p,source.rest.visit(i).p);
};
const targetDirection = (name,i) => {
  let children=dst.json.nodes[i].children??[];
  const is=(name)=>children.find(k=>dst.json.nodes[k].name===targetName(name));
  let child=children[0];
  if(name==='Spine')child=is('Spine1');
  if(name==='Spine2')child=is('Neck');
  if(name.endsWith('Hand')){
    const middle=is(name+'Middle1');
    const last=target.names.get(targetName(name+'Middle3'));
    return sub(target.rest.visit(last??middle).p,target.rest.visit(i).p);
  }
  return child===undefined ? null : sub(target.rest.visit(child).p,target.rest.visit(i).p);
};
const mapping=new Map(mappings.map(([from,to])=>{
  const s=source.names.get(from), t=target.names.get(targetName(to));
  if(s===undefined||t===undefined)throw Error('Missing rig joint '+from+' / '+to);
  const sd=sourceDirection(from,s), td=targetDirection(to,t);
  // Match source A-pose aiming to the target T-pose before applying its motion.
  const alignment=sd&&td ? shortest(td,sd) : identity;
  const basis=compose(inv(source.rest.visit(s).q),compose(alignment,target.rest.visit(t).q));
  return [t,{s,basis}];
}));
const j=dst.json;
const idle=j.animations.find(clip=>clip.name==='Idle');
const relaxedFingers=idle.channels.filter(c=>c.target.path==='rotation'&&/Hand(Index|Middle|Ring|Pinky|Thumb)[1-3]$/.test(j.nodes[c.target.node].name)).map(c=>[c.target.node,evaluator(dst,c,idle).sample(0)]);
const pieces=[dst.bin];
let bytes=dst.bin.length;
function append(values,type) {
  const n=values[0].length;
  const b=Buffer.alloc(values.length*n*4);
  values.forEach((row,i)=>row.forEach((x,k)=>{
    if(!Number.isFinite(x))throw Error('Non-finite animation output');
    b.writeFloatLE(x,4*(i*n+k));
  }));
  const view=j.bufferViews.push({buffer:0,byteOffset:bytes,byteLength:b.length})-1;
  bytes+=b.length;pieces.push(b);
  const a={bufferView:view,componentType:5126,count:values.length,type};
  if(type==='SCALAR') {a.min=[values[0][0]];a.max=[values.at(-1)[0]];}
  return j.accessors.push(a)-1;
}
for (const clip of src.json.animations) {
  const channels=clip.channels.map(c=>({...c.target,...evaluator(src,c,clip)}));
  const times=[...new Set(channels.flatMap(c=>c.times))].sort((a,b)=>a-b);
  const samples=new Map([...mapping.keys()].map(t=>[t,[]]));
  const hips=[];
  for (const time of times) {
    const rotations=new Map(), translations=new Map();
    for(const c of channels)(c.path==='rotation'?rotations:translations).set(c.node,c.sample(time));
    const states=new Map();
    function sourceWorld(i){
      if(states.has(i))return states.get(i);
      const p=source.parent[i]===undefined?identity:sourceWorld(source.parent[i]);
      const result=norm(compose(p,rotations.get(i)??src.json.nodes[i].rotation??identity));
      states.set(i,result);return result;
    }
    const result=new Map();
    function destinationWorld(i) {
      if(result.has(i))return result.get(i);
      const p=target.parent[i]===undefined?identity:destinationWorld(target.parent[i]);
      const m=mapping.get(i);
      const q=m ? norm(compose(sourceWorld(m.s),m.basis)) : norm(compose(p,j.nodes[i].rotation??identity));
      if(m) {
        let local=norm(compose(inv(p),q));
        const track=samples.get(i);
        if(track.length&&dot(track.at(-1),local)<0)local=mul(local,-1);
        track.push(local);
      }
      result.set(i,q);return q;
    }
    mapping.forEach((_,i)=>destinationWorld(i));
    const delta=sub(translations.get(sourceHip)??src.json.nodes[sourceHip].translation,src.json.nodes[sourceHip].translation);
    hips.push(add(j.nodes[targetHip].translation,mul(delta,ratio)));
  }
  const animation={name:clip.name,channels:[],samplers:[]};
  const input=append(times.map(t=>[t]),'SCALAR');
  function channel(node,track,type,path) {
    const sampler=animation.samplers.push({input,output:append(track,type),interpolation:'LINEAR'})-1;
    animation.channels.push({sampler,target:{node,path}});
  }
  channel(targetHip,hips,'VEC3','translation');
  for(const [i,track] of samples)channel(i,track,'VEC4','rotation');
  const heldInput=append([[times[0]],[times.at(-1)]],'SCALAR');
  for(const [node,pose] of relaxedFingers) {
    const sampler=animation.samplers.push({input:heldInput,output:append([pose,pose],'VEC4'),interpolation:'LINEAR'})-1;
    animation.channels.push({sampler,target:{node,path:'rotation'}});
  }
  j.animations.push(animation);
  console.log(clip.name,times.length+' keys',times.at(-1).toFixed(3)+' s');
}
j.buffers[0].byteLength=bytes;
writeGlb(process.argv[4],j,Buffer.concat(pieces));

