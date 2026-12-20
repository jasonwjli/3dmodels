import {Vector3} from './node_modules/three/build/three.module.js'
import {point,river,random} from './world.js'

export function mapView(canvas){
  const ctx=canvas.getContext('2d')
  const land=document.createElement('canvas')
  land.width=land.height=1800
  const g=land.getContext('2d')
  g.setTransform(12,0,0,12,900,900)
  function dot(c,x,z,r,color){
    c.fillStyle=color
    c.beginPath()
    c.arc(x,z,r,0,Math.PI*2)
    c.fill()
  }
  function refresh(soil){
    const seed={seed:935}
    g.fillStyle='#a6c77a'
    g.fillRect(-75,-75,150,150)
    soil.forEach((s,i)=>{
      const {x,z}=point(i)
      dot(g,x,z,1.5,s.water>.5?'#8fb570':s.water<.17?'#c4c577':'#a1c273')
    })
    g.beginPath()
    for(let z=-75;z<=75;z+=.25)g.lineTo(river(z),z)
    for(const [size,color] of [[5,'#e7d49f'],[4,'#51b5b5'],[3.3,'#63c9bf']]){
      g.lineWidth=size
      g.strokeStyle=color
      g.stroke()
    }
    for(let i=0;i<620;i++){
      const x=random(seed)*150-75,z=random(seed)*150-75
      if(Math.abs(x-river(z))<3||Math.hypot(x-4,z)<10)continue
      dot(g,x+.25,z+.3,1,'#799e60')
      dot(g,x,z,1,'#376e50')
      dot(g,x-.18,z-.2,.78,'#508954')
      dot(g,x-.24,z-.35,.47,'#76a859')
    }
    soil.forEach((s,i)=>{
      const {x,z}=point(i)
      if(s.seed)dot(g,x+.8,z,.18,'#804124')
      if(!s.mass)return
      dot(g,x,z,s.mass+.14,'#427039')
      dot(g,x-.1,z-.11,s.mass*.85+.1,'#74a73b')
      for(let j=0;j<s.fruit;j++)dot(g,x+.48*Math.cos(2*j),z+.48*Math.sin(2*j),.18,'#f24627')
    })
  }
  function draw({q,rain,lab},center,width,figures,colors,selected){
    const scale=canvas.width/width
    const left=canvas.width/2-center.x*scale,top=canvas.height/2-center.z*scale
    ctx.setTransform(1,0,0,1,0,0)
    ctx.fillStyle='#d6ead5'
    ctx.fillRect(0,0,canvas.width,canvas.height)
    ctx.setTransform(scale,0,0,scale,left,top)
    ctx.drawImage(land,-75,-75,150,150)
    if(lab.roof)dot(ctx,lab.roof.x,lab.roof.z,3,"#b57738a8")
    if(rain){
      ctx.fillStyle='#284b6633'
      ctx.fillRect(-75,-75,150,150)
    }
    figures.forEach(({tag},i)=>{
      const k=33+i*7
      ctx.save()
      ctx.translate(q[k],q[k+2])
      ctx.rotate(Math.atan2(2*(q[k+4]*q[k+6]-q[k+3]*q[k+5]),1-2*(q[k+5]**2+q[k+6]**2)))
      ctx.fillStyle='#824f2b'
      ctx.fillRect(-.76,-.16,1.52,.32)
      ctx.restore()
      const x=q[i*11],z=q[i*11+2],r=Math.max(.55,8/scale)
      dot(ctx,x,z,r*1.23,i===selected?'#fffbea':'#244532')
      dot(ctx,x,z,r,colors[i])
      dot(ctx,x,z-r*.25,r*.53,'#50382c')
      dot(ctx,x,z-r*.08,r*.4,'#ffd4a8')
      tag.style.left=(left+x*scale)/canvas.width*100+'%'
      tag.style.top=(top+(z-r*1.6)*scale)/canvas.height*100+'%'
    })
  }
  return {refresh,draw,resize(w,h){canvas.width=w;canvas.height=h},
    hit(e,r,c,width){
      return new Vector3(c.x+(e.clientX-r.left-r.width/2)*width/r.width,0,
        c.z+(e.clientY-r.top-r.height/2)*width/r.width)
    }}
}
