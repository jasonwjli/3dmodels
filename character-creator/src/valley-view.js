import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone} from 'three/addons/utils/SkeletonUtils.js';
import {characters} from './characters.js';
import {fitWardrobe,outfits,wardrobeBody} from './outfits.js';
import {fitAccessories,restoreAccessories} from './accessories.js';
import {fitHeels} from './heels.js';
import {modelUrl} from './model-url.js';
import {inspectMap} from './valley-inspection.js';
import {buildingKinds,valleyPropStyle} from './valley-buildings.js';
import {addDetailedProp,valleyPropMaterials} from './valley-prop-detail.js';
import {restTransitionSeconds} from './valley-sim.js';
import {adaptiveResolution,collectMaterials,createModelPool,residentDetail,residentReleaseDelay} from './valley-performance.js';
import {createValleySky} from './valley-sky.js';
import {createValleyStorm} from './valley-storm.js';
import {createValleyVegetationView} from './valley-vegetation-view.js';
import {createPrecipitationView} from './valley-precipitation-view.js';
import {bridges,campTents,surface,terrainHeight,valleyRandom as random,waterLevel,wishTree,worldSize} from './valley-terrain.js';
const material=(color)=>new T.MeshStandardMaterial({color,roughness:.89,flatShading:true});

function modelResources(root){
  const geometry=new Set(), materials=new Set(), skeletons=new Set();
  root.traverse(object=>{
    if(object.geometry?.isBufferGeometry)geometry.add(object.geometry);
    collectMaterials(object.material,materials);
    if(typeof object.skeleton?.dispose==='function')skeletons.add(object.skeleton);
  });
  return {geometry,materials,skeletons};
}

function disposeResidentModel(root,shared){
  const {geometry,materials,skeletons}=modelResources(root);
  for(const item of geometry)if(!shared?.geometry.has(item))item.dispose();
  for(const item of skeletons)item.dispose();
  for(const item of materials)if(!shared?.materials.has(item))item.dispose();
  // Outfit and footwear instances use module-owned fabric textures. GLB images belong to the model pool.
  if(shared)return;
  const textures=new Set(), images=new Set();
  for(const item of materials){
    for(const value of Object.values(item))if(value?.isTexture)textures.add(value);
  }
  for(const texture of textures){
    if(texture.image)images.add(texture.image);
    texture.dispose();
  }
  for(const image of images)if(typeof image.close==='function')image.close();
}

function residentProxy(geometry,design){
  const root=new T.Group();
  const skin=material(0xc4a675), top=material(0x62745c), bottom=material(0x363f3b);
  const place=(shape,finish,x,y,z)=>{
    const piece=new T.Mesh(shape,finish);
    piece.position.set(x,y,z);
    root.add(piece);
    return piece;
  };
  place(geometry.head,skin,0,1.57,.035);
  place(geometry.body,top,0,1.15,0);
  const arms=[place(geometry.arm,top,-.235,1.13,0),place(geometry.arm,top,.235,1.13,0)];
  const legs=[place(geometry.leg,bottom,-.095,.43,0),place(geometry.leg,bottom,.095,.43,0)];
  root.scale.setScalar(design.height/1.75);
  return {root,
    dress({clothing}){
      top.color.set(outfits[clothing?.top]?.colors[0]??0x62745c);
      bottom.color.set(outfits[clothing?.bottom]?.colors[1]??0x363f3b);
    },
    pose(name,elapsed){
      const flat=['Lie down','Sleep','Get up','Swim breaststroke'].includes(name);
      root.rotation.x=flat?Math.PI/2:0;
      root.position.y=flat?.16:0;
      const running=name==='Run in place';
      const swing=running||name==='Walk in place'||name==='Swim breaststroke'?
        Math.sin(elapsed*(running?10:7))*(running?.55:.32):0;
      for(let i=0;i<2;i++){
        arms[i].rotation.x=(i?1:-1)*swing;
        legs[i].rotation.x=(i?-1:1)*swing;
      }
    },
    dispose(){skin.dispose();top.dispose();bottom.dispose();},
  };
}

