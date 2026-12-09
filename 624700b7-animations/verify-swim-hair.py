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
tail=next(o for o in scene.objects if o.type=='MESH' and o.name=='Tied hair')
details=next(o for o in scene.objects if o.type=='MESH' and o.name.startswith('Tapered locks'))
mask=[abs(v.co.x)<.19 and .98<v.co.z<1.579 for v in body.data.vertices]
faces=[tuple(p.vertices) for p in body.data.polygons if all(mask[i] for i in p.vertices)]
indices=sorted(set(i for f in faces for i in f));remap={i:k for k,i in enumerate(indices)}
faces=[tuple(remap[i] for i in f) for f in faces]
points=[(o,[v.index for v in o.data.vertices if v.co.z<1.550 and (o is tail or v.co.y>.065)]) for o in (tail,details)]
for clip in ('Swim breaststroke','Tread water'):
 action=next(a for a in b.data.actions if a.name==clip)
 rig.animation_data_clear();anim=rig.animation_data_create()
 anim.action=action;anim.action_slot=action.slots[0]
 start,end=action.frame_range
 minimum=10;worst=start;where=None
 def seek(frame):scene.frame_set(int(frame),subframe=frame-int(frame))
 for i in range(round((end-start)*2)+1):
  frame=start+(end-start)*i/max(1,round((end-start)*2))
  seek(frame)
  graph=b.context.evaluated_depsgraph_get()
  mesh=body.evaluated_get(graph).data
  tree=BVHTree.FromPolygons([body.matrix_world@mesh.vertices[j].co for j in indices],faces,all_triangles=True)
  for o,selections in points:
   mesh=o.evaluated_get(graph).data
   for j in selections:
    q=o.matrix_world@mesh.vertices[j].co
    hit,normal,index,d=tree.find_nearest(q)
    if hit is None:continue
    d=d if (q-hit).dot(normal)>=0 else -d
    if d<minimum:minimum=d;worst=frame;where=(o.name,tuple(o.data.vertices[j].co))
 print(clip,'minimum clearance',round(minimum*1000,2),'mm at frame',round(worst,2),where,flush=True)
 seek(worst)
 p=rig.pose.bones['mixamorig:Hips'].head
 render(clip.replace(' ','-')+'-hair-clearance',(p.x,p.y,max(.38,p.z)),(.92,-.65,.28),2.02)


