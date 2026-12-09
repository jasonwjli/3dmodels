import bpy as b, bmesh, os, math
from mathutils import Vector,Quaternion
b.ops.wm.read_factory_settings(use_empty=True)
b.ops.import_scene.gltf(filepath='624700b7-female-animations.glb')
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
# Evaluate the swim first, then switch to the other clips to test that the ponytail returns.
for name in [*swims]+[n for n in bindings[rig] if n not in swims]:
 start,end=set_clip(name);seek((start+end)*.5)
 expected=([0,1,1,1] if name in swims else [1,0,0,0])
 values=[weight(o) for o in (bun,tail,ties,locks)]
 assert all(abs(x-y)<1e-5 for x,y in zip(values,expected)), (name,values)
 print(name,'bun, ponytail, tie, locks:',values,flush=True)
 if name=='Idle':render('Idle-ponytail',(0,.02,1.52),(1,.78,.17),.55)
mask=[abs(v.co.x)<.21 and .96<v.co.z<1.579 for v in body.data.vertices]
faces=[tuple(p.vertices) for p in body.data.polygons if all(mask[i] for i in p.vertices)]
inds=sorted(set(i for f in faces for i in f));remap={i:j for j,i in enumerate(inds)}
faces=[tuple(remap[i] for i in f) for f in faces]
for name in swims:
 start,end=set_clip(name)
 minimum=10; max_tail=0
 for i in range(round((end-start)*2)+1):
  seek(start+(end-start)*i/max(1,round((end-start)*2)))
  graph=b.context.evaluated_depsgraph_get()
  grid=body.evaluated_get(graph).data
  verts=[body.matrix_world@grid.vertices[j].co for j in inds]
  tree=BVHTree.FromPolygons(verts,faces,all_triangles=True)
  for v in bun.evaluated_get(graph).data.vertices:
   q=bun.matrix_world@v.co
   loc,normal,idx,d=tree.find_nearest(q)
   if loc is not None:minimum=min(minimum,d if (q-loc).dot(normal)>=0 else -d)
  max_tail=max(max_tail,extent(tail))
 print(name,'bun clearance in mm',round(minimum*1000,2),'max hidden tail extent in mm',round(max_tail*1000,4),flush=True)
 assert minimum>.001 and max_tail<.0001,(name,minimum,max_tail)
 seek(start+(end-start)*.4)
 hip=rig.pose.bones['mixamorig:Hips'].head
 render(name.replace(' ','-')+'-updo',(hip.x,hip.y,max(.38,hip.z)),(.92,-.65,.28),1.9)
 head=rig.pose.bones['mixamorig:Head']
 p=head.head+(head.tail-head.head)*.6
 render(name.replace(' ','-')+'-updo-detail',p,(1,.92,.36),.44)

