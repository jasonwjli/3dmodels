import * as T from './node_modules/three/build/three.module.js'
import {point,river,cell,verbs,random} from './world.js'
const $=id=>document.getElementById(id)
import {mapView} from './map-view.js'
function createRenderer(){
  const canvas=$('view')
  try{
    const context=canvas.getContext('webgl2',{antialias:true})
    if(!context)return null
    const renderer=new T.WebGLRenderer({canvas,context,antialias:true})
    renderer.setPixelRatio(Math.min(1.6,devicePixelRatio))
    renderer.shadowMap.enabled=true
    renderer.shadowMap.type=T.PCFShadowMap
    return renderer
  }catch(error){
    console.warn('WebGL 初始化失败，使用二维地图',error)
    // A canvas with an existing GL context cannot switch to 2D.
    canvas.replaceWith(canvas.cloneNode(false))
    return null
  }
}
const renderer=createRenderer()
const map=renderer?null:mapView($('view'))
if(map)document.querySelector('.top small').textContent='二维地图 · WebGL 不可用'
const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,.1,420)
scene.background=new T.Color('#d6ead5')
const sun=new T.DirectionalLight(0xffedd2,2.05)
sun.castShadow=true
Object.assign(sun.shadow.camera,{top:40,bottom:-40,left:-40,right:40,near:.1,far:160})
sun.shadow.mapSize.set(1024,1024)
sun.shadow.bias=-.00035
sun.shadow.normalBias=.035
scene.add(sun,sun.target,new T.HemisphereLight(0xfff9ea,0xd1dcbc,1.74))
const center=new T.Vector3(1,0,0)
let width=33,selected=0,following=false,tool='look',data,soil,toastTimer
const colors=['#e88844','#5890cf','#c97594']
const rng={seed:935},rand=()=>random(rng)
let refresh=()=>map.refresh(soil)
let person=controls
if(renderer){
const ball=new T.IcosahedronGeometry(1),box=new T.BoxGeometry(),cone=new T.ConeGeometry(1,1,8)
const matrix=new T.Object3D()
function batch(geometry,n,shadow=true){
  const mesh=new T.InstancedMesh(geometry,new T.MeshLambertMaterial({flatShading:true}),n)
  mesh.castShadow=shadow
  mesh.receiveShadow=true
  mesh.frustumCulled=false
  mesh.count=0
  scene.add(mesh)
  return (color,x,y,z,a,b,c,angle=0)=>{
    if(!color){
      mesh.instanceMatrix.needsUpdate=true
      if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
      return mesh
    }
    matrix.position.set(x,y,z)
    matrix.rotation.set(0,angle,0)
    matrix.scale.set(a,b,c)
    matrix.updateMatrix()
    mesh.setMatrixAt(mesh.count,matrix.matrix)
    mesh.setColorAt(mesh.count++,new T.Color(color))
  }
}
const ground=batch(box,1,false),tuft=batch(cone,35000,false),trees=batch(cone,4000)
const rocks=batch(ball,9000),flowers=batch(ball,8000,false),trunks=batch(box,2000)
ground('#a7c572',0,-.11,0,150,.2,150)
function ribbon(size,y,color){
  const pts=[],indices=[]
  for(let i=0;i<=300;i++){
    const z=i/2-75,x=river(z),j=i*2
    pts.push(x-size,y,z,x+size,y,z)
    if(i)indices.push(j-2,j,j-1,j-1,j,j+1)
  }
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(pts,3))
  g.setIndex(indices);g.computeVertexNormals()
  const m=new T.Mesh(g,new T.MeshLambertMaterial({color}))
  m.receiveShadow=true;scene.add(m)
}
ribbon(2.55,.003,'#dec998')
ribbon(2,.018,'#56bcb8')
const flecks=batch(box,550,false)
for(let i=0;i<450;i++){
  const z=rand()*150-75,x=river(z)+(rand()-.5)*3.9
  flecks(i%3?'#9adbd1':'#70c8c8',x,.028,z,.045,.008,.15+rand()*.64,.5*Math.cos(z*.087))
  const s=.07+rand()**3*.57
  rocks(i%3?'#9d9985':'#d1c5a7',river(z)+(2.05+rand()*.59)*(i%2?1:-1),.03,z,s,s*.69,s*.9,rand())
}
for(let i=0;i<850;i++){
  const x=rand()*150-75,z=rand()*150-75
  if(Math.abs(x-river(z))<3||Math.hypot(x-4,z)<10)continue
  const h=2+rand()*4
  trunks('#856247',x,h*.2,z,.36,h*.4,.36)
  for(let l=0;l<3;l++){
    const r=(.29-.048*l)*h
    trees(['#346950','#458558','#619956'][l],x,h*(.45+l*.2),z,r,h*.56,r,rand())
  }
}
for(let i=0;i<3800;i++){
  const x=rand()*150-75,z=rand()*150-75
  if(Math.abs(x-river(z))<2.6)continue
  const s=.08+rand()*.3
  for(let j=0;j<3;j++)tuft(j?'#87a956':'#699749',x+rand()*.4,s*.45,z+rand()*.4,.068,s,.068)
  if(i%4===0)flowers(i%8?'#ffce49':'#fff4cf',x+.2,s,z+.2,.107,.1,.095)
  if(i%18===0)rocks('#afb579',x,.01,z,.55,.24,.46,rand())
}
const grow=batch(ball,20000),patch=batch(ball,2500,false)
refresh=()=>{
  grow().count=patch().count=0
  soil.forEach((s,i)=>{
    const {x,z}=point(i)
    if(s.channel)return
    if(Math.abs(x-river(z))>3.2)patch(s.water>.5?'#94b96c':s.water<.17?'#bfbd68':'#a2c371',x,-.03,z,1.45,.045,1.28,i)
    if(s.seed)grow('#885425',x+.48,.1,z,.16,.11,.13)
    if(!s.mass)return
    const h=.1+s.mass
    grow('#537c33',x,h*.51,z,h,h*.75,h)
    grow('#82a837',x-.25*h,h*.91,z,.76*h,.61*h,.73*h)
    for(let j=0;j<s.fruit;j++)grow('#ef492d',x+.56*Math.cos(j*2),h*1.3,z+.49*Math.sin(j*2),.19,.19,.19)
  })
  grow();patch()
}
person=(color,i)=>{
  const root=new T.Group(),limbs=[]
  scene.add(root)
  const skin='#ffc08d',hair=['#613620','#342f32','#80442d'][i]
  shape(root,box,color,0,.28,0,.54,.65,.38)
  shape(root,box,'#795437',0,.13,-.22,.42,.4,.24)
  shape(root,ball,skin,0,.89,0,.355,.38,.34)
  shape(root,ball,hair,0,1.05,-.06,.39,.33,.36)
  shape(root,box,'#f8dfa4',0,.585,0,.59,.115,.44)
  if(i!==1)shape(root,ball,hair,0,1.29,-.16,.19,.19,.2)
  for(const k of [-1,1]){
    shape(root,ball,'#201e19',k*.125,.88,.309,.036,.05,.036)
    const leg=new T.Group(),arm=new T.Group()
    leg.position.x=k*.14;arm.position.set(k*.32,.52,0)
    root.add(leg,arm);limbs.push(leg,arm)
    shape(leg,box,'#344950',0,-.4,0,.22,.81,.25)
    shape(leg,box,'#523d32',0,-.84,.04,.235,.2,.36)
    shape(arm,box,color,0,-.23,0,.18,.49,.21)
    shape(arm,ball,skin,0,-.56,0,.115,.17,.118)
  }
  const {tag,row}=controls(color,i)
  const branch=new T.Group()
  scene.add(branch)
  shape(branch,box,'#834a25',0,0,0,1.52,.21,.22)
  for(const k of [-1,1])shape(branch,box,'#edc38b',k*.765,0,0,.012,.19,.195)
  return {root,limbs,tag,row,branch}
}
}
function shape(parent,geo,color,x,y,z,a,b,c){
  const m=new T.Mesh(geo,new T.MeshLambertMaterial({color,flatShading:true}))
  m.position.set(x,y,z);m.scale.set(a,b,c);m.castShadow=true;parent.add(m)
  return m
}
function controls(color,i){
  const tag=document.createElement('button'),row=document.createElement('button')
  tag.style.setProperty('--c',color);row.style.setProperty('--c',color)
  row.innerHTML='<div class="avatar"></div><div><b></b><small></small></div><em></em>'
  tag.onclick=row.onclick=()=>{selected=i;following=true;width=26;update()}
  $('tags').append(tag);$('list').append(row)
  return {tag,row}
}
const canopy=renderer?shape(scene,new T.CylinderGeometry(3,3,.12,32),'#cd9354',6,2.5,0,1,1,1):null
if(canopy){
  canopy.material.transparent=true
  canopy.material.opacity=.45
}
const figures=colors.map(person)
const stamp=t=>String(Math.floor(t/60)).padStart(2,'0')+':'+String(t%60).padStart(2,'0')
function update(){
  needsDraw=true
  if(!data)return
  $('clock').textContent='第 '+(1+Math.floor(data.time/240))+' 天  '+stamp(data.time%240)
  $('rain').textContent=data.rain?'☂ 雨':'☀ 晴'
  $('status').textContent=data.status
  data.people.forEach((p,i)=>{
    const {tag,row}=figures[i]
    tag.textContent=row.querySelector('b').textContent=p.name
    row.querySelector('small').textContent=p.waiting?'思考中':verbs[p.plan[0]?.op]||'观察'
    row.querySelector('em').textContent=p.source||'本地'
    tag.classList.toggle('active',i===selected)
    row.classList.toggle('active',i===selected)
  })
  const p=data.people[selected]
  $('name').textContent=p.name+' · 已走过 '+p.seen+' 格'
  $('follow').textContent=following?'取消跟随':'跟随'
  $('goal').textContent=p.waiting?'正在考虑下一步…':p.goal||'环顾四周'
  $('meters').innerHTML=['饱腹','水分','体力'].map((v,i)=>{
    const n=Math.round([p.hunger,p.water,p.energy][i]*100)
    return '<label>'+v+' '+n+'<i><u style="width:'+n+'%;background:'+['#e7a341','#589bc0','#77a46b'][i]+'"></u></i></label>'
  }).join('')
  $('feed').replaceChildren(...data.events.slice(0,18).map(e=>{
    const line=document.createElement('article')
    const t=document.createElement('time')
    t.textContent=stamp(e.time)
    line.append(t,e.name+' · '+e.text)
    return line
  }))
}
const worker=new Worker('./worker.js',{type:'module'})
const send=msg=>worker.postMessage(msg)
function tip(msg){clearTimeout(toastTimer);$('tip').textContent=msg;toastTimer=setTimeout(()=>$('tip').textContent='',3700)}
worker.onerror=e=>tip('模拟启动失败 '+e.message)
worker.onmessage=({data:msg})=>{
  if(msg.csv)return download(msg.csv,msg.fileMode)
  if(msg.report)return download(msg.report)
  if(msg.lab)showLab(msg)
  if(msg.notice)return tip(msg.notice)
  if(msg.storage){$('storage').textContent=msg.storage;return}
  const changed=data?.time!==msg.time||data?.status!==msg.status||data?.rain!==msg.rain
  if(msg.speed||changed||msg.terrain)needsDraw=true
  data=msg
  if(msg.terrain){soil=msg.terrain;refresh();}
  if(changed||dirtyUI)update();dirtyUI=false
}
let dirtyUI=false
function resize(){
  const {clientWidth:w,clientHeight:h}=$('view')
  if(map)return map.resize(w,h)
  renderer.setSize(w,h,false)
  camera.left=-width/2;camera.right=width/2
  camera.top=width*h/w/2;camera.bottom=-camera.top
  camera.updateProjectionMatrix()
}
let lastWidth=0,needsDraw=true
window.onresize=()=>{resize();needsDraw=true}
const vector=new T.Vector3()
function draw(){
  requestAnimationFrame(draw)
  if(!data)return
  if(width!==lastWidth){lastWidth=width;resize();needsDraw=true}
  if(!needsDraw)return
  needsDraw=false
  const p=data.people[selected]
  if(following)center.lerp(vector.set(p.x,0,p.z),data.speed?.15:1)
  if(map)return map.draw(data,center,width,figures,colors,selected)
  camera.position.copy(center).add(vector.set(23,55,58))
  camera.lookAt(center);camera.updateMatrixWorld()
  sun.position.copy(center).add(vector.set(-34,56,18));sun.target.position.copy(center)
  sun.intensity=data.rain?1.05:2.05
  const q=data.q
  figures.forEach(({root,limbs,tag,branch},i)=>{
    for(const [node,k] of [[root,11*i],[branch,33+7*i]]){
      node.position.fromArray(q,k)
      node.quaternion.set(q[k+4],q[k+5],q[k+6],q[k+3])
    }
    limbs.forEach((l,k)=>l.rotation.x=q[11*i+7+k])
    vector.copy(root.position);vector.y+=1.72;vector.project(camera)
    tag.style.left=(vector.x+1)*50+'%'
    tag.style.top=(1-vector.y)*50+'%'
  })
  renderer.render(scene,camera)
}
draw()
function zoom(k){width=Math.max(10,Math.min(210,width*k))}
$('plus').onclick=()=>zoom(.72)
$('minus').onclick=()=>zoom(1.38)
$('view').onwheel=e=>zoom(e.deltaY>0?1.12:.89)
$('home').onclick=()=>{following=false;center.set(0,0,0);width=135;update()}
$('follow').onclick=()=>{following=!following;if(following)width=24;update()}
const ray=new T.Raycaster(),floor=new T.Plane(new T.Vector3(0,1,0),0)
function hit(e){
  const r=$('view').getBoundingClientRect()
  if(map)return map.hit(e,r,center,width)
  ray.setFromCamera({x:2*(e.clientX-r.left)/r.width-1,y:1-2*(e.clientY-r.top)/r.height},camera)
  return ray.ray.intersectPlane(floor,new T.Vector3())
}
let drag
$('view').onpointerdown=e=>{drag={pos:hit(e),x:e.clientX,y:e.clientY};$('view').setPointerCapture(e.pointerId)}
$('view').onpointermove=e=>{
  if(!drag||Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<4)return
  following=false;drag.moved=true;needsDraw=true
  center.add(drag.pos.clone().sub(hit(e))).clampScalar(-75,75)
}
$('view').onpointerup=e=>{
  const moved=drag?.moved;drag=null
  if(moved)return update()
  const {x,z}=hit(e)
  if(!soil||Math.max(Math.abs(x),Math.abs(z))>=75)return
  const s=soil[cell(x,z)]
  if(tool==='look'||s.channel)return tip(s.channel?'溪流 · 水源':'湿度 '+Math.round(s.water*100)+'%　养分 '+Math.round(s.food*100)+'%　种子 '+s.seed+'　果实 '+s.fruit)
  send({at:{x,z,tool}});tip(tool==='seed'?'已投放一颗种子':'已浇水')
}
for(const b of document.querySelectorAll('[data-tool]'))b.onclick=()=>{
  tool=b.dataset.tool
  for(const a of b.parentNode.children)a.classList.toggle('active',a===b)
  tip(tool==='look'?'点击检查土壤 · 拖动平移 · 滚轮缩放':'点击地面选择位置')
}
let rate=1
function speed(n){
  rate=n;send({speed:n})
  $('pause').textContent=n?'Ⅱ':'▶'
  for(const a of document.querySelectorAll('[data-speed]'))a.classList.toggle('active',+a.dataset.speed===n)
}
for(const b of document.querySelectorAll('[data-speed]'))b.onclick=()=>speed(+b.dataset.speed)
$('pause').onclick=()=>speed(rate?0:1)
$('rain').onclick=()=>send({rain:true})
$('reset').onclick=()=>{if(confirm('重新生成山谷并替换自动存档？手动存档会保留。')){send({reset:true});following=false;width=33;center.set(1,0,0);dirtyUI=true}}
$('save').onclick=()=>send({saveNow:true})
$('load').onclick=()=>{
  if(!confirm('读取手动存档并替换当前世界和自动存档？'))return
  dirtyUI=true
  send({load:true})
}
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)send({flush:true})
})
window.addEventListener('pagehide',()=>send({flush:true}))