function land(scene){
  const soil=new T.MeshStandardMaterial({vertexColors:true,roughness:.96});
  const meadow=new T.Color('#718448'), bank=new T.Color('#90754b'), rock=new T.Color('#757b66'), color=new T.Color();
  const tile=125;
  for(let cx=-500;cx<500;cx+=tile){
    for(let cz=-500;cz<500;cz+=tile){
      const geometry=new T.PlaneGeometry(tile,tile,28,28);
      geometry.rotateX(-Math.PI/2);
      const position=geometry.attributes.position;
      const colors=new Float32Array(position.count*3);
      for(let i=0;i<position.count;i++){
        const x=position.getX(i)+cx+tile/2,z=position.getZ(i)+cz+tile/2,y=terrainHeight(x,z);
        position.setY(i,y);
        const detail=Math.sin(x*.16+z*.11)*Math.cos(z*.19-x*.08)*.063;
        color.copy(meadow).lerp(y<3.5?bank:rock,y<3.5?.78:Math.min(.78,Math.max(0,(y-25)/95))).multiplyScalar(1+detail);
        color.toArray(colors,i*3);
      }
      geometry.setAttribute('color',new T.BufferAttribute(colors,3));
      geometry.computeVertexNormals();
      const mesh=new T.Mesh(geometry,soil);
      mesh.position.set(cx+tile/2,0,cz+tile/2);
      mesh.userData.mapLabel='Terrain';
      scene.add(mesh);
    }
  }
  return soil;
}

