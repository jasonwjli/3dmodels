import bpy as b, bmesh, os, math
from mathutils import Vector,Quaternion
b.ops.wm.read_factory_settings(use_empty=True)
b.ops.import_scene.gltf(filepath=os.path.abspath(__import__('sys').argv[-1]))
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
owners=[rig]+[o.data.shape_keys for o in (bun,tail,ties,locks,body)]
bindings={}
for owner in owners:
 anim=owner.animation_data
 bindings[owner]={t.name:(t.strips[0].action,t.strips[0].action_slot) for t in anim.nla_tracks if len(t.strips)}
 for track in anim.nla_tracks:track.mute=True
def set_clip(name):
 for owner in owners:
  if name not in bindings[owner]:
   owner.animation_data.action=None
   owner.key_blocks[1].value=0
   continue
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

bm=bmesh.new();bm.from_mesh(body.data)
bmesh.ops.remove_doubles(bm,verts=list(bm.verts),dist=.00002)
assert not any(e.is_boundary for e in bm.edges)
remaining=set(bm.verts);stack=[remaining.pop()]
while stack:
 v=stack.pop()
 for edge in v.link_edges:
  n=edge.other_vert(v)
  if n in remaining:remaining.remove(n);stack.append(n)
assert not remaining
bm.free()
print('Body is one closed component',flush=True)
for clip in ('Idle','Walk','Run in place',*swims):
 start,end=set_clip(clip);seek((start+end)*.5)
 assert abs(weight(bun)-(0 if clip in swims else 1))<.00001
for clip in swims:
 start,end=set_clip(clip)
 for name,phase in [('reach',.12),('pull',.42),('recovery',.73)]:
  seek(start+(end-start)*phase)
  left=rig.pose.bones['mixamorig:LeftArm'].head
  right=rig.pose.bones['mixamorig:RightArm'].head
  middle=(left+right)*.5
  delta=rig.pose.bones['mixamorig:Spine2'].matrix@rig.pose.bones['mixamorig:Spine2'].bone.matrix_local.inverted()
  front=delta.to_quaternion()@Vector((.58,-1,.18))
  rear=delta.to_quaternion()@Vector((-.58,1,.20))
  for label,direction in [('front',front),('rear',rear)]:
   render('Volume-'+clip.replace(' ','-')+'-shoulder-'+name+'-'+label,middle,direction,.82)


