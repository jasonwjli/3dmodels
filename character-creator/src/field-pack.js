import {BufferGeometry,CatmullRomCurve3,DoubleSide,Euler,Float32BufferAttribute,Group,Matrix4,Mesh,MeshBasicMaterial,
  Quaternion,Raycaster,SkinnedMesh,Uint16BufferAttribute,Vector3} from 'three';
import {wardrobeBody} from './outfits.js';

const fittingMaterial=new MeshBasicMaterial({side:DoubleSide});
const sections=64, sides=8;

function strapGeometry(controls,scale,widthFactor=1){
  const path=new CatmullRomCurve3(controls.map(({point})=>point));
  const positions=[], normals=[], uv=[], indices=[], joints=[], weights=[];
  const across=new Vector3(), outward=new Vector3(), tangent=new Vector3(), vertex=new Vector3();
  for(let i=0;i<=sections;i++){
    const t=i/sections;
    const row=t*(controls.length-1), index=Math.min(Math.floor(row),controls.length-2), mix=row-index;
    const a=controls[index], b=controls[index+1];
    const center=path.getPoint(t);
    path.getTangent(t,tangent);
    outward.copy(a.outward).lerp(b.outward,mix);
    across.crossVectors(tangent,outward).normalize();
    if(across.lengthSq()<.01)across.crossVectors(tangent,Math.abs(tangent.y)<.9?new Vector3(0,1,0):new Vector3(1,0,0)).normalize();
    outward.crossVectors(across,tangent).normalize();

    const influences=new Map();
    for(const [sample,amount] of [[a,1-mix],[b,mix]]){
      for(const [joint,weight] of sample.weights)influences.set(joint,(influences.get(joint)??0)+weight*amount);
    }
    const strongest=[...influences].sort((a,b)=>b[1]-a[1]).slice(0,4);
    const sum=strongest.reduce((total,entry)=>total+entry[1],0);
    const padding=1-Math.max(0,Math.min(1,(t-.60)/.14));
    const width=(.010+.010*padding)*scale*widthFactor, depth=(.0025+.0025*padding)*scale;
    for(let side=0;side<=sides;side++){
      const angle=side/sides*Math.PI*2, cos=Math.cos(angle), sin=Math.sin(angle);
      vertex.copy(center).addScaledVector(across,width*cos).addScaledVector(outward,depth*sin);
      positions.push(vertex.x,vertex.y,vertex.z);
      vertex.copy(across).multiplyScalar(cos/width).addScaledVector(outward,sin/depth).normalize();
      normals.push(vertex.x,vertex.y,vertex.z);
      uv.push(side/sides,t*3);
      for(let j=0;j<4;j++){
        const influence=strongest[j];
        joints.push(influence?.[0]??0);
        weights.push(influence?influence[1]/sum:0);
      }
      if(i<sections&&side<sides){
        const a=i*(sides+1)+side, c=a+sides+1;
        indices.push(a,c,a+1,a+1,c,c+1);
      }
    }
  }
  const geometry=new BufferGeometry();
  geometry.setAttribute('position',new Float32BufferAttribute(positions,3));
  geometry.setAttribute('normal',new Float32BufferAttribute(normals,3));
  geometry.setAttribute('uv',new Float32BufferAttribute(uv,2));
  geometry.setAttribute('skinIndex',new Uint16BufferAttribute(joints,4));
  geometry.setAttribute('skinWeight',new Float32BufferAttribute(weights,4));
  geometry.setIndex(indices);
  const padded=Math.round(sections*.67)*sides*6;
  geometry.addGroup(0,padded,0);
  geometry.addGroup(padded,indices.length-padded,1);
  return geometry;
}

