import bpy as b, bmesh, os, math, sys
from mathutils import Vector,Quaternion
args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
source=args[0] if args else 'prop-animations-check.glb'
out=args[1] if len(args)>1 else os.path.join(os.getcwd(),'Previews')
family=args[2] if len(args)>2 else None
grips='grips' in args
if family=='all':family=None
b.ops.wm.read_factory_settings(use_empty=True)
b.ops.import_scene.gltf(filepath=source)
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
 scene.render.filepath=os.path.join(out,name+'.png');b.ops.render.render(write_still=True)



os.makedirs(out,exist_ok=True)



props={o.name.replace(' Prop',''):o for o in scene.objects if o.name.endswith(' Prop')}
owners=[rig,*props.values()]
owners.extend(o.data.shape_keys for o in scene.objects if o.type=='MESH' and o.data.shape_keys and o.data.shape_keys.animation_data)
bindings={}
for owner in owners:
 anim=owner.animation_data
 bindings[owner]={t.name:(t.strips[0].action,t.strips[0].action_slot) for t in anim.nla_tracks if len(t.strips)}
 for t in anim.nla_tracks:t.mute=True
def clip(name):
 for owner in owners:
  a=owner.animation_data
  a.action=None
  if name in bindings[owner]:
   action,slot=bindings[owner][name];a.action=action;a.action_slot=slot
  elif hasattr(owner,'key_blocks'):
   for key in owner.key_blocks[1:]:key.value=0
 return bindings[rig][name][0].frame_range
for name in list(bindings[rig]):
 prop=name.split('-')[0] if name.split('-')[0] in props else None
 if family and prop!=family and name not in ('Idle','Walk'):continue
 if not prop and name not in ('Idle','Walk','Swim breaststroke'):continue
 start,end=clip(name)
 wrist=[]
 for i in range(13):
  f=start+(end-start)*i/12;scene.frame_set(int(f),subframe=f-int(f))
  shown=[k for k,o in props.items() if max(abs(s) for s in o.scale)>.5]
  assert shown==([prop] if prop else []),(name,shown)
  wrist.append(rig.pose.bones['mixamorig:RightHand'].head.copy())
 if prop and name.endswith('-Fire'):
  assert max((p-wrist[0]).length for p in wrist)>.003
 print('OK',name,flush=True)
 if prop and name.endswith('-Fire'):
  f=start+(end-start)*.225;scene.frame_set(int(f),subframe=f-int(f))
  evaluated=body.evaluated_get(b.context.evaluated_depsgraph_get()).data
  floor=min((body.matrix_world@v.co).z for v in evaluated.vertices)
  print('Pose lowest vertex',name,round(floor*1000,1),'mm',flush=True)
  prone='-Prone-' in name
  if not grips:render('Prop-'+name,(0,-.16,.29 if prone else (.74 if '-Kneeling-' in name else .94)),(.91,-.54,.22),2.0 if prone else 1.95)
 if prop and grips:
  f=start+(end-start)*(.225 if name.endswith('-Fire') else .5)
  scene.frame_set(int(f),subframe=f-int(f))
  hands=[rig.matrix_world @ rig.pose.bones['mixamorig:'+s+'Hand'].head for s in ('Left','Right')]
  center=(hands[0]+hands[1])*.5+Vector((0,-.06,0))
  render('Grip-'+name,center,(.98,-.27,.24),.42)

