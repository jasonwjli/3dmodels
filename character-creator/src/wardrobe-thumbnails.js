import * as T from 'three';
import {restoreClothing} from './outfits.js';
import previewFiles from './wardrobe-previews.generated.json' with {type:'json'};
import {restoreAccessories} from './accessories.js';

export function captureIdlePose(root,clips){
  const bones=[],morphs=[];
  root.traverse(object=>{
    if(object.isBone)bones.push(object);
    if(object.morphTargetInfluences)morphs.push(object.morphTargetInfluences);
  });
  const read=()=>({
    bones:bones.map(bone=>[bone.position.clone(),bone.quaternion.clone(),bone.scale.clone()]),
    morphs:morphs.map(weights=>weights.slice()),
  });
  const apply=pose=>{
    bones.forEach((bone,index)=>{
      const [position,quaternion,scale]=pose.bones[index];
      bone.position.copy(position);
      bone.quaternion.copy(quaternion);
      bone.scale.copy(scale);
    });
    morphs.forEach((weights,index)=>pose.morphs[index].forEach((weight,j)=>{weights[j]=weight;}));
  };
  const mixer=new T.AnimationMixer(root);
  const initial=read();
  const idle=clips.find(clip=>clip.name==='Idle');
  if(idle){mixer.clipAction(idle).play();mixer.update(0);}
  const pose=read();
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  apply(initial);
  return function useIdle(){
    const current=read();
    apply(pose);
    return ()=>apply(current);
  };
}

export function isolateWardrobeItem(root,slot,item,clothing){
  const changed=[];
  const bounds=new T.Box3();
  const point=new T.Vector3();
  const garment=root.getObjectByName('Fitted garment layers');
  const groups=garment.geometry.groups;
  const skirtId=clothing.dress||(clothing.top==='tailcoat'?'tailcoat':clothing.bottom);
  const skirt=root.getObjectByName(skirtId);
  const footwear=slot==='outfit'||slot==='footwear';
  const garmentPass=slot==='outfit'||slot==='top'||slot==='bottom'&&!skirt||slot==='dress';
  const accessory=root.getObjectByName(slot+'-'+item);
  const under=(mesh,match)=>{
    for(let node=mesh;node&&node!==root;node=node.parent)if(match(node))return true;
    return false;
  };
  if(garmentPass){
    const wanted=slot==='outfit'?[1,2,4,5]:slot==='bottom'?[2,5]:[1,4];
    garment.geometry.groups=groups.filter(group=>wanted.includes(group.materialIndex));
  }
  root.traverse(mesh=>{
    if(!mesh.isMesh)return;
    const included=item!=='none'&&(mesh===garment&&garmentPass||
      mesh===skirt&&['outfit','top','bottom','dress'].includes(slot)||
      footwear&&under(mesh,node=>node.userData.wardrobeFootwear===clothing.footwear)||
      accessory&&under(mesh,node=>node===accessory));
    if(!included){
      if(mesh.visible){changed.push(mesh);mesh.visible=false;}
      return;
    }
    if(mesh!==garment){bounds.expandByObject(mesh);return;}
    const {index}=mesh.geometry;
    const visited=new Set();
    for(const group of mesh.geometry.groups){
      for(let offset=group.start;offset<group.start+group.count;offset++){
        const vertex=index.getX(offset);
        if(visited.has(vertex))continue;
        visited.add(vertex);
        mesh.getVertexPosition(vertex,point);
        bounds.expandByPoint(point.applyMatrix4(mesh.matrixWorld));
      }
    }
  });
  return {bounds,restore(){
    garment.geometry.groups=groups;
    for(const mesh of changed)mesh.visible=true;
  }};
}

