import {Color, Float32BufferAttribute, MathUtils, MeshStandardMaterial, SRGBColorSpace, Vector2} from 'three';

function averageVertexColor(mesh,from,to) {
  const colors=mesh.geometry.attributes.color,positions=mesh.geometry.attributes.position;
  if(!colors)return new Color(1,1,1);
  const sum=[0,0,0];
  let count=0;
  for(let i=0;i<positions.count;i++){
    if(positions.getY(i)<from||positions.getY(i)>to||Math.abs(positions.getX(i))>.078)continue;
    sum[0]+=colors.getX(i);sum[1]+=colors.getY(i);sum[2]+=colors.getZ(i);
    count++;
  }
  return count?new Color(...sum.map(value=>value/count)):new Color(1,1,1);
}

function skinSample(mesh, from, to) {
  const material=Array.isArray(mesh.material)?mesh.material[0]:mesh.material;
  const map=material.map,image=map?.image;
  const base=material.color.clone().multiply(averageVertexColor(mesh,from,to));
  if(!image?.width||!image?.height)return base;
  const canvas=document.createElement('canvas');
  canvas.width=Math.min(512,image.width);
  canvas.height=Math.min(512,image.height);
  const context=canvas.getContext('2d',{willReadFrequently:true});
  if(!context)return;
  try{
    context.drawImage(image,0,0,canvas.width,canvas.height);
    const data=context.getImageData(0,0,canvas.width,canvas.height).data;
    const position=mesh.geometry.attributes.position, uv=mesh.geometry.attributes.uv;
    if(!uv)return;
    const coordinates=new Vector2(), channels=[[],[],[]];
    map.updateMatrix();
    for(let i=0;i<position.count;i+=2){
      const y=position.getY(i);
      if(y<from||y>to||Math.abs(position.getX(i))>.078)continue;
      map.transformUv(coordinates.fromBufferAttribute(uv,i));
      const x=Math.min(canvas.width-1,Math.floor(coordinates.x*canvas.width));
      const row=Math.min(canvas.height-1,Math.floor(coordinates.y*canvas.height));
      const offset=(row*canvas.width+x)*4;
      if(data[offset]<42||data[offset]>248||data[offset+3]<200)continue;
      channels.forEach((channel,j)=>channel.push(data[offset+j]));
    }
    if(!channels[0].length)return;
    const median=channels.map(values=>values.sort((a,b)=>a-b)[values.length>>1]/255);
    return new Color().setRGB(...median,SRGBColorSpace).multiply(base);
  }catch{
    return;
  }
}

export function blendNeckSkin(root) {
  const head=root.getObjectByName('Head');
  let body;
  root.traverse(mesh=>{
    if(mesh.isSkinnedMesh&&(!body||mesh.geometry.attributes.position.count>body.geometry.attributes.position.count))body=mesh;
  });
  if(!head?.geometry||!body)return;
  head.geometry.computeBoundingBox();
  const seam=head.geometry.boundingBox.min.y;
  const skin=skinSample(head,seam+.008,seam+.036);
  if(!skin)return;
  const neck=skinSample(body,seam-.039,seam-.010);
  const target=skin.clone();
  if(neck)target.lerp(neck,.18);

  for(const [mesh,portrait] of [[head,true],[body,false]]){
    const material=Array.isArray(mesh.material)?mesh.material[0]:mesh.material;
    const source=portrait?skin:neck;
    if(!(material instanceof MeshStandardMaterial)||!source)continue;
    const positions=mesh.geometry.attributes.position;
    const previous=mesh.geometry.attributes.color;
    const stride=previous?.itemSize===4?4:3;
    const colors=new Float32Array(positions.count*stride);
    const channels=['r','g','b'];
    const ratio=channels.map(channel=>MathUtils.clamp(target[channel]/Math.max(.025,source[channel]),.61,1.65));
    for(let i=0;i<positions.count;i++){
      const y=positions.getY(i);
      const weight=(1-MathUtils.smoothstep(Math.abs(positions.getX(i)),.059,.098))*
        (portrait?1-MathUtils.smoothstep(y,seam+.007,seam+.049):MathUtils.smoothstep(y,seam-.088,seam+.010));
      for(let j=0;j<3;j++)colors[i*stride+j]=(previous?.getComponent(i,j)??1)*MathUtils.lerp(1,ratio[j],weight);
      if(stride===4)colors[i*stride+3]=previous.getW(i);
    }
    mesh.geometry.setAttribute('color',new Float32BufferAttribute(colors,stride));
    material.vertexColors=true;
    material.needsUpdate=true;
  }
}