function props(scene,includeBase=true,onChange=()=>{},fadeMapEdge){
  const palette=valleyPropMaterials();
  const {timber,wood,canvas,canvasDark,canvasEdge,stone,stoneDark,moss,darkWood,iron,ribbon}=palette;
  const shared=new Set(Object.values(palette));
  if(fadeMapEdge)for(const finish of shared)fadeMapEdge(finish);
  function feature(label){
    const group=new T.Group();
    group.userData.mapLabel=label;
    scene.add(group);
    return group;
  }
  function parts(group){
    return (geometry,appearance,x,y,z)=>{
      const item=new T.Mesh(geometry,appearance);
      item.position.set(x,y,z);
      group.add(item);
      return item;
    };
  }

  function addWell(site,mesh){
    // Keep the approach point beside the well so residents stop outside the stonework.
    const x=site.x+1.7,z=site.z-1.05,y=terrainHeight(x,z);
    const masonry=[stoneDark,stone,moss];
    const brick=new T.BoxGeometry(.43,.24,.25);
    for(let row=0;row<3;row++){
      for(let i=0;i<12;i++){
        const angle=(i+row*.5)*Math.PI/6;
        const block=mesh(brick,masonry[(i+Math.floor(i/3)+row)%masonry.length],
          x+.81*Math.sin(angle),y+.1+row*.24,z+.81*Math.cos(angle));
        block.rotation.y=angle;
      }
    }
    mesh(new T.CylinderGeometry(.64,.64,.62,24,1,true).scale(-1,1,1),stoneDark,x,y+.31,z);
    mesh(new T.RingGeometry(.63,1,24).rotateX(-Math.PI/2),masonry[1],x,y+.71,z);
    mesh(new T.CircleGeometry(.63,24).rotateX(-Math.PI/2),palette.springWater,x,y+.44,z);

    for(const side of [-1,1]){
      mesh(new T.BoxGeometry(.18,2.66,.19),timber,x+side*1.04,y+1.31,z);
      const panel=mesh(new T.BoxGeometry(2.82,.13,1.39),darkWood,x,y+2.63,z+side*.56);
      panel.rotation.x=side*.55;
      for(let row=1;row<=3;row++){
        const run=row*.27;
        mesh(new T.BoxGeometry(2.85,.035,.05),wood,x,y+3.03-run*Math.tan(.55),z+side*run);
      }
    }
    mesh(new T.BoxGeometry(2.88,.13,.2),timber,x,y+2.99,z);
    mesh(new T.CylinderGeometry(.09,.09,2.38,10).rotateZ(Math.PI/2),wood,x,y+1.95,z);
    mesh(new T.CylinderGeometry(.018,.018,.77,7),canvas,x,y+1.53,z);
    mesh(new T.CylinderGeometry(.21,.15,.29,12,1,true),
      new T.MeshStandardMaterial({color:0x765039,side:T.DoubleSide}),x,y+.97,z);
    mesh(new T.CylinderGeometry(.22,.22,.05,12),masonry[0],x,y+.91,z);
    mesh(new T.TorusGeometry(.155,.016,6,12,Math.PI),masonry[0],x,y+1.07,z);
  }
  function addBridge(bridge,mesh){
    const board=new T.BoxGeometry(1.93,.25,12);
    const beam=new T.BoxGeometry(54,.38,.42);
    mesh(beam,timber,bridge.x,1.75,bridge.z-3.5);
    mesh(beam,timber,bridge.x,1.75,bridge.z+3.5);
    for(let offset=-26;offset<=26;offset+=2){
      mesh(board,offset%6?wood:timber,bridge.x+offset,1.97,bridge.z);
    }
    const upright=new T.BoxGeometry(.29,1.15,.27);
    const fastener=new T.BoxGeometry(.34,.11,.32);
    for(const z of [bridge.z-5.7,bridge.z+5.7]){
      mesh(new T.BoxGeometry(54,.16,.22),wood,bridge.x,3,z);
      mesh(new T.BoxGeometry(54,.1,.14),timber,bridge.x,2.56,z);
      for(let offset=-25;offset<=25;offset+=5){
        mesh(upright,timber,bridge.x+offset,2.55,z);
        mesh(fastener,iron,bridge.x+offset,2.13,z);
      }
    }
  }
  function addTent(site,mesh){
    const {x,z}=site,y=terrainHeight(x,z), width=1.73,height=2.48,depth=3.55;
    const roofWidth=Math.hypot(width,height),angle=Math.atan2(height,width);
    const panel=new T.BoxGeometry(roofWidth,.07,depth);
    const seam=new T.BoxGeometry(roofWidth,.055,.07);
    for(const side of [-1,1]){
      mesh(panel,side===1?canvas:canvasDark,x+side*width/2,y+height/2,z).rotation.z=-side*angle;
      for(const edge of [-1,1])mesh(seam,canvasEdge,x+side*width/2,y+height/2+.04,z+edge*depth/2).rotation.z=-side*angle;
    }
    const triangle=new T.Shape().moveTo(-width,0).lineTo(width,0).lineTo(0,height).closePath();
    mesh(new T.ShapeGeometry(triangle).rotateY(Math.PI),canvasDark,x,y,z-depth/2);
    for(const side of [-1,1]){
      const flap=new T.Shape().moveTo(0,0).lineTo(side*width,0).lineTo(0,height).lineTo(side*.48,.18).closePath();
      mesh(new T.ShapeGeometry(flap),side<0?canvas:canvasEdge,x,y,z+depth/2);
    }
    mesh(new T.ShapeGeometry(triangle),darkWood,x,y,z+depth*.32);
    mesh(new T.CylinderGeometry(.052,.052,height,8),wood,x,y+height/2,z+depth/2);
    mesh(new T.BoxGeometry(.76,.065,.47),timber,x+.02,y+.03,z+depth/2+.1);
  }
  const leaves=palette.ribbon.clone(), accents=palette.leafLight.clone();
  leaves.color.setHex(0xc98866);
  accents.color.setHex(0xd8a17a);
  shared.add(leaves).add(accents);
  function addWishTree(site,mesh){
    const y=terrainHeight(site.x,site.z);
    mesh(new T.CylinderGeometry(.62,.98,7,11),timber,site.x,y+3.5,site.z);
    for(const [dx,dy,dz,size] of [[0,7,0,4.8],[-3,7.7,1,3.2],[3,8,-1,3.4],[0,10.1,-1,3.3]]){
      mesh(new T.IcosahedronGeometry(size,2),dx===0?leaves:accents,site.x+dx,y+dy,site.z+dz);
    }
    for(let i=0;i<11;i++){
      const angle=i*2.39,extent=1.72+i%4*.51;
      const strip=mesh(new T.BoxGeometry(.135,.46+i%3*.2,.028),i%3?canvasEdge:ribbon,
        site.x+Math.cos(angle)*extent,y+2.95+i%2*.68,site.z+Math.sin(angle)*extent);
      strip.rotation.set(.13*Math.sin(i),angle,.12*Math.cos(i));
    }
    for(let i=0;i<5;i++){
      const angle=i*Math.PI*2/5;
      mesh(new T.DodecahedronGeometry(.49),i%2?stone:moss,site.x+Math.cos(angle)*1.12,y+.15,
        site.z+Math.sin(angle)*1.12).scale.set(1.5,.55,.8);
    }
  }
  if(includeBase){
    for(const bridge of bridges)addBridge(bridge,parts(feature('Bridge')));
    for(const tent of campTents)addTent(tent,parts(feature('Camp Tent')));
    addWishTree(wishTree,parts(feature('Wish Tree')));
  }
  const markers=new Map();
  function removeSite(id){
    const marker=markers.get(id);
    if(!marker)return;
    markers.delete(id);
    marker.group.removeFromParent();
    onChange();
    const resources=new Set();
    for(const child of marker.group.children){
      resources.add(child.geometry);
      if(!shared.has(child.material))resources.add(child.material);
    }
    for(const resource of resources)resource.dispose();
  }
  const addSite=(site)=>{
    const previous=markers.get(site.id);
    if(site.id==='tree'||site.id==='camp')return;
    const style=valleyPropStyle(site);
    if(previous&&previous.style===style)return previous.group;
    removeSite(site.id);
    const group=feature(site.label);
    group.userData.mapSiteId=site.id;
    markers.set(site.id,{style,group});
    onChange();
    const mesh=parts(group);
    if(style==='well'){
      addWell(site,mesh);
    }else if(style==='bridge'){
      addBridge(site,mesh);
    }else if(style==='tent'){
      addTent(site,mesh);
    }else if(style==='wish-tree'){
      addWishTree(site,mesh);
    }else addDetailedProp(style,site,mesh,palette);
    return group;
  };
  return {addSite,removeSite};
}

