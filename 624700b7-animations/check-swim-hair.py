import bpy as b, os, json, math
from mathutils import Vector, Quaternion
from mathutils.bvhtree import BVHTree
b.ops.wm.read_factory_settings(use_empty=True)
b.ops.import_scene.gltf(filepath=os.path.abspath('624700b7-animations/624700b7-female-animations.glb'))
scene=b.context.scene
rig=next(o for o in scene.objects if o.type=='ARMATURE')
body=max((o for o in scene.objects if o.type=='MESH'),key=lambda o:len(o.data.vertices))
tail=next(o for o in scene.objects if o.type=='MESH' and o.name=='Tied hair')
head=rig.pose.bones['mixamorig:Head']
pivot=Vector((0,.091,1.553))
points=[tail.matrix_world@v.co for v in tail.data.vertices if v.co.z<1.534][::4]
faces0=[tuple(p.vertices) for p in body.data.polygons]
mask=[abs(v.co.x)<.19 and .98<v.co.z<1.579 for v in body.data.vertices]
faces=[f for f in faces0 if all(mask[i] for i in f)]
indices=sorted(set(i for f in faces for i in f)); remap={i:k for k,i in enumerate(indices)}
faces=[tuple(remap[i] for i in f) for f in faces]
candidates=[0]+[sign*angle for angle in range(5,101,5) for sign in (1,-1)]
def rotated(angle):
 q=Quaternion((1,0,0),math.radians(angle))
 return [pivot+q@(p-pivot) for p in points]
pointsets={angle:rotated(angle) for angle in candidates}
report={}
for name in ('Swim breaststroke','Tread water'):
 action=next(a for a in b.data.actions if a.name==name)
 rig.animation_data_clear(); a=rig.animation_data_create();a.action=action;a.action_slot=action.slots[0]
 start,end=action.frame_range
 span=(end-start)/scene.render.fps
 count=round(span*30)+1
 data=[]
 for k in range(count):
  f=start+(end-start)*k/(count-1);scene.frame_set(int(f),subframe=f-int(f))
  world=rig.matrix_world@head.matrix@head.bone.matrix_local.inverted()@rig.matrix_world.inverted()
  evaluated=body.evaluated_get(b.context.evaluated_depsgraph_get()).data
  tree=BVHTree.FromPolygons([body.matrix_world@evaluated.vertices[i].co for i in indices],faces,all_triangles=True)
  scores={}
  for angle,pts in pointsets.items():
   dists=[]
   for p in pts:
    q=world@p
    loc,normal,idx,d=tree.find_nearest(q)
    if loc is not None:dists.append(d if (q-loc).dot(normal)>=0 else -d)
   scores[str(angle)]=min(dists,default=0)
  data.append({'time':span*k/(count-1),'scores':scores})
 report[name]=data
 worst={i:min(x['scores'][str(i)] for x in data) for i in candidates}
 print(name,len(points),'points',count,'frames; baseline',worst[0], 'best',max(worst,key=worst.get),max(worst.values()),'safe',[i for i in candidates if worst[i]>=.003],flush=True)
with open('624700b7-animations/hair-clearance.json','w') as f: json.dump(report,f)
