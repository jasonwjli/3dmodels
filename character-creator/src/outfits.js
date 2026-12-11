import { DataTexture, MeshStandardMaterial, RepeatWrapping, SkinnedMesh, SRGBColorSpace } from 'three';
import { createSkirt, dresses, separateBottoms, skirtStyles } from './skirts.js';
import { sportShoes } from './heels.js';
import {fabric} from './fabrics.js';

const textile={
  trail:'ripstop',training:'jersey',casual:'jersey',street:'jersey',workwear:'denim',
  tracksuit:'jersey',ballroom:'satin',party:'satin',christmas:'knit',field:'ripstop',
  tailcoat:'wool',suit:'wool',jacket:'leather',
};
const ease={
  trail:.009,training:.004,casual:.008,street:.021,workwear:.019,tracksuit:.011,
  ballroom:.009,party:.017,christmas:.019,field:.017,tailcoat:.011,suit:.012,jacket:.020,
};

export const outfits = {
  trail: {label: 'Trail', colors: [0x294635, 0x323a31, 0x242a25], sleeve: .60, hem: .105},
  training: {label: 'Training', colors: [0x344d71, 0x252e41, 0xc5c8b6], sleeve: .44, hem: .48},
  casual: {label: 'Everyday Casual', colors: [0xcbb391, 0x293c56, 0xe3ded1, 0xb4a184], sleeve: 'short', hem: .09},
  street: {label: 'Streetwear', colors: [0x653e48, 0x292b38, 0x484258, 0xcd9765], sleeve: 'elbow', hem: .10},
  workwear: {label: 'Outdoor Workwear', colors: [0x967047, 0x4a5140, 0x49372d, 0x715132], sleeve: 'long', hem: .175},
  tracksuit: {label: 'Warm-up Tracksuit', colors: [0x23494b, 0x233d41, 0xb0c6ba, 0x80ada5], sleeve: 'long', hem: .095},
  ballroom: {label: 'Midnight Ballroom', colors: [0x17264e, 0x22212d, 0x201b27, 0x526188], sleeve: 'long', hem: .087},
  party: {label: 'After-hours Party', colors: [0x752639, 0x302334, 0x222026, 0xc18c9f], sleeve: 'elbow', hem: .134},
  christmas: {label: 'Christmas Knit', colors: [0x98312c, 0x234c3b, 0x664334, 0xe7d8b6], sleeve: 'long', hem: .143},
  field: {label: 'Field Operations', colors: [0x596047, 0x4d5140, 0x302d26, 0x393d31], sleeve: 'long', hem: .177},
  tailcoat: {label:'Black Tailcoat',colors:[0x171921,0x20202a,0x19171b,0xe8e1d9],sleeve:'long',hem:.085},
  suit: {label:'Charcoal Suit',colors:[0x383940,0x292a32,0x211c1b,0xcac4bb],sleeve:'long',hem:.085},
  jacket: {label:'Cropped Leather Jacket',colors:[0x554034,0x29292f,0x29201c,0xa08e78],sleeve:'long',hem:.10},
};

export function resolveOutfit(id) {
  return typeof id === 'string' && Object.hasOwn(outfits, id) ? id : 'trail';
}

export const clothingSlots = ['top', 'bottom', 'footwear'];
export const pieceNames = {
  top: ['Trail shirt', 'Training shirt', 'Crewneck tee', 'Color-block tee', 'Work overshirt', 'Track jacket', 'Midnight satin jacket', 'Burgundy party jacket', 'Christmas sweater', 'Field uniform shirt','Black tailcoat','Double-button suit jacket','Cropped leather jacket'],
  bottom: ['Trail trousers', 'Training shorts', 'Dark jeans', 'Joggers', 'Cargo trousers', 'Track pants', 'Dress trousers', 'Party trousers', 'Forest green trousers', 'Field cargo trousers','Formal black trousers','Charcoal suit trousers','Black casual trousers'],
  footwear: ['Trail shoes', 'Training sneakers', 'Light sneakers', 'Contrast sneakers', 'Work boots', 'Running shoes', 'Dress shoes', 'Contrast ankle boots', 'Winter boots', 'Field boots','Black lace-up shoes','Charcoal leather shoes','Brown leather shoes'],
};

