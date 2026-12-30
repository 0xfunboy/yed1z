import {createHash} from 'node:crypto';
import {zipEntries} from '../../src/thread-deliveries.ts';
import {readScene} from './read.ts';
import {browserGame} from './browser.ts';

const project=`config_version=5
[application]
config/name="Lantern Quay"
run/main_scene="res://quay.tscn"
config/features=PackedStringArray("4.5", "GL Compatibility")
[display]
window/size/viewport_width=1100
window/size/viewport_height=680
window/stretch/mode="canvas_items"
[rendering]
renderer/rendering_method="gl_compatibility"
environment/defaults/default_clear_color=Color(0.06,0.28,0.35,1)
`;

const scene=`[gd_scene load_steps=2 format=3]

[ext_resource path="res://quay.gd" type="Script" id="1"]

[node name="Quay" type="Node3D"]
script = ExtResource("1")
`;

const play=`extends Node3D
const ACTOR = preload("res://character.glb")
const GAUGE = preload("res://asset.glb")
const CHEST = Vector2(0, -1.0)
const GOAL = Vector2(2.4,-1.3)
const SAVE = "user://keeper-SAVEKEY.dat"
var player: Node3D
var lid: Node3D
var pack: Node3D
var animator: AnimationPlayer
var label: Label
var stage := 0
var action := 0.0
var mobile := Vector2.ZERO
var clip := ""
var walk_speed := 1.5

func block(parent: Node3D, at: Vector3, size: Vector3, hex: String) -> MeshInstance3D:
    var node := MeshInstance3D.new()
    var box := BoxMesh.new()
    box.size = size
    var material := StandardMaterial3D.new()
    material.albedo_color = Color(hex)
    material.roughness = 0.7
    box.material = material
    node.mesh = box
    parent.add_child(node)
    node.position = at
    return node

func control(text: String, at: Vector2, axis: Vector2) -> Button:
    var b := Button.new()
    add_child(b)
    b.text = text
    b.position = at
    b.size = Vector2(80, 52)
    if axis != Vector2.ZERO:
        b.button_down.connect(func(): mobile = axis)
        b.button_up.connect(func(): mobile = Vector2.ZERO)
    return b

func _ready():
    var camera := Camera3D.new()
    add_child(camera)
    camera.position = Vector3(3.2,5.6,8.2)
    camera.look_at(Vector3(0,0.6,0))
    camera.projection = Camera3D.PROJECTION_ORTHOGONAL
    camera.size = 6.1
    camera.current = true
    var light := DirectionalLight3D.new()
    add_child(light)
    light.rotation_degrees = Vector3(-48,-34,0)
    light.shadow_enabled = true
    var env := Environment.new()
    env.background_mode = Environment.BG_COLOR
    env.background_color = Color("6ab8bd")
    env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
    env.ambient_light_color = Color("ddeef3")
    env.ambient_light_energy = 0.68
    camera.environment = env
    block(self, Vector3(0,-0.65,0), Vector3(60,0.1,60), "287e87")
    for i in 16:
        block(self, Vector3(0,-0.125,i*0.36-2.7), Vector3(7.7,0.25,0.342), ["bc8755","d19d67","c99562"][i%3])
    for side in [-1,1]:
        for z in [-2.55,0,2.55]:
            block(self, Vector3(side*3.65,0.1,z), Vector3(0.25,1.3,0.25), "6a4440")
            block(self, Vector3(side*3.65,0.65,z),Vector3(0.29,0.09,0.29),"ffce7b")
    block(self,Vector3(0,0.27,-1),Vector3(1.12,0.54,0.68),"9f4d36")
    for x in [-0.39,0.39]:
        block(self,Vector3(x,0.27,-1),Vector3(0.08,0.57,0.72),"efad54")
    lid=Node3D.new()
    add_child(lid)
    lid.position=Vector3(0,0.54,-1.34)
    block(lid,Vector3(0,0.085,0.34),Vector3(1.18,0.17,0.7),"df853a")
    block(lid,Vector3(0,0,0.71),Vector3(0.16,0.2,0.06),"ffe0a2")
    block(self,Vector3(GOAL.x,0.45,GOAL.y),Vector3(0.59,0.9,0.59),"21515b")
    var gauge: Node3D = GAUGE.instantiate()
    add_child(gauge)
    gauge.scale = Vector3.ONE * GAUGESCALE
    gauge.position = Vector3(GOAL.x,0.91,GOAL.y) + Vector3(GAUGEOFFSET)
    player = ACTOR.instantiate()
    add_child(player)
    player.position = Vector3(0,0,1.62)
    animator = player.find_children("*","AnimationPlayer",true,false)[0]
    var skeleton: Skeleton3D = player.find_children("*","Skeleton3D",true,false)[0]
    var socket := BoneAttachment3D.new()
    walk_speed *= skeleton.get_bone_rest(skeleton.find_bone("Hips")).origin.y / 0.89
    skeleton.add_child(socket)
    socket.bone_name = "Chest"
    pack = Node3D.new()
    socket.add_child(pack)
    block(pack,Vector3(0,-0.038,-0.202),Vector3(0.34,0.4,0.2),"cb5934")
    block(pack,Vector3(0,-0.073,-0.303),Vector3(0.26,0.18,0.046),"efab5c")
    label = Label.new()
    add_child(label)
    label.position = Vector2(28,18)
    label.add_theme_font_size_override("font_size",22)
    label.add_theme_constant_override("outline_size",6)
    control("↑",Vector2(101,540),Vector2.UP)
    control("←",Vector2(16,598),Vector2.LEFT)
    control("↓",Vector2(101,598),Vector2.DOWN)
    control("→",Vector2(186,598),Vector2.RIGHT)
    control("E",Vector2(988,598),Vector2.ZERO).pressed.connect(interact)
    control("Reset",Vector2(988,18),Vector2.ZERO).pressed.connect(reset)
    if FileAccess.file_exists(SAVE):
        var saved := FileAccess.open(SAVE,FileAccess.READ)
        if saved:
            stage = clampi(saved.get_8(),0,2)
    sync_state()

func sync_state():
    pack.visible = stage > 0
    lid.rotation.x = -1.53 if stage > 0 else 0
    label.text = ["LANTERN QUAY    /    1    Open the chest with E", "LANTERN QUAY    /    2    Bring the pack to the gauge", "LANTERN QUAY    /    Delivery complete"][stage]

func commit(next: int):
    stage = next
    sync_state()
    var saved := FileAccess.open(SAVE,FileAccess.WRITE)
    if saved:
        saved.store_8(stage)
        saved.close()

func reset():
    action = 0.0
    player.position = Vector3(0,0,1.62)
    commit(0)

func interact():
    if action > 0 or stage == 2:
        return
    var p := Vector2(player.position.x,player.position.z)
    var target := CHEST if stage == 0 else GOAL
    if p.distance_to(target) < 1.34:
        player.rotation.y = atan2(target.x-p.x,target.y-p.y)
        action = 1.25

func _unhandled_key_input(event):
    if event.is_pressed() and not event.is_echo():
        if event.keycode == KEY_E or event.keycode == KEY_SPACE:
            interact()
        if event.keycode == KEY_R:
            reset()

func _physics_process(dt: float):
    var axis := Input.get_vector("ui_left","ui_right","ui_up","ui_down") + mobile
    axis += Vector2(float(Input.is_key_pressed(KEY_D))-float(Input.is_key_pressed(KEY_A)),float(Input.is_key_pressed(KEY_S))-float(Input.is_key_pressed(KEY_W)))
    axis = axis.limit_length()
    var name_next := "Idle"
    if action > 0:
        name_next = "Reach"
        var before := action
        action = maxf(0.0,action-dt)
        if before > 0.625 and action <= 0.625:
            commit(stage+1)
        if stage == 1 and action < 0.625:
            lid.rotation.x = -1.53*clampf((0.625-action)*3,0,1)
    elif axis.length()>0.01:
        player.rotation.y = atan2(axis.x,axis.y)
        var v: Vector3 = player.position + Vector3(axis.x,0,axis.y)*dt*walk_speed
        v.x = clampf(v.x,-3.3,3.3)
        v.z = clampf(v.z,-2.36,2.36)
        var p := Vector2(v.x,v.z)
        if p.distance_to(CHEST)>0.81 and p.distance_to(GOAL)>0.59 and v!=player.position:
            player.position = v
            name_next = "Walk"
    if name_next != clip or not animator.is_playing():
        clip = name_next
        animator.play(clip,0.12)
`;

