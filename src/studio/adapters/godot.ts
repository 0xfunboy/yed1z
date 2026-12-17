import {scenery} from './scenery.ts';

/** Entirely offline Godot project. Keep the same sources for chat, CI and export. */
export function godotFiles(): Record<string,string> {
    return {
        'project.godot': `config_version=5
[application]
config/name="Lume di Marea"
run/main_scene="res://island.tscn"
config/features=PackedStringArray("4.5", "GL Compatibility")
[display]
window/size/viewport_width=1280
window/size/viewport_height=800
window/stretch/mode="canvas_items"
[rendering]
renderer/rendering_method="gl_compatibility"
environment/defaults/default_clear_color=Color(0.13,0.51,0.61,1)
`,
        'export_presets.cfg': `[preset.0]
name="Linux"
platform="Linux"
runnable=true
export_filter="all_resources"
include_filter=""
exclude_filter="test.gd"
[preset.0.options]
binary_format/architecture="x86_64"
binary_format/embed_pck=true
`,
        'island.tscn': `[gd_scene load_steps=2 format=3]

[ext_resource path="res://island.gd" type="Script" id="1"]

[node name="Lanterna" type="Node3D"]
script = ExtResource("1")
`,
        'scenery.gd': scenery,
        'island.gd': island,
        'test.gd': tests,
        'LEGGIMI.md': `# Lume di Marea

Importa project.godot in Godot 4.5.1 e premi F5. Con la versione Linux esportata avvia Lume.x86_64.

Aiuta Nami a riaccendere il faro. Cammina fino ai personaggi o alle porte e premi Spazio sulla loro casella. Le frecce e il D-pad seguono gli assi obliqui della mappa. Puoi anche fare clic sul terreno e ripetere il clic per agire. Nel tempio puoi riposare all'ingresso. Un attacco caricato infligge più danni, usa la guardia per respingerlo. Se cadi, riparti dal villaggio con i progressi della missione. F5 salva, F9 carica.

Dalla cartella del gioco esegui godot --headless --script test.gd per la prova logica. Per esportare installa i template Linux della stessa versione ed esegui godot --headless --export-release Linux ../Lume.x86_64. Per ridistribuire una build includi le licenze del motore e dei componenti utilizzati.

La scena usa geometrie originali costruite all'avvio. Se presente, il modello lanterna.glb importato da Godot sostituisce le lanterne procedurali.
`
    };
}