export function clothingChoices(slot) {
  const choices = Object.keys(outfits).map((id, index) => [id, pieceNames[slot][index]]);
  if(slot==='bottom')return [...choices,...separateBottoms.map(id=>[id,skirtStyles[id].label])];
  if(slot==='footwear')return [...choices,...Object.entries(sportShoes).map(([id,shoe])=>[id,shoe.label]),['heels','Mid-heel pumps']];
  return choices;
}

export function restoreClothing(saved, preset) {
  const fallback = resolveOutfit(preset);
  const clothing=Object.fromEntries(clothingSlots.map(slot => {
    const id = saved?.[slot] ?? fallback;
    return [slot, (slot==='bottom'&&separateBottoms.includes(id))||(slot==='footwear'&&(id==='heels'||Object.hasOwn(sportShoes,id)))?id:resolveOutfit(id)];
  }));
  if(dresses.includes(saved?.dress))clothing.dress=saved.dress;
  return clothing;
}

function materialIndex({top: id, bottom, footwear, dress}, x, y, z, shoulderX, legX, sleeves) {
  if(dress&&y>1.017&&y<1.419+.064*Math.min(1,Math.max(0,(x-.054)/.07))&&shoulderX<.17)return 1;
  const spec = outfits[id];
  const legacy = typeof spec.sleeve === 'number';
  const shirtTop = id === 'training' && shoulderX < .16 ? 1.45 : 1.49;
  const hem = id==='jacket'||id==='party' ? 1.03 : id==='street' ? 1.005 : .98;
  const upperBody = y > hem && y < shirtTop && shoulderX < (legacy ? spec.sleeve : .20);
  const sleeve = !legacy && y > 1.23 && x >= sleeves.shoulder * .84 && x < sleeves[spec.sleeve];
  if (!dress&&(upperBody || sleeve)) {
    if (id === 'casual' && (sleeve && x > sleeves.short - .014 || x < .074 && y > 1.462)) return 4;
    if (id === 'street' && (sleeve && x > sleeves.shoulder * 1.05 || y > 1.39)) return 4;
    if (id === 'workwear' && (z > .047 && x > .055 && x < .127 && y > 1.285 && y < 1.345 || sleeve && x > sleeves.long - .023)) return 4;
    if (id === 'tracksuit' && (z > .04 && x < .009 || sleeve && x > sleeves.long - .018)) return 4;
    if (id === 'ballroom' && z > .04 && x < .043 + (y - 1.29) * .25 && y > 1.245) return 4;
    if (id === 'party' && (sleeve && x > sleeves.elbow - .022 || z > .05 && x < .021)) return 4;
    if (id === 'christmas' && (y > 1.38 && y < 1.415 || y < 1.035 || sleeve && x > sleeves.long - .026)) return 4;
    if (id === 'field' && (sleeve && x > sleeves.long - .021 || z > .055 && x > .047 && x < .139 && y > 1.268 && y < 1.335)) return 4;
    if ((id==='tailcoat'||id==='suit')&&z>.043&&y>1.21&&x<.026+(y-1.21)*.31)return 4;
    if (id==='suit'&&z>.045&&x<.010&&(Math.abs(y-1.152)<.007||Math.abs(y-1.198)<.007))return 4;
    if (id==='jacket'&&z>.049&&x<.011)return 4;
    if (id==='trail'&&((y>1.33&&y<1.345&&x>.055)||y<1.005))return 4;
    if (id==='training'&&x>.128&&z>.027&&y<1.37)return 4;
    if (id==='workwear'&&z>.046&&x>.067&&x<.137&&y>1.125&&y<1.186)return 4;
    return 1;
  }
  const bootTop = footwear === 'heels' ? .074 : footwear === 'training' ? .105 : outfits[footwear]?.hem ?? .079;
  if (y <= bootTop && legX < .23) return footwear === 'party' && y < .031 ? 6 : 3;
  if (dress||separateBottoms.includes(bottom)) return y < 1.075 && y > .81 && legX < .23 ? 2 : 0;
  if (y < 1.075 && y > bootTop && (bottom !== 'training' || y > .48) && legX < .23) {
    if ((bottom === 'workwear' || bottom === 'field') && x > .12 && x < .19 && y > .67 && y < .78 && z > -.015) return 5;
    if (bottom === 'tracksuit' && legX > .15 && Math.abs(z) < .043) return 5;
    if ((bottom === 'street' && y < bootTop + .035) || (bottom === 'casual' && y < bootTop + .028)) return 5;
    if (['suit','tailcoat','ballroom'].includes(bottom)&&z>.037&&Math.abs(legX-.087)<.006)return 5;
    return 2;
  }
  return 0;
}

