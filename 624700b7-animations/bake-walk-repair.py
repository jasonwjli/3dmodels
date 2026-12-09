import bpy as b, json, math, struct, os
from mathutils import Vector, Quaternion, Matrix
filename='../_Archive-624700b7/624700b7-female-before-narrow-walk.glb.bak'
with open(filename,'rb') as stream:
 header=stream.read(20); gltf=json.loads(stream.read(struct.unpack_from('<I',header,12)[0]))
b.ops.wm.read_factory_settings(use_empty=True)
b.ops.import_scene.gltf(filepath=os.path.abspath('walk-repair-base.glb'))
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


def seek(f):scene.frame_set(int(f),subframe=f-int(f))
def activate(name):
 action,slot=tracks[name]
 rig.animation_data.action=action;rig.animation_data.action_slot=slot
 return action.frame_range
start,end=activate('Idle')
seek((start+end)/2)
idle_width=abs(pose('LeftFoot').head.x-pose('RightFoot').head.x)
print('Idle ankle width',idle_width,flush=True)
baked={}
for clip in (a for a in gltf['animations'] if a['name'] in ('Walk','Walk in place')):
 name=clip['name'];start,end=activate(name)
 t0,t1=sample_time(clip);count=round((t1-t0)*60)+1
 times=[t0+(t1-t0)*k/(count-1) for k in range(count)]
 feet={side:[] for side in ('Left','Right')}
 for k in range(count):
  seek(start+(end-start)*k/(count-1))
  for side in feet:
   p=pose(side+'Foot')
   feet[side].append((p.head.copy(),p.matrix.to_quaternion()))
 centers={side:(min(p.y for p,q in points)+max(p.y for p,q in points))/2 for side,points in feet.items()}
 keys={side+j:[] for side in feet for j in ('ShoulderOffset','UpLeg','Leg','Foot')}
 for k in range(count):
  for side in feet:pose(side+'Shoulder').matrix_basis.identity()
  seek(start+(end-start)*k/(count-1))
  chest=world_delta(pose('Spine2'))
  for side,s in (('Left',1),('Right',-1)):
   shoulder=pose(side+'Shoulder')
   frame=(shoulder.parent.matrix@shoulder.parent.bone.matrix_local.inverted()@shoulder.bone.matrix_local).to_quaternion()
   shoulder.location+=frame.inverted()@(chest@Vector((-s*.009,0,-.010)))
   b.context.view_layer.update()
   hip=pose(side+'UpLeg')
   shin=pose(side+'Leg')
   foot=pose(side+'Foot')
   old_knee=shin.head.copy()
   target,foot_rot=feet[side][k]
   target=target.copy()
   target.x=pose('Hips').head.x+s*idle_width*.5
   target.y=centers[side]+.9*(target.y-centers[side])
   offset=target-hip.head
   reach=min(offset.length,hip.bone.length+shin.bone.length-.0002)
   axis=offset.normalized()
   pole=Vector((0,-1,0))
   pole=(pole-axis*axis.dot(pole)).normalized()
   a,bone_len=hip.bone.length,shin.bone.length
   bend=(reach*reach+a*a-bone_len*bone_len)/(2*reach)
   knee=hip.head+axis*bend+pole*math.sqrt(max(0,a*a-bend*bend))
   target=hip.head+axis*reach
   aim(side+'UpLeg',knee-hip.head,1)
   aim(side+'Leg',target-shin.head,1)
   set_world(foot,foot_rot)
  for key,rows in keys.items():
   if key.endswith('Offset'):
    p=pose(key[:-6]);i=indices[p.name]
    rows.append(list(gltf_pose_rotation(parents[i]).inverted()@(convert@(p.head-p.parent.head))))
   else:
    q=channel_value(key)
    if rows and sum(v*w for v,w in zip(q,rows[-1]))<0:q=[-v for v in q]
    rows.append(q)
 baked[name]={'times':times,'tracks':keys}
 print(name,'sampled',count,'frames',flush=True)
with open('walk-repair-tracks.json','w') as f:json.dump(baked,f)
