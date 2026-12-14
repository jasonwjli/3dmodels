import {riverX,sites} from './valley-terrain.js';

export const buildingKinds={
  well:'drink',spring:'drink',bench:'rest',food:'forage',planter:'forage',tent:'rest',bridge:'scenery',
  'wish-tree':'wish',tree:'scenery',pine:'scenery',plant:'scenery',flower:'scenery',
  rock:'scenery',landmark:'explore',
};

export function valleyPropStyle(build){
  if(build.feature==='well'||build.type==='well')return 'well';
  if(build.type==='planter')return build.ripe?'planter-ripe':'planter';
  if(build.type==='worksite')return build.work>=12?'worksite-frame':'worksite';
  if(build.type==='wood-pile')return 'wood-pile';
  const id=(build.blueprintId??build.id??'').replace(/^site:/,'');
  const label=(build.label??'').toLowerCase();
  if(build.type==='food'||build.kind==='forage'){
    if(id==='orchard'||label.includes('orchard'))return 'orchard';
    if(id==='meadow'||label.includes('meadow'))return 'meadow';
    return 'grove';
  }
  if(build.type==='landmark'||build.kind==='explore'){
    return id==='bank'||/bay|shore|bank/.test(label)?'shore':'overlook';
  }
  return build.type??(build.kind==='drink'?'spring':build.kind==='rest'?'bench':build.kind==='wish'?'wish-tree':'rock');
}

const siteTypes={drink:'spring',rest:'bench',forage:'food',explore:'landmark',wish:'wish-tree'};
const stock=[
  ['camp-well','Camp Well','well'],
  ['camp-tent','Camp Tent','tent'],
  ['bridge','Bridge','bridge'],
  ['rest-bench','Rest Bench','bench'],
  ['tree','Tree','tree'],
  ['pine','Pine Tree','pine'],
  ['plant','Plant','plant'],
  ['flower','Flower','flower'],
  ['rock','Rock','rock'],
  ...sites.filter(site=>site.id!=='camp'&&siteTypes[site.kind])
    .map(site=>['site:'+site.id,site.label,siteTypes[site.kind]]),
];

export function stockBuildings(library){
  for(const [index,[id,label,type]] of stock.entries()){
    if(library.some(build=>build.id===id))continue;
    const x=-132+index%5*13,z=108+Math.floor(index/5)*13;
    const location=type==='bridge'?{x:riverX(70),z:70}:type==='well'?{}:{x,z};
    library.push({id,type,label,...location});
  }
}
