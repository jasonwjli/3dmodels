export const worldSize = 1000;
const half = worldSize / 2;
const bridgeZ = [-90, 180];
const lakeZ = -285;
const lakeX = 37;
const cell = 10;
const side = worldSize / cell + 1;
export const waterLevel = 1;
export const camp = {x:-60,z:65};
export const campWood={id:'camp-wood',label:'Fallen Branch Pile',kind:'gather',type:'wood-pile',x:camp.x+8,z:camp.z+12};
export const wishTree = {x:-95,z:10};
export const bridges = bridgeZ.map(z=>({x:riverX(z),z}));
export const sites = [
  {id:'camp',label:'Valley Camp',kind:'rest',...camp},
  campWood,
  {id:'spring',label:'Camp Spring',kind:'drink',x:-48,z:52},
  {id:'grove',label:'West Bank Berry Grove',kind:'forage',x:-130,z:-44},
  {id:'meadow',label:'East Bank Meadow',kind:'forage',x:100,z:155},
  {id:'orchard',label:'Lakeside Orchard',kind:'forage',x:136,z:-270},
  {id:'overlook',label:'North Slope Overlook',kind:'explore',x:-165,z:-245},
  {id:'bank',label:'Shallow Bay',kind:'explore',x:98,z:-220},
  {id:'tree',label:'Wish Tree',kind:'wish',...wishTree},
];

export function valleySites(state){
  return state.campWellBuilt?sites.map(site=>site.id==='spring'?{...site,label:'Camp Well',feature:'well'}:site):sites;
}

export function bridgeCrossings(state){
  return [...bridges,...state.grants.filter(item=>item.type==='bridge')];
}

export function riverX(z){
  return 23*Math.sin(z*.013)+17*Math.cos(z*.006);
}

export function terrainHeight(x,z){
  const hill = (cx,cz,sx,sz,height)=>height*Math.exp(-(((x-cx)/sx)**2+((z-cz)/sz)**2));
  const base=4+Math.sin(x*.027+z*.013)*1.8+Math.cos(z*.019)*1.2;
  const land=base+hill(-350,-205,160,210,92)+hill(370,70,160,260,110)+
    hill(-345,300,185,135,64)+hill(300,-365,150,115,78);
  const river=Math.abs(x-riverX(z));
  const lake=Math.hypot((x-lakeX)/67,(z-lakeZ)/86);
  const edge=Math.min(Math.max(0,(river-7)/18),Math.max(0,(lake-.78)/.34),1);
  return -3+(land+3)*edge*edge*(3-2*edge);
}

export function valleyRandom(seed){
  return ()=>{
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/4294967296;
  };
}

export function valleyVegetation(){
  const random=valleyRandom(23019),trees=[],plants=[];
  for(let i=0;i<7500;i++){
    const x=random()*988-494,z=random()*988-494,y=terrainHeight(x,z);
    const noise=Math.sin(x*.026)*Math.cos(z*.024);
    if(y<2||Math.hypot(x-camp.x,z-camp.z)<21||Math.hypot(x-wishTree.x,z-wishTree.z)<13)continue;
    const size=.55+random()*1.5;
    const point={x,y,z,size,angle:random()*Math.PI*2,tint:random()};
    if(noise>.03&&random()>.61&&trees.length<1150)trees.push(point);
    else if(plants.length<4400)plants.push(point);
  }
  return {trees,plants};
}

export const campTents=Array.from({length:3},(_,i)=>({x:camp.x-7+i*6,z:camp.z-7-(i%2)*3}));

export function surface(x,z,crossings=bridges){
  const terrain=terrainHeight(x,z);
  const bridge=crossings.some(point=>Math.abs(z-point.z)<=6&&Math.abs(x-point.x)<=27);
  if(bridge)return {y:Math.max(terrain,2.1),swim:false,bridge:true};
  return {y:Math.max(terrain,waterLevel),swim:terrain<waterLevel-.65,bridge:false};
}

export function canMove(x,z,nx,nz,crossings=bridges){
  if(Math.abs(nx)>half||Math.abs(nz)>half)return false;
  const from=surface(x,z,crossings), to=surface(nx,nz,crossings);
  return from.bridge||to.bridge||Math.abs(to.y-from.y)<=Math.hypot(nx-x,nz-z)*.85+.16;
}

const pointAt=(index)=>({x:(index%side)*cell-half,z:Math.floor(index/side)*cell-half});
const indexAt=(point)=>Math.round((point.z+half)/cell)*side+Math.round((point.x+half)/cell);

function canCross(a,b,crossings){
  let {x,z}=a;
  for(let i=1;i<=4;i++){
    const nx=a.x+(b.x-a.x)*i/4, nz=a.z+(b.z-a.z)*i/4;
    if(!canMove(x,z,nx,nz,crossings))return false;
    x=nx;
    z=nz;
  }
  return true;
}

export function makeNavigator(crossings=bridges){
  const points=Array.from({length:side*side},(_,index)=>pointAt(index));
  const costs=points.map(point=>surface(point.x,point.z,crossings).swim?3:1);
  const links=points.map((point,index)=>{
    const neighbors=[];
    for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1],[1,1],[-1,1],[1,-1],[-1,-1]]){
      const next={x:point.x+dx*cell,z:point.z+dz*cell};
      if(Math.abs(next.x)>half||Math.abs(next.z)>half||!canCross(point,next,crossings))continue;
      const id=index+dx+dz*side;
      neighbors.push([id,(dx&&dz?Math.SQRT2:1)*Math.max(costs[index],costs[id])]);
    }
    return neighbors;
  });
  return (from,to)=>{
    const start=indexAt(from), goal=indexAt(to);
    const distance=(id)=>Math.hypot(points[id].x-points[goal].x,points[id].z-points[goal].z)/cell;
    const open=new Set([start]), parents=new Map(), scores=new Map([[start,0]]);
    while(open.size){
      let current,best=Infinity;
      for(const id of open){
        const score=scores.get(id)+distance(id);
        if(score<best){best=score;current=id;}
      }
      if(current===goal){
        const path=[to];
        for(let id=goal;id!==start;id=parents.get(id))path.push(points[id]);
        return path.reverse();
      }
      open.delete(current);
      for(const [next,cost] of links[current]){
        const score=scores.get(current)+cost;
        if(score>=(scores.get(next)??Infinity))continue;
        parents.set(next,current);
        scores.set(next,score);
        open.add(next);
      }
    }
    return [];
  };
}
