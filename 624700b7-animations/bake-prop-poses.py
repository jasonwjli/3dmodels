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



def local(name,axis,angle):
 bone=pose(name);q=bone.bone.matrix_local.to_quaternion()
 bone.rotation_mode='QUATERNION';bone.rotation_quaternion=q.inverted()@Quaternion(axis,angle)@q
def limb(names,target,pole):
 first,second,last=map(pose,names)
 delta=target-first.head;axis=delta.normalized()
 length=max(.03,min(delta.length,first.bone.length+second.bone.length-.002))
 p=(pole-axis*axis.dot(pole)).normalized()
 a,c=first.bone.length,second.bone.length
 d=(length*length+a*a-c*c)/(2*length)
 mid=first.head+axis*d+p*math.sqrt(max(0,a*a-d*d))
 aim(names[0],mid-first.head,1)
 aim(names[1],first.head+axis*length-second.head,1)
def rig_pose(prop,stance,t,kick):
 for p in rig.pose.bones:p.matrix_basis.identity()
 breathing=.0025*math.sin(2*math.pi*t)
 hips=pose('Hips')
 z={'Standing':.915,'Kneeling':.455,'Prone':.187}[stance]
 hips.location=hips.bone.matrix_local.to_quaternion().inverted()@Vector((0,0,z-.95+breathing))
 tilt={'Standing':.06,'Kneeling':.11,'Prone':1.52}[stance]
 local('Hips',(1,0,0),tilt-.024*kick)
 local('Spine2',(1,0,0),.025-.017*kick)
 if stance=='Prone':local('Head',(1,0,0),-1.22)
 b.context.view_layer.update()
 feet={
  'Standing':((.107,-.145,.093),(-.107,.147,.093)),
  'Kneeling':((.108,-.30,.093),(-.122,.448,.069)),
  'Prone':((.135,.81,.077),(-.135,.80,.077))
 }[stance]
 for side,target in zip(('Left','Right'),feet):
  # Knee points toward the open side of the posed leg.
  pole=Vector((0,0,-1) if stance=='Prone' else (0,-1,0))
  limb([side+'UpLeg',side+'Leg',side+'Foot'],Vector(target),pole)
  foot=pose(side+'Foot')
  foot_q=foot.bone.matrix_local.to_quaternion()
  pitch=2.96 if stance=='Prone' else (2.85 if stance=='Kneeling' and side=='Right' else 0)
  set_world(foot,Quaternion((1,0,0),pitch)@foot_q)
 hand_z={'Standing':1.355,'Kneeling':.89,'Prone':.197}[stance]
 y=pose('RightArm').head.y-(.48 if prop=='Pistol' else .34)+.036*kick
 x=-.067 if prop=='Pistol' else -.112
 right=Vector((x,y,hand_z+.016*kick+breathing))
 left=right+Vector((.062,-(.043 if prop=='Pistol' else .152),.003 if prop=='Pistol' else .018))
 for side,p in (('Right',right),('Left',left)):
  q=1 if side=='Left' else -1
  limb([side+'Arm',side+'ForeArm',side+'Hand'],p,Vector((q*.30,.10,-1)))
  direction=Vector((0,-1,.09*kick)) if side=='Right' else Vector((-.22,-1,.12))
  set_world(pose(side+'Hand'),direction.to_track_quat('Y','Z'))
  for digit in ('Index','Middle','Ring','Pinky'):
   for j,angle in enumerate((.32,.59,.38),1):local(side+'Hand'+digit+str(j),(0,1,0),q*angle)
 b.context.view_layer.update()

rig.animation_data_clear()
mounted=pose('RightHand')
mount=rest_world(indices[mounted.name]).inverted()@convert@mounted.bone.matrix_local.to_quaternion()
result={'mount':[mount.x,mount.y,mount.z,mount.w],'clips':{}}
body=max((o for o in scene.objects if o.type=='MESH'),key=lambda o:len(o.data.vertices))
keys=['Hips','Spine2','Head']+[s+n for s in ('Left','Right') for n in ('UpLeg','Leg','Foot','Arm','ForeArm','Hand')]+[s+'Hand'+d+str(i) for s in ('Left','Right') for d in ('Index','Middle','Ring','Pinky') for i in (1,2,3)]
for prop in ('Pistol','Rifle','MP5','MK4'):
 for stance in ('Standing','Kneeling','Prone'):
  for state in ('Hold','Fire'):
   duration=1.5 if state=='Hold' else .8
   count=31 if state=='Hold' else 33
   times=[i*duration/(count-1) for i in range(count)]
   channels={name:[] for name in keys};translation=[]
   for i,time in enumerate(times):
    f=time/duration
    kick=(max(0,1-abs(f-.22)/(.095 if f<.22 else .46)) if state=='Fire' else 0)
    rig_pose(prop,stance,f,kick)
    evaluated=body.evaluated_get(b.context.evaluated_depsgraph_get()).data
    floor=min((body.matrix_world@v.co).z for v in evaluated.vertices)
    root=convert@pose('Hips').head
    root.y+=.001-floor
    translation.append(list(root))
    for key,rows in channels.items():
     q=channel_value(key)
     if rows and sum(a*b for a,b in zip(q,rows[-1]))<0:q=[-v for v in q]
     rows.append(q)
   result['clips'][prop+'-'+stance+'-'+state]={'prop':prop,'times':times,'rotations':channels,'hips':translation}
   print(prop,stance,state,flush=True)
with open('prop-animation-tracks.json','w') as f:json.dump(result,f)


