export function bindMapInspection(host,pick,show){
  let tap,previous;
  const closeEnough=event=>Math.hypot(event.clientX-tap.x,event.clientY-tap.y)<=8;
  host.addEventListener('pointerdown',event=>{
    if(event.target.tagName!=='CANVAS')return;
    show('');
    tap=event.isPrimary&&event.button===0?{id:event.pointerId,x:event.clientX,y:event.clientY}:null;
  });
  host.addEventListener('pointermove',event=>{
    if(tap?.id===event.pointerId&&!closeEnough(event))tap=previous=null;
  });
  host.addEventListener('pointercancel',()=>{tap=previous=null;});
  host.addEventListener('pointerup',event=>{
    const select=tap?.id===event.pointerId&&closeEnough(event);
    tap=null;
    if(!select){previous=null;return;}
    const {clientX:x,clientY:y,pointerType,timeStamp}=event;
    const target=pick(x,y);
    const double=Boolean(target?.siteId&&previous?.id===target.siteId&&previous.pointerType===pointerType&&
      timeStamp-previous.time<=450&&Math.hypot(x-previous.x,y-previous.y)<=24);
    previous=target?.siteId&&!double?{id:target.siteId,x,y,pointerType,time:timeStamp}:null;
    if(show(target,x,y,double)===false)previous=null;
  });
}
export function inspectMap(ray,scene){
  const targets=scene.children.filter(object=>object.userData.mapLabel&&object.visible);
  for(const hit of ray.intersectObjects(targets,true)){
    const material=Array.isArray(hit.object.material)?hit.object.material[hit.face?.materialIndex??0]:hit.object.material;
    if(material?.visible===false)continue;
    for(let object=hit.object;object&&object.visible;object=object.parent){
      if(object.userData.mapLabel)return {label:object.userData.mapLabel,siteId:object.userData.mapSiteId};
    }
  }
  return null;
}