const check=`extends SceneTree
func _initialize():
    exercise.call_deferred()

func exercise():
    var w = load("res://quay.tscn").instantiate()
    root.add_child(w)
    await process_frame
    w.reset()
    assert(w.animator.has_animation("Reach"))
    assert(w.animator.has_animation("Walk"))
    assert(w.pack.get_parent().get_bone_idx() >= 0)
    w.mobile = Vector2.UP
    for i in 110:
        w._physics_process(1.0/60)
    w.mobile = Vector2.ZERO
    assert(w.player.position.z > -0.2)
    w.interact()
    for i in 80:
        w._physics_process(1.0/60)
    assert(w.stage==1 and w.pack.visible and w.lid.rotation.x < -1)
    w.interact()
    assert(w.stage==1 and w.action==0)
    w.player.position=Vector3(2.4,0,-0.4)
    w.interact()
    for i in 80:
        w._physics_process(1.0/60)
    assert(w.stage==2)
    var restored = load("res://quay.tscn").instantiate()
    root.add_child(restored)
    await process_frame
    assert(restored.stage==2 and restored.pack.visible)
    restored.reset()
    print("STUDIO_3D_PLAYTEST_OK")
    quit()
`;
const preset=`[preset.0]
name="Linux"
platform="Linux"
runnable=true
export_filter="all_resources"
include_filter=""
exclude_filter="test.gd,index.html"
[preset.0.options]
binary_format/architecture="x86_64"
binary_format/embed_pck=true
`;
export function bundleGame(character:Buffer,asset:Buffer){
    const key=createHash('sha256').update(asset).update(character).digest('hex').slice(0,20);
    const {size,low}=readScene(asset).report.bounds!;
    const scale=.54/Math.max(...size),offset=low.map((v,i)=>-scale*(v+(i===1?0:size[i]*.5)));
    const gd=play.replace('SAVEKEY',key).replace('GAUGESCALE',String(scale)).replace('GAUGEOFFSET',offset.join(','));
    const html=Buffer.from(browserGame(character,asset,key,scale,offset));
    const files:Record<string,string|Buffer>={'project.godot':project,'quay.tscn':scene,'quay.gd':gd,'index.html':html,
        'asset.glb':asset,'character.glb':character,'test.gd':check,'export_presets.cfg':preset,
        'README.md':'# Lantern Quay\n\nExtract this archive. Open index.html in a browser to play offline. Open project.godot with Godot 4.5 to edit the 3D scene, then import the assets. Move with WASD, arrows or the on-screen arrows. Press E by the chest and at the gauge. Press R to reset. Save data is local. Run test.gd only with an isolated user data directory. The test resets its save. Review input rights before distribution.\n'};
    const zip=Buffer.concat(zipEntries(Object.entries(files).map(([archivePath,b])=>({archivePath,bytes:Buffer.from(b)}))).chunks);
    return {zip,html};
}
