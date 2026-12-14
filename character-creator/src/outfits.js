import { DataTexture, MeshStandardMaterial, RepeatWrapping, SkinnedMesh, SRGBColorSpace } from 'three';
import { createSkirt, dresses, separateBottoms, skirtStyles } from './skirts.js';
import { sportShoes } from './heels.js';
import {fabric} from './fabrics.js';

const textile={
  trail:'ripstop',training:'jersey',casual:'jersey',street:'jersey',workwear:'denim',
  tracksuit:'jersey',ballroom:'satin',party:'satin',christmas:'knit',field:'ripstop',
  tailcoat:'wool',suit:'wool',jacket:'leather',
  academy:'wool','school-sport':'jersey',office:'cotton',police:'ripstop',military:'ripstop',
};
const ease={
  trail:.009,training:.004,casual:.008,street:.021,workwear:.019,tracksuit:.011,
  ballroom:.009,party:.017,christmas:.019,field:.017,tailcoat:.011,suit:.012,jacket:.020,
  academy:.013,'school-sport':.012,office:.008,police:.014,military:.016,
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
  academy: {label:'Academy Uniform',colors:[0x273651,0x4d515e,0x29262a,0xe8e5dc,0x813b49],sleeve:'long',hem:.075},
  'school-sport': {label:'School Sports Uniform',colors:[0x254567,0x25374c,0xe2e2d9,0x8ab3c5,0xcbd8d9],sleeve:'long',hem:.095},
  office: {label:'Office Uniform',colors:[0xe0e7ed,0x343542,0x2d282c,0xf5f5ed,0x788a9c],sleeve:'long',hem:.073},
  police: {label:'Police Uniform',colors:[0x23354e,0x282f3d,0x232529,0x354c65,0xaaa07b],sleeve:'long',hem:.132},
  military: {label:'Military Field Uniform',colors:[0x526147,0x484f3e,0x624e37,0x687155,0xa09671],sleeve:'long',hem:.161},
};

export const outfitPresets={
  ...Object.fromEntries(Object.entries(outfits).map(([id,{label}])=>[id,{label,top:id,bottom:id,footwear:id}])),
  'academy-skirt-set':{label:'Academy Uniform with Skirt',top:'academy',bottom:'academy-skirt',footwear:'academy'},
  'office-skirt-set':{label:'Office Uniform with Skirt',top:'office',bottom:'office-skirt',footwear:'office'},
};

export function resolveOutfit(id) {
  return typeof id === 'string' && Object.hasOwn(outfits, id) ? id : 'trail';
}

export const clothingSlots = ['top', 'bottom', 'footwear'];
export const pieceNames = {
  top: ['Trail shirt', 'Training shirt', 'Crewneck tee', 'Color-block tee', 'Work overshirt', 'Track jacket', 'Midnight satin jacket', 'Burgundy party jacket', 'Christmas sweater', 'Field uniform shirt','Black tailcoat','Double-button suit jacket','Cropped leather jacket',
    'Academy blazer and tie','School zip jacket','Office collared shirt','Police uniform shirt','Military field jacket'],
  bottom: ['Trail trousers', 'Training shorts', 'Dark jeans', 'Joggers', 'Cargo trousers', 'Track pants', 'Dress trousers', 'Party trousers', 'Forest green trousers', 'Field cargo trousers','Formal black trousers','Charcoal suit trousers','Black casual trousers',
    'Academy straight-leg trousers','School track pants','Office tailored trousers','Police uniform trousers','Military field trousers'],
  footwear: ['Trail shoes', 'Training sneakers', 'Light sneakers', 'Contrast sneakers', 'Work boots', 'Running shoes', 'Dress shoes', 'Contrast ankle boots', 'Winter boots', 'Field boots','Black lace-up shoes','Charcoal leather shoes','Brown leather shoes',
    'Academy penny loafers','School trainers','Office low-heel shoes','Black patrol boots','Tan field boots'],
};

export function clothingChoices(slot) {
  const choices = Object.keys(outfits).map((id, index) => [id, pieceNames[slot][index]]);
  if(slot==='bottom')return [...choices,...separateBottoms.map(id=>[id,skirtStyles[id].label])];
  if(slot==='footwear')return [...choices,...Object.entries(sportShoes).map(([id,shoe])=>[id,shoe.label]),['heels','Mid-heel pumps']];
  return choices;
}

export function restoreClothing(saved, preset) {
  const fallback = Object.hasOwn(outfitPresets,preset)?outfitPresets[preset]:outfitPresets.trail;
  const clothing=Object.fromEntries(clothingSlots.map(slot => {
    const id = saved?.[slot] ?? fallback[slot];
    return [slot, (slot==='bottom'&&separateBottoms.includes(id))||(slot==='footwear'&&(id==='heels'||Object.hasOwn(sportShoes,id)))?id:resolveOutfit(id)];
  }));
  if(dresses.includes(saved?.dress))clothing.dress=saved.dress;
  return clothing;
}