export function fieldPackMount(root,design){
  const body=wardrobeBody(root);
  const bone=name=>body?.skeleton.bones.find(joint=>joint.name.replace(/[:_]/g,'')==='mixamorig'+name);
  const spine=bone('Spine2'), arms=[bone('LeftArm'),bone('RightArm')];
  if(!spine||arms.some(arm=>!arm))return null;
  root.updateMatrixWorld(true);
  const scale=design.height/1.75;
  const toRoot=root.matrixWorld.clone().invert(), toBody=body.matrixWorld.clone().invert();
  const shoulders=arms.map(arm=>arm.getWorldPosition(new Vector3()));
  const shoulderY=shoulders.reduce((sum,point)=>sum+point.clone().applyMatrix4(toRoot).y,0)/2;
  const packToRoot=new Matrix4().makeScale(scale,scale,scale).setPosition(0,shoulderY-.137*scale,-.145*scale);
  const local=spine.matrixWorld.clone().invert().multiply(root.matrixWorld).multiply(packToRoot);
  const packToBody=toBody.clone().multiply(root.matrixWorld).multiply(packToRoot);
  const shoulderPoints=shoulders.map(point=>point.applyMatrix4(toBody));
  const waist=bone('Spine')??spine;
  const hips=bone('Hips')??waist;
  const bodyToChest=spine.matrixWorld.clone().invert().multiply(body.matrixWorld);
  const bodyToWaist=waist.matrixWorld.clone().invert().multiply(body.matrixWorld);
  const bodyToHips=hips.matrixWorld.clone().invert().multiply(body.matrixWorld);
  const waistY=waist.getWorldPosition(new Vector3()).applyMatrix4(toBody).y+.010*scale;
  const rigid=new Map([[body.skeleton.bones.indexOf(spine),1]]);
  const fitter=new Mesh(body.geometry,fittingMaterial);
  const vestFitter=new Mesh(body.geometry,fittingMaterial);
  const surfaces=[fitter];
  const ray=new Raycaster();

  function fittedPoint(origin,direction,fallback,minY=-Infinity){
    ray.set(origin,direction);
    const hit=ray.intersectObjects(surfaces,false)[0];
    const outward=direction.clone().negate();
    if(!hit||hit.point.y<minY)return {point:fallback,outward,weights:rigid};
    const {skinIndex,skinWeight}=hit.object.geometry.attributes;
    const influences=new Map();
    for(const [vertex,triangleWeight] of [[hit.face.a,hit.barycoord.x],[hit.face.b,hit.barycoord.y],[hit.face.c,hit.barycoord.z]]){
      for(let i=0;i<4;i++){
        const joint=skinIndex.getComponent(vertex,i), weight=skinWeight.getComponent(vertex,i)*triangleWeight;
        if(weight>0)influences.set(joint,(influences.get(joint)??0)+weight);
      }
    }
    return {point:hit.point.addScaledVector(outward,.010*scale),outward,weights:influences.size?influences:rigid};
  }

  function points(shoulder){
    const sign=Math.sign(shoulder.x), width=Math.abs(shoulder.x), y=shoulder.y;
    const back=new Vector3(0,0,-1), down=new Vector3(0,-1,0), front=new Vector3(0,0,1), side=new Vector3(sign,0,0);
    const anchor=(x,y,z)=>({point:new Vector3(sign*x,y,z).applyMatrix4(packToBody),outward:back,weights:rigid});
    const depth=(x,height,outward,z)=>fittedPoint(new Vector3(x,height,outward.z),outward.clone().negate(),new Vector3(x,height,z*scale));
    const over=(z,lift)=>fittedPoint(new Vector3(shoulder.x*.67,y+.105*scale,z*scale),down,
      new Vector3(shoulder.x*.67,y+lift*scale,z*scale),y-.06*scale);
    const flank=(z,drop)=>fittedPoint(new Vector3(sign*.6,y-drop*scale,z*scale),side.clone().negate(),
      new Vector3(sign*width*.83,y-drop*scale,z*scale));
    return [
      anchor(.063,.092,.035),
      depth(shoulder.x*.56,y-.010*scale,back,-.090),
      over(-.041,.026),over(-.013,.041),over(.022,.040),over(.050,.023),
      depth(shoulder.x*.65,y-.048*scale,front,.098),
      depth(shoulder.x*.64,y-.112*scale,front,.104),
      depth(shoulder.x*.70,y-.178*scale,front,.086),
      flank(.043,.228),flank(.006,.254),flank(-.043,.278),
      anchor(.106,-.175,.033),
    ];
  }

  function fitSurfaces(accessories){
    fitter.geometry=root.getObjectByName('Fitted garment layers')?.geometry??body.geometry;
    const vest=root.getObjectByName('vest-'+accessories?.vest);
    if(vest?.visible){
      vestFitter.geometry=vest.children[0].geometry;
      surfaces[1]=vestFitter;
    }else surfaces.length=1;
  }

  function wearableHarness(bag){
    const harness=new SkinnedMesh(new BufferGeometry(),[bag.userData.strapMaterial,bag.userData.strapMaterial]);
    harness.name=bag.name+' fitted strap';
    harness.position.copy(body.position);
    harness.quaternion.copy(body.quaternion);
    harness.scale.copy(body.scale);
    harness.bind(body.skeleton,body.bindMatrix);
    harness.frustumCulled=false;
    body.parent.add(harness);
    return harness;
  }

  function attachCrossbody(bag,rear){
    const rig=rear?waist:hips;
    const toRig=rear?bodyToWaist:bodyToHips;
    const harness=wearableHarness(bag);
    rig.add(bag);
    const shoulder=shoulderPoints[1];
    const right=Math.sign(shoulder.x);
    const shoulderX=shoulder.x*.59;
    const shoulderY=shoulder.y;
    const y=waistY+(rear?.083:-.164)*scale;
    const facing=rear?new Vector3(0,0,-1):new Vector3(-right*.47,0,.88).normalize();
    const x=-right*(rear?.040:.026)*scale;
    const weights=new Map([[body.skeleton.bones.indexOf(rig),1]]);
    const planePoint=(x,height,sign)=>{
      const outward=new Vector3(0,0,sign);
      return fittedPoint(new Vector3(x,height,sign),outward.clone().negate(),new Vector3(x,height,sign*.09*scale));
    };
    const shoulderTop=z=>fittedPoint(new Vector3(shoulderX,shoulderY+.1*scale,z*scale),new Vector3(0,-1,0),
      new Vector3(shoulderX,shoulderY+.029*scale,z*scale),shoulderY-.045*scale);
    const flank=(height,z)=>{
      const outward=new Vector3(-right,0,0);
      return fittedPoint(new Vector3(-right*.55,height,z*scale),outward.clone().negate(),
        new Vector3(-right*.132*scale,height,z*scale));
    };
    let outfitKey;
    return {harness,refit(clothing,accessories,overPack){
      const key=JSON.stringify([clothing.top,clothing.dress,clothing.bottom,accessories?.vest,overPack]);
      if(key===outfitKey)return;
      fitSurfaces(accessories);
      const center=fittedPoint(new Vector3(x,y,0).add(facing),facing.clone().negate(),
        new Vector3(x+facing.x*.14*scale,y,facing.z*.10*scale)).point;
      center.addScaledVector(facing,(rear?.010:.022)*scale);
      const angle=Math.atan2(facing.x,facing.z);
      const rotation=new Quaternion().setFromEuler(new Euler(0,angle,right*(rear?-.32:.12),'YXZ'));
      const bagToBody=new Matrix4().compose(center,rotation,new Vector3(scale,scale,scale));
      bagToBody.clone().premultiply(toRig).decompose(bag.position,bag.quaternion,bag.scale);
      const anchor=sign=>({point:new Vector3(sign*.076,.047,.006).applyMatrix4(bagToBody),outward:facing,weights});
      const front=[planePoint(-right*.058*scale,waistY+.096*scale,1),planePoint(shoulderX*.15,shoulderY-.163*scale,1),
        planePoint(shoulderX*.78,shoulderY-.061*scale,1)];
      const across=[shoulderTop(.039),shoulderTop(.011),shoulderTop(-.018),shoulderTop(-.043)];
      const back=[planePoint(shoulderX*.89,shoulderY-.060*scale,-1),planePoint(shoulderX*.35,shoulderY-.155*scale,-1),
        planePoint(-right*.051*scale,waistY+.111*scale,-1)];
      const route=[anchor(right),...(rear?[flank(y+.015*scale,-.034),flank(waistY+.019*scale,.013)]:[]),
        ...front,...across,...back,...(rear?[]:[flank(waistY-.050*scale,-.032)]),anchor(-right)];
      if(overPack&&!rear)for(const point of route.slice(1,-1))point.point.addScaledVector(point.outward,.012*scale);
      const previous=harness.geometry;
      harness.geometry=strapGeometry(route,scale,.74);
      previous.dispose();
      outfitKey=key;
    }};
  }

  function attachFront(bag,id){
    const belt=id==='waist-pack';
    const rig=belt?waist:spine;
    const toRig=belt?bodyToWaist:bodyToChest;
    const harness=wearableHarness(bag);
    rig.add(bag);
    bag.scale.setScalar(scale);

    const shoulder=shoulderPoints.reduce((outer,point)=>point.x>outer.x?point:outer);
    const shoulderX=shoulder.x*.64;
    const shoulderY=shoulder.y;
    const y=belt?waistY:shoulderY-.168*scale;
    const x=0;
    const depth=(x,height,direction)=>{
      const outward=new Vector3(0,0,direction);
      return fittedPoint(new Vector3(x,height,direction),outward.clone().negate(),new Vector3(x,height,.096*direction*scale));
    };
    const top=z=>fittedPoint(new Vector3(shoulderX,shoulderY+.1*scale,z*scale),new Vector3(0,-1,0),
      new Vector3(shoulderX,shoulderY+.028*scale,z*scale),shoulderY-.045*scale);
    let outfitKey;
    return {harness,refit(clothing,accessories,overPack){
      const key=JSON.stringify([clothing.top,clothing.dress,clothing.bottom,accessories?.vest,overPack]);
      if(key===outfitKey)return;
      fitSurfaces(accessories);
      const center=depth(x,y,1);
      center.point.z+=.009*scale;
      bag.position.copy(center.point).applyMatrix4(toRig);
      let route;
      if(belt){
        route=Array.from({length:13},(_,i)=>{
          const angle=i/12*Math.PI*2;
          const outward=new Vector3(Math.sin(angle),0,Math.cos(angle));
          return fittedPoint(new Vector3(outward.x,y,outward.z),outward.clone().negate(),
            new Vector3(outward.x*.14*scale,y,outward.z*.09*scale));
        });
      }else{
        const left=depth(x-.06*scale,y-.032*scale,1);
        const end=depth(x+.055*scale,y+.031*scale,1);
        const around=depth(-shoulderX*.90,y-.039*scale,-1);
        const side=new Vector3(-1,0,0);
        route=[left,
          fittedPoint(new Vector3(-.6,y-.04*scale,.016*scale),side.clone().negate(),new Vector3(-shoulderX,y-.04*scale,.016*scale)),
          around,depth(0,shoulderY-.148*scale,-1),depth(shoulderX*.8,shoulderY-.054*scale,-1),
          top(-.027),top(.018),depth(shoulderX,shoulderY-.047*scale,1),
          depth(shoulderX*.64,shoulderY-.097*scale,1),end];
        if(overPack)for(const control of route)control.point.addScaledVector(control.outward,.012*scale);
      }
      const previous=harness.geometry;
      harness.geometry=strapGeometry(route,scale,belt?.98:.77);
      previous.dispose();
      outfitKey=key;
    }};
  }

  return {rig:spine,local,attachFront,attachCrossbody,attach(bag){
    const source=new Map();
    bag.traverse(node=>{
      if(!node.isMesh)return;
      const name=node.name.replaceAll('_',' ');
      for(const part of ['Padded shoulder strap','Shoulder adjustment webbing','Strap adjuster']){
        if(!name.startsWith(part))continue;
        source.set(part,node.material);
        node.visible=false;
      }
    });
    const materials=[source.get('Padded shoulder strap'),source.get('Shoulder adjustment webbing')];
    if(materials.some(material=>!material))throw Error('Field pack strap materials unavailable');
    const harness=new Group();
    harness.name='Fitted field pack harness';
    const straps=shoulderPoints.map(shoulder=>{
      const strap=new SkinnedMesh(new BufferGeometry(),materials);
      strap.name=shoulder.x>0?'Field pack left shoulder strap':'Field pack right shoulder strap';
      strap.position.copy(body.position);
      strap.quaternion.copy(body.quaternion);
      strap.scale.copy(body.scale);
      strap.bind(body.skeleton,body.bindMatrix);
      strap.frustumCulled=false;
      harness.add(strap);
      return strap;
    });
    body.parent.add(harness);
    let outfitKey;
    return {harness,refit(clothing,accessories){
      const key=JSON.stringify([clothing.top,clothing.dress,clothing.bottom,accessories?.vest]);
      if(key===outfitKey)return;
      fitSurfaces(accessories);
      for(let i=0;i<straps.length;i++){
        const next=strapGeometry(points(shoulderPoints[i]),scale);
        straps[i].geometry.dispose();
        straps[i].geometry=next;
      }
      outfitKey=key;
    }};
  }};
}