function buildThumbnails(renderer){
  const size=128;
  const scene=new T.Scene();
  scene.background=new T.Color(0x32453b);
  scene.add(new T.HemisphereLight(0xe7f2ff,0x596041,2.25));
  const sun=new T.DirectionalLight(0xffe4c6,2.6);
  sun.position.set(-40,65,50);
  scene.add(sun);
  const {addSite,removeSite}=props(scene,false);
  const camera=new T.PerspectiveCamera(34,1,.1,300);
  const target=new T.WebGLRenderTarget(size,size);
  target.texture.colorSpace=T.SRGBColorSpace;
  const pixels=new Uint8Array(size*size*4), cache=new Map();
  return build=>{
    const style=valleyPropStyle(build);
    if(!cache.has(style)){
      const id='thumbnail:'+style;
      const visible=addSite({id,blueprintId:build.id,type:build.type,kind:buildingKinds[build.type],
        label:build.label,x:0,z:0});
      const bounds=new T.Box3().setFromObject(visible).getBoundingSphere(new T.Sphere());
      const distance=bounds.radius/Math.sin(T.MathUtils.degToRad(camera.fov/2))*1.13;
      camera.position.set(.8,.58,1).normalize().multiplyScalar(distance).add(bounds.center);
      camera.lookAt(bounds.center);
      const original=renderer.getRenderTarget();
      try{
        renderer.setRenderTarget(target);
        renderer.render(scene,camera);
        renderer.readRenderTargetPixels(target,0,0,size,size,pixels);
      }finally{
        renderer.setRenderTarget(original);
        removeSite(id);
      }
      const data=new Uint8ClampedArray(pixels.length);
      for(let y=0;y<size;y++){
        const from=(size-1-y)*size*4;
        data.set(pixels.subarray(from,from+size*4),y*size*4);
      }
      cache.set(style,new ImageData(data,size,size));
      if(cache.size>24)cache.delete(cache.keys().next().value);
    }
    const canvas=document.createElement('canvas');
    canvas.width=canvas.height=size;
    canvas.setAttribute('aria-hidden','true');
    canvas.getContext('2d').putImageData(cache.get(style),0,0);
    return canvas;
  };
}