export function createWardrobeThumbnails(renderer,scene,studioLights,faceLights,plinth,invalidate){
  const lights=[...studioLights,...faceLights];
  const camera=new T.OrthographicCamera(-.8,.8,.5,-.5,.03,10);
  const size=192;
  const stride=size*4;
  const target=new T.WebGLRenderTarget(size,size);
  target.texture.colorSpace=T.SRGBColorSpace;
  const bytes=new Uint8Array(size*stride);
  const cache=new Map();
  const failedImages=new Set();
  const capture=new URLSearchParams(location.search).has('capture-thumbnails');
  const clearColor=new T.Color();
  const focus=new T.Vector3();
  const extent=new T.Vector3();
  return function update(owner,state){
    const panel=document.getElementById('wardrobe-panel');
    if(!owner||owner.character!==state.character||panel.hidden)return;
    const canvases=panel.querySelectorAll('canvas[data-item]');
    for(const canvas of canvases){
      if(canvas.dataset.pending&&!canvas.dataset.pending.startsWith(owner.character+'/'))delete canvas.dataset.pending;
      if(canvas.dataset.preview&&!canvas.dataset.preview.startsWith(owner.character+'/')){
        canvas.getContext('2d')?.clearRect(0,0,size,size);
        delete canvas.dataset.preview;
      }
    }
    for(const canvas of canvases){
      const {slot,item}=canvas.dataset;
      const key=[owner.character,slot,item].join('/');
      if(canvas.dataset.preview===key)continue;
      const context=canvas.getContext('2d');
      if(!context)continue;
      const file=!capture&&previewFiles[key];
      if(file&&!failedImages.has(key)){
        if(canvas.dataset.pending!==key){
          canvas.dataset.pending=key;
          const image=new Image();
          image.onload=()=>{
            if(canvas.dataset.pending!==key)return;
            delete canvas.dataset.pending;
            context.clearRect(0,0,size,size);
            context.drawImage(image,0,0,size,size);
            canvas.dataset.preview=key;
          };
          image.onerror=()=>{
            failedImages.add(key);
            if(canvas.dataset.pending===key)delete canvas.dataset.pending;
            invalidate();
          };
          image.src=new URL(import.meta.env.BASE_URL+'wardrobe/'+file,document.baseURI).href;
        }
        continue;
      }
      if(cache.has(key)){
        const image=cache.get(key);
        cache.delete(key);
        cache.set(key,image);
        context.putImageData(image,0,0);
        canvas.dataset.preview=key;
        continue;
      }
      const root=owner.data.scene;
      const resetPose=owner.thumbnailPose();
      const savedTarget=renderer.getRenderTarget();
      renderer.getClearColor(clearColor);
      const savedAlpha=renderer.getClearAlpha();
      const visibility=lights.map(light=>light.visible);
      const floorVisible=plinth.visible;
      let subject;
      try{
        const clothing=restoreClothing(slot==='outfit'?null:{[slot]:item},slot==='outfit'?item:undefined);
        owner.applyOutfit(clothing);
        owner.applyAccessories(restoreAccessories({[slot]:item}));
        owner.heels.select(clothing.footwear);
        owner.heels.apply(clothing.footwear==='heels');
        root.updateMatrixWorld(true);
        subject=isolateWardrobeItem(root,slot,item,clothing);
        plinth.visible=false;
        subject.bounds.getCenter(focus);
        subject.bounds.getSize(extent);
        camera.top=.58*Math.max(.06,extent.y+.13*extent.z,extent.x+.46*extent.z);
        camera.bottom=-camera.top;
        camera.right=camera.top;
        camera.left=-camera.right;
        camera.updateProjectionMatrix();
        camera.position.copy(focus).add(new T.Vector3(slot==='footwear'?1.3:.53,slot==='footwear'?.38:.12,2.8));
        camera.lookAt(focus);
        studioLights.forEach(light=>{light.visible=false;});
        faceLights.forEach(light=>{light.visible=true;});
        renderer.setClearColor(0x000000,0);
        renderer.setRenderTarget(target);
        renderer.render(scene,camera);
        renderer.readRenderTargetPixels(target,0,0,size,size,bytes);
        const image=context.createImageData(size,size);
        for(let row=0;row<size;row++)image.data.set(bytes.subarray(row*stride,(row+1)*stride),(size-1-row)*stride);
        cache.set(key,image);
        if(cache.size>48)cache.delete(cache.keys().next().value);
        context.putImageData(image,0,0);
      }catch{
        canvas.parentElement.title='3D preview unavailable';
      }finally{
        subject?.restore();
        plinth.visible=floorVisible;
        renderer.setRenderTarget(savedTarget);
        renderer.setClearColor(clearColor,savedAlpha);
        lights.forEach((light,index)=>{light.visible=visibility[index];});
        owner.heels.restore();
        resetPose();
        owner.applyOutfit(state.clothing,owner.previewStyle);
        owner.applyAccessories(state.accessories,owner.previewStyle);
        owner.heels.select(state.clothing.footwear);
        owner.heels.apply(false);
        canvas.dataset.preview=key;
      }
      return true;
    }
  };
}