const island = String.raw`extends Node3D
const Art = preload("res://scenery.gd")
const NAMI = Vector2i(3, 4)
const RIN = Vector2i(6, 4)
const AO = Vector2i(1, 5)
const GATE = Vector2i(6, 1)
const START = Vector2i(4, 5)
const ENTRY = Vector2i(4, 7)
const FOES = [Vector2i(3, 5), Vector2i(5, 2)]
const BARRIERS = [Vector2i(1, 2), Vector2i(3, 1), Vector2i(1, 7), Vector2i(7, 3), Vector2i(6, 6)]
const QUEST = ["Cerca Nami · veste corallo", "Vai al portale rosso", "Sfida lo spirito turchese", "Sfida la volpe d'ambra", "Riporta il lume a Nami", "Il faro risplende di nuovo"]
var save_path = "user://lume-v1.json"
var world = Art.new()
var at := START
var temple := false
var phase := 0
var hp := 6
var herbs := 0
var gift := false
var enemy := 0
var charge := false
var target: Array[Vector2i] = []
var pause := 0.0
var caption := "Nami aspetta vicino al sentiero."
var hero: Node3D
var banner: Label
var dialog: Label
var keys: Label
var cam := Camera3D.new()
var sound := AudioStreamPlayer.new()
var melody := 0

func _ready():
    add_child(world)
    add_child(cam)
    cam.projection = Camera3D.PROJECTION_ORTHOGONAL
    cam.size = 21.4
    cam.position = Vector3(17, 18, 17)
    cam.look_at(Vector3(0, -0.85, 0))
    cam.current = true
    var sun = DirectionalLight3D.new()
    add_child(sun)
    sun.rotation_degrees = Vector3(-56, -30, 0)
    sun.shadow_enabled = true
    sun.light_energy = 0.24
    var sky = WorldEnvironment.new()
    sky.environment = Environment.new()
    sky.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
    sky.environment.ambient_light_color = Color("e6ddff")
    sky.environment.ambient_light_energy = 0.43
    add_child(sky)
    banner = panel(Vector2(24,22), Vector2(376,96), 21, "fff4cd")
    dialog = panel(Vector2(24,674), Vector2(1232,56), 21, "fff6da")
    keys = panel(Vector2(24,734), Vector2(1232,42), 16, "a9e3eb")
    add_child(sound)
    var timer = Timer.new()
    add_child(timer)
    timer.timeout.connect(chime)
    timer.start(2.4)
    rebuild()
    if "--capture" in OS.get_cmdline_user_args():
        capture()

func capture():
    var notices = FileAccess.open("/work/Godot-licenses.txt", FileAccess.WRITE)
    if not notices:
        get_tree().quit(2)
        return
    notices.store_line(Engine.get_license_text())
    notices.store_line(JSON.stringify(Engine.get_copyright_info(), "  "))
    notices.store_line(JSON.stringify(Engine.get_license_info(), "  "))
    notices.close()
    for shot in ["marea", "porto", "tempio"]:
        if shot == "tempio":
            move(Vector2i.LEFT)
            move(Vector2i.UP)
            interact()
            for i in 3:
                move(Vector2i.RIGHT)
            for i in 3:
                move(Vector2i.UP)
            interact()
            if not temple or phase != 2:
                get_tree().quit(3)
                return
            cam.position = Vector3(17, 18, 17)
            cam.size = 21.4
            cam.look_at(Vector3(0, -0.85, 0))
        await RenderingServer.frame_post_draw
        var image = get_viewport().get_texture().get_image()
        if image.save_png("/work/" + shot + ".png") != OK:
            get_tree().quit(2)
            return
        cam.position = Vector3(11, 9, 17)
        cam.size = 12.0
        cam.look_at(Vector3(0, 1, 0))
    get_tree().quit()

func chime():
    if DisplayServer.get_name() == "headless":
        return
    var clip = AudioStreamWAV.new()
    clip.format = AudioStreamWAV.FORMAT_16_BITS
    clip.mix_rate = 22050
    var data = PackedByteArray()
    data.resize(44100)
    var hz = [440, 554, 660, 830, 740, 660, 554, 494][melody % 8]
    melody += 1
    for i in 22050:
        var t = i / 22050.0
        data.encode_s16(i * 2, int(2500 * sin(TAU * hz * t) * (1 - t) ** 4))
    clip.data = data
    sound.stream = clip
    sound.play()

func panel(pos, bounds, font_size, ink):
    var label = Label.new()
    label.position = pos
    label.size = bounds
    label.vertical_alignment = VERTICAL_ALIGNMENT_CENTER
    var style = StyleBoxFlat.new()
    style.bg_color = Color("172b42ef")
    style.border_color = Color("f1bd76")
    style.border_width_left = 4
    style.content_margin_left = 18
    label.add_theme_stylebox_override("normal",style)
    label.add_theme_font_size_override("font_size",font_size)
    label.add_theme_color_override("font_color",Color(ink))
    add_child(label)
    return label

func rebuild():
    target.clear()
    world.land(temple, BARRIERS)
    if temple:
        world.gate(ENTRY)
        if phase <= 2:
            world.spirit(FOES[0], false)
        if phase <= 3:
            world.spirit(FOES[1], true)
    else:
        world.gate(GATE)
        world.person(NAMI, "Nami", "e95053")
        world.person(AO, "Ao", "88ba56")
        world.person(RIN, "Rin", "8561c9")
    hero = world.person(at, "", "1889c8")
    refresh()

func refresh():
    banner.text = ("TEMPIO" if temple else "LUME DI MAREA") + "    PV %d/6    Erbe %d\n" % [hp, herbs] + QUEST[phase]
    dialog.text = caption
    keys.text = "Frecce / clic    Cammina                Spazio / A    Interagisci                H    Cura                F5    Salva                F9    Carica"
    if enemy:
        dialog.text = "Nemico  %d PV     ·     " % enemy + ("Attacco caricato in arrivo!" if charge else "La guardia è aperta.")
        keys.text = "Spazio / A    Colpisci                     G / B    Guardia                     H    Cura"

func allowed(p: Vector2i) -> bool:
    return p.x in range(9) and p.y in range(9) and not p in BARRIERS

func move(step: Vector2i):
    if enemy or step.length_squared() != 1 or not allowed(at + step):
        return
    at += step
    var dest = world.point(at)
    var jump = create_tween().bind_node(hero)
    jump.tween_property(hero,"position",dest + Vector3.UP * 0.28,0.09)
    jump.tween_property(hero,"position",dest,0.07)
    if temple:
        if at == ENTRY:
            caption = "Portale  ·  Torna al villaggio"
        elif at in FOES and phase <= 3:
            caption = "Spazio  ·  Sfida lo spirito"
        else:
            caption = "Le pietre conservano il profumo del mare."
    elif at in [NAMI, RIN, AO, GATE]:
        caption = "Spazio  ·  " + ("Attraversa il portale" if at == GATE else "Parla")
    else:
        caption = "Il sentiero porta alle porte del tempio."
    refresh()

func interact():
    target.clear()
    if enemy:
        fight(false)
    elif temple:
        if at == ENTRY:
            switch_area(false)
        elif phase in [2,3] and at == FOES[phase - 2]:
            enemy = 4 if phase == 2 else 8
            charge = false
        elif at == FOES[1] and phase == 2:
            caption = "La volpe dorme. Cerca lo spirito turchese."
    elif at == NAMI:
        if phase == 0:
            phase = 1
            caption = "Nami    Il faro si è spento. Recupera il lume nel tempio oltre il portale rosso."
        elif phase == 4:
            phase = 5
            caption = "Nami    Guarda! La flotta vede la costa. Hai riportato la luce a Marea."
            chime()
        else:
            caption = "Nami    Il vento guiderà le barche verso casa."
    elif at == AO:
        caption = "Ao    Difenditi quando lo spirito carica. Respingerai il colpo."
    elif at == RIN:
        hp = 6
        if not gift:
            herbs = 2
            gift = true
        caption = "Rin    Ho curato le tue ferite. Le erbe restituiscono tre punti vita."
    elif at == GATE:
        if phase == 0:
            caption = "Il portale è chiuso. Parla prima con Nami."
        else:
            phase = maxi(phase, 2)
            switch_area(true)
    refresh()

func switch_area(inside: bool):
    temple = inside
    at = ENTRY if inside else GATE
    hp = 6
    caption = "Riposo al portale. Vita ripristinata."
    rebuild()

func fight(guard: bool):
    if not enemy:
        return
    enemy -= (2 if charge else 0) if guard else 2
    if enemy <= 0:
        enemy = 0
        phase += 1
        caption = "Lo spirito si è placato." if phase == 3 else "Hai ottenuto il lume. Torna al portale."
        rebuild()
        chime()
    else:
        if not guard:
            hp -= 4 if charge else 1
        charge = not charge
        if hp <= 0:
            enemy = 0
            switch_area(false)
            caption = "Rin ti ha soccorso. Riprova usando la guardia."
    refresh()

func save_game():
    if enemy:
        return
    var file = FileAccess.open(save_path + ".tmp", FileAccess.WRITE)
    if not file:
        return
    file.store_string(JSON.stringify([1,at.x,at.y,phase,hp,herbs,gift,temple]))
    file.close()
    caption = "Salvataggio riuscito." if DirAccess.rename_absolute(save_path + ".tmp",save_path) == OK else "Salvataggio non riuscito."

func restore() -> bool:
    if enemy or not FileAccess.file_exists(save_path):
        return false
    var d = JSON.parse_string(FileAccess.get_file_as_string(save_path))
    if not d is Array or d.size() != 8 or d[0] != 1 or not d[6] is bool or not d[7] is bool:
        return false
    for i in range(1,6):
        if not is_same_type_number(d[i]) or d[i] != floor(d[i]) or d[i] < 0 or d[i] > 8:
            return false
    var pos = Vector2i(int(d[1]), int(d[2]))
    if not allowed(pos) or d[3] > 5 or d[4] < 1 or d[4] > 6 or d[5] > 2 or (d[7] and d[3] < 2):
        return false
    at = pos
    phase = int(d[3])
    hp = int(d[4])
    herbs = int(d[5])
    gift = d[6]
    temple = d[7]
    caption = "Partita ripristinata."
    rebuild()
    return true

func is_same_type_number(value):
    return value is float or value is int

func _process(delta):
    pause -= delta
    if pause > 0 or enemy:
        return
    var step = Vector2i.ZERO
    for dir in [Vector2i.LEFT,Vector2i.RIGHT,Vector2i.UP,Vector2i.DOWN]:
        if Input.is_action_pressed({Vector2i.LEFT:"ui_left",Vector2i.RIGHT:"ui_right",Vector2i.UP:"ui_up",Vector2i.DOWN:"ui_down"}[dir]):
            step = dir
            target.clear()
            break
    if not target.is_empty():
        step = target.pop_front() - at
    if step != Vector2i.ZERO:
        move(step)
        pause = 0.18

func _unhandled_input(event):
    if event.is_action_pressed("ui_accept"):
        interact()
    elif event.is_action_pressed("ui_cancel") and enemy:
        fight(true)
    elif event is InputEventKey and event.pressed and not event.echo:
        match event.keycode:
            KEY_G: fight(true)
            KEY_H:
                if herbs > 0 and hp < 6:
                    hp = mini(6,hp + 3)
                    herbs -= 1
            KEY_F5: save_game()
            KEY_F9:
                if not restore():
                    caption = "Caricamento non disponibile."
    elif event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT and not enemy:
        var hit = Plane(Vector3.UP,0).intersects_ray(cam.project_ray_origin(event.position),cam.project_ray_normal(event.position))
        if hit != null:
            var cell = Vector2i(roundi(hit.x/2)+4,roundi(hit.z/2)+4)
            if cell == at:
                interact()
            elif allowed(cell):
                var grid = AStarGrid2D.new()
                grid.region = Rect2i(0,0,9,9)
                grid.diagonal_mode = AStarGrid2D.DIAGONAL_MODE_NEVER
                grid.update()
                for p in BARRIERS:
                    grid.set_point_solid(p)
                target = grid.get_id_path(at,cell)
                target.pop_front()
    refresh()
`;

