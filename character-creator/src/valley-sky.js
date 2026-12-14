import * as T from 'three';
import {valleySkyCycle} from './valley-climate.js';
import {valleyRandom,worldSize} from './valley-terrain.js';

const skyColorShader=`
  uniform vec3 horizon,zenith,sun,moon;
  uniform float sunPower,moonPower,phase,glow;
  vec3 valleySkyColor(vec3 ray){
    vec3 color=mix(horizon,zenith,pow(max(ray.y,0.),.55));
    float solar=max(0.,dot(ray,sun));
    color+=vec3(1.,.24,.055)*pow(solar,18.)*glow;
    float sunDisk=smoothstep(.99988,.99995,solar);
    color=mix(color,vec3(1.,.83,.48),sunDisk*sunPower);
    vec3 east=normalize(cross(vec3(0.,1.,0.),moon));
    vec2 uv=vec2(dot(ray,east),dot(ray,cross(moon,east)))/.012;
    float r=length(uv);
    float sphere=sqrt(max(0.,1.-r*r));
    float lit=smoothstep(-.045,.045,uv.x*sin(phase)-sphere*cos(phase));
    float disk=(1.-smoothstep(.87,1.,r))*step(.99,dot(ray,moon));
    float surface=.87+.13*sin(uv.x*7.+uv.y*4.)*sin(uv.y*9.);
    return mix(color,vec3(.76,.82,.84)*surface,lit*disk*moonPower);
  }
`;

export function createValleySky(scene){
  const group=new T.Group();
  const horizon=new T.Color(), zenith=new T.Color(), tint=new T.Color();
  const sun=new T.Vector3(), moon=new T.Vector3();
  const uniforms={horizon:{value:horizon},zenith:{value:zenith},sun:{value:sun},moon:{value:moon},
    sunPower:{value:0},moonPower:{value:0},phase:{value:0},glow:{value:0}};
  const dome=new T.Mesh(new T.SphereGeometry(1250,24,16),new T.ShaderMaterial({
    uniforms,side:T.BackSide,depthWrite:false,toneMapped:false,
    vertexShader:`varying vec3 skyRay;
      void main(){skyRay=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 skyRay;
      ${skyColorShader}
      void main(){
        gl_FragColor=vec4(valleySkyColor(normalize(skyRay)),1.);
        #include <colorspace_fragment>
      }`,
  }));
  dome.renderOrder=-100;
  dome.frustumCulled=false;
  group.add(dome);

  const random=valleyRandom(1147), positions=new Float32Array(850*3), colors=new Float32Array(positions.length);
  for(let i=0;i<positions.length;i+=3){
    const y=random(), angle=random()*Math.PI*2, radius=Math.sqrt(1-y*y);
    positions.set([radius*Math.sin(angle)*1190,y*1190,radius*Math.cos(angle)*1190],i);
    const brightness=(.18+random()**2*.82)*Math.min(1,.2+y*4);
    colors.set([brightness*.82,brightness*.89,brightness],i);
  }
  const starGeometry=new T.BufferGeometry();
  starGeometry.setAttribute('position',new T.BufferAttribute(positions,3));
  starGeometry.setAttribute('color',new T.BufferAttribute(colors,3));
  const stars=new T.Points(starGeometry,new T.PointsMaterial({size:1.25,sizeAttenuation:false,
    vertexColors:true,transparent:true,depthWrite:false,fog:false,toneMapped:false}));
  group.add(stars);
  scene.add(group);

  function fadeMapEdge(material){
    const compile=material.onBeforeCompile;
    const cacheKey=material.customProgramCacheKey();
    material.customProgramCacheKey=()=>cacheKey+'|valley-edge-fog';
    material.onBeforeCompile=function(shader,renderer){
      compile.call(this,shader,renderer);
      Object.assign(shader.uniforms,uniforms);
      shader.vertexShader='varying vec3 valleySurface;\n'+shader.vertexShader.replace(
        '#include <worldpos_vertex>',`#include <worldpos_vertex>
        vec4 valleyPosition=vec4(transformed,1.);
        #ifdef USE_BATCHING
          valleyPosition=batchingMatrix*valleyPosition;
        #endif
        #ifdef USE_INSTANCING
          valleyPosition=instanceMatrix*valleyPosition;
        #endif
        valleySurface=(modelMatrix*valleyPosition).xyz;`);
      shader.fragmentShader='varying vec3 valleySurface;\n'+skyColorShader+shader.fragmentShader.replace(
        '#include <fog_fragment>',`#include <fog_fragment>
        vec2 valleyEdge=abs(valleySurface.xz);
        float valleyCorner=max(0.,1.-abs(valleyEdge.x-valleyEdge.y)/20.);
        float valleyExtent=max(valleyEdge.x,valleyEdge.y)+5.*valleyCorner*valleyCorner;
        float valleyHaze=smoothstep(${(worldSize/2-90).toFixed(1)},${(worldSize/2).toFixed(1)},valleyExtent);
        if(valleyHaze>0.){
          vec3 valleyHazeColor=valleySkyColor(normalize(valleySurface-cameraPosition));
          gl_FragColor.rgb=mix(gl_FragColor.rgb,linearToOutputTexel(vec4(valleyHazeColor,1.)).rgb,valleyHaze);
        }`);
    };
  }

  let lastClimate, lastFlash;
  function updateSky(climate,camera,ambient,directional,flash){
    group.position.copy(camera.position);
    if(climate===lastClimate&&flash===lastFlash)return;
    lastClimate=climate;
    lastFlash=flash;
    const {light,cloud,rain,fog}=climate;
    const cycle=valleySkyCycle(climate);
    sun.fromArray(cycle.sun).normalize();
    moon.fromArray(cycle.moon).normalize();
    const warm=cycle.twilight*cycle.clear;
    horizon.set('#222943').lerp(tint.set(rain||fog?'#adb5bd':'#b4cbdc'),light).lerp(tint.set('#e39b78'),warm*.85);
    zenith.set('#080d23').lerp(tint.set(rain?'#697487':cloud>70?'#97a6b8':'#709ecc'),light);
    horizon.lerp(tint.set('#dce6ff'),flash*.62);
    zenith.lerp(tint.set('#b4caff'),flash*.36);
    scene.fog.color.copy(horizon);
    uniforms.sunPower.value=cycle.clear*T.MathUtils.smoothstep(sun.y,-.025,.02);
    uniforms.moonPower.value=cycle.clear*(1-light*.7)*T.MathUtils.smoothstep(moon.y,0,.07);
    uniforms.phase.value=cycle.moonPhase*Math.PI*2;
    uniforms.glow.value=warm*T.MathUtils.smoothstep(sun.y,-.25,.02);
    stars.visible=cycle.stars>.015;
    stars.material.opacity=cycle.stars*(1-flash*.76);
    ambient.intensity=.65+1.5*light+flash*2.2;
    directional.position.copy(light>.06?sun:moon).multiplyScalar(240);
    directional.color.set('#d1d9ff').lerp(tint.set('#fff1e3'),light).lerp(tint.set('#ffd194'),warm*.85);
    directional.intensity=light*(rain?.8:2.6)*(1-cloud*.005)+cycle.stars*.12+flash*3;
  }
  return {updateSky,fadeMapEdge};
}