export function createValleyView(host,onAssetError,onThunder){
  const renderer=new T.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
  const resolution=adaptiveResolution(devicePixelRatio,matchMedia('(pointer: coarse) and (max-width: 1100px)').matches);
  renderer.setPixelRatio(resolution.ratio);
  renderer.outputColorSpace=T.SRGBColorSpace;
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.18;
  const speechLayer=document.createElement('div');
  speechLayer.className='valley-speech';
  speechLayer.setAttribute('aria-hidden','true');
  host.append(renderer.domElement,speechLayer);
  const scene=new T.Scene();
  scene.background=new T.Color('#172438');
  scene.fog=new T.FogExp2('#9baea5',.0014);
  const camera=new T.PerspectiveCamera(46,1,.2,1800);
  camera.position.set(-265,235,385);
  const orbit=new OrbitControls(camera,renderer.domElement);
  orbit.enableDamping=true;
  orbit.minDistance=4;
  orbit.maxDistance=860;
  orbit.maxPolarAngle=Math.PI*.48;
  orbit.target.set(0,8,-35);
  orbit.update();
  const light=new T.HemisphereLight(0xdbe7fb,0x535846,2.15);
  const sun=new T.DirectionalLight(0xffe2ba,3);
  sun.position.set(-170,230,120);
  scene.add(light,sun);
  const {updateSky,fadeMapEdge}=createValleySky(scene), storm=createValleyStorm(random(9465));
  const ground=land(scene);
  fadeMapEdge(ground);
  const plants=createValleyVegetationView(scene,fadeMapEdge);
  let dirty=true, lastRender=0, lastSelection, lastClimate;
  const invalidate=()=>{dirty=true;};
  const propsView=props(scene,true,invalidate,fadeMapEdge);
  orbit.addEventListener('change',invalidate);
  let thumbnail;

  const waterMaterial=new T.MeshPhongMaterial({color:0x568b86,shininess:105,specular:0x8bc8d9});
  const waves={value:0};
  waterMaterial.onBeforeCompile=shader=>{
    shader.uniforms.waveTime=waves;
    shader.vertexShader='uniform float waveTime; varying vec2 waterPosition;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\nwaterPosition=position.xz; transformed.y+=.045*sin(position.x*.36+position.z*.16+waveTime);');
    shader.fragmentShader='uniform float waveTime; varying vec2 waterPosition;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>','#include <color_fragment>\nfloat waves=sin(waterPosition.x*.54+waterPosition.y*.27+waveTime)+sin(waterPosition.x*.21-waterPosition.y*.44+waveTime*1.8); diffuseColor.rgb*=.92+.06*waves;');
  };
  fadeMapEdge(waterMaterial);
  const waterGeometry=new T.PlaneGeometry(worldSize,worldSize,92,92);
  waterGeometry.rotateX(-Math.PI/2);
  const water=new T.Mesh(waterGeometry,waterMaterial);
  water.position.y=waterLevel;
  water.userData.mapLabel='Water';
  scene.add(water);

  const precipitation=createPrecipitationView(scene);

  const loader=new GLTFLoader(), residents=new Map();
  const models=createModelPool(async file=>{
    const data=await loader.loadAsync(modelUrl(file).href);
    return {root:data.scene,shared:modelResources(data.scene),clips:new Map(data.animations.map(clip=>[clip.name,clip]))};
  },data=>disposeResidentModel(data.root));
  const proxyGeometry={head:new T.IcosahedronGeometry(.14),body:new T.CylinderGeometry(.19,.14,.51,5),
    arm:new T.CapsuleGeometry(.063,.37,2,4),leg:new T.CapsuleGeometry(.079,.56,2,4)};
  const selectGeometry=new T.RingGeometry(.56,.67,32).rotateX(-Math.PI/2);
  const selectedRing=new T.Mesh(selectGeometry,new T.MeshBasicMaterial({color:0xf9d38b,side:T.DoubleSide}));
  scene.add(selectedRing);
  const temporary=new T.Vector3(), previousTarget=new T.Vector3(), followOffset=new T.Vector3();
  const speechPoint=new T.Vector3(), speechBubbles=new Map();
  let focusId=null, close=false;
  let crossings=bridges;
  new ResizeObserver(()=>{
    const {clientWidth:width,clientHeight:height}=host;
    if(!width||!height)return;
    renderer.setSize(width,height);
    camera.aspect=width/height;
    camera.updateProjectionMatrix();
    invalidate();
  }).observe(host);

  function addResident(actor){
    const group=new T.Group();
    group.userData.mapLabel=actor.name;
    const design=characters[actor.character]??characters.field;
    const proxy=residentProxy(proxyGeometry,design);
    proxy.dress(actor.outfit);
    group.add(proxy.root);
    scene.add(group);
    residents.set(actor.id,{group,proxy,design,height:design.height});
    invalidate();
  }

  function loadResident(actor,visual){
    const {design,group}=visual;
    const lease=models.acquire(design.file);
    visual.lease=lease;
    lease.ready.then(data=>{
      if(visual.lease!==lease)return;
      const root=clone(data.root);
      visual.root=root;
      visual.shared=data.shared;
      const body=wardrobeBody(root);
      if(body)body.geometry=body.geometry.clone();
      root.traverse(object=>{
        if(object.isBone&&/^(?:mixamorig[:_.-]?)?head$/i.test(object.name))visual.head=object;
      });
      const wardrobe=fitWardrobe(root,design);
      const accessories=fitAccessories(root,design);
      const heels=fitHeels(root,design);
      visual.dress=(outfit)=>{
        wardrobe(outfit.clothing);
        accessories(restoreAccessories(outfit.accessories));
        heels.select(outfit.clothing?.footwear);
      };
      visual.dress(actor.outfit);
      visual.heels=heels;
      visual.mixer=new T.AnimationMixer(root);
      visual.clips=data.clips;
      group.add(root);
      invalidate();
    }).catch(error=>{
      if(visual.lease!==lease)return;
      releaseResident(visual);
      visual.retryAt=performance.now()+30000;
      if(!visual.reportedFailure)onAssetError(actor,error);
      visual.reportedFailure=true;
    });
  }

  function releaseResident(visual){
    if(visual.root){
      visual.mixer?.stopAllAction();
      visual.mixer?.uncacheRoot(visual.root);
      visual.root.removeFromParent();
      disposeResidentModel(visual.root,visual.shared);
    }
    visual.lease?.release();
    for(const key of ['lease','root','shared','head','dress','heels','mixer','clips','name','action','elapsed'])delete visual[key];
    visual.proxy.root.visible=true;
    invalidate();
  }

  const ray=new T.Raycaster(), pointer=new T.Vector2();
  function aimRay(clientX,clientY){
    const bounds=renderer.domElement.getBoundingClientRect();
    if(clientX<bounds.left||clientX>bounds.right||clientY<bounds.top||clientY>bounds.bottom)return false;
    pointer.set((clientX-bounds.left)/bounds.width*2-1,1-(clientY-bounds.top)/bounds.height*2);
    scene.updateMatrixWorld();
    camera.updateMatrixWorld();
    ray.setFromCamera(pointer,camera);
    return true;
  }

  function pick(clientX,clientY){
    return aimRay(clientX,clientY)?inspectMap(ray,scene):null;
  }

  function placementPoint(clientX,clientY){
    if(!aimRay(clientX,clientY))return null;
    const surfaces=scene.children.filter(object=>object===water||object.userData.mapLabel==='Terrain');
    return ray.intersectObjects(surfaces,false)[0]?.point??null;
  }

  function setFocus(actor,possessed=false){
    invalidate();
    focusId=actor?.id??null;
    close=possessed;
    followOffset.set(0,0,0);
    orbit.enablePan=!focusId;
    if(!actor){
      orbit.target.set(0,8,-35);
      camera.position.set(-265,235,385);
    }else{
      const y=surface(actor.x,actor.z,crossings).y;
      orbit.target.set(actor.x,y+1,actor.z);
      if(possessed){
        camera.position.set(actor.x-Math.sin(actor.yaw)*6,y+3.5,actor.z-Math.cos(actor.yaw)*6);
      }else camera.position.set(actor.x-13,y+12,actor.z+16);
    }
    previousTarget.copy(orbit.target);
    orbit.update();
  }

  function jumpTo(point){
    invalidate();
    focusId=null;
    close=false;
    followOffset.set(0,0,0);
    orbit.enablePan=true;
    const {x,z}=point;
    const {y}=surface(x,z,crossings);
    orbit.target.set(x,y+1,z);
    camera.position.set(x-46,y+36,z+58);
    previousTarget.copy(orbit.target);
    orbit.update();
  }

  const orbitOffset=new T.Vector3(), orbitAngles=new T.Spherical();
  function orbitBy({x,y},dt){
    if((!x&&!y)||!dt)return;
    orbitOffset.subVectors(camera.position,orbit.target);
    orbitAngles.setFromVector3(orbitOffset);
    orbitAngles.theta-=x*2.6*dt;
    orbitAngles.phi=T.MathUtils.clamp(orbitAngles.phi-y*1.35*dt,orbit.minPolarAngle,orbit.maxPolarAngle);
    camera.position.copy(orbitOffset.setFromSpherical(orbitAngles.makeSafe())).add(orbit.target);
  }

  function heading(){
    return Math.atan2(camera.position.x-orbit.target.x,camera.position.z-orbit.target.z);
  }

  function panBy({x,z},dt){
    if(close||(!x&&!z)||!dt)return;
    const distance=camera.position.distanceTo(orbit.target);
    const speed=T.MathUtils.clamp(distance*.55,6,220);
    let dx=x*speed*dt,dz=z*speed*dt;
    if(focusId){
      temporary.set(followOffset.x+dx,0,followOffset.z+dz).clampLength(0,Math.min(12,distance*.35));
      dx=temporary.x-followOffset.x;
      dz=temporary.z-followOffset.z;
      followOffset.copy(temporary);
    }else{
      const limit=worldSize/2;
      dx=T.MathUtils.clamp(orbit.target.x+dx,-limit,limit)-orbit.target.x;
      dz=T.MathUtils.clamp(orbit.target.z+dz,-limit,limit)-orbit.target.z;
    }
    camera.position.x+=dx;
    camera.position.z+=dz;
    orbit.target.x+=dx;
    orbit.target.z+=dz;
    if(focusId)previousTarget.copy(orbit.target);
  }

  function renderSpeech(lines,elapsed){
    if(!lines.length&&!speechBubbles.size)return;
    const active=new Set(lines.map(line=>line.speaker));
    for(const [speaker,bubble] of speechBubbles){
      if(active.has(speaker))continue;
      bubble.element.remove();
      speechBubbles.delete(speaker);
    }
    const width=host.clientWidth,height=host.clientHeight,visible=[];
    for(const line of lines.sort((a,b)=>b.timestamp-a.timestamp)){
      const visual=residents.get(line.speaker);
      if(!visual||!width||!height)continue;
      let bubble=speechBubbles.get(line.speaker);
      if(!bubble){
        const element=document.createElement('p');
        element.className='valley-speech-bubble';
        element.dir='auto';
        speechLayer.append(element);
        bubble={element};
        speechBubbles.set(line.speaker,bubble);
      }
      if(visual.head&&visual.root.visible)visual.head.getWorldPosition(speechPoint).y+=.36;
      else speechPoint.copy(visual.group.position).y+=visual.height+.22;
      speechPoint.project(camera);
      const {x,y,z}=speechPoint;
      if(z< -1||z>=1||Math.abs(x)>1||Math.abs(y)>1){bubble.element.hidden=true;continue;}
      bubble.element.hidden=false;
      if(bubble.id!==line.id||bubble.viewportWidth!==width){
        bubble.id=line.id;
        bubble.viewportWidth=width;
        bubble.element.textContent=line.text;
        bubble.width=bubble.element.offsetWidth;
        bubble.height=bubble.element.offsetHeight;
      }
      const center=T.MathUtils.clamp((1+x)*width/2,bubble.width/2+6,width-bubble.width/2-6);
      const bottom=Math.round(T.MathUtils.clamp((1-y)*height/2,bubble.height+6,height-10));
      const left=Math.round(center-bubble.width/2),top=bottom-bubble.height;
      const right=left+bubble.width;
      if(visible.some(box=>left<box.right+5&&right+5>box.left&&top<box.bottom+7&&bottom+7>box.top)){
        bubble.element.hidden=true;
        continue;
      }
      visible.push({left,right,top,bottom});
      bubble.element.style.transform='translate3d('+left+'px,'+top+'px,0)';
      bubble.element.style.setProperty('--speech-tail',T.MathUtils.clamp((1+x)*width/2-left,10,bubble.width-10)+'px');
      bubble.element.style.opacity=String(Math.min(1,(line.expiresAt-elapsed)/.65));
    }
  }

  const frustum=new T.Frustum(), projection=new T.Matrix4(), actorBounds=new T.Sphere(new T.Vector3(),2);

  function render(dt,state,poses,climate,selected,speech=[]){
    const now=performance.now();
    orbit.update(dt);
    if(dt&&resolution.sample(lastRender?now-lastRender:0))renderer.setPixelRatio(resolution.ratio);
    if(!dt)resolution.sample(0);
    const climateStamp=[climate.light,climate.label,climate.precipitation,climate.wind,climate.gusts,climate.windX,climate.windZ,
      climate.cloud,climate.season,climate.hour,climate.sunrise,climate.sunset,climate.latitude].join('/');
    const due=plants.releaseDue(now)||[...residents.values()].some(visual=>visual.releaseAt<=now||visual.retryAt<=now);
    if(!dt&&!dirty&&!due&&selected===lastSelection&&climateStamp===lastClimate)return;
    lastRender=now;
    lastSelection=selected;
    lastClimate=climateStamp;
    dirty=false;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const weather=storm(dt,climate.storm);
    if(weather.thunder)onThunder?.();
    scene.fog.density=climate.fog?.009:climate.rain?.0021+Math.min(.003,climate.precipitation*.00017):.0014;
    const seasonal={Spring:['#ffffe6','#6d944e'],Summer:['#f3f9dc','#637d45'],Fall:['#ead1a2','#aa7f3b'],Winter:['#e4ebe3','#7b8471']}[climate.season];
    ground.color.set(seasonal[0]);
    plants.leaf.color.set(seasonal[1]);
    plants.low.color.set(seasonal[1]);
    plants.clock.value+=dt*(1.4+Math.min(3,climate.wind*.045));
    const windSpeed=climate.wind+(climate.gusts-climate.wind)*(.5+.5*Math.sin(plants.clock.value*.7));
    const wind=Math.min(.19,windSpeed*.0025);
    plants.wind.value.set(climate.windX*wind,climate.windZ*wind);
    waves.value+=dt*(1.6+wind*8);
    for(const actor of state.residents){
      const visual=residents.get(actor.id);
      if(!visual)continue;
      const ground=surface(actor.x,actor.z,crossings);
      visual.group.position.set(actor.x,ground.y-(ground.swim?.38:0),actor.z);
      visual.group.rotation.y=actor.yaw;
      const name=poses.get(actor.id)??actor.restPose?.clip??(ground.swim?'Tread water':'Idle');
      actorBounds.center.copy(visual.group.position).y+=.9;
      const focused=focusId===actor.id;
      const inFrame=focused||frustum.intersectsSphere(actorBounds);
      const distance=camera.position.distanceTo(actorBounds.center);
      const detailed=inFrame&&residentDetail(distance,focused,visual.detailed);
      visual.detailed=detailed;
      if(detailed){
        delete visual.releaseAt;
        if(!visual.lease&&!(now<visual.retryAt)){
          delete visual.retryAt;
          loadResident(actor,visual);
        }
      }else if(visual.lease){
        visual.releaseAt??=now+residentReleaseDelay;
        if(now>=visual.releaseAt){
          releaseResident(visual);
          delete visual.releaseAt;
        }
      }else if(now>=visual.retryAt)delete visual.retryAt;
      const showModel=detailed&&Boolean(visual.root&&visual.mixer);
      if(visual.root)visual.root.visible=showModel;
      visual.proxy.root.visible=inFrame&&!showModel;
      if(visual.proxy.root.visible)visual.proxy.pose(name,state.elapsed);
      if(visual.mixer){
        visual.elapsed=(visual.elapsed??0)+dt;
        if(visual.name!==name){
          const clip=visual.clips.get(name)??visual.clips.get('Idle');
          const action=clip&&visual.mixer.clipAction(clip);
          if(action!==visual.action){
            visual.action?.fadeOut(.23);
            if(action){
              action.reset();
              const nominal=restTransitionSeconds[clip.name];
              action.setLoop(nominal?T.LoopOnce:T.LoopRepeat,nominal?1:Infinity);
              action.clampWhenFinished=Boolean(nominal);
              if(nominal){
                action.setEffectiveTimeScale(clip.duration/nominal);
                action.time=clip.duration*T.MathUtils.clamp(1-(actor.restPose?.remaining??nominal)/nominal,0,1);
              }
              action.fadeIn(.23).play();
            }
            visual.action=action;
          }
          visual.name=name;
        }
        if(showModel&&(focused||distance<24||visual.elapsed>=1/24||!dt)){
          visual.heels.restore();
          visual.mixer.update(visual.elapsed);
          visual.heels.apply(actor.outfit.clothing?.footwear==='heels');
          visual.elapsed=0;
        }else if(!showModel&&visual.elapsed>=.2){
          visual.heels.restore();
          visual.mixer.update(visual.elapsed);
          visual.elapsed=0;
        }
      }
      if(focusId===actor.id){
        temporary.copy(visual.group.position).add(followOffset);
        temporary.y+=close?1.38:1.1;
        camera.position.addScaledVector(previousTarget,-1).add(temporary);
        orbit.target.copy(temporary);
        previousTarget.copy(temporary);
      }
    }
    selectedRing.visible=Boolean(selected);
    if(selected)selectedRing.position.set(selected.x,surface(selected.x,selected.z,crossings).y+.05,selected.z);
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    plants.update(camera.position,frustum,now);
    precipitation.update(climate,camera.position,dt,windSpeed,renderer.domElement.height/2,resolution.reduced);
    updateSky(climate,camera,light,sun,weather.flash);
    renderer.render(scene,camera);
    renderSpeech(speech,state.elapsed);
    return true;
  }

  return {addResident,render,setFocus,jumpTo,pick,placementPoint,orbitBy,panBy,heading,
    addSite:propsView.addSite,removeSite:propsView.removeSite,
    buildingThumbnail:build=>(thumbnail??=buildThumbnails(renderer))(build),
    setCrossings:next=>{crossings=next;invalidate();},
    dress:actor=>{
      const visual=residents.get(actor.id);
      visual?.proxy.dress(actor.outfit);
      visual?.dress?.(actor.outfit);
      invalidate();
    },
    stats:()=>({loadedModels:models.size,detailedResidents:[...residents.values()].filter(visual=>visual.root?.visible).length,
      calls:renderer.info.render.calls,triangles:renderer.info.render.triangles,pixelRatio:renderer.getPixelRatio(),
      geometries:renderer.info.memory.geometries,textures:renderer.info.memory.textures,
      ...plants.stats(),precipitationParticles:precipitation.count()})};
}
