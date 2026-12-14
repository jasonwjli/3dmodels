import * as T from 'three';
import {valleyRandom} from './valley-terrain.js';

const limit=900;
const vertexShader=`
  uniform vec2 drift,wind;
  uniform float fallOffset,fallSpeed,pixelScale,flakeSize;
  attribute vec3 seed;
  #include <fog_pars_vertex>
  void main(){
    vec3 p=vec3(mod(seed.x+drift.x+30.,60.)-30.,mod(seed.y-fallOffset,30.),mod(seed.z+drift.y+30.,60.)-30.);
    p+=vec3(wind.x,-fallSpeed,wind.y)*(position.x*.015);
    vec4 mvPosition=modelViewMatrix*vec4(p,1.);
    gl_Position=projectionMatrix*mvPosition;
    gl_PointSize=clamp(pixelScale*flakeSize/max(-mvPosition.z,.1),1.,32.);
    #include <fog_vertex>
  }`;

export function createPrecipitationView(scene){
  const random=valleyRandom(912), seeds=new Float32Array(limit*3);
  for(let i=0;i<seeds.length;i+=3){
    seeds[i]=(random()-.5)*60;
    seeds[i+1]=random()*30;
    seeds[i+2]=(random()-.5)*60;
  }
  const geometry=new T.InstancedBufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute([0,0,0,1,0,0],3));
  geometry.setAttribute('seed',new T.InstancedBufferAttribute(seeds,3));
  const motion={drift:{value:new T.Vector2()},wind:{value:new T.Vector2()},fallOffset:{value:0},
    fallSpeed:{value:0},pixelScale:{value:1},flakeSize:{value:.21}};
  function finish(color,flakes){
    return new T.ShaderMaterial({vertexShader,transparent:true,depthWrite:false,fog:true,
      uniforms:{...T.UniformsUtils.clone(T.UniformsLib.fog),...motion,color:{value:new T.Color(color)},opacity:{value:.68}},
      fragmentShader:`uniform vec3 color; uniform float opacity;
        #include <fog_pars_fragment>
        void main(){
          ${flakes?'float alpha=1.-smoothstep(.28,.5,length(gl_PointCoord-vec2(.5)));':'float alpha=1.;'}
          gl_FragColor=vec4(color,opacity*alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
  }
  const rain=new T.LineSegments(geometry,finish(0xc4dfed,false));
  const snow=new T.Points(geometry,finish(0xf4f5ff,true));
  rain.frustumCulled=snow.frustumCulled=false;
  const group=new T.Group();
  group.add(rain,snow);
  scene.add(group);
  return {update(climate,camera,dt,windSpeed,halfBufferHeight,reduced){
    group.visible=climate.rain;
    if(!group.visible)return;
    const flakes=climate.snow||climate.hail;
    rain.visible=!flakes;
    snow.visible=flakes;
    geometry.setDrawRange(0,flakes?1:2);
    const count=Math.min(limit,140+Math.round(Math.sqrt(climate.precipitation)*180));
    geometry.instanceCount=reduced?Math.ceil(count/2):count;
    rain.material.uniforms.opacity.value=Math.min(.72,.24+climate.precipitation*.033);
    motion.flakeSize.value=climate.hail?.105:.21;
    motion.pixelScale.value=halfBufferHeight;
    const speed=windSpeed/3.6*(climate.snow?.9:.68);
    motion.wind.value.set(climate.windX*speed,climate.windZ*speed);
    motion.drift.value.addScaledVector(motion.wind.value,dt);
    motion.drift.value.x%=60;
    motion.drift.value.y%=60;
    motion.fallSpeed.value=climate.snow?2.2:climate.hail?19:13+Math.min(9,climate.precipitation*.35);
    motion.fallOffset.value=(motion.fallOffset.value+motion.fallSpeed.value*dt)%30;
    group.position.set(camera.x,camera.y-13,camera.z);
  },count:()=>group.visible?geometry.instanceCount:0};
}
