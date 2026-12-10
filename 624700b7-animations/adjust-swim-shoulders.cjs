const fs=require('node:fs');
const [source,output,strength='0.33']=process.argv.slice(2),b=fs.readFileSync(source),n=b.readUInt32LE(12);
const g=JSON.parse(b.subarray(20,20+n)),bin=b.subarray(28+n),parts=[bin];
let length=bin.length;
const neutral=[0,0,0,1];
const inv=([x,y,z,w])=>[-x,-y,-z,w];
const unit=q=>q.map(x=>x/Math.hypot(...q));
function mul([x,y,z,w],[a,b,c,d]){
  return [w*a+x*d+y*c-z*b,w*b-x*c+y*d+z*a,w*c+x*b-y*a+z*d,w*d-x*a-y*b-z*c];
}
function read(id,k){
  const a=g.accessors[id],v=g.bufferViews[a.bufferView],off=(v.byteOffset??0)+(a.byteOffset??0);
  return Array.from({length:a.count},(_,i)=>Array.from({length:k},(_,j)=>bin.readFloatLE(off+i*(v.byteStride??k*4)+j*4)));
}
function append(rows,type){
  const data=Buffer.alloc(rows.length*rows[0].length*4);
  rows.flat().forEach((v,i)=>data.writeFloatLE(v,4*i));
  const bufferView=g.bufferViews.push({buffer:0,byteOffset:length,byteLength:data.length})-1;
  parts.push(data);length+=data.length;
  const a={bufferView,componentType:5126,count:rows.length,type};
  if(type==='SCALAR'){a.min=rows[0];a.max=rows.at(-1);}
  return g.accessors.push(a)-1;
}
function slerp(a,b,t){
  let d=a.reduce((v,x,i)=>v+x*b[i],0);
  if(d<0){b=b.map(x=>-x);d=-d;}
  if(d>.9995)return unit(a.map((x,i)=>x+(b[i]-x)*t));
  const ang=Math.acos(Math.min(1,d));
  return unit(a.map((x,i)=>(x*Math.sin((1-t)*ang)+b[i]*Math.sin(t*ang))/Math.sin(ang)));
}
function track(clip,node){
  const c=clip.channels.find(c=>c.target.node===node&&c.target.path==='rotation');
  if(!c)return {c,t:[],at:()=>g.nodes[node].rotation??neutral};
  const s=clip.samplers[c.sampler],t=read(s.input,1).flat(),v=read(s.output,4);
  return {c,t,at(x){
    if(x<=t[0])return v[0];if(x>=t.at(-1))return v.at(-1);
    const i=t.findIndex(y=>y>=x);
    return slerp(v[i-1],v[i],(x-t[i-1])/(t[i]-t[i-1]));
  }};
}
function continuous(rows){
  return rows.map((q,i)=>{if(i&&rows[i-1].reduce((v,x,k)=>v+x*q[k],0)<0)rows[i]=q.map(x=>-x);return rows[i];});
}
for(const clip of g.animations.filter(a=>['Swim breaststroke','Tread water'].includes(a.name))){
  for(const side of ['Left','Right']){
    const find=suffix=>g.nodes.findIndex(x=>x.name==='mixamorig:'+side+suffix);
    const shoulder=find('Shoulder'),arm=find('Arm');
    const sh=track(clip,shoulder), ar=track(clip,arm);
    const rest=g.nodes[arm].rotation??neutral;
    const times=[...new Set([...sh.t,...ar.t])].sort((a,b)=>a-b);
    const input=append(times.map(t=>[t]),'SCALAR');
    const nextSh=[],nextAr=[];
    for(const t of times){
      const q=ar.at(t),delta=unit(mul(q,inv(rest)));
      const amount=2*Math.acos(Math.min(1,Math.abs(delta[3])));
      const portion=Math.min(+strength,.32/Math.max(.001,amount));
      const carry=slerp(neutral,delta,portion);
      nextSh.push(unit(mul(sh.at(t),carry)));
      nextAr.push(unit(mul(inv(carry),q)));
    }
    for(const [i,old,vals] of [[shoulder,sh,nextSh],[arm,ar,nextAr]]){
      const sampler=clip.samplers.push({input,output:append(continuous(vals),'VEC4'),interpolation:'LINEAR'})-1;
      if(old.c)old.c.sampler=sampler;else clip.channels.push({sampler,target:{node:i,path:'rotation'}});
    }
  }
    const torso=g.nodes.findIndex(x=>x.mesh!==undefined&&g.meshes[x.mesh].name==='Torso');
  if(clip.name==='Swim breaststroke'){
    const c=clip.channels.find(c=>c.target.node===torso&&c.target.path==='weights');
    if(c){
      const s=clip.samplers[c.sampler], values=read(s.output,1).map(([w])=>[w*.28]);
      c.sampler=clip.samplers.push({...s,output:append(values,'SCALAR')})-1;
    }
  }
  const used=[...new Set(clip.channels.map(c=>c.sampler))];
  clip.samplers=used.map(i=>clip.samplers[i]);clip.channels.forEach(c=>c.sampler=used.indexOf(c.sampler));
}
g.buffers[0].byteLength=length;
const raw=Buffer.from(JSON.stringify(g)),pad=Buffer.alloc((4-raw.length%4)%4,32),head=Buffer.alloc(20),chunk=Buffer.alloc(8);
head.write('glTF');head.writeUInt32LE(2,4);head.writeUInt32LE(28+raw.length+pad.length+length,8);
head.writeUInt32LE(raw.length+pad.length,12);head.write('JSON',16);chunk.writeUInt32LE(length);chunk.write('BIN\0',4);
fs.writeFileSync(output,Buffer.concat([head,raw,pad,chunk,...parts]));

