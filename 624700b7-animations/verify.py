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
pose_at={'Idle':0,'Walk':.22,'Walk in place':.22,'Run in place':.24,'Lie down':1,'Sleep':.45,'Get up':.48,'Ride idle':.38,'Ride walk':.29,'Ride run':.29,'Swim breaststroke':.40,'Tread water':.38}
for clip,fraction in pose_at.items():
 action=next(a for a in b.data.actions if a.name==clip)
 rig.animation_data_clear()
 anim=rig.animation_data_create();anim.action=action;anim.action_slot=action.slots[0]
 start,end=action.frame_range;points=[]
 for i in range(9):
  f=start+(end-start)*i/8;scene.frame_set(int(f),subframe=f-int(f))
  points.append([p.head.copy() for p in rig.pose.bones])
 move=max((points[0][j]-p).length for sample in points for j,p in enumerate(sample))
 print(clip,'duration',round((end-start)/scene.render.fps,3),'max joint travel',round(move,4),flush=True)
 if move<.0005:raise RuntimeError('Static animation '+clip)
 f=start+(end-start)*fraction;scene.frame_set(int(f),subframe=f-int(f))
 p=rig.pose.bones['mixamorig:Hips'].head
 render(clip.replace(' ','-'),(p.x,p.y,max(.38,p.z)),(.90,-1,.28),2.12)
