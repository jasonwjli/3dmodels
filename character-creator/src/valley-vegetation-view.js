import * as T from 'three';
import {valleyVegetation,worldSize} from './valley-terrain.js';

const tileSize=250, nearDistance=120, farDistance=160, releaseDelay=8000;

export function createValleyVegetationView(scene,fadeMapEdge){
  const material=color=>new T.MeshStandardMaterial({color,roughness:.89,flatShading:true});
  const leaf=material(0x637d45), low=material(0x798f56), conifer=material(0x486a53);
  const types={
    trunk:[new T.CylinderGeometry(.18,.27,4,7),material(0x806749),[1,1,1],2,'Tree','trees'],
    crown:[new T.IcosahedronGeometry(2.2,1),leaf,[1.12,1.42,1.06],4.3,'Tree','trees'],
    distantCrown:[new T.IcosahedronGeometry(2.2),leaf,[1.12,1.62,1.06],4.1,'Tree','trees'],
    pine:[new T.ConeGeometry(1.65,4.9,7),conifer,[1,1,1],6.4,'Tree','pines'],
    shrubs:[new T.IcosahedronGeometry(.5),low,[1.3,.42,1],.14,'Plant','plants'],
    distantShrubs:[new T.IcosahedronGeometry(.5),low,[1.3,.42,1],.14,'Plant','sparsePlants'],
    rocks:[new T.DodecahedronGeometry(1.2),material(0x9c9884),[1.7,.75,1.2],.4,'Rock','rocks'],
    flowers:[new T.IcosahedronGeometry(.21,1),material(0xc8a15a),[1,.8,1],.35,'Flower','flowers'],
  };
  const nearTypes=['trunk','crown','pine','shrubs','flowers','rocks'];
  const farTypes=['distantCrown','distantShrubs','rocks'];
  const tiles=new Map(), half=worldSize/2;
  const {trees,plants}=valleyVegetation();
  function bucket(point){
    const x=Math.floor((point.x+half)/tileSize)*tileSize-half;
    const z=Math.floor((point.z+half)/tileSize)*tileSize-half;
    const key=x+','+z;
    if(!tiles.has(key))tiles.set(key,{bounds:new T.Box3(new T.Vector3(x,Infinity,z),new T.Vector3(x+tileSize,-Infinity,z+tileSize)),
      trees:[],pines:[],plants:[],sparsePlants:[],rocks:[],flowers:[]});
    const tile=tiles.get(key);
    tile.bounds.min.y=Math.min(tile.bounds.min.y,point.y-2);
    tile.bounds.max.y=Math.max(tile.bounds.max.y,point.y+point.size*10);
    return tile;
  }
  trees.forEach((point,i)=>{
    const tile=bucket(point);
    tile.trees.push(point);
    if(i%3===0)tile.pines.push(point);
  });
  plants.forEach((point,i)=>{
    const tile=bucket(point);
    tile.plants.push(point);
    if(i%6===0)tile.sparsePlants.push(point);
    if(i%43===0)tile.rocks.push(point);
    if(i%17===0)tile.flowers.push(point);
  });

  const object=new T.Object3D(), color=new T.Color();
  function meshes(tile,names){
    const created=[];
    for(const name of names){
      const [geometry,finish,scale,offset,label,source]=types[name];
      const points=tile[source];
      if(!points.length)continue;
      const mesh=new T.InstancedMesh(geometry,finish,points.length);
      points.forEach((point,i)=>{
        object.position.set(point.x,point.y+offset*point.size,point.z);
        object.rotation.y=point.angle;
        object.scale.set(point.size*scale[0],point.size*scale[1],point.size*scale[2]);
        object.updateMatrix();
        mesh.setMatrixAt(i,object.matrix);
        mesh.setColorAt(i,color.setScalar(.74+point.tint*.45));
      });
      mesh.userData.mapLabel=label;
      mesh.computeBoundingSphere();
      mesh.boundingSphere.radius+=2;
      scene.add(mesh);
      created.push(mesh);
    }
    return created;
  }

  const wind={value:new T.Vector2()}, clock={value:0};
  for(const finish of [leaf,low,conifer])finish.onBeforeCompile=shader=>{
    shader.uniforms.valleyWind=wind;
    shader.uniforms.valleyWindTime=clock;
    shader.vertexShader='uniform vec2 valleyWind; uniform float valleyWindTime;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n#ifdef USE_INSTANCING\n'+
      'vec2 ax=instanceMatrix[0].xz, az=instanceMatrix[2].xz;\n'+
      'vec2 localWind=vec2(dot(ax,valleyWind)/max(dot(ax,ax),.01),dot(az,valleyWind)/max(dot(az,az),.01));\n'+
      'transformed.xz+=localWind*max(position.y+.24,0.)*(.68+.32*sin(valleyWindTime+dot(instanceMatrix[3].xz,vec2(.14,.17))));\n#endif');
  };

  if(fadeMapEdge){
    for(const finish of new Set(Object.values(types).map(([,finish])=>finish)))fadeMapEdge(finish);
  }

  let visibleNear=0, visibleFar=0, instances=0, triangles=0, nextExpiry=Infinity;
  return {leaf,low,wind,clock,
    releaseDue:now=>now>=nextExpiry,
    update(camera,frustum,now){
      visibleNear=visibleFar=instances=triangles=0;
      nextExpiry=Infinity;
      for(const tile of tiles.values()){
        tile.detailed=tile.bounds.distanceToPoint(camera)<(tile.detailed?farDistance:nearDistance);
        const inView=frustum.intersectsBox(tile.bounds);
        const close=inView&&tile.detailed, distant=inView&&!tile.detailed;
        if(close){
          tile.near??=meshes(tile,nearTypes);
          tile.used=now;
          visibleNear++;
        }else if(tile.near&&now-tile.used>=releaseDelay){
          for(const mesh of tile.near){mesh.removeFromParent();mesh.dispose();}
          delete tile.near;
        }else if(tile.near)nextExpiry=Math.min(nextExpiry,tile.used+releaseDelay);
        if(distant){
          tile.far??=meshes(tile,farTypes);
          visibleFar++;
        }
        for(const [list,visible] of [[tile.near,close],[tile.far,distant]]){
          if(!list)continue;
          for(const mesh of list){
            mesh.visible=visible;
            if(visible){
              instances+=mesh.count;
              triangles+=mesh.count*(mesh.geometry.index?.count??mesh.geometry.attributes.position.count)/3;
            }
          }
        }
      }
    },
    stats:()=>({nearVegetationTiles:visibleNear,farVegetationTiles:visibleFar,vegetationInstances:instances,vegetationTriangles:triangles}),
  };
}
