// Blender accepts its scene recipe through the built-in bpy console. All file names are fixed.
export function studioScene(frames:number,size:number,actor:boolean,prop:boolean){
    return `
import bpy, math
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
S=bpy.context.scene
S.name="Lantern Quay | Asset review"
def material(name,color,metallic,roughness):
    m=bpy.data.materials.new(name)
    m.diffuse_color=(*color,1)
    m.use_nodes=True
    node=m.node_tree.nodes.get('Principled BSDF')
    node.inputs['Base Color'].default_value=m.diffuse_color
    node.inputs['Roughness'].default_value=roughness
    node.inputs['Metallic'].default_value=metallic
    return m
def cylinder(name,radius,z,depth,finish,x=0,y=0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=96,radius=radius,depth=depth,location=(x,y,z))
    obj=bpy.context.object
    obj.name=name
    obj.data.materials.append(finish)
    edge=obj.modifiers.new(name="Edge radius",type='BEVEL')
    edge.segments=3
    edge.width=min(.016,.14*depth)
def ingest(name,span,anchor):
    before=set(bpy.data.objects)
    assert bpy.ops.import_scene.gltf(filepath='/input/'+name+'.glb')=={'FINISHED'}
    # Blender may also import a separate icosphere for its bone display shapes.
    nodes=[x for x in S.objects if x not in before and (name!='character' or x.type!='MESH' or x.vertex_groups)]
    holder=bpy.data.objects.new(name.upper(),None)
    S.collection.objects.link(holder)
    for o in nodes:
        if not o.parent:o.parent=holder
    bpy.context.view_layer.update()
    corners=[o.matrix_world@Vector(c) for o in nodes if o.type=='MESH' for c in o.bound_box]
    lo=Vector([min(p[i] for p in corners) for i in range(3)])
    hi=Vector([max(p[i] for p in corners) for i in range(3)])
    k=span/max(hi-lo)
    holder.scale=(k,k,k)
    holder.location=Vector(anchor)-Vector(((hi.x+lo.x)*.5,(hi.y+lo.y)*.5,lo.z))*k
    return nodes
teal=material("Harbour green",(.035,.18,.18),.06,.48)
gold=material("Satin brass",(.78,.437,.14),.68,.22)
linen=material("Linen",(.81,.683,.497),.01,.71)
ink=material("Baltic slate",(.022,.058,.081),.06,.75)
cylinder("Cyclorama",50,-.24,.1,ink)
cylinder("Turntable",1.33,-.105,.18,teal)
cylinder("Machined rim",1.337,-.061,.012,gold)
cylinder("Top",1.281,-.008,.016,linen)
has_actor=${actor?'True':'False'}
has_prop=${prop?'True':'False'}
if has_actor:
    items=ingest('character',1.814,(-.24 if has_prop else 0,0,0))
    rigs=[x for x in items if x.type=='ARMATURE']
    assert len(rigs)==1 and len(rigs[0].data.bones)==21
    assert len(bpy.data.actions)>=4
    for action in bpy.data.actions:action.use_fake_user=True
    for o in items:
        if o.type=='MESH':assert len(o.vertex_groups)>0
if has_prop:
    x=.68 if has_actor else 0
    y=-.15 if has_actor else 0
    z=.712 if has_actor else .39
    r=.353 if has_actor else .712
    cylinder("Plinth",r,z*.5,z,teal,x,y)
    for dy in [.032,z-.032]:cylinder("Furniture inlay",r+.004,dy,.013,gold,x,y)
    cylinder("Display top",r*.96,z+.006,.012,linen,x,y)
    ingest('asset',.51 if has_actor else 1.33,(x,y,z+.012))
bpy.ops.object.empty_add(type='PLAIN_AXES',location=(0,0,0))
orbit=bpy.context.object
orbit.name="Turntable | Camera orbit"
for frame,angle in [(1,.28),(${frames+1},.28+math.tau)]:
    orbit.rotation_euler.z=angle
    orbit.keyframe_insert(data_path='rotation_euler',index=2,frame=frame)
for curve in orbit.animation_data.action.fcurves:
    for key in curve.keyframe_points:key.interpolation='LINEAR'
bpy.ops.object.camera_add(location=(0,-6,2.77))
camera=bpy.context.object
camera.parent=orbit
camera.rotation_euler=(Vector((0,0,.794))-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type='ORTHO'
camera.data.ortho_scale=2.94
camera.data.lens=50
S.camera=camera
for name,position,power,color,size in [
    ('Key',(-2.2,-3.3,4.7),370,(1,.84,.68),3.7),
    ('Bounce',(3.7,-1.7,2.1),185,(.64,.86,1),3),
    ('Edge',(1.4,2.3,3.8),460,(1,.75,.49),2.6)]:
    bpy.ops.object.light_add(type='AREA',location=position)
    lamp=bpy.context.object
    lamp.name=name
    lamp.data.energy=power
    lamp.data.color=color
    lamp.data.size=size
    lamp.rotation_euler=(Vector((0,0,.86))-lamp.location).to_track_quat('-Z','Y').to_euler()
S.world=bpy.data.worlds.new("Soft daylight")
S.world.color=(.19,.25,.3)
S.render.engine='CYCLES'
S.cycles.device='CPU'
S.cycles.samples=6
S.cycles.use_denoising=True
S.cycles.denoiser='OPENIMAGEDENOISE'
S.render.resolution_x=S.render.resolution_y=${size}
S.render.resolution_percentage=100
S.render.image_settings.file_format='PNG'
S.render.image_settings.color_mode='RGB'
S.render.filepath="//frames/orbit-"
S.render.fps=12
S.frame_start=1
S.frame_end=${frames}
S.frame_set(1)
bpy.ops.object.select_all(action='DESELECT')
bpy.context.view_layer.objects.active=camera
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':area.spaces.active.region_3d.view_perspective='CAMERA'
bpy.ops.file.pack_all()
assert all(i.packed_file for i in bpy.data.images if i.source=='FILE')
assert bpy.ops.wm.save_as_mainfile(filepath='/out/lantern.blend',compress=True)=={'FINISHED'}
bpy.ops.wm.open_mainfile(filepath='/out/lantern.blend',use_scripts=False)
assert bpy.context.scene.camera
assert all(i.packed_file for i in bpy.data.images if i.source=='FILE')
print('BLENDER_DOCUMENT_READY',flush=True)
bpy.context.scene.render.filepath='/out/frames/orbit-'
assert bpy.ops.render.render(animation=True)=={'FINISHED'}
print('BLENDER_FRAMES_READY',flush=True)
`;
}