function download(report,csvMode){
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([csvMode?report:JSON.stringify(report,null,2)],{type:csvMode?'text/csv;charset=utf-8':'application/json'}))
  a.download=csvMode?'valley-activity-'+csvMode+'-'+Date.now()+'.csv':'valley-'+report.mode+'-'+Date.now()+'.json'
  a.click()
  setTimeout(()=>URL.revokeObjectURL(a.href),5000)
}
function showLab(msg){
  const {mode,scene,model,usage:u,seconds,queue,interval,failure,roof}=msg.lab
  if(canopy)canopy.visible=!!roof
  const p=msg.people[selected]
  const write=(id,text)=>{if($(id).textContent!==text)$(id).textContent=text}
  write('mode',mode+' · '+(scene||'普通世界'))
  const last=u.last
  const levels={quick:'简短',normal:'常规',research:'深入',legacy:'标准'}
  write('metrics',[
    (model||'未配置模型')+' · 间隔 '+interval/1000+' 秒',
    '可请求倒计时 '+seconds+' 秒 · '+(failure||msg.status),
    '思考中 '+(msg.people.find(a=>a.waiting)?.name||'—')+' · 队列 '+(queue.join('、')||'—'),
    '近一分钟 '+(u.minute||0)+' · 今日 '+(u.total||0)+' / '+(u.budget||'∞'),
    'Token 用量 · 输入 / 输出',
    last?'最近一次 '+last.name+'（'+levels[last.level]+'） '+last.input+' / '+last.output:'暂无用量回报',
    ...(last?[
      '平均每次 '+Math.round(u.input/u.samples)+' / '+Math.round(u.output/u.samples)+'（'+u.samples+' 次）',
      '最近上下文 · 环境 '+last.places+' 字符 · 记忆 '+last.memory+' 字符'
    ]:[]),
    '今日累计 '+(u.input||0)+' / '+(u.output||0)+' · 缓存命中 '+(u.cached??'未知'),
    ...(u.estimatedCost!=null?['预计费用 ¥'+u.estimatedCost.toFixed(5)]:[]),
    ...Object.entries(u.residents||{}).map(([name,r])=>name+' '+r.input+' / '+r.output+'（'+r.samples+' 次）'),
    '服务成功率 '+(u.total?Math.round(100*u.success/u.total)+'%':'—')+' · 平均 '+(u.total?Math.round(u.ms/u.total):0)+' ms',
    roof?'遮挡区域 (6, 0) · 半径 3 米':''
  ].join('\n'))
  write('mind',[
    p.name+' · AI 目标 '+(p.decisions?.AI||0)+' · 本地目标 '+(p.decisions?.本地||0),
    '虚弱 '+Math.round((p.weakness||0)*100)+'% · 潮湿 '+Math.round((p.wet||0)*100)+'%',
    '理由 '+(p.detail?.reason||'—'),'假设 '+(p.detail?.hypothesis||'—'),
    '预期 '+(p.detail?.expectedOutcome||'—'),
    '计划 '+p.plan.map(t=>verbs[t.op]).join(' → '),
    ...(p.experiences||[]).map(e=>verbs[e.op]+' · '+(e.result||(e.ok?'成功':'失败'))),
    ...(p.messages||[]).map(e=>e.from+'：'+e.text)
  ].join('\n'))
}
$('apply').onclick=()=>send({mode:$('policy').value})
$('retry').onclick=()=>send({retry:true})
$('run').onclick=()=>{
  const seed=Number($('seed').value),days=Number($('days').value)
  if(!Number.isSafeInteger(seed)||!Number.isSafeInteger(days)||days<1)return tip('请填写整数种子和正整数天数')
  if(confirm('替换上一次实验自动存档？B 和 C 模式可能产生模型费用。'))
    send({lab:'new',mode:$('policy').value,seed,days,scene:$('scene').value})
}
$('resume').onclick=()=>send({lab:'resume'})
$('back').onclick=()=>send({lab:'return'})
$('export').onclick=()=>send({export:true})

$('activity').onclick=()=>send({activity:true})
