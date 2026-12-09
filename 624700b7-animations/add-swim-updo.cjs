const fs=require('node:fs');
const [input,output]=process.argv.slice(2);
const file=fs.readFileSync(input),jsonSize=file.readUInt32LE(12);
const g=JSON.parse(file.subarray(20,20+jsonSize));
const bin=file.subarray(28+jsonSize),parts=[bin];
let length=bin.length;
const zero=[0,0,0], anchor=[0,1.628,-.126];
const skin=g.skins[0], head=skin.joints.findIndex(i=>g.nodes[i].name==='mixamorig:Head');
if(head<0)throw Error('Head joint missing');

function add(rows,type,component=5126,target) {
 const width=component===5121?1:component===5123?2:4;
 const count=rows.length, cols=rows[0].length;
 const size=count*cols*width;
 const data=Buffer.alloc((size+3)&~3);
 for(let i=0;i<count;i++)for(let j=0;j<cols;j++){
  const offset=(i*cols+j)*width;
  const v=rows[i][j];
  if(component===5126)data.writeFloatLE(v,offset);
  else if(component===5123)data.writeUInt16LE(v,offset);
  else data.writeUInt8(v,offset);
 }
 const view=g.bufferViews.push({buffer:0,byteOffset:length,byteLength:size,...(target?{target}:{})})-1;
 parts.push(data);length+=data.length;
 const accessor={bufferView:view,componentType:component,count,type};
 if(type==='SCALAR'||type==='VEC3'){
  accessor.min=Array.from({length:cols},(_,j)=>Math.min(...rows.map(row=>row[j])));
  accessor.max=Array.from({length:cols},(_,j)=>Math.max(...rows.map(row=>row[j])));
 }
 return g.accessors.push(accessor)-1;
}
function get(id) {
 const a=g.accessors[id],view=g.bufferViews[a.bufferView];
 const columns={SCALAR:1,VEC2:2,VEC3:3,VEC4:4}[a.type];
 const width={5121:1,5123:2,5125:4,5126:4}[a.componentType];
 const base=(view.byteOffset??0)+(a.byteOffset??0);
 return Array.from({length:a.count},(_,i)=>Array.from({length:columns},(_,k)=>{
  const at=base+i*(view.byteStride??columns*width)+k*width;
  if(a.componentType===5126)return bin.readFloatLE(at);
  if(a.componentType===5125)return bin.readUInt32LE(at);
  if(a.componentType===5123)return bin.readUInt16LE(at);
  return bin.readUInt8(at);
 }));
}
function collapseNode(name,select) {
 const index=g.nodes.findIndex(n=>n.name===name);
 if(index<0)throw Error('Missing hair mesh: '+name);
 const mesh=g.meshes[g.nodes[index].mesh];
 if(mesh.weights||mesh.primitives.some(p=>p.targets))throw Error('Unexpected existing hair morph');
 mesh.weights=[0];
 mesh.extras={...mesh.extras,targetNames:['SwimUpdo']};
 for(const p of mesh.primitives){
  const pos=get(p.attributes.POSITION);
  const hide=select?select(pos,get(p.indices).flat()):pos.map(()=>true);
  const delta=pos.map((v,i)=>hide[i]?anchor.map((x,k)=>x-v[k]):zero);
  p.targets=[{POSITION:add(delta,'VEC3',5126,34962)}];
 }
 return index;
}
function longLocks(positions,indices) {
 const mark=new Uint8Array(positions.length), visited=new Uint8Array(positions.length);
 const edges=Array.from({length:positions.length},()=>[]);
 for(let i=0;i<indices.length;i+=3)for(let k=0;k<3;k++){
  const a=indices[i+k],b=indices[i+(k+1)%3];edges[a].push(b);edges[b].push(a);
 }
 for(let i=0;i<positions.length;i++){
  if(visited[i])continue;
  const group=[i];visited[i]=1;
  for(let j=0;j<group.length;j++)for(const neighbor of edges[group[j]])if(!visited[neighbor]){
   visited[neighbor]=1;group.push(neighbor);
  }
  const y=group.reduce((sum,k)=>sum+positions[k][1],0)/group.length;
  const z=group.reduce((sum,k)=>sum+positions[k][2],0)/group.length;
  if(y<1.554&&z<-.065)for(const k of group)mark[k]=1;
 }
 return mark;
}
const hideNodes=[collapseNode('Tied hair'),collapseNode('Ponytail tie'),
 collapseNode('Tapered locks and flyaways',longLocks)];
