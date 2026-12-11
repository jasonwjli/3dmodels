const fs=require('node:fs');
const b=fs.readFileSync(process.argv[2] || 'Character.glb'), j=JSON.parse(b.subarray(20,20+b.readUInt32LE(12)));
const off=28+b.readUInt32LE(12);
const skin=j.skins[0];
let triangles=0, badWeights=0, badJoints=0;
for (const m of j.meshes) for(const p of m.primitives){
 triangles+=(p.indices===undefined?j.accessors[p.attributes.POSITION].count:j.accessors[p.indices].count)/3;
 if(p.attributes.WEIGHTS_0===undefined&&p.attributes.JOINTS_0===undefined)continue;
 if(p.attributes.WEIGHTS_0===undefined||p.attributes.JOINTS_0===undefined)throw Error('Incomplete skin attributes');
 const wa=j.accessors[p.attributes.WEIGHTS_0], ja=j.accessors[p.attributes.JOINTS_0];
 const wv=j.bufferViews[wa.bufferView], jv=j.bufferViews[ja.bufferView];
 const ws=off+(wv.byteOffset||0)+(wa.byteOffset||0), js=off+(jv.byteOffset||0)+(ja.byteOffset||0);
 const size=ja.componentType===5123?2:1;
 for(let i=0;i<wa.count;i++){
  let sum=0;
  for(let k=0;k<4;k++){
   const at=js+i*(jv.byteStride||4*size)+k*size;
   const joint=size===2?b.readUInt16LE(at):b[at];
   if(joint>=skin.joints.length)badJoints++;
   sum+=b.readFloatLE(ws+i*(wv.byteStride||16)+k*4);
  }
  if(!Number.isFinite(sum)||Math.abs(sum-1)>1e-4)badWeights++;
 }
}
console.log(JSON.stringify({triangles,joints:skin.joints.length,badWeights,badJoints,animations:j.animations?.map(a=>({name:a.name,channels:a.channels.length,seconds:Math.max(...a.samplers.map(s=>j.accessors[s.input].max[0]))-Math.min(...a.samplers.map(s=>j.accessors[s.input].min[0]))})),morphs:j.meshes.flatMap(x=>x.extras?.targetNames||[]),images:j.images?.length},null,2));


