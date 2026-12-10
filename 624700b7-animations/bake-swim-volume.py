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


import numpy as np, sys, struct, json
filename=os.path.abspath(sys.argv[-1])
with open(filename,'rb') as f:
 h=f.read(20);n=struct.unpack_from('<I',h,12)[0];g=json.loads(f.read(n));f.read(8);buf=f.read()
mesh=next(m for m in g['meshes'] if m.get('name')=='Torso')
a=g['accessors'][mesh['primitives'][0]['attributes']['POSITION']]
view=g['bufferViews'][a['bufferView']]
assert len(body.data.vertices)==a['count']
coords=np.frombuffer(buf,dtype='<f4',count=3*a['count'],offset=view.get('byteOffset',0)+a.get('byteOffset',0)).reshape(-1,3)
xyz=coords[:,[0,2,1]].copy();xyz[:,1]*=-1
r=np.empty(len(body.data.vertices)*3,dtype=np.float32);body.data.vertices.foreach_get('co',r);r=r.reshape(-1,3)
assert np.max(np.abs(r-xyz))<.00002,'Vertex order differs from the GLB'
sx=np.abs(r[:,0]);y=r[:,1];z=r[:,2]
def smooth(x):
 x=np.clip(x,0,1);return x*x*(3-2*x)
mask=smooth((sx-.107)/.049)*smooth((.273-sx)/.055)*smooth((z-1.283)/.048)*smooth((1.495-z)/.032)
selected=np.where(mask>.002)[0]
all_edges=np.empty(len(body.data.edges)*2,dtype=np.int32)
body.data.edges.foreach_get('vertices',all_edges);all_edges=all_edges.reshape(-1,2)
starts=np.r_[all_edges[:,0],all_edges[:,1]];ends=np.r_[all_edges[:,1],all_edges[:,0]]
counts=np.maximum(np.bincount(starts,minlength=len(r)),1)[:,None]
weights=np.zeros((len(selected),len(body.vertex_groups)),dtype=np.float32)
for i,index in enumerate(selected):
 for item in body.data.vertices[index].groups:weights[i,item.group]=item.weight
edge_center=(r[all_edges[:,0]]+r[all_edges[:,1]])/2
edge_length=np.linalg.norm(r[all_edges[:,0]]-r[all_edges[:,1]],axis=1)
region=(np.abs(edge_center[:,0])>.095)&(np.abs(edge_center[:,0])<.255)&(edge_center[:,2]>1.285)&(edge_center[:,2]<1.475)&(edge_length>.0015)
ei,ej=all_edges[region].T;den=edge_length[region]
def coords_eval():
 data=body.evaluated_get(b.context.evaluated_depsgraph_get()).data
 dst=np.empty(len(r)*3,dtype=np.float32);data.vertices.foreach_get('co',dst);return dst.reshape(-1,3)
def sample_correction(p):
 desired=p.copy()
 for _ in range(13):
  accum=np.zeros_like(p);np.add.at(accum,starts,desired[ends])
  lap=accum/counts-desired
  desired+=lap*mask[:,None]*.56
 diff=desired-p
 for s,side in ((1,'Left'),(-1,'Right')):
  root=rig.pose.bones['mixamorig:'+side+'Arm'];end=rig.pose.bones['mixamorig:'+side+'ForeArm']
  root_pos=np.array(root.head);axis=np.array((end.head-root.head).normalized())
  radial=p-root_pos;radial-=np.outer(radial@axis,axis)
  radius=np.linalg.norm(radial,axis=1)
  ring=smooth((sx-.151)/.033)*smooth((.275-sx)/.054)*mask*(r[:,0]*s>0)
  # Keep a rounded deltoid where the rotating humerus meets the chest.
  bias=np.clip(.047-radius,0,.019)*ring*.77
  diff+=radial*(bias/np.maximum(.009,radius))[:,None]
 d=diff[selected]
 scale=np.minimum(1,.027/np.maximum(.00001,np.linalg.norm(d,axis=1)))
 d*=scale[:,None]
 return d
phases=[0,.125,.25,.375,.5,.625,.75,.875]
result={}
for clip in swims:
 start,end=set_clip(clip)
 rows=[]
 for f in phases:
  seek(start+(end-start)*f)
  p=coords_eval()
  d=sample_correction(p)
  mats=[]
  for group in body.vertex_groups:
   bone=rig.pose.bones.get(group.name)
   mats.append(np.array((bone.matrix@bone.bone.matrix_local.inverted()).to_3x3()) if bone else np.eye(3))
  deformation=np.einsum('vg,gij->vij',weights,np.array(mats))
  delta=np.linalg.solve(deformation,d[:,:,None])[:,:,0]
  mag=np.linalg.norm(delta,axis=1);delta*=np.minimum(1,.045/np.maximum(mag,.00001))[:,None]
  keep=np.linalg.norm(delta,axis=1)>.00010
  kept=delta[keep]
  rows.append({'indices':selected[keep].tolist(),'values':np.column_stack((kept[:,0],kept[:,2],-kept[:,1])).round(6).tolist()})
 print(clip,'correctives',len(rows),'vertices',len(selected),flush=True)
 result[clip]=rows
with open('swim-volume-corrections.json','w') as file:json.dump(result,file)
