const deadZone=.15;
const clampAxis=value=>Math.max(-1,Math.min(1,value));

export function movementInput(keys,axis,heading,touchRun){
  const right=Number(keys.has('KeyD'))-Number(keys.has('KeyA'))+axis.x;
  const forward=Number(keys.has('KeyW'))-Number(keys.has('KeyS'))-axis.y;
  const scale=Math.max(1,Math.hypot(right,forward));
  const sin=Math.sin(heading), cos=Math.cos(heading);
  return {x:(right*cos-forward*sin)/scale,z:(-right*sin-forward*cos)/scale,
    run:touchRun||keys.has('ShiftLeft')||keys.has('ShiftRight')};
}

export function lookInput(keys,axis){
  return {
    x:clampAxis(Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft'))+axis.x),
    y:clampAxis(Number(keys.has('ArrowDown'))-Number(keys.has('ArrowUp'))+axis.y),
  };
}

export function mountPanelControls(rail,controls){
  const homes=controls.map(control=>{
    const home=control.ownerDocument.createComment('Desktop control');
    control.before(home);
    return home;
  });
  let compact=false;
  return next=>{
    if(compact===next)return;
    compact=next;
    controls.forEach((control,index)=>{
      if(compact)rail.append(control);
      else homes[index].after(control);
    });
  };
}

export function createResidentFollowGesture(){
  let down, previous, lastFollow;
  const distance=(a,b)=>Math.hypot(a.clientX-b.clientX,a.clientY-b.clientY);
  const cancel=()=>{down=previous=undefined;};
  return (button,follow)=>{
    button.addEventListener('pointerdown',event=>{
      if(event.pointerType!=='touch')return;
      if(!event.isPrimary||event.button!==0){cancel();return;}
      down={button,pointerId:event.pointerId,clientX:event.clientX,clientY:event.clientY,timeStamp:event.timeStamp};
    });
    button.addEventListener('pointermove',event=>{
      if(down?.pointerId===event.pointerId&&distance(down,event)>12)cancel();
    });
    button.addEventListener('pointercancel',cancel);
    button.addEventListener('pointerup',event=>{
      if(event.pointerType!=='touch'||down?.pointerId!==event.pointerId)return;
      const start=down;
      down=undefined;
      if(start.button!==button||distance(start,event)>12||event.timeStamp-start.timeStamp>450){cancel();return;}
      const tap={button,clientX:event.clientX,clientY:event.clientY,timeStamp:event.timeStamp};
      if(previous?.button===button&&tap.timeStamp-previous.timeStamp<=450&&distance(previous,tap)<=26){
        previous=undefined;
        lastFollow=tap;
        follow();
      }else previous=tap;
    });
    button.addEventListener('dblclick',event=>{
      if(event.sourceCapabilities?.firesTouchEvents||lastFollow?.button===button&&
          event.timeStamp-lastFollow.timeStamp<=450)return;
      event.preventDefault();
      follow();
    });
  };
}

export function bindMinimapDrag(button,move,finish){
  let pointer,suppressClick=false;
  const moved=event=>Math.hypot(event.clientX-pointer.x,event.clientY-pointer.y)>8;

  button.addEventListener('pointerdown',event=>{
    if(pointer||!event.isPrimary||event.button!==0)return;
    suppressClick=false;
    if(event.pointerType!=='touch')return;
    try{button.setPointerCapture(event.pointerId);}catch{return;}
    pointer={id:event.pointerId,x:event.clientX,y:event.clientY,dragging:false};
  });
  button.addEventListener('pointermove',event=>{
    if(pointer?.id!==event.pointerId)return;
    if(pointer.dragging||moved(event)){
      pointer.dragging=true;
      move(event);
    }
  });
  const end=event=>{
    if(pointer?.id!==event.pointerId)return;
    const released=event.type==='pointerup';
    const dragged=pointer.dragging||released&&moved(event);
    pointer=null;
    suppressClick=dragged||!released;
    if(dragged)finish(released?event:null);
  };
  button.addEventListener('pointerup',end);
  button.addEventListener('pointercancel',end);
  button.addEventListener('lostpointercapture',end);

  return event=>{
    if(!event.detail||!suppressClick)return false;
    suppressClick=false;
    return true;
  };
}

export function bindValleyStick(base,canStart){
  const knob=base.querySelector('.stick-knob');
  const axis={x:0,y:0};
  let pointer=null;

  function reset(){
    const active=pointer;
    pointer=null;
    axis.x=axis.y=0;
    knob.style.transform='';
    base.removeAttribute('data-active');
    if(active!==null&&base.hasPointerCapture(active))base.releasePointerCapture(active);
  }

  function update(event){
    const {left,top,width,height}=base.getBoundingClientRect();
    const radius=(width-knob.offsetWidth)/2;
    const dx=event.clientX-left-width/2, dy=event.clientY-top-height/2;
    const distance=Math.hypot(dx,dy);
    if(radius<=0||distance===0){
      axis.x=axis.y=0;
      knob.style.transform='';
      return;
    }
    const strength=Math.min(1,distance/radius);
    const travel=strength*radius/distance;
    knob.style.transform='translate('+dx*travel+'px, '+dy*travel+'px)';
    const scale=Math.max(0,strength-deadZone)/(1-deadZone)/distance;
    axis.x=dx*scale;
    axis.y=dy*scale;
  }

  const finish=event=>{if(event.pointerId===pointer)reset();};
  base.addEventListener('pointerdown',event=>{
    if(pointer!==null||event.button!==0||!canStart())return;
    try{base.setPointerCapture(event.pointerId);}catch{return;}
    pointer=event.pointerId;
    base.setAttribute('data-active','');
    event.preventDefault();
    update(event);
  });
  base.addEventListener('pointermove',event=>{
    if(event.pointerId!==pointer)return;
    if(event.buttons===0)reset();
    else update(event);
  });
  for(const event of ['pointerup','pointercancel','lostpointercapture'])base.addEventListener(event,finish);
  base.addEventListener('contextmenu',event=>event.preventDefault());
  return {axis,reset};
}