function materialIndex({top: id, bottom, footwear, dress}, x, y, z, shoulderX, legX, sleeves, leftSide) {
  if(dress&&y>1.017&&y<1.419+.064*Math.min(1,Math.max(0,(x-.054)/.07))&&shoulderX<.17)return 1;
  const spec = outfits[id];
  const legacy = typeof spec.sleeve === 'number';
  const shirtTop = id === 'training' && shoulderX < .16 ? 1.45 : 1.49;
  const hem = id==='jacket'||id==='party' ? 1.03 : id==='street' ? 1.005 : .98;
  const upperBody = y > hem && y < shirtTop && shoulderX < (legacy ? spec.sleeve : .20);
  const sleeve = !legacy && y > 1.23 && x >= sleeves.shoulder * .84 && x < sleeves[spec.sleeve];
  if (!dress&&(upperBody || sleeve)) {
    if(id==='academy'&&z>.04&&y>1.245&&x<.018+(y-1.245)*.31){
      const tieWidth=y>1.400?.009:Math.min(.017,Math.max(0,(y-1.271)*.49));
      return x<tieWidth&&y<1.446?7:4;
    }
    if(id==='school-sport'){
      if(z>.035&&x<.0055)return 7;
      if(y>1.349&&y<1.392||sleeve&&x>sleeves.long-.025||y<1.011)return 4;
    }
    if(id==='office'&&z>.043){
      if(x<.013&&y<1.40&&y>1.12&&Math.abs((y-1.12)%0.049-.024)<.004)return 7;
      if(y>1.405&&x<.075 || x<.013||sleeve&&x>sleeves.long-.021)return 4;
    }
    if(id==='police'){
      if(leftSide&&z>.05&&x>.063&&x<.090&&y>1.360&&y<1.385)return 7;
      if(z>.05&&x>.044&&x<.116&&y>1.277&&y<1.343||y>1.418&&x>.092&&x<.170)return 4;
    }
    if(id==='military'){
      if(z>.045&&x>.051&&x<.119&&y>1.365&&y<1.378)return 7;
      if(z>.044&&(x<.012||x>.046&&x<.135&&y>1.247&&y<1.333)||sleeve&&x>sleeves.long-.025)return 4;
    }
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
    if(bottom==='school-sport'&&legX>.15&&Math.abs(z)<.040)return 5;
    if(bottom==='military'&&legX>.125&&y>.66&&y<.82&&z>-.012)return 5;
    if(['academy','office','police'].includes(bottom)&&z>.038&&Math.abs(legX-.087)<.006)return 5;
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

export function wardrobeBody(root){
  let body;
  root.traverse(mesh => {
    if (mesh.isSkinnedMesh && (!body || mesh.geometry.attributes.position.count > body.geometry.attributes.position.count)) body = mesh;
  });
  return body;
}

export function fitWardrobe(root, design) {
  const body=wardrobeBody(root);
  const {geometry} = body;
  const position = geometry.attributes.position;
  const original = geometry.index.array.slice();
  const skin = Array.isArray(body.material) ? body.material[0] : body.material;
  const stature = design.height / 1.75;
  const joint = name => body.skeleton.bones.find(bone => bone.name.endsWith(name)).matrixWorld.elements;
  const reach = name => Math.abs(joint(name)[12]) / stature;
  root.updateMatrixWorld(true);
  const shoulder = reach('LeftArm'), elbow = reach('LeftForeArm'), wrist = reach('LeftHand');
  const sleeves = {shoulder, short: shoulder + (elbow - shoulder) * .47, elbow: elbow + .012, long: wrist - .019};
  const centers = new Float64Array(original.length);
  for (let index = 0; index < original.length; index += 3) {
    const a = original[index], b = original[index + 1], c = original[index + 2];
    centers[index] = (position.getX(a) + position.getX(b) + position.getX(c)) / (3 * stature);
    centers[index + 1] = (position.getY(a) + position.getY(b) + position.getY(c)) / (3 * stature);
    centers[index + 2] = (position.getZ(a) + position.getZ(b) + position.getZ(c)) / (3 * stature);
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
  const garmentGroups=[1,2,4,5,7];
  const lift=new Float32Array(position.count);
  const normals=geometry.attributes.normal;
  const clothPositions=cloth.attributes.position;
  let shownSkirt;
  return function applyOutfit(value) {
    const clothing = typeof value === 'string' ? restoreClothing(null, value) : restoreClothing(value);
    const id = [...clothingSlots,'dress'].map(slot => clothing[slot]).join('/');
    if (id === active) return;
    const groups = Array.from({length: 8}, () => []);
    for(let index=0;index<centers.length;index+=3){
      const x=Math.abs(centers[index]);
      const group=materialIndex(clothing,x,centers[index+1],centers[index+2],x/design.shoulders,x/design.pelvis,sleeves,centers[index]>0);
      groups[group].push(original[index],original[index+1],original[index+2]);
    }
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
    const colors = [clothing.dress?skirt.color:top[0], clothing.dress?skirt.color:bottom[1], shoeColor, top[3] ?? top[0], bottom[3] ?? bottom[1], 0xe1dcd5,top[4]??top[0]];
    const styles = [clothing.top, clothing.bottom, clothing.footwear, clothing.top, clothing.bottom, 'sole',clothing.top];
    panels = colors.map((color,index) => {
      const style=styles[index];
      const shine=['ballroom','party','jacket','heels'].includes(style)||Boolean(clothing.dress&&index===0);
      const kind=clothing.dress&&index===0?'satin':index===2?'leather':index===5?'rubber':textile[style]??'wool';
      const map=style==='field'&&index<2?camo:fabric(index===1&&style==='casual'?'denim':kind);
      return new MeshStandardMaterial({color,roughness:shine?(index===2?.30:.46):.88,
        map,bumpMap:map,bumpScale:kind==='satin'?.0005:.0012});
    });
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
      const topLayer=index===1||index===4||index===7;
      const style=topLayer?clothing.top:clothing.bottom;
      for(const i of groups[index]){
        const x=Math.abs(position.getX(i))/stature,y=position.getY(i)/stature;
        const shoulderEase=topLayer&&['street','workwear','jacket'].includes(style)&&x>.15&&y>1.29?.009:0;
        const trim=index===7?.0045:index===4||index===5?.0035:0;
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
