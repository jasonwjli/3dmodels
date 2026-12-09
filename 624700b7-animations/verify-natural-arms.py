import bpy as b, bmesh, os, math
from mathutils import Vector,Quaternion
b.ops.wm.read_factory_settings(use_empty=True)
b.ops.import_scene.gltf(filepath='624700b7-female-natural-check.glb')
out=os.getcwd()
scene=b.context.scene
rig=next(o for o in scene.objects if o.type=='ARMATURE')
body=max((o for o in scene.objects if o.type=='MESH'),key=lambda o:len(o.data.vertices))
scene.render.engine='CYCLES';scene.cycles.samples=4
scene.render.resolution_x=640;scene.render.resolution_y=640;scene.render.resolution_percentage=100
scene.world=b.data.worlds.new('Studio');scene.world.use_nodes=True;scene.world.node_tree.nodes['Background'].inputs[0].default_value=(.21,.25,.31,1);scene.world.node_tree.nodes['Background'].inputs[1].default_value=.42
def aim(o,p):o.rotation_euler=(Vector(p)-o.location).to_track_quat('-Z','Y').to_euler()
for loc,power,size in [((2,-4,4),480,4),((-3,-1,2),230,3),((1,2,3),460,3)]:
 data=b.data.lights.new('Softbox','AREA');data.energy=power;data.shape='DISK';data.size=size
 o=b.data.objects.new('Softbox',data);scene.collection.objects.link(o);o.location=loc;aim(o,(0,0,1))
data=b.data.cameras.new('Preview');cam=b.data.objects.new('Preview',data);scene.collection.objects.link(cam);scene.camera=cam;data.type='ORTHO'

from math import sin,cos
scene.cycles.samples=2
scene.render.resolution_x=340;scene.render.resolution_y=340
def render(name,center,direction,scale):
 cam.location=Vector(center)+Vector(direction)*3;aim(cam,center)
 data.ortho_scale=scale
 scene.render.filepath=os.path.join(out,'Previews',name+'.png');b.ops.render.render(write_still=True)



os.makedirs('Previews',exist_ok=True)


from mathutils.bvhtree import BVHTree
body=max((o for o in scene.objects if o.type=='MESH'),key=lambda o:len(o.data.vertices))
def mesh(name):return next(o for o in scene.objects if o.type=='MESH' and o.name.startswith(name))
bun=mesh('Coiled swim bun')
tail=mesh('Tied hair')
ties=mesh('Ponytail tie')
locks=mesh('Tapered locks')
owners=[rig]+[o.data.shape_keys for o in (bun,tail,ties,locks)]
bindings={}
for owner in owners:
 anim=owner.animation_data
 bindings[owner]={t.name:(t.strips[0].action,t.strips[0].action_slot) for t in anim.nla_tracks if len(t.strips)}
 for track in anim.nla_tracks:track.mute=True
def set_clip(name):
 for owner in owners:
  action,slot=bindings[owner][name]
  owner.animation_data.action=action
  owner.animation_data.action_slot=slot
 return bindings[rig][name][0].frame_range
def seek(f):scene.frame_set(int(f),subframe=f-int(f))
def weight(o):return o.data.shape_keys.key_blocks[1].value
def extent(o):
 graph=b.context.evaluated_depsgraph_get()
 return max((v.co for v in o.evaluated_get(graph).data.vertices),key=lambda p:p.z).z-min((v.co for v in o.evaluated_get(graph).data.vertices),key=lambda p:p.z).z
swims=('Swim breaststroke','Tread water')

from mathutils.bvhtree import BVHTree
body=max((o for o in scene.objects if o.type=='MESH'),key=lambda o:len(o.data.vertices))
rest=body.data.vertices
torso_mask=[abs(v.co.x)<.169 and .65<v.co.z<1.55 for v in rest]
faces=[tuple(p.vertices) for p in body.data.polygons if all(torso_mask[i] for i in p.vertices)]
indices=sorted(set(i for poly in faces for i in poly))
remap={i:j for j,i in enumerate(indices)}
faces=[tuple(remap[i] for i in poly) for poly in faces]
arm=[v.index for v in rest if abs(v.co.x)>.25 and v.co.z>1.27][::7]
for clip in ('Walk','Walk in place','Run in place'):
 start,end=set_clip(clip)
 stats=[];phase=[];clear=10;where=None
 peak={key:(-999,start) for key in ('front','back')}
 for frame in range(round((end-start)*2)+1):
  f=frame/max(1,round((end-start)*2));seek(start+(end-start)*f)
  chest=rig.pose.bones['mixamorig:Spine2']
  orientation=(chest.matrix@chest.bone.matrix_local.inverted()).to_quaternion()
  pelvis=rig.pose.bones['mixamorig:Hips']
  hip=(pelvis.matrix@pelvis.bone.matrix_local.inverted()).to_quaternion()
  for side in ('Left','Right'):
   get=lambda name:rig.pose.bones['mixamorig:'+side+name].head
   upper=get('ForeArm')-get('Arm');lower=get('Hand')-get('ForeArm')
   u=orientation.inverted()@upper
   sagittal=math.degrees(math.atan2(-u.y,-u.z))
   elbow=math.degrees(upper.angle(lower))
   stats.append((sagittal,elbow,abs(math.degrees(math.atan2(u.x,-u.z)))))
   own_leg=(hip.inverted()@(get('Leg')-get('UpLeg'))).y
   phase.append((sagittal,own_leg))
   if side=='Left':
    for key,val in [('front',sagittal),('back',-sagittal)]:
     if val>peak[key][0]:peak[key]=(val,start+(end-start)*f)
  mesh=body.evaluated_get(b.context.evaluated_depsgraph_get()).data
  tree=BVHTree.FromPolygons([mesh.vertices[i].co for i in indices],faces,all_triangles=True)
  for j in arm:
   p=mesh.vertices[j].co
   loc,normal,index,d=tree.find_nearest(p)
   if loc is None or d>.022:continue
   dist=d if (p-loc).dot(normal)>=0 else -d
   if dist<clear:clear=dist;where=(round(f,3),tuple(round(x,3) for x in rest[j].co))
 def span(k):return (round(min(a[k] for a in stats),1),round(max(a[k] for a in stats),1))
 import numpy as np
 print(clip,'sagittal',span(0),'elbow',span(1),'lateral',span(2),'arm-versus-own-thigh signal correlation',round(float(np.corrcoef(np.array(phase).T)[0,1]),3),'signed sampled torso clearance',round(clear*1000,2),'mm',where,flush=True)
 for label,(_,frame) in peak.items():
  seek(frame)
  p=rig.pose.bones['mixamorig:Hips'].head
  render('Natural-'+clip.replace(' ','-')+'-'+label,(p.x,p.y,.91),(1,-.24,.08),2.02)

