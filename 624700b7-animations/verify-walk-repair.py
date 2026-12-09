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
  if name not in bindings[owner]:continue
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
def region(mask):
 polys=[tuple(p.vertices) for p in body.data.polygons if all(mask(body.data.vertices[i].co) for i in p.vertices)]
 ids=sorted({i for f in polys for i in f});lookup={i:j for j,i in enumerate(ids)}
 return ids,[tuple(lookup[i] for i in f) for f in polys]
torso=region(lambda p:abs(p.x)<.169 and .65<p.z<1.55)
arms=region(lambda p:abs(p.x)>.25 and p.z>1.27)
left=region(lambda p:p.x>0 and p.z<.17)
right=region(lambda p:p.x<0 and p.z<.17)
def tree(vertices,group):
 ids,faces=group
 return BVHTree.FromPolygons([vertices[i].co for i in ids],faces,all_triangles=True)
for clip in ('Walk','Walk in place'):
 start,end=set_clip(clip)
 shoulders=[];feet=[];floor=[];foot_hits=arm_hits=0;arm_pairs=0
 for i in range(round((end-start)*2)+1):
  seek(start+(end-start)*i/max(1,round((end-start)*2)))
  bone=lambda name:rig.pose.bones['mixamorig:'+name].head
  shoulders.append((bone('LeftArm')-bone('RightArm')).length)
  feet.append(abs(bone('LeftFoot').x-bone('RightFoot').x))
  v=body.evaluated_get(b.context.evaluated_depsgraph_get()).data.vertices
  floor.append(min(v[j].co.z for j in left[0]+right[0]))
  pairs=tree(v,torso).overlap(tree(v,arms));arm_hits+=bool(pairs);arm_pairs+=len(pairs)
  foot_hits+=bool(tree(v,left).overlap(tree(v,right)))
 print(clip,'shoulders cm',round(sum(shoulders)/len(shoulders)*100,2),'ankle width min/mean cm',round(min(feet)*100,2),round(sum(feet)/len(feet)*100,2),'arm contact frames/pairs',arm_hits,arm_pairs,'foot contact frames',foot_hits,'min floor mm',round(min(floor)*1000,1),flush=True)
 if 'walk-repair-check' not in __import__('sys').argv[-1]:continue
 for label,f in (('a',.18),('b',.58)):
  seek(start+(end-start)*f)
  p=rig.pose.bones['mixamorig:Hips'].head
  render('Repaired-'+clip.replace(' ','-')+'-'+label,(p.x,p.y,.91),(.34,-1,.05),2.04)