const camo = new DataTexture(new Uint8Array(Array.from({length:32*32}, (_, i) => {
  const x=i%32, y=i>>5;
  const value=190+Math.round(55*(.5+.5*Math.sin(x*.71+Math.cos(y*.61)*2)*Math.cos(y*.73+x*.23)));
  return [value,value,value,255];
}).flat()),32,32);
camo.wrapS=camo.wrapT=RepeatWrapping;
camo.repeat.set(7,7);
camo.colorSpace=SRGBColorSpace;
camo.needsUpdate=true;

function makePreviewCamo() {
  const tones=[0x30392c,0x51553b,0x6e6949,0x394b38,0x5d654a];
  const pixels=Array.from({length:64*64},(_,i)=>{
    const x=i%64, y=i>>6;
    const patch=Math.sin(x*.27+Math.sin(y*.21)*2.7)+Math.sin(y*.47+x*.13)+.45*Math.sin(x*.94-y*.37);
    const color=tones[Math.max(0,Math.min(tones.length-1,Math.floor((patch+2.5)*.95)))];
    return [color>>16,(color>>8)&255,color&255,255];
  }).flat();
  const texture=new DataTexture(new Uint8Array(pixels),64,64);
  texture.wrapS=texture.wrapT=RepeatWrapping;
  texture.repeat.set(7,7);
  texture.colorSpace=SRGBColorSpace;
  texture.needsUpdate=true;
  return texture;
}
const previewCamo=makePreviewCamo();

export function equipmentPreviewStyle(clip) {
  if(/^(Rifle|MP5|MK4|Sniper)-Standing-(Hold|Fire)$/.test(clip))return 'carrier';
  if(/^Sniper-Prone-(Hold|Fire)$/.test(clip))return 'woodland';
  return '';
}

function previewPanel(style,x,y,z,shoulderX,fit) {
  const carrier=style==='carrier';
  if(carrier){
    if(x>=fit.wrist-.004&&y>1.20)return 9;
    if(z>.015&&Math.abs(x-fit.kneeX)<.044&&Math.abs(y-fit.kneeY)<.063)return 11;
    if(x>fit.shoulder*.96&&x<fit.shoulder+.095&&y>1.295&&y<1.449)return 10;
  }
  if(!style||Math.abs(z)<.022||shoulderX>.148||y<1.105||y>1.454)return null;
  if(y>1.36&&(shoulderX<.062||shoulderX>.108))return null;
  if(!carrier)return y<1.18+Math.sin(x*91)*.018?8:7;
  const trim=shoulderX>.129||y<1.131||y>1.36||
    [1.188,1.222,1.256].some(line=>Math.abs(y-line)<.003);
  return trim?8:7;
}

function previewLift(index,x,y,fit) {
  if(index===9)return .002;
  if(index===7)return .016;
  if(index===8)return .019;
  const center=index===10?fit.shoulder+.043:fit.kneeX;
  const height=index===10?1.374:fit.kneeY;
  const span=index===10?.058:.044;
  const rise=index===10?.078:.063;
  const feather=Math.max(0,1-((x-center)/span)**2-((y-height)/rise)**2);
  return .010+.011*feather;
}

