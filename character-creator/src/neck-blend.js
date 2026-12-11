import {Color,Float32BufferAttribute,MathUtils,MeshStandardMaterial,Vector2} from 'three';

function skinMaterial(mesh){
  return Array.isArray(mesh.material)?mesh.material[0]:mesh.material;
}

function pixelReader(map){
  const image=map?.image;
  if(!image?.width||!image?.height)return null;
  const canvas=document.createElement('canvas');
  const width=canvas.width=Math.min(512,image.width);
  const height=canvas.height=Math.min(512,image.height);
  const context=canvas.getContext('2d',{willReadFrequently:true});
  if(!context)return null;
  try{
    context.drawImage(image,0,0,width,height);
    const {data}=context.getImageData(0,0,width,height);
    map.updateMatrix();
    return uv=>{
      map.transformUv(uv);
      const x=MathUtils.clamp(Math.floor(uv.x*width),0,width-1);
      const y=MathUtils.clamp(Math.floor(uv.y*height),0,height-1);
      const offset=(y*width+x)*4;
      if(data[offset+3]<230)return null;
      return data.subarray(offset,offset+3);
    };
  }catch{
    return null;
  }
}

function skinSampler(mesh){
  const material=skinMaterial(mesh);
  const {position,color,uv}=mesh.geometry.attributes;
  const read=uv&&pixelReader(material.map);
  const coordinates=new Vector2(), texel=new Color(), vertex=new Color();
  return (region)=>{
    const rows=[];
    for(let i=0;i<position.count;i+=2){
      if(!region(Math.abs(position.getX(i)),position.getY(i),position.getZ(i)))continue;
      texel.setRGB(1,1,1);
      if(read){
        const pixel=read(coordinates.fromBufferAttribute(uv,i));
        if(!pixel)continue;
        texel.setRGB(pixel[0]/255,pixel[1]/255,pixel[2]/255,material.map.colorSpace);
      }
      vertex.setRGB(color?.getX(i)??1,color?.getY(i)??1,color?.getZ(i)??1);
      texel.multiply(vertex).multiply(material.color);
      const light=.2126*texel.r+.7152*texel.g+.0722*texel.b;
      if(light>.035&&light<.88)rows.push([light,texel.r,texel.g,texel.b]);
    }
    if(rows.length<8)return null;
    rows.sort((a,b)=>a[0]-b[0]);
    const start=Math.floor(rows.length*.25);
    const end=Math.ceil(rows.length*.75);
    const total=[0,0,0];
    for(let i=start;i<end;i++){
      for(let channel=0;channel<3;channel++)total[channel]+=rows[i][channel+1];
    }
    return new Color(...total.map(value=>value/(end-start)));
  };
}

export function blendNeckSkin(root,height=1.75){
  const head=root.getObjectByName('Head');
  let body;
  root.traverse(mesh=>{
    if(mesh.isSkinnedMesh&&(!body||mesh.geometry.attributes.position.count>body.geometry.attributes.position.count))body=mesh;
  });
  if(!head?.geometry?.attributes.position||!body)return;
  const material=skinMaterial(body);
  if(!(material instanceof MeshStandardMaterial)||!(skinMaterial(head) instanceof MeshStandardMaterial))return;

  head.geometry.computeBoundingBox();
  const {min,max}=head.geometry.boundingBox;
  const seam=min.y;
  const scale=height/1.75;
  const sampleHead=skinSampler(head);
  const front=min.z+(max.z-min.z)*.61;
  const jaw=sampleHead((x,y,z)=>x<.073*scale&&y>seam+.009*scale&&y<seam+.038*scale&&z>front);
  const cheek=sampleHead((x,y,z)=>x>.027*scale&&x<.071*scale&&y>seam+.043*scale&&y<seam+.103*scale&&z>front);
  const target=cheek??jaw;
  if(!target)return;

  const sampleBody=skinSampler(body);
  const neck=sampleBody((x,y,z)=>x<.062*scale&&y>seam-.042*scale&&y<seam-.009*scale&&z>0);
  const chest=sampleBody((x,y,z)=>x<.115*scale&&y>seam-.245*scale&&y<seam-.115*scale&&z>.032*scale);
  const forearm=sampleBody((x,y,z)=>x>.43*scale&&x<.63*scale&&y>seam-.255*scale&&y<seam-.06*scale&&z>-.014*scale);
  const overall=chest&&forearm?chest.clone().lerp(forearm,.45):chest??forearm??neck;
  if(!overall)return;

  const channels=['r','g','b'];
  const gain=(to,from)=>channels.map(channel=>MathUtils.clamp(to[channel]/Math.max(.025,from[channel]),.52,1.9));
  const bodyGain=gain(target,overall);
  const neckGain=gain(jaw??target,neck??overall);
  const positions=body.geometry.attributes.position;
  const previous=body.geometry.attributes.color;
  const stride=previous?.itemSize===4?4:3;
  const colors=new Float32Array(positions.count*stride);
  for(let i=0;i<positions.count;i++){
    const y=positions.getY(i);
    const weight=(1-MathUtils.smoothstep(Math.abs(positions.getX(i)),.052*scale,.10*scale))*
      MathUtils.smoothstep(y,seam-.12*scale,seam-.015*scale);
    for(let channel=0;channel<3;channel++){
      colors[i*stride+channel]=(previous?.getComponent(i,channel)??1)*
        MathUtils.lerp(bodyGain[channel],neckGain[channel],weight);
    }
    if(stride===4)colors[i*stride+3]=previous.getW(i);
  }
  body.geometry.setAttribute('color',new Float32BufferAttribute(colors,stride));
  material.vertexColors=true;
  material.needsUpdate=true;
}