const material=g.meshes[g.nodes[hideNodes[0]].mesh].primitives[0].material;
const positions=[], normals=[], uv=[], indices=[];
const addv=(p,n,u)=>{positions.push(p);normals.push(n);uv.push(u);return positions.length-1;};
const normalize=v=>{const d=Math.hypot(...v);return v.map(x=>x/d);};
const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
const sub=(a,b)=>a.map((v,i)=>v-b[i]);
const radii=[.047,.040,.031],R=10,S=26;
for(let i=0;i<=R;i++)for(let j=0;j<=S;j++){
 const t=(i/R)*Math.PI,a=(j/S)*2*Math.PI;
 const ring=Math.sin(t),q=Math.cos(t);
 const rib=1+.043*ring*Math.sin(8*a+5*t)+.025*ring*Math.sin(13*a-4*t);
 const x=rib*Math.cos(a)*ring,y=rib*Math.sin(a)*ring;
 addv([anchor[0]+radii[0]*x,anchor[1]+radii[1]*y,anchor[2]+radii[2]*q],
      normalize([x/radii[0],y/radii[1],q/radii[2]]),[j/S+.11*i/R,i/R]);
}
for(let i=0;i<R;i++)for(let j=0;j<S;j++){
 const a=i*(S+1)+j,b=a+1,c=a+S+1,d=c+1;
 if(i>0)indices.push([a,c,b]);
 if(i<R-1)indices.push([c,d,b]);
}
// Low-profile braided arcs on the exposed side of the bun.
for(let band=0;band<4;band++){
 const offset=positions.length, points=[];
 const rings=19;
 for(let i=0;i<rings;i++){
  const v=i/(rings-1), a=2*Math.PI*(v+.12*band),t=1.70+.23*band+.36*v;
  points.push([anchor[0]+.048*Math.sin(t)*Math.cos(a),
               anchor[1]+.041*Math.sin(t)*Math.sin(a),
               anchor[2]+.0325*Math.cos(t)]);
 }
 for(let i=0;i<rings;i++){
  const p=points[i], tangent=normalize(sub(points[Math.min(i+1,rings-1)],points[Math.max(i-1,0)]));
  const normal=normalize(sub(p,anchor)), across=normalize(cross(tangent,normal));
  for(let side=0;side<3;side++){
   const a=side*2*Math.PI/3;
   const n=normal.map((x,k)=>x*Math.cos(a)+across[k]*Math.sin(a));
   const width=.0015*(.4+.6*Math.sin(Math.PI*i/(rings-1)));
   addv(p.map((x,k)=>x+width*n[k]),n,[band*.15+side/3,i/(rings-1)]);
  }
 }
 for(let i=0;i<rings-1;i++)for(let j=0;j<3;j++){
  const a=offset+i*3+j,b=offset+i*3+(j+1)%3;
  indices.push([a,b,b+3],[a,b+3,a+3]);
 }
}
const collapsed=positions.map(p=>anchor.map((x,k)=>x-p[k]));
const mesh=g.meshes.push({
 name:'Coiled swim bun',weights:[1],extras:{targetNames:['HideSwimBun']},
 primitives:[{
  attributes:{
   POSITION:add(positions,'VEC3',5126,34962),NORMAL:add(normals,'VEC3',5126,34962),
   TEXCOORD_0:add(uv,'VEC2',5126,34962),JOINTS_0:add(positions.map(()=>[head,0,0,0]),'VEC4',5121,34962),
   WEIGHTS_0:add(positions.map(()=>[1,0,0,0]),'VEC4',5126,34962)
  },
  indices:add(indices.flat().map(v=>[v]),'SCALAR',5123,34963),
  material,targets:[{POSITION:add(collapsed,'VEC3',5126,34962)}]
 }]
})-1;
const bun=g.nodes.push({name:'Coiled swim bun',mesh,skin:0})-1;
const modelNode=g.nodes.find(n=>n.children?.includes(hideNodes[0]));
if(!modelNode)throw Error('Character model root missing');
modelNode.children.push(bun);
const pony=g.nodes.findIndex(n=>n.name==='Ponytail');
for(const clip of g.animations){
 const swim=['Swim breaststroke','Tread water'].includes(clip.name);
 if(swim) {
  const kept=clip.channels.filter(c=>c.target.node!==pony);
  const slots=[...new Set(kept.map(c=>c.sampler))];
  clip.samplers=slots.map(i=>clip.samplers[i]);
  clip.channels=kept.map(c=>({...c,sampler:slots.indexOf(c.sampler)}));
 }
 const duration=Math.max(...clip.samplers.map(s=>g.accessors[s.input].max[0]));
 const start=Math.min(...clip.samplers.map(s=>g.accessors[s.input].min[0]));
 const input=add([[start],[duration]],'SCALAR');
 function hold(value,nodes){
  const output=add([[value],[value]],'SCALAR');
  const sampler=clip.samplers.push({input,output,interpolation:'STEP'})-1;
  for(const node of nodes)clip.channels.push({sampler,target:{node,path:'weights'}});
 }
 hold(swim?1:0,hideNodes);
 hold(swim?0:1,[bun]);
}
g.buffers[0].byteLength=length;
const raw=Buffer.from(JSON.stringify(g)),pad=Buffer.alloc((4-raw.length%4)%4,32);
const header=Buffer.alloc(20),chunk=Buffer.alloc(8);
header.write('glTF');header.writeUInt32LE(2,4);header.writeUInt32LE(28+raw.length+pad.length+length,8);
header.writeUInt32LE(raw.length+pad.length,12);header.write('JSON',16);
chunk.writeUInt32LE(length);chunk.write('BIN\0',4);
fs.writeFileSync(output,Buffer.concat([header,raw,pad,chunk,...parts]));
console.log('Bun triangles:',indices.length,'clips with explicit hairstyle state:',g.animations.length);

