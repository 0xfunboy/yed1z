export const scenery = `extends Node3D
const WOOD = "6a4140"
const RED = "e55a37"
const GOLD = "ffcc65"
const DARK = "29344b"
const PEARL = "fff4de"
var mats = {}

func point(tile:Vector2i):
    return Vector3(tile.x * 2 - 8, 0, tile.y * 2 - 8)

func group(parent, where):
    var n = Node3D.new()
    parent.add_child(n)
    n.position = where
    return n

func shape(parent, pos, size, color, kind = "box"):
    var n = MeshInstance3D.new()
    if kind == "round":
        n.mesh = SphereMesh.new()
        n.mesh.radial_segments = 10
        n.mesh.rings = 5
    elif kind == "cone":
        n.mesh = CylinderMesh.new()
        n.mesh.radial_segments = 6
        n.mesh.top_radius = 0.1
    else:
        n.mesh = BoxMesh.new()
    if not color in mats:
        var mat = StandardMaterial3D.new()
        mat.albedo_color = Color(color)
        mat.diffuse_mode = BaseMaterial3D.DIFFUSE_TOON
        mat.specular_mode = BaseMaterial3D.SPECULAR_DISABLED
        mats[color] = mat
    n.material_override = mats[color]
    parent.add_child(n)
    n.position = pos
    n.scale = size
    return n

func land(temple, barriers):
    for child in get_children():
        remove_child(child)
        child.queue_free()
    var rng = RandomNumberGenerator.new()
    rng.seed = 1104
    shape(self,Vector3(0,-1.7,0),Vector3(90,0.2,90),"1f597e" if temple else "48bdd1")
    for i in 310:
        shape(self,Vector3(rng.randf_range(-24,24),-1.59,rng.randf_range(-24,24)),Vector3(rng.randf_range(0.16,1.3),0.02,0.07),"a4ede2").rotation.y = 0.78
    for i in 9:
        for j in 9:
            var p = point(Vector2i(i,j))
            var road = (j == 4 or i == 6 or i == 4 or j == 5 and i < 4)
            var tile = ["91c66c","9ed16d","a6ce70"][rng.randi_range(0,2)]
            if road:
                tile = "f1d59d"
            if temple:
                tile = "827792" if road else "555476"
            shape(self,p + Vector3(0,-1,0),Vector3(2,1.5,2),"a87968")
            shape(self,p + Vector3(0,-0.17,0),Vector3(1.999,0.34,1.999),tile)
            if road:
                for k in 2:
                    shape(self,p + Vector3(0,0.005,k-0.5),Vector3(1.85,0.015,0.87),"968597" if temple else "f9e3b2")
            else:
                for k in 3:
                    var q = p + Vector3(rng.randf_range(-0.88,0.88),0.065,rng.randf_range(-0.88,0.88))
                    shape(self,q,Vector3(0.11,0.09,0.11),GOLD if k == 1 else PEARL,"round")
    for i in barriers.size():
        var node = group(self,point(barriers[i]))
        if i < 2:
            house(node, "72548b" if temple else ("337a86" if i else "c45642"))
        elif temple:
            for j in 3:
                shape(node,Vector3(j * 0.4 - 0.4,0.7,0),Vector3(0.65,0.9 + 0.28 * j,0.65),"84ecfb","cone").rotation.z = 0.25 - j * 0.28
        else:
            tree(node,0.76 if i == 4 else 1.0)
    for x in [-10, -5, 0, 5, 10]:
        var p = group(self,Vector3(x, -0.7, -11 - abs(x)))
        tree(p, 1.2)
        shape(p,Vector3.ZERO,Vector3(4,1.1,4),"4d8b86","round")
    for p in [Vector3(-1,0,1.2),Vector3(3,0,-1.3),Vector3(7,0,5),Vector3(-3,0,6)]:
        lantern(p)

func lantern(p):
    if ResourceLoader.exists("res://lanterna.glb"):
        var model = load("res://lanterna.glb").instantiate()
        add_child(model)
        model.position = p
    else:
        shape(self,p + Vector3(0,0.43,0),Vector3(0.1,0.86,0.1),WOOD)
        shape(self,p + Vector3(0,1,0),Vector3(0.4,0.25,0.4),GOLD,"round")
        shape(self,p + Vector3(0,1.32,0),Vector3(0.62,0.16,0.62),DARK,"cone")

func tree(n, radius):
    n.scale *= radius
    shape(n,Vector3(0,1,0),Vector3(0.32,2.1,0.32),WOOD)
    for i in 5:
        var offset = Vector3(sin(i * 2.4),0,cos(i * 2.4))
        shape(n,Vector3(0,2.1,0) + offset * 0.65,Vector3(1.8,0.65,1.8),"f39eb5" if i % 2 else "fa8799","round")
    shape(n,Vector3(0,2.85,0),Vector3(2.4,0.72,2.4),"ffd0c9","round")

func house(n, roof):
    shape(n,Vector3(0,0.9,0),Vector3(2.6,1.8,2.5),PEARL)
    for x in [-1,1]:
        shape(n,Vector3(x*1.16,1,1.25),Vector3(0.15,2,0.15),WOOD)
        shape(n,Vector3(x*1.3,1,0),Vector3(0.1,0.8,0.8),WOOD)
        shape(n,Vector3(x*1.36,1,0),Vector3(0.08,0.65,0.65),GOLD)
    shape(n,Vector3(0,0.75,1.25),Vector3(1,1.5,0.15),WOOD)
    shape(n,Vector3(0,1.5,1.4),Vector3(1.3,0.4,0.04),RED)
    for i in 5:
        shape(n,Vector3(0,2 + i * 0.24,0),Vector3(3.6 - i*0.62,0.3,3.55 - i * 0.62),roof if i else DARK)
    shape(n,Vector3(0,3.28,0),Vector3(0.33,0.25,0.33),GOLD,"round")

func gate(pos):
    var n = group(self,point(pos))
    for sign_x in [-1,1]:
        shape(n,Vector3(sign_x*1.12,1.4,-0.2),Vector3(0.26,2.8,0.26),RED)
        shape(n,Vector3(sign_x*1.12,0.32,-0.2),Vector3(0.34,0.64,0.34),DARK)
    shape(n,Vector3(0,2.2,-0.2),Vector3(3.2,0.18,0.2),RED)
    shape(n,Vector3(0,2.83,-0.2),Vector3(3.5,0.31,0.49),RED)
    shape(n,Vector3(0,3.06,-0.2),Vector3(3.8,0.17,0.6),DARK)
    shape(n,Vector3(0,2.45,0),Vector3(0.45,0.57,0.1),GOLD)

func person(cell, title, tint):
    var n = group(self,point(cell))
    if title != "":
        n.position.x -= 0.73
        tag(n,title)
    else:
        var ring = MeshInstance3D.new()
        ring.mesh = TorusMesh.new()
        ring.mesh.inner_radius = 0.53
        ring.mesh.outer_radius = 0.66
        ring.material_override = mats[GOLD]
        n.add_child(ring)
        ring.position.y = 0.08
    n.rotation.y = 0.65
    for side in [-1,1]:
        shape(n,Vector3(side*0.16,0.21,0),Vector3(0.2,0.4,0.22),WOOD)
        shape(n,Vector3(side*0.39,0.76,0),Vector3(0.22,0.22,0.25),tint,"round")
    shape(n,Vector3(0,0.65,0),Vector3(0.98,0.37,0.84),tint,"cone")
    shape(n,Vector3(0,0.72,0),Vector3(0.68,0.08,0.6),GOLD)
    shape(n,Vector3(0,1.39,-0.12),Vector3(1,0.59,1),DARK,"round")
    shape(n,Vector3(0,1.37,0.14),Vector3(0.89,0.45,0.9),"ffd8b6","round")
    shape(n,Vector3(0,1.73,0.22),Vector3(1.08,0.29,1.02),DARK,"round")
    for side in [-1,1]:
        shape(n,Vector3(side*0.19,1.41,0.555),Vector3(0.11,0.19,0.09),DARK)
        shape(n,Vector3(side*0.42,1.48,0.3),Vector3(0.25,0.38,0.31),DARK,"round")
        shape(n,Vector3(side*0.45,1.82,0.05),Vector3(0.34,0.19,0.36),tint,"round")
    shape(n,Vector3(0,1.95,0),Vector3(0.42,0.16,0.41),DARK,"round")
    return n

func tag(node, title):
    var label = Label3D.new()
    node.add_child(label)
    label.text = title
    label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
    label.position = Vector3(0,2.68,0)
    label.font_size = 40
    label.pixel_size = 0.012
    label.no_depth_test = true
    label.outline_size = 10
    label.outline_modulate = Color(DARK)

func spirit(cell, boss):
    var n = group(self,point(cell))
    n.position.x -= 0.6
    n.rotation.y = 0.65
    tag(n,"Volpe" if boss else "Spirito")
    shape(n,Vector3(0,0.82,0),Vector3(1.6,0.8,1.5),GOLD if boss else "42ecdf","round")
    for side in [-1,1]:
        shape(n,Vector3(side*0.28,0.96,0.69),Vector3(0.18,0.27,0.16),DARK)
        if boss:
            shape(n,Vector3(side*0.56,1.58,0),Vector3(0.56,0.51,0.6),RED,"cone")
`;
