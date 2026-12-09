import bpy as b, json, math, struct, os
from mathutils import Vector, Quaternion, Matrix
filename='624700b7-female-animations.glb'
with open(filename,'rb') as stream:
 header=stream.read(20); gltf=json.loads(stream.read(struct.unpack_from('<I',header,12)[0]))
b.ops.wm.read_factory_settings(use_empty=True)
b.ops.import_scene.gltf(filepath=filename)
scene=b.context.scene
rig=next(o for o in scene.objects if o.type=='ARMATURE')
tracks={t.name:(t.strips[0].action,t.strips[0].action_slot) for t in rig.animation_data.nla_tracks if len(t.strips)}
for t in rig.animation_data.nla_tracks:t.mute=True
nodes=gltf['nodes']; parents={c:i for i,n in enumerate(nodes) for c in n.get('children',[])}
indices={n.get('name'):i for i,n in enumerate(nodes)}
rest={}
def rest_world(i):
 if i not in rest:
  x,y,z,w=nodes[i].get('rotation',[0,0,0,1])
  p=rest_world(parents[i]) if i in parents else Quaternion()
  rest[i]=p@Quaternion((w,x,y,z))
 return rest[i]
def pose(name):
 return rig.pose.bones['mixamorig:'+name]
def world_delta(bone):
 return (bone.matrix@bone.bone.matrix_local.inverted()).to_quaternion()
convert=Quaternion((1,0,0),-math.pi/2)
def gltf_pose_rotation(i):
 n=rig.pose.bones.get(nodes[i].get('name',''))
 if n is None:return rest_world(i)
 return convert@world_delta(n)@convert.inverted()@rest_world(i)
def channel_value(name):
 i=indices['mixamorig:'+name]
 q=gltf_pose_rotation(parents[i]).inverted()@gltf_pose_rotation(i)
 q.normalize()
 return [q.x,q.y,q.z,q.w]
def aim(name,desired,mix, basis=None):
 p=pose(name)
 old=p.matrix.to_quaternion()
 bind=p.bone.matrix_local.to_quaternion()
 if basis is None:
  old_direction=old@Vector((0,1,0))
  target=old_direction.rotation_difference(desired.normalized())@old
 else:
  target=basis@bind
 target=old.slerp(target,mix)
 parent=p.parent
 frame=(parent.matrix@parent.bone.matrix_local.inverted()@p.bone.matrix_local).to_quaternion()
 p.rotation_mode='QUATERNION';p.rotation_quaternion=frame.inverted()@target
 b.context.view_layer.update()
def ease(x):
 x=max(0,min(1,x));return x*x*(3-2*x)
def sample_time(clip):
 access=[gltf['accessors'][s['input']] for s in clip['samplers']]
 return min(a['min'][0] for a in access),max(a['max'][0] for a in access)
names=['Idle','Walk','Walk in place','Run in place','Sleep','Lie down','Get up']
baked={}
for clip in (a for a in gltf['animations'] if a['name'] in names):
 name=clip['name']; act,slot=tracks[name]
 rig.animation_data.action=act;rig.animation_data.action_slot=slot
 start,end=act.frame_range; t0,t1=sample_time(clip)
 count=round((t1-t0)*60)+1
 keys={side+bone:[] for side in ('Left','Right') for bone in ('Arm','ForeArm','Hand')}
 times=[]
 for k in range(count):
  f=k/(count-1);frame=start+(end-start)*f
  scene.frame_set(int(frame),subframe=frame-int(frame))
  times.append(t0+(t1-t0)*f)
  torso=world_delta(pose('Spine2'))
  hips=world_delta(pose('Hips'))
  isrun=name=='Run in place'
  locomotion=name in ('Walk','Walk in place','Run in place')
  inbed=name in ('Sleep','Lie down','Get up')
  mix=ease((f-.72)/.28) if name=='Lie down' else (1-ease(f/.26) if name=='Get up' else 1)
  for s,side in ((1,'Left'),(-1,'Right')):
   stride=hips.inverted()@(pose(side+'Leg').head-pose(side+'UpLeg').head).normalized()
   swing=max(-1,min(1,-stride.y/(.42 if isrun else .31))) if locomotion else 0
   # The opposite arm moves forward as the leading leg moves forward.
   upper_angle=-(.40 if isrun else .24)*swing
   elbow=(math.radians(72)+.12*swing if isrun else .19+.095*swing) if locomotion else (.075 if inbed else .10)
   yaw=.115 if isrun else (.16 if inbed else .108)
   upper=Vector((s*yaw,-math.sin(upper_angle),-math.cos(upper_angle))).normalized()
   lower_angle=upper_angle+elbow
   lower=Vector((s*(.075 if not inbed else .15),-math.sin(lower_angle),-math.cos(lower_angle))).normalized()
   aim(side+'Arm',torso@upper,mix)
   aim(side+'ForeArm',torso@lower,mix)
   along=(torso@lower).normalized()
   thumb=torso@Vector((0,-1,0));thumb=(thumb-along*along.dot(thumb)).normalized()
   target=Matrix((along,thumb,along.cross(thumb))).transposed()
   source=Matrix(((s,0,0),(0,-1,0),(0,0,-s))).transposed()
   aim(side+'Hand',along,mix,(target@source.inverted()).to_quaternion())
  for key,rows in keys.items():
   q=channel_value(key)
   if rows and sum(a*b for a,b in zip(q,rows[-1]))<0:q=[-x for x in q]
   rows.append(q)
 baked[name]={'times':times,'tracks':keys}
 print(name,count,'samples',flush=True)
with open('relaxed-arm-tracks.json','w') as file:json.dump(baked,file)
