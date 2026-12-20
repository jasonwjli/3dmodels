import init from './node_modules/@mujoco/mujoco/mujoco.js'
import {dist,log} from './world.js'
const mj=await init()
const sides=[-1,1]
function humanoid(p){
  return `<body pos="${p.x} 1.02 ${p.z}">
  <freejoint/>
  <geom type="capsule" fromto="0 0 0 0 .55 0" size=".19" mass="34"/>
  <geom type="sphere" pos="0 .89 0" size=".21" mass="5"/>
  ${sides.map(k=>`<body pos="${k*.14} 0 0">
    <joint axis="1 0 0" damping="5" range="-55 55"/>
    <geom type="capsule" fromto="0 0 0 0 -.86 0" size=".105" mass="8" friction=".12"/>
  </body>
  <body pos="${k*.29} .52 0">
    <joint axis="1 0 0" damping="3" range="-120 60"/>
    <geom type="capsule" fromto="0 0 0 0 -.6 0" size=".085" mass="3"/>
  </body>`).join('')}</body>`
}
const limit=(x,n)=>Math.max(-n,Math.min(n,x))
export function physics(w,state){
  const xml=`<mujoco><option gravity="0 -9.81 0" timestep=".005" integrator="implicitfast"/>
  <worldbody><geom type="plane" size="80 80 .1" quat=".7071 -.7071 0 0" friction=".12"/>
  ${w.people.map(humanoid).join('')}
  ${w.branches.map(b=>`<body pos="${b.x} .17 ${b.z}"><freejoint/><geom type="capsule" fromto="-.65 0 0 .65 0 0" size=".12" mass="${b.kg}" friction=".8"/></body>`).join('')}
  </worldbody></mujoco>`
  const m=mj.MjModel.from_xml_string(xml),d=new mj.MjData(m)
  let q=d.qpos,v=d.qvel,f=d.qfrc_applied
  if(state){q.set(state.q);v.set(state.v);d.time=state.time;d.qacc_warmstart.set(state.warm)}
  mj.mj_forward(m,d)
  const base=w.people.length
  function step(){
    if(!q.length){q=d.qpos;v=d.qvel;f=d.qfrc_applied}
    f.fill(0)
    w.people.forEach((p,i)=>{
      const a=11*i,b=10*i,t=p.plan[0],r=t?dist(p,t):0
      const moving=r>.8, speed=moving?Math.min(r,2.35)*(.68+.32*p.energy)*(1-.65*(p.weakness||0)):0
      const dx=moving?(t.x-p.x)/r:0,dz=moving?(t.z-p.z)/r:0
      const yaw=Math.atan2(2*(q[a+4]*q[a+3]+q[a+5]*q[a+6]),1-2*(q[a+4]**2+q[a+5]**2))
      const goal=moving?Math.atan2(dx,dz):yaw
      // Ground-assisted propulsion and active upright stabilization, with bounded effort.
      if(q[a+1]<1.01){
        f[b]=limit((dx*speed-v[b])*300,245)
        f[b+2]=limit((dz*speed-v[b+2])*300,245)
      }
      const upX=2*(q[a+4]*q[a+5]+q[a+3]*q[a+6])
      const upZ=2*(q[a+5]*q[a+6]-q[a+3]*q[a+4])
      f[b+3]=limit(2200*upZ-245*v[b+3],520)
      f[b+5]=limit(-2200*upX-245*v[b+5],520)
      f[b+4]=limit(145*Math.sin(goal-yaw)-30*v[b+4],115)
      const grip=Number.isInteger(p.held)
      for(let k=0;k<4;k++){
        const swing=(k<2?-1:1)*.16*speed*Math.sin(d.time*10)
        const target=k%2===0?swing:grip?-1.45:-swing
        f[b+6+k]=limit((k%2?290:1100)*(target-q[a+7+k])-(k%2?14:65)*v[b+6+k],330)
      }
      if(t?.op==='push'&&dist(p,w.branches[t.id])<1.3){
        const l=base*10+t.id*6
        const power=40*(1-.7*(p.weakness||0))
        f[l]+=power*t.dx;f[l+2]+=power*t.dz
        f[b]-=power*t.dx;f[b+2]-=power*t.dz
      }
      if(grip){
        const j=base*11+p.held*7,l=base*10+p.held*6
        const offset=[Math.sin(yaw)*.93,.25,Math.cos(yaw)*.93]
        const err=offset.map((o,k)=>q[a+k]+o-q[j+k])
        const force=err.map((e,k)=>e*240+(v[b+k]-v[l+k])*18)
        const scale=Math.min(1,52*(1-.7*(p.weakness||0))/Math.hypot(...force))
        force.forEach((n,k)=>{f[l+k]+=n*scale;f[b+k]-=n*scale})
        p.strain=Math.max(0,(p.strain||0)+(Math.hypot(...err)>.6?.005:-.01))
        if(p.strain>1.25){
          log(w,p,'握力不足，木头滑落了','失手')
          p.memory[0].branch=p.held
          p.held=null;p.strain=0;p.plan=[]
        }
      }
    })
    mj.mj_step(m,d)
    w.people.forEach((p,i)=>{p.x=q[i*11];p.z=q[i*11+2]})
    w.branches.forEach((o,i)=>{o.y=q[base*11+i*7+1];o.x=q[base*11+i*7];o.z=q[base*11+i*7+2]})
  }
  return {step,pose:()=>Array.from(d.qpos),save:()=>({q:Array.from(d.qpos),v:Array.from(d.qvel),time:d.time,warm:Array.from(d.qacc_warmstart)}),
    close(){d.delete();m.delete()}}
}
