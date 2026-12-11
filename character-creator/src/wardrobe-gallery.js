const labels={outfit:'Presets',dress:'Dresses',top:'Tops',bottom:'Bottoms',footwear:'Footwear',
  hat:'Hats',eyewear:'Eyewear',wrist:'Wristwear',belt:'Belts',necklace:'Necklaces',wearables:'Wearables',weapons:'Weapons'};
const pinStorage='character-studio.wardrobe-pins.v1';

function readPins(){
  try{
    const saved=JSON.parse(localStorage.getItem(pinStorage));
    return Array.isArray(saved)?[...new Set(saved.filter(item=>typeof item==='string'))]:[];
  }catch{return [];}
}

export function bindWardrobeGallery({clothing,accessories,equipment,items,equipped,equip,blocked,thumbnail}){
  const $=id=>document.getElementById(id);
  const categories=$('wardrobe-category'), grid=$('wardrobe-items');
  const narrow=matchMedia('(max-width:760px) and (orientation:portrait), (max-width:560px)');
  const short=matchMedia('(max-width:760px) and (max-height:760px), (max-height:430px) and (orientation:landscape)');
  const sidePanel=matchMedia('(min-width:761px), (orientation:landscape)');
  let pins=readPins();
  const types={clothing,accessories:()=>accessories,equipment:()=>equipment};
  let type='clothing', slot='outfit', page=0, categoryKey, pageKey, selected=null;
  const pin=$('wardrobe-pin');
  const pinKey=id=>(type==='equipment'?'equipment':slot)+'/'+id;
  function render(keepSelected=false){
    const slots=types[type]();
    if(!slots.includes(slot)){slot=slots[0];page=0;selected=null;}
    for(const id of Object.keys(types))$('inventory-'+id).setAttribute('aria-pressed',String(type===id));
    const nextCategoryKey=slots.join('/');
    if(categoryKey!==nextCategoryKey){
      categories.replaceChildren(...slots.map(id=>{
        const button=document.createElement('button');
        button.type='button';
        button.dataset.slot=id;
        button.className='adaptive-icon';
        button.title=labels[id];
        button.setAttribute('aria-label',labels[id]);
        const icon=document.createElementNS('http://www.w3.org/2000/svg','svg');
        icon.setAttribute('class','ui-icon');
        icon.setAttribute('aria-hidden','true');
        const use=document.createElementNS(icon.namespaceURI,'use');
        use.setAttribute('href','#icon-'+(id==='wearables'?'equipment':id));
        icon.append(use);
        const copy=document.createElement('span');
        copy.className='button-copy';
        copy.textContent=labels[id];
        button.append(icon,copy);
        button.onclick=()=>{slot=id;page=0;selected=null;render();};
        return button;
      }));
      categoryKey=nextCategoryKey;
    }
    for(const button of categories.children){
      button.setAttribute('aria-pressed',String(button.dataset.slot===slot));
    }
    const order=new Map(pins.map((id,index)=>[id,index]));
    const priority=id=>order.get(pinKey(id))??Infinity;
    const choices=items(slot).slice().sort(([a],[b])=>{
      const first=priority(a), second=priority(b);
      return first===second?0:first<second?-1:1;
    });
    const availableWidth=grid.clientWidth;
    const availableHeight=grid.clientHeight;
    const gap=5;
    const heightPerCell=(availableHeight-gap)/2;
    const fitsEight=(availableWidth-3*gap)/4>=76&&heightPerCell>=76;
    const columns=sidePanel.matches?(fitsEight?4:3):narrow.matches?4:3;
    const widthPerCell=(availableWidth-gap*(columns-1))/columns;
    const fitted=sidePanel.matches&&availableHeight>0&&widthPerCell>0;
    const cellSize=fitted?Math.max(1,Math.floor(Math.min(widthPerCell,heightPerCell))):0;
    const rows=sidePanel.matches||!short.matches?2:1;
    grid.style.setProperty('--slot-columns',columns);
    if(fitted)grid.style.setProperty('--tile-size',cellSize+'px');
    else grid.style.removeProperty('--tile-size');
    const size=columns*rows;
    const pages=Math.max(1,Math.ceil(choices.length/size));
    if(keepSelected){
      const index=choices.findIndex(([id])=>id===selected);
      if(index>=0)page=Math.floor(index/size);
    }
    page=Math.max(0,Math.min(page,pages-1));
    const visible=choices.slice(page*size,(page+1)*size);
    const detail=visible.find(([id])=>id===selected);
    if(!detail)selected=null;
    const nextPageKey=JSON.stringify([slot,visible]);
    if(pageKey!==nextPageKey){
      grid.replaceChildren(...visible.map(([id,label])=>{
        const card=document.createElement('button');
        card.type='button';
        card.className='wardrobe-card';
        card.dataset.item=id;
        card.setAttribute('aria-label',label);
        const source=thumbnail(slot,id);
        const image=document.createElement(source?'img':type==='equipment'?'span':'canvas');
        if(source){image.src=source;image.alt='';image.decoding='async';}
        else if(type==='equipment'){image.className='wardrobe-empty';image.textContent='−';}
        else{
          image.width=192;
          image.height=192;
          image.dataset.slot=slot;
          image.dataset.item=id;
        }
        image.setAttribute('aria-hidden','true');
        card.append(image);
        const category=slot;
        const select=()=>{selected=id;render();};
        const wear=()=>{
          select();
          if(!blocked(category,id))equip(category,id);
        };
        let lastTap=null;
        card.onpointercancel=()=>{lastTap=null;};
        card.onpointerup=event=>{
          if(event.pointerType==='mouse')return;
          select();
          const now=performance.now();
          if(lastTap!==null&&now-lastTap<500){lastTap=null;wear();}
          else lastTap=now;
        };
        card.ondblclick=wear;
        card.onclick=event=>{if(event.detail===0)wear();else select();};
        return card;
      }));
      pageKey=nextPageKey;
    }
    for(const card of grid.children){
      const worn=card.dataset.item!=='none'&&equipped(slot,card.dataset.item);
      card.dataset.equipped=String(worn);
      if(worn)card.setAttribute('aria-description','Worn');
      else card.removeAttribute('aria-description');
      card.dataset.pinned=String(order.has(pinKey(card.dataset.item)));
      card.setAttribute('aria-pressed',String(selected===card.dataset.item));
    }
    const label=detail?.[1];
    const pinned=Boolean(detail&&order.has(pinKey(selected)));
    $('wardrobe-name').textContent=label??'Select an item';
    $('wardrobe-name').title=label??'';
    $('wardrobe-status').textContent=!detail||selected==='none'?'':equipped(slot,selected)?'Worn':'Not worn';
    pin.disabled=!detail;
    pin.setAttribute('aria-pressed',String(pinned));
    pin.setAttribute('aria-label',label?(pinned?'Unpin ':'Pin ')+label:'Pin selected item');
    pin.title=pinned?'Unpin':'Pin to front';
    $('wardrobe-page').textContent=(page+1)+' / '+pages;
    $('wardrobe-prev').disabled=page===0;
    $('wardrobe-next').disabled=page+1===pages;
    const restriction=blocked(slot,selected);
    $('wardrobe-hint').textContent=restriction||(type==='equipment'?'Double-click or double-tap to equip or remove.':'Double-click or double-tap to wear.');
    $('wardrobe-hint').dataset.locked=String(Boolean(restriction));
  }
  pin.onclick=()=>{
    if(selected===null)return;
    const key=pinKey(selected);
    pins=pins.includes(key)?pins.filter(item=>item!==key):[key,...pins];
    try{localStorage.setItem(pinStorage,JSON.stringify(pins));}catch{}
    render(true);
  };
  for(const [id,slots] of Object.entries(types)){
    $('inventory-'+id).onclick=()=>{type=id;slot=slots()[0];page=0;selected=null;render();};
  }
  $('wardrobe-prev').onclick=()=>{page--;selected=null;render();};
  $('wardrobe-next').onclick=()=>{page++;selected=null;render();};
  narrow.addEventListener('change',()=>{page=0;selected=null;render();});
  short.addEventListener('change',()=>{page=0;selected=null;render();});
  sidePanel.addEventListener('change',()=>render(true));
  new ResizeObserver(()=>{if(sidePanel.matches)render(true);}).observe(grid);
  render();
  return render;
}

