import bpy as b, numpy as np, sys, json, os
from mathutils import Vector
args=sys.argv[sys.argv.index('--')+1:]
def measure(filename, dense=False):
 b.ops.wm.read_factory_settings(use_empty=True)
 b.ops.import_scene.gltf(filepath=os.path.abspath(filename))
 scene=b.context.scene
 rig=next(o for o in scene.objects if o.type=='ARMATURE')
 obj=max((o for o in scene.objects if o.type=='MESH'),key=lambda o:len(o.data.vertices))
 def positions(mesh):
  out=np.empty(len(mesh.vertices)*3,dtype=np.float32);mesh.vertices.foreach_get('co',out);return out.reshape(-1,3)
 rest=positions(obj.data)
 pairs=np.empty(len(obj.data.edges)*2,dtype=np.int32);obj.data.edges.foreach_get('vertices',pairs);pairs=pairs.reshape(-1,2)
 a,c=rest[pairs[:,0]],rest[pairs[:,1]]
 center=(a+c)*.5;size=np.linalg.norm(a-c,axis=1)
 keep=(np.abs(center[:,0])>.095)&(np.abs(center[:,0])<.255)&(center[:,2]>1.285)&(center[:,2]<1.475)&(size>.0015)
 d=size[keep];i,j=pairs[keep].T
 tracks={}
 for tr in rig.animation_data.nla_tracks:
  if len(tr.strips):tracks[tr.name]=(tr.strips[0].action,tr.strips[0].action_slot)
  tr.mute=True
 keys=obj.data.shape_keys
 morph={}
 if keys and keys.animation_data:
  for tr in keys.animation_data.nla_tracks:
   if len(tr.strips):morph[tr.name]=tr.strips[0]
   tr.mute=True
 out={}
 for name in ('Idle','Walk','Run in place','Swim breaststroke','Tread water'):
  action,slot=tracks[name];rig.animation_data.action=action;rig.animation_data.action_slot=slot
  if morph:
   keys.animation_data.action=None
   keys.key_blocks[1].value=0
   if name in morph:
    keys.animation_data.action=morph[name].action
    keys.animation_data.action_slot=morph[name].action_slot
  start,end=action.frame_range;results=[]
  count=round((end-start)*2)+1 if dense and name in ('Swim breaststroke','Tread water') else 13
  for f in np.linspace(start,end,count):
   scene.frame_set(int(f),subframe=float(f-int(f)))
   p=positions(obj.evaluated_get(b.context.evaluated_depsgraph_get()).data)
   ratios=np.linalg.norm(p[i]-p[j],axis=1)/d
   results.append((float(np.percentile(ratios,95)),float(ratios.max()),float(f)))
  out[name]={'p95':max(r[0] for r in results),'max':max(r[1] for r in results),'frame':max(results)[2]}
 print('RESULT',filename,json.dumps(out),flush=True)
for filename in args:measure(filename,'dense' in os.environ.get('SHOULDER_TEST_MODE',''))

