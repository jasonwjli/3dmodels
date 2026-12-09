import bpy as b
b.ops.wm.read_factory_settings(use_empty=True)
b.ops.import_scene.gltf(filepath='624700b7-female-updo-check.glb')
for action in b.data.actions:
 if action.name.startswith(('Idle','Swim','Tread')):
  print(action.name,[(s.identifier,s.target_id_type) for s in action.slots])
for o in b.context.scene.objects:
 if o.type=='ARMATURE' or (o.type=='MESH' and o.data.shape_keys):
  i=o if o.type=='ARMATURE' else o.data.shape_keys
  d=i.animation_data
  print(o.name,[(t.name,[(s.action.name,s.action_slot.identifier) for s in t.strips]) for t in (d.nla_tracks if d else [])])
