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
def set_world(p,q):
 parent=p.parent
 frame=(parent.matrix@parent.bone.matrix_local.inverted()@p.bone.matrix_local).to_quaternion()
 p.rotation_mode='QUATERNION';p.rotation_quaternion=frame.inverted()@q
 b.context.view_layer.update()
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

names=['Walk','Walk in place','Run in place','Run']
baked={}
for clip in (a for a in gltf['animations'] if a['name'] in names):
 name=clip['name'];act,slot=tracks[name]
 rig.animation_data.action=act;rig.animation_data.action_slot=slot
 start,end=act.frame_range;t0,t1=sample_time(clip)
 count=round((t1-t0)*60)+1
 running=name.startswith('Run')
 joint_names=[side+bone for side in ('Left','Right') for bone in ('Arm','ForeArm','Hand')]
 joint_names+=['LeftShoulderOffset','RightShoulderOffset']
 if running:joint_names+=['Spine2','LeftShoulder','RightShoulder']
 keys={j:[] for j in joint_names};times=[]
 def seek(t):
  f=start+(end-start)*t;scene.frame_set(int(f),subframe=f-int(f))
 # Fit the dominant stride harmonic to sagittal thigh travel, then delay the arms slightly.
 samples=[]
 for j in range(32):
  phase=2*math.pi*j/32;seek(j/32)
  hips=world_delta(pose('Hips')).inverted()
  def thigh(side):return (hips@(pose(side+'Leg').head-pose(side+'UpLeg').head).normalized()).y
  samples.append((phase,(thigh('Left')-thigh('Right'))/2))
 A=sum(math.cos(p)*v for p,v in samples);B=sum(math.sin(p)*v for p,v in samples)
 angle=math.atan2(B,A)
 lag=(.018 if running else .035)/(t1-t0)*2*math.pi
 for k in range(count):
  f=k/(count-1)
  for side in ('Left','Right'):pose(side+'Shoulder').matrix_basis.identity()
  seek(f);times.append(t0+(t1-t0)*f)
  cycle=2*math.pi*f-angle-lag
  if running:
   chest=pose('Spine2')
   chest_axis=world_delta(chest)@Vector((1,0,0))
   set_world(chest,Quaternion(chest_axis,math.radians(4.0))@chest.matrix.to_quaternion())
  torso=world_delta(pose('Spine2'))
  for s,side in ((1,'Left'),(-1,'Right')):
   shoulder=pose(side+'Shoulder')
   G=(shoulder.parent.matrix@shoulder.parent.bone.matrix_local.inverted()@shoulder.bone.matrix_local).to_quaternion()
   shoulder.location+=G.inverted()@(torso@Vector((s*(.043 if name=='Walk' else (.023 if not running else .020)),0,0)))
   b.context.view_layer.update()
   swing=s*math.cos(cycle)
   if running:
    shoulder=pose(side+'Shoulder')
    axis=torso@Vector((0,0,1))
    set_world(shoulder,Quaternion(axis,-s*swing*math.radians(3.3))@shoulder.matrix.to_quaternion())
   front,back=(30,23) if running else (23,11)
   upper_angle=math.radians(swing*(front if swing>=0 else back))
   follow=s*math.cos(cycle-.17)
   elbow=math.radians((78+3*follow) if running else (16+3*follow))
   upper=Vector((s*(.15 if running else (.17 if name=='Walk' else .15)),-math.sin(upper_angle),-math.cos(upper_angle))).normalized()
   lower_angle=upper_angle+elbow
   lower=Vector((s*(.090 if running else .092),-math.sin(lower_angle),-math.cos(lower_angle))).normalized()
   aim(side+'Arm',torso@upper,1)
   aim(side+'ForeArm',torso@lower,1)
   wrist_lag=math.radians((2.7 if running else 3.5)*s*math.sin(cycle-.27))
   hand_angle=lower_angle+wrist_lag
   along=(torso@Vector((s*.085,-math.sin(hand_angle),-math.cos(hand_angle)))).normalized()
   thumb=torso@Vector((0,0,1) if running else (0,-1,0))
   thumb=(thumb-along*along.dot(thumb)).normalized()
   target=Matrix((along,thumb,along.cross(thumb))).transposed()
   source=Matrix(((s,0,0),(0,-1,0),(0,0,-s))).transposed()
   aim(side+'Hand',along,1,(target@source.inverted()).to_quaternion())
  for key,rows in keys.items():
   if key.endswith('Offset'):
    n=key[:-6];p=pose(n);i=indices['mixamorig:'+n]
    local=gltf_pose_rotation(parents[i]).inverted()@(convert@(p.head-p.parent.head))
    rows.append(list(local))
    continue
   q=channel_value(key)
   if rows and sum(a*b for a,b in zip(q,rows[-1]))<0:q=[-x for x in q]
   rows.append(q)
 baked[name]={'times':times,'tracks':keys}
 print(name,count,'samples, leg phase',round(angle,2),flush=True)
with open('natural-arm-tracks.json','w') as file:json.dump(baked,file)