const tests = `extends SceneTree

var passed = true
func check(condition, title):
    if not condition:
        printerr("FAIL ", title)
        passed = false

func _initialize():
    run.call_deferred()

func run():
    var scene = load("res://island.tscn").instantiate()
    scene.save_path = "user://lume-test.json"
    root.add_child(scene)
    if "--with-model" in OS.get_cmdline_user_args():
        check(ResourceLoader.exists("res://lanterna.glb") and scene.world.find_children("Carta*", "MeshInstance3D", true, false).size() == 4, "lantern import")
    scene.move(Vector2i.RIGHT)
    scene.move(Vector2i.RIGHT)
    scene.move(Vector2i.DOWN)
    check(scene.at == Vector2i(6,5), "collision")
    scene.move(Vector2i.LEFT)
    scene.move(Vector2i.LEFT)
    scene.move(Vector2i.LEFT)
    scene.move(Vector2i.UP)
    scene.interact()
    check(scene.phase == 1, "quest")
    for i in 3:
        scene.move(Vector2i.RIGHT)
    scene.interact()
    check(scene.herbs == 2, "inventory")
    for i in 3:
        scene.move(Vector2i.UP)
    scene.interact()
    check(scene.temple and scene.phase == 2, "enter")
    scene.move(Vector2i.LEFT)
    scene.move(Vector2i.UP)
    scene.move(Vector2i.UP)
    scene.interact()
    scene.interact()
    scene.fight(true)
    check(scene.phase == 3 and scene.hp == 5, "counter")
    scene.save_game()
    scene.move(Vector2i.RIGHT)
    check(scene.restore() and scene.at == Vector2i(3,5) and scene.phase == 3, "save")
    var damaged = FileAccess.open(scene.save_path, FileAccess.WRITE)
    damaged.store_string("[1,4,0,9,7,9,false,false]")
    damaged.close()
    check(not scene.restore() and scene.at == Vector2i(3,5) and scene.phase == 3, "bad save")
    scene.move(Vector2i.RIGHT)
    for i in 3:
        scene.move(Vector2i.UP)
    scene.move(Vector2i.RIGHT)
    scene.interact()
    for i in 2:
        scene.interact()
        scene.fight(true)
    check(scene.phase == 4, "boss")
    scene.move(Vector2i.LEFT)
    for i in 5:
        scene.move(Vector2i.DOWN)
    scene.interact()
    for i in 3:
        scene.move(Vector2i.DOWN)
    for i in 3:
        scene.move(Vector2i.LEFT)
    scene.interact()
    check(scene.phase == 5 and not scene.temple, "return")
    if passed:
        print("MAREA_OK")
    quit(0 if passed else 1)
`;