export function fitWardrobe(root, design) {
  let body;
  root.traverse(mesh => {
    if (mesh.isSkinnedMesh && (!body || mesh.geometry.attributes.position.count > body.geometry.attributes.position.count)) body = mesh;
  });
  const {geometry} = body;
  const position = geometry.attributes.position;
  const original = geometry.index.array.slice();
  const skin = Array.isArray(body.material) ? body.material[0] : body.material;
  const stature = design.height / 1.75;
  const joint = name => body.skeleton.bones.find(bone => bone.name.endsWith(name)).matrixWorld.elements;
  const reach = name => Math.abs(joint(name)[12]) / stature;
  root.updateMatrixWorld(true);
  const shoulder = reach('LeftArm'), elbow = reach('LeftForeArm'), wrist = reach('LeftHand');
  const fit={shoulder,wrist,kneeX:reach('LeftLeg'),kneeY:joint('LeftLeg')[13]/stature};
  const sleeves = {shoulder, short: shoulder + (elbow - shoulder) * .47, elbow: elbow + .012, long: wrist - .019};
  const triangles = [];
  for (let index = 0; index < original.length; index += 3) {
    const a = original[index], b = original[index + 1], c = original[index + 2];
    const x = Math.abs(position.getX(a) + position.getX(b) + position.getX(c)) / (3 * stature);
    const y = (position.getY(a) + position.getY(b) + position.getY(c)) / (3 * stature);
    const z = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / (3 * stature);
    triangles.push([x, y, z, x / design.shoulders, x / design.pelvis]);
  }
  let active;
  let panels = [];
  const skirts = new Map();
  const cloth=geometry.clone();
  const shell=new SkinnedMesh(cloth);
  shell.material.dispose();
  shell.name='Fitted garment layers';
  shell.position.copy(body.position);
  shell.quaternion.copy(body.quaternion);
  shell.scale.copy(body.scale);
  shell.bind(body.skeleton,body.bindMatrix);
  shell.frustumCulled=false;
  body.parent.add(shell);
  const hiddenPanel=new MeshStandardMaterial({visible:false});
  const garmentGroups=[1,2,4,5,7,8,9,10,11];
  const lift=new Float32Array(position.count);
  const normals=geometry.attributes.normal;
  const clothPositions=cloth.attributes.position;
  let shownSkirt;
  return function applyOutfit(value, previewStyle='') {
    const clothing = previewStyle ? restoreClothing(null,'field')
      : typeof value === 'string' ? restoreClothing(null, value) : restoreClothing(value);
    const id = [...clothingSlots,'dress'].map(slot => clothing[slot]).concat(previewStyle).join('/');
    if (id === active) return;
    const groups = Array.from({length: previewStyle?12:7}, () => []);
    triangles.forEach(([x, y, z, shoulderX, legX], index) => {
      const group = previewPanel(previewStyle,x,y,z,shoulderX,fit) ??
        materialIndex(clothing, x, y, z, shoulderX, legX, sleeves);
      groups[group].push(original[index * 3], original[index * 3 + 1], original[index * 3 + 2]);
    });
    geometry.clearGroups();
    let cursor = 0;
    groups.forEach((group, index) => {
      geometry.index.array.set(group, cursor);
      if (group.length) geometry.addGroup(cursor, group.length, index);
      cursor += group.length;
    });
    geometry.index.needsUpdate = true;
    panels.forEach(material => material.dispose());
    const skirtId=clothing.dress||(clothing.top==='tailcoat'?'tailcoat':clothing.bottom);
    const skirt = skirtStyles[skirtId];
    const top = outfits[clothing.top].colors, bottom = outfits[clothing.bottom]?.colors ?? [0,skirt.color];
    const shoeColor = sportShoes[clothing.footwear]?.upper??outfits[clothing.footwear]?.colors[2]??0x241c22;
    const colors = [clothing.dress?skirt.color:top[0], clothing.dress?skirt.color:bottom[1], shoeColor, top[3] ?? top[0], bottom[3] ?? bottom[1], 0xe1dcd5];
    const styles = [clothing.top, clothing.bottom, clothing.footwear, clothing.top, clothing.bottom, 'sole'];
    panels = colors.map((color,index) => {
      const style=styles[index];
      const shine=['ballroom','party','jacket','heels'].includes(style)||Boolean(clothing.dress&&index===0);
      const kind=clothing.dress&&index===0?'satin':index===2?'leather':index===5?'rubber':textile[style]??'wool';
      const map=style==='field'&&index<2?camo:fabric(index===1&&style==='casual'?'denim':kind);
      return new MeshStandardMaterial({color,roughness:shine?(index===2?.30:.46):.88,
        map,bumpMap:map,bumpScale:kind==='satin'?.0005:.0012});
    });
    if(previewStyle){
      const woodland=previewStyle==='woodland';
      if(woodland){
        panels[0].map=previewCamo;
        panels[1].map=previewCamo;
      }
      const trim=woodland?previewCamo:fabric('ripstop');
      panels.push(
        new MeshStandardMaterial({color:woodland?0xd8d3b6:0x4a4e3f,map:trim,roughness:woodland?.94:.70,bumpMap:trim,bumpScale:.0015}),
        new MeshStandardMaterial({color:woodland?0xa6ab88:0x33372b,map:trim,roughness:.9}),
        new MeshStandardMaterial({color:0x292d28,map:fabric('leather'),roughness:.87}),
        new MeshStandardMaterial({color:0x45493d,map:trim,roughness:.91}),
        new MeshStandardMaterial({color:0x2c302b,map:fabric('rubber'),roughness:.78}),
      );
    }
    body.material = [skin,...panels.map((panel,index)=>garmentGroups.includes(index+1)?hiddenPanel:panel)];
    shell.material=[hiddenPanel,...panels];
    cloth.clearGroups();
    cloth.index.array.set(geometry.index.array);
    cloth.index.needsUpdate=true;
    lift.fill(0);
    for(const group of geometry.groups){
      const index=group.materialIndex;
      if(!garmentGroups.includes(index))continue;
      cloth.addGroup(group.start,group.count,index);
      if(index>=7){
        for(const i of groups[index]){
          const x=Math.abs(position.getX(i))/stature,y=position.getY(i)/stature;
          lift[i]=Math.max(lift[i],previewLift(index,x,y,fit)*stature);
        }
        continue;
      }
      const topLayer=index===1||index===4;
      const style=topLayer?clothing.top:clothing.bottom;
      for(const i of groups[index]){
        const x=Math.abs(position.getX(i))/stature,y=position.getY(i)/stature;
        const shoulderEase=topLayer&&['street','workwear','jacket'].includes(style)&&x>.15&&y>1.29?.009:0;
        const trim=index===4||index===5?.0035:0;
        const amount=(clothing.dress||separateBottoms.includes(clothing.bottom)&&!topLayer?.003:ease[style]??.008);
        lift[i]=Math.max(lift[i],(amount+shoulderEase+trim)*stature);
      }
    }
    for(let i=0;i<lift.length;i++){
      const d=lift[i];
      clothPositions.setXYZ(i,position.getX(i)+normals.getX(i)*d,
        position.getY(i)+normals.getY(i)*d,position.getZ(i)+normals.getZ(i)*d);
    }
    clothPositions.needsUpdate=true;
    if(body.morphTargetInfluences)shell.morphTargetInfluences=body.morphTargetInfluences;
    if (shownSkirt) shownSkirt.visible=false;
    if (skirt) {
      if (!skirts.has(skirtId)) skirts.set(skirtId,createSkirt(body,design,skirtId));
      shownSkirt=skirts.get(skirtId);
      shownSkirt.visible=true;
    }
    active = id;
  };
}
