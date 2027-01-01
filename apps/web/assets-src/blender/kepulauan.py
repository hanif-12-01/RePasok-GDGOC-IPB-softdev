"""Dunia 3D landing: satu kepulauan untuk pembuka sampai akhir cerita.

blender -b --factory-startup -P kepulauan.py -- <folder keluaran> [cek|bake]
  cek   render cepat satu gambar untuk menilai bentuk
  bake  kepulauan.glb mentah dan tekstur cahaya (gudang, toko, gerak) dalam PNG

Satuan: x ke kanan, y menjauh dari penonton, z ke atas; permukaan laut di z = 0.
Cahaya dan bayangan dihitung Cycles lalu disimpan ke tekstur, jadi di peramban tanpa lampu.
Semua bentuk dibuat di sini, tanpa model pihak lain.
"""
import random
import sys
from functools import lru_cache
from math import cos, pi, radians, sin, tau
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index("--") + 1:]
OUT = Path(args[0]).resolve()
OUT.mkdir(parents=True, exist_ok=True)
MODE = args[1] if len(args) > 1 else "cek"
random.seed(7)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

WHITE, CREAM, INK, GLASS, STEEL = "f6f3ea", "f4dcb0", "1d3a4f", "4d93a8", "9fb0b5"
TEAL, TEAL_D, CORAL, AMBER, ORANGE, BLUE = "12937d", "0b6b5c", "e8604a", "f6b23c", "ee8a3c", "2f7fc0"
GRASS, GRASS_2, SAND, SAND_2, ROCK, WOOD, WOOD_D = "8ccb5e", "74b84f", "f6dfae", "ecca8c", "9c8b78", "c48a54", "8f5d36"
LEAF, LEAF_2, PALM, ROAD, CONCRETE, CARDBOARD = "3f9d57", "63b457", "4fae57", "56666f", "d9d6cb", "d9a267"

# Pulau: pusat x, y, jari-jari x, y. Sama dengan ISLANDS di src/components/landing/worldScene.ts.
ISLANDS = {
    "gudang": (-4.3, 1.9, 4.7, 3.6),
    "A": (3.5, -3.9, 2.5, 2.0),
    "B": (7.3, 1.5, 2.5, 2.0),
    "C": (2.5, 6.6, 2.2, 1.7),
    "suar": (-7.9, -3.9, 1.15, 1.0),
    "palem": (-1.9, -5.9, 1.0, 0.8),
}
group = ["gudang"]
parts: dict[str, list] = {}


# ---------- material dan bentuk dasar ----------

def linear(hexcolor):
    return [((v / 255 + 0.055) / 1.055) ** 2.4 if v > 10 else v / 255 / 12.92 for v in bytes.fromhex(hexcolor)] + [1]


@lru_cache(None)
def material(one, two=None, scale=3.0):
    """Warna polos, atau dua warna yang bercampur halus supaya permukaan luas tidak datar."""
    mat = bpy.data.materials.new(f"{one}-{two}")
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    shader = next(n for n in nodes if n.type == "BSDF_PRINCIPLED")
    shader.inputs["Base Color"].default_value = linear(one)
    shader.inputs["Roughness"].default_value = 0.8
    shader.inputs["Specular IOR Level"].default_value = 0.1
    mat.diffuse_color = linear(one)
    if two:
        grain = nodes.new("ShaderNodeTexNoise")
        grain.inputs["Scale"].default_value = scale
        grain.inputs["Detail"].default_value = 3
        place = nodes.new("ShaderNodeNewGeometry")
        ramp = nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.38, 0.64
        ramp.color_ramp.elements[0].color, ramp.color_ramp.elements[1].color = linear(one), linear(two)
        links.new(place.outputs["Position"], grain.inputs["Vector"])
        links.new(grain.outputs[0], ramp.inputs[0])
        links.new(ramp.outputs[0], shader.inputs["Base Color"])
    return mat


def add(verts, faces, mat, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, segments=2, smooth=True, scale=(1, 1, 1)):
    mesh = bpy.data.meshes.new("m")
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    mesh.materials.append(material(*mat) if isinstance(mat, tuple) else material(mat))
    obj = bpy.data.objects.new("o", mesh)
    scene.collection.objects.link(obj)
    obj.location, obj.rotation_euler, obj.scale = at, rot, scale
    if bevel:
        mod = obj.modifiers.new("tepi", "BEVEL")
        mod.width, mod.segments, mod.limit_method, mod.angle_limit = bevel, segments, "ANGLE", radians(30)
    if smooth:
        mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    obj["halus"] = smooth
    parts.setdefault(group[0], []).append(obj)
    return obj


def box(size, mat, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.03, segments=2):
    """Balok berdiri di `at` (titik tengah alas)."""
    x, y, z = size[0] / 2, size[1] / 2, size[2]
    v = [(-x, -y, 0), (x, -y, 0), (x, y, 0), (-x, y, 0), (-x, -y, z), (x, -y, z), (x, y, z), (-x, y, z)]
    f = [(3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    return add(v, f, mat, at, rot, min(bevel, min(size) * 0.45), segments)


def lathe(profile, mat, at=(0, 0, 0), rot=(0, 0, 0), n=20, shape=None, cap=True):
    """Bentuk putar. `profile` daftar (jari-jari, z); `shape(sudut)` mengubah garis tepinya."""
    v, f = [], []
    for r, z in profile:
        for j in range(n):
            t = tau * j / n
            k = r * shape(t) if shape else r
            v.append((k * cos(t), k * sin(t), z))
    for i in range(len(profile) - 1):
        for j in range(n):
            a, b = i * n + j, i * n + (j + 1) % n
            f.append((a, b, b + n, a + n))
    if cap:
        f += [tuple(reversed(range(n))), tuple(range((len(profile) - 1) * n, len(profile) * n))]
    return add(v, f, mat, at, rot)


def rod(a, b, r, mat, n=8, tip=None):
    """Batang dari titik a ke b."""
    a, b = Vector(a), Vector(b)
    obj = lathe([(r, 0), (tip if tip is not None else r, (b - a).length)], mat, n=n)
    obj.rotation_euler = (b - a).to_track_quat("Z", "Y").to_euler()
    obj.location = a
    return obj


def prism(outline, depth, mat, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.02):
    """Gambar sisi pada bidang x-z, ditebalkan sepanjang y."""
    n, d = len(outline), depth / 2
    v = [(x, -d, z) for x, z in outline] + [(x, d, z) for x, z in outline]
    f = [tuple(range(n)), tuple(reversed(range(n, 2 * n)))]
    f += [(i, i + n, (i + 1) % n + n, (i + 1) % n) for i in range(n)]
    return add(v, f, mat, at, rot, bevel)


def blob(r, mat, at, squash=0.9, rough=0.22, detail=3, seed=0):
    """Gumpalan halus: tajuk pohon, semak, batu, awan."""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=detail, radius=1)
    src = bpy.context.object
    v = []
    for p in src.data.vertices:
        d = p.co.normalized()
        k = r * (1 + rough * noise.noise(d * 1.7 + Vector((seed * 3.1, seed, 0))))
        v.append((d.x * k, d.y * k, d.z * k * squash))
    f = [tuple(p.vertices) for p in src.data.polygons]
    bpy.data.objects.remove(src)
    return add(v, f, mat, at)


def text(words, size, mat, at, rot=(pi / 2, 0, 0)):
    curve = bpy.data.curves.new("t", "FONT")
    curve.body, curve.size, curve.align_x, curve.align_y = words, size, "CENTER", "CENTER"
    curve.extrude, curve.resolution_u = 0.008, 5
    curve.offset = 0.012 * size / 0.2
    tmp = bpy.data.objects.new("t", curve)
    scene.collection.objects.link(tmp)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    return add([v.co for v in mesh.vertices], [tuple(p.vertices) for p in mesh.polygons], mat, at, rot, smooth=False)


class placed:
    """Semua bentuk di dalam blok ini diputar dan dipindahkan bersama."""

    def __init__(self, x, y, z=0.0, turn=0.0, size=1.0):
        self.m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(radians(turn), 4, "Z") @ Matrix.Scale(size, 4)

    def __enter__(self):
        self.start = len(parts.setdefault(group[0], []))

    def __exit__(self, *_):
        bpy.context.view_layer.update()
        for obj in parts[group[0]][self.start:]:
            obj.matrix_world = self.m @ obj.matrix_basis


def mark(name, x, y, z):
    """Titik bernama untuk kode web: dermaga, label, dan tempat kardus."""
    empty = bpy.data.objects.new(name, None)
    scene.collection.objects.link(empty)
    empty.location = (x, y, z)


# ---------- alam ----------

TOP = 0.46  # tinggi tanah datar


def island(name, seed):
    x, y, rx, ry = ISLANDS[name]

    def edge(t):
        d = Vector((cos(t) * 1.3, sin(t) * 1.3, seed * 2.7))
        return 1 + 0.10 * noise.noise(d) + 0.03 * noise.noise(d * 2.6)

    def ring(profile, mat, n=72):
        obj = lathe(profile, mat, (x, y, 0), n=n, shape=edge)
        obj.scale = (rx, ry, 1)
        return obj

    ring([(1.07, -0.5), (1.04, -0.16), (0.995, 0.03), (0.93, 0.15), (0.86, 0.2), (0.5, 0.2)], (SAND, SAND_2, 1.6))
    ring([(0.875, 0.12), (0.872, 0.28), (0.855, 0.39), (0.82, TOP - 0.01), (0.74, TOP), (0.01, TOP)], (GRASS, GRASS_2, 0.9))


def tree(x, y, h=1.0, seed=0):
    rod((x, y, TOP - 0.05), (x, y, TOP + h * 0.5), 0.07 * h, WOOD_D, tip=0.05 * h)
    for i, (dx, dy, dz, r) in enumerate([(0, 0, 0.78, 0.42), (0.24, 0.05, 0.62, 0.3), (-0.22, -0.08, 0.6, 0.3), (0.02, -0.2, 0.55, 0.27)]):
        blob(r * h, (LEAF, LEAF_2, 2.2), (x + dx * h, y + dy * h, TOP + dz * h), seed=seed + i)


def palm(x, y, h=1.5, lean=0.3, turn=0.0, z=TOP):
    """Batang melengkung beruas dan sebelas pelepah yang menjuntai."""
    steps, way = 9, Vector((cos(turn), sin(turn), 0))
    path = [Vector((x, y, z - 0.08)) + way * lean * (i / steps) ** 2 + Vector((0, 0, h * i / steps)) for i in range(steps + 1)]
    for i in range(steps):
        rod(path[i], path[i + 1] + (path[i + 1] - path[i]) * 0.06, 0.066 - 0.003 * i, WOOD if i % 2 else WOOD_D, n=9, tip=0.056 - 0.003 * i)
    top = path[-1]
    for k in range(11):
        t, long = tau * k / 11 + 0.3 * sin(k * 5), 0.72 * h ** 0.5 * (1 if k % 2 else 0.86)
        rise = 0.16 if k % 2 else 0.3
        out, side = Vector((cos(t), sin(t), 0)), Vector((-sin(t), cos(t), 0))
        v, f, n = [], [], 9
        for i in range(n + 1):
            u = i / n
            p = out * long * u + Vector((0, 0, rise * sin(u * pi * 0.62) * 1.6 - 0.62 * long * u ** 2.4))
            w = 0.135 * sin(pi * min(1, 0.14 + u * 0.86)) ** 0.8
            v += [p - side * w - Vector((0, 0, w * 0.5)), p + Vector((0, 0, 0.012)), p + side * w - Vector((0, 0, w * 0.5))]
            if i:
                a = (i - 1) * 3
                f += [(a, a + 3, a + 4, a + 1), (a + 1, a + 4, a + 5, a + 2)]
        leaf = add(v, f, (PALM, LEAF_2, 3) if k % 3 else LEAF, top)
        thick = leaf.modifiers.new("tebal", "SOLIDIFY")
        thick.thickness = 0.018
    for k in range(3):
        blob(0.062, WOOD_D, top + Vector((0.07 * cos(k * 2.1), 0.07 * sin(k * 2.1), -0.05)), 1, 0, 2)


def bush(x, y, r=0.2, seed=0, z=TOP):
    blob(r, (LEAF, LEAF_2, 3), (x, y, z + r * 0.4), 0.8, seed=seed, detail=2)
    blob(r * 0.72, (LEAF_2, GRASS, 3), (x + r * 0.9, y - r * 0.3, z + r * 0.25), 0.8, seed=seed + 2, detail=2)


def rock(x, y, r, seed=0, z=0.05):
    blob(r, (ROCK, "b7a894", 2), (x, y, z), 0.7, 0.5, 2, seed)


def tufts(x, y, n, spread, seed):
    """Bunga kecil dan rumput supaya halaman tidak polos."""
    rng = random.Random(seed)
    for i in range(n):
        px, py = x + rng.uniform(-spread, spread), y + rng.uniform(-spread * 0.3, spread * 0.3)
        if i % 3:
            for k in range(3):
                rod((px, py, TOP - 0.02), (px + (k - 1) * 0.045, py, TOP + 0.1 - 0.02 * abs(k - 1)), 0.014, LEAF, 5, tip=0.002)
        else:
            rod((px, py, TOP - 0.02), (px, py, TOP + 0.07), 0.008, LEAF, 5)
            blob(0.032, (CORAL, AMBER, WHITE)[i // 3 % 3], (px, py, TOP + 0.085), 0.7, 0, 2)


def seat(x, y, color, turn=0):
    """Meja kecil, dua bangku, dan payung di halaman toko."""
    with placed(x, y, TOP - 0.01, turn):
        rod((0, 0, 0), (0, 0, 0.86), 0.016, WHITE, 8)
        lathe([(0.17, 0), (0.17, 0.03)], WOOD, (0, 0, 0.27), n=20)
        for i in range(10):
            a, b = tau * i / 10, tau * (i + 1) / 10
            v = [(0.42 * cos(t), 0.42 * sin(t), 0.7) for t in (a, (a + b) / 2, b)] + [(0, 0, 0.9)]
            leaf = add(v, [(0, 1, 3), (1, 2, 3)], color if i % 2 else WHITE)
            leaf.modifiers.new("tebal", "SOLIDIFY").thickness = 0.016
        for s in (-1, 1):
            lathe([(0.07, 0), (0.085, 0.02), (0.085, 0.16), (0.07, 0.18)], color, (s * 0.3, -0.05, 0), n=16)


# ---------- bangunan dan kendaraan ----------

def crate(at, s=0.3):
    box((s, s * 0.84, s * 0.78), (CARDBOARD, "cf955a", 5), at, bevel=0.016)
    box((s * 1.006, s * 0.16, s * 0.786), "f3e3c3", at, bevel=0.004, segments=1)


def awning(w, d, z, one, x=0.0, y=0.0):
    """Tenda bergaris yang melengkung ke depan, dengan lidah membulat."""
    n = 10
    for i in range(n):
        cx = x - w / 2 + w * (i + 0.5) / n
        side = [(0, 0), (-d * 0.55, -0.10), (-d, -0.27), (-d, -0.385), (-d + 0.03, -0.385), (-d + 0.03, -0.26), (-d * 0.55, -0.065), (0, 0.04)]
        prism(side, w / n + 0.001, WHITE if i % 2 else one, (cx, y, z), (0, 0, pi / 2), 0)


def shop(name, color, dark):
    """Toko kelontong terbuka; muka menghadap -y."""
    w, d, h = 1.72, 1.16, 1.08
    box((w + 0.36, d + 0.62, 0.07), (CONCRETE, "cdc9bd", 4), (0, -0.16, 0), bevel=0.03)
    wall = (WHITE, "ece6d6", 2)
    box((w, 0.08, h), wall, (0, d / 2 - 0.04, 0.06))
    for s in (-1, 1):
        box((0.08, d, h), wall, (s * (w / 2 - 0.04), 0, 0.06))
        box((0.1, 0.1, h + 0.02), dark, (s * (w / 2 - 0.04), -d / 2 + 0.04, 0.06), bevel=0.02)
    box((w, 0.07, 0.2), dark, (0, -d / 2 + 0.03, h - 0.12))
    # lantai kayu, rak belakang, dan meja kasir
    box((w - 0.12, d - 0.1, 0.03), (WOOD, WOOD_D, 6), (0, 0, 0.06), bevel=0)
    for z in (0.34, 0.6, 0.86):
        box((w - 0.24, 0.22, 0.03), WOOD, (0, d / 2 - 0.2, z), bevel=0.006)
        for i in range(11):
            tint = (CORAL, AMBER, TEAL, BLUE, CREAM, ORANGE)[(i * 5 + int(z * 10)) % 6]
            box((0.095, 0.1, random.uniform(0.11, 0.18)), tint, (-w / 2 + 0.24 + i * 0.124, d / 2 - 0.22, z + 0.03), bevel=0.014, segments=1)
    box((0.62, 0.26, 0.36), (WOOD, WOOD_D, 5), (-0.36, -0.14, 0.08))
    box((0.68, 0.32, 0.04), WHITE, (-0.36, -0.14, 0.44), bevel=0.015)
    box((0.12, 0.1, 0.1), INK, (-0.5, -0.12, 0.48), bevel=0.02)
    # atap pelana rendah bergelombang, papan nama, tenda
    for s in (-1, 1):
        for i in range(14):
            cx = -w / 2 - 0.1 + (w + 0.2) * (i + 0.5) / 14
            obj = box(((w + 0.2) / 14 * 0.99, d * 0.66, 0.055), color if i % 2 else dark, (cx, s * d * 0.28, h + 0.2), bevel=0.02, segments=2)
            obj.rotation_euler = (s * -0.34, 0, 0)
    for s in (-1, 1):
        prism([(-d / 2, 0), (d / 2, 0), (0, 0.27)], 0.06, wall, (s * (w / 2 - 0.05), 0, h + 0.05), (0, 0, pi / 2), 0.004)
    box((w + 0.24, 0.1, 0.06), dark, (0, 0, h + 0.375), bevel=0.025)
    awning(w + 0.1, 0.56, h + 0.02, color, y=-d / 2 - 0.01)
    box((1.16, 0.07, 0.3), dark, (0, -d / 2 - 0.1, h + 0.05), bevel=0.04, segments=3)
    text(f"TOKO {name}", 0.2, WHITE, (0, -d / 2 - 0.142, h + 0.197))
    # barang di muka toko
    for i, tint in enumerate((CORAL, AMBER, GRASS_2)):
        box((0.28, 0.24, 0.15), WOOD, (-0.62 + i * 0.31, -d / 2 - 0.2, 0.07), (0.16, 0, 0), 0.012, 1)
        for k in range(6):
            blob(0.046, tint, (-0.71 + i * 0.31 + (k % 3) * 0.09, -d / 2 - 0.25 + (k // 3) * 0.1, 0.235), 1, 0, 2)
    lathe([(0.075, 0), (0.085, 0.05), (0.085, 0.24), (0.045, 0.29), (0.04, 0.33)], BLUE, (0.52, -d / 2 - 0.16, 0.07), n=16)
    lathe([(0.075, 0), (0.085, 0.05), (0.085, 0.24), (0.045, 0.29), (0.04, 0.33)], TEAL, (0.73, -d / 2 - 0.2, 0.07), n=16)


def shop_island(name, seed, color, dark, turn):
    group[0] = "toko"
    x, y, rx, ry = ISLANDS[name]
    island(name, seed)
    sx, sy = x - 0.35, y + 0.35
    with placed(sx, sy, TOP - 0.02, turn):
        shop(name, color, dark)
        # alas barang di samping toko: dua baris, lima kolom
        box((1.12, 1.36, 0.06), (WOOD, WOOD_D, 6), (1.62, -0.1, 0.02), bevel=0.015)
        for i in range(5):
            box((1.12, 0.1, 0.03), CREAM, (1.62, -0.66 + i * 0.28, 0.07), bevel=0.01, segments=1)
        for s in (-1, 1):
            rod((1.62 + s * 0.54, 0.56, 0.05), (1.62 + s * 0.54, 0.56, 0.92), 0.022, dark)
        rod((1.08, 0.56, 0.9), (2.16, 0.56, 0.9), 0.022, dark)
    m = Matrix.Translation((sx, sy, TOP - 0.02)) @ Matrix.Rotation(radians(turn), 4, "Z")
    # 10 tempat di alas, lalu 4 tempat di luar alas (kelebihan)
    spots = [(1.34 + (i % 2) * 0.42, 0.28 - (i // 2 % 3) * 0.37, 0.1 + (0.262 if i >= 6 else 0)) for i in range(10)]
    spots += [(1.1, -1.12, 0.02), (1.52, -1.08, 0.02), (1.94, -1.13, 0.02), (1.32, -1.1, 0.28)]
    for i, p in enumerate(spots):
        mark(f"kardus_{name}_{i:02d}", *(m @ Vector(p)))
    mark(f"label_{name}", *(m @ Vector((0.1, 0, 1.85))))
    mark(f"pusat_{name}", x, y, 0.9)
    # dermaga kayu ke arah laut di kiri depan
    bx, by = x - rx * 0.82, y - ry * 0.5
    way = radians({"A": 168, "B": 196, "C": 236}[name])
    for i in range(9):
        k = 0.18 * i
        box((0.16, 0.62, 0.05), WOOD if i % 2 else (WOOD_D, WOOD, 4), (bx + cos(way) * k, by + sin(way) * k, 0.3), (0, 0, way), 0.012, 1)
    for i in (0, 4, 8):
        for s in (-1, 1):
            px, py = bx + cos(way) * 0.18 * i - sin(way) * 0.28 * s, by + sin(way) * 0.18 * i + cos(way) * 0.28 * s
            rod((px, py, -0.5), (px, py, 0.46), 0.04, WOOD_D)
    mark(f"dermaga_{name}", bx + cos(way) * 2.15, by + sin(way) * 2.15, 0)
    # jalan setapak dari dermaga ke toko
    for i in range(6):
        u = i / 5
        px, py = bx + 0.25 + (sx - 0.25 - bx) * u, by + 0.05 + (sy - 1.05 - by) * u
        lathe([(0.17, 0), (0.17, 0.02), (0.14, 0.035)], (CONCRETE, "c6c2b4", 4), (px, py, TOP - 0.005), n=14)
    seat(x - 1.15, y - 0.28, color, 20)
    tufts(x + 0.2, y - 1.2, 11, 1.25, seed)
    return x, y, rx, ry


def container(x, y, z, tint, turn=0.0, size=1.0):
    with placed(x, y, z, turn, size):
        box((1.0, 0.42, 0.42), tint, bevel=0.018)
        for i in range(10):
            for s in (-1, 1):
                box((0.042, 0.02, 0.35), tint, (-0.43 + i * 0.0956, s * 0.211, 0.035), bevel=0.006, segments=1)
        for s in (-1, 1):
            box((0.025, 0.4, 0.4), tint, (s * 0.5, 0, 0.01), bevel=0.006, segments=1)
            rod((0.515 * s, -0.1, 0.04), (0.515 * s, -0.1, 0.38), 0.008, WHITE, 6)
            rod((0.515 * s, 0.1, 0.04), (0.515 * s, 0.1, 0.38), 0.008, WHITE, 6)


def warehouse():
    w, d, h = 3.7, 2.1, 1.42
    wall = (WHITE, "e9e4d6", 1.6)
    box((w + 0.5, d + 0.9, 0.06), (CONCRETE, "cbc7ba", 2.5), (0, -0.2, 0))
    box((w, d, h), wall, (0, 0, 0.05), bevel=0.04)
    box((w + 0.03, d + 0.03, 0.2), TEAL_D, (0, 0, 0.05), bevel=0.02)
    for s in (-1, 1):
        for i in range(25):
            cx = -w / 2 - 0.12 + (w + 0.24) * (i + 0.5) / 25
            obj = box(((w + 0.24) / 25, d * 0.6, 0.06), TEAL if i % 2 else "0f8571", (cx, s * d * 0.265, h + 0.31), bevel=0.024)
            obj.rotation_euler = (s * -0.4, 0, 0)
        prism([(-d / 2, 0), (d / 2, 0), (0, 0.45)], 0.06, wall, (s * (w / 2 - 0.03), 0, h + 0.05), (0, 0, pi / 2), 0.004)
    box((w + 0.28, 0.14, 0.07), TEAL_D, (0, 0, h + 0.52), bevel=0.03)
    for x in (-0.9, 0.1, 1.1):  # ventilasi atap
        lathe([(0.1, 0), (0.1, 0.14), (0.15, 0.17), (0.15, 0.22), (0.05, 0.28)], STEEL, (x, 0.0, h + 0.56), n=14)
    for x in (-1.08, 0.02):  # dua pintu bongkar
        box((0.86, 0.05, 0.92), INK, (x, -d / 2 - 0.01, 0.06), bevel=0.02)
        for i in range(6):
            box((0.76, 0.03, 0.07), STEEL, (x, -d / 2 - 0.035, 0.44 + i * 0.085), bevel=0.01, segments=1)
        box((0.98, 0.4, 0.05), CORAL, (x, -d / 2 - 0.2, 1.05), (0.16, 0, 0), 0.02)
        for k in range(3):
            crate((x - 0.24 + k * 0.24, -d / 2 - 0.1, 0.07), 0.2)
    for x in (0.94, 1.42):
        box((0.34, 0.04, 0.34), GLASS, (x, -d / 2 - 0.005, 0.62), bevel=0.015)
        box((0.4, 0.05, 0.04), WHITE, (x, -d / 2 - 0.02, 0.58), bevel=0.01)
    box((1.9, 0.07, 0.27), TEAL_D, (-0.52, -d / 2 - 0.03, 1.2), bevel=0.03, segments=3)
    text("GUDANG", 0.2, WHITE, (-0.52, -d / 2 - 0.073, 1.333))


def crane():
    """Derek pelabuhan berkaki empat dengan lengan ke laut (+x)."""
    for sx in (-0.42, 0.42):
        for sy in (-0.5, 0.5):
            rod((sx, sy, 0), (sx * 0.8, sy * 0.8, 1.9), 0.05, AMBER, 10)
            lathe([(0.1, 0), (0.1, 0.09)], INK, (sx, sy, 0), n=12)
        rod((sx, -0.5, 0.35), (sx, 0.5, 0.35), 0.035, AMBER, 8)
        rod((sx * 0.9, -0.45, 1.05), (sx * 0.9, 0.45, 1.05), 0.035, AMBER, 8)
    for sy in (-0.4, 0.4):
        rod((-0.34, sy, 1.9), (0.34, sy, 1.9), 0.045, AMBER, 8)
    for sy in (-0.14, 0.14):
        box((3.1, 0.07, 0.1), AMBER, (0.62, sy, 1.94), bevel=0.015)
    for i in range(8):
        box((0.04, 0.3, 0.04), ORANGE, (-0.8 + i * 0.4, 0, 1.97), bevel=0.01, segments=1)
    rod((0, 0, 2.0), (0, 0, 2.7), 0.05, AMBER, 8)
    rod((0, 0, 2.68), (2.05, 0, 2.05), 0.016, INK, 6)
    rod((0, 0, 2.68), (-0.85, 0, 2.05), 0.016, INK, 6)
    box((0.3, 0.3, 0.26), WHITE, (0.05, -0.32, 1.66), bevel=0.04)
    box((0.31, 0.02, 0.13), GLASS, (0.05, -0.475, 1.74), bevel=0.008, segments=1)
    for s in (-1, 1):
        rod((1.65, 0.06 * s, 1.95), (1.65, 0.06 * s, 1.18), 0.01, INK, 6)
    box((0.28, 0.24, 0.06), CORAL, (1.65, 0, 1.13), bevel=0.02)


def truck():
    """Truk boks; moncong ke +x, roda di z = 0."""
    box((1.02, 0.34, 0.07), INK, (0, 0, 0.13), bevel=0.02)
    box((0.66, 0.42, 0.46), WHITE, (-0.18, 0, 0.19), bevel=0.035, segments=3)
    box((0.5, 0.43, 0.085), TEAL, (-0.18, 0, 0.3), bevel=0.01)
    prism([(-0.16, 0), (0.17, 0), (0.17, 0.17), (0.09, 0.36), (-0.16, 0.36)], 0.4, TEAL, (0.37, 0, 0.16), bevel=0.035)
    prism([(0.0, 0), (0.075, 0), (0.003, 0.155), (-0.07, 0.155)], 0.34, GLASS, (0.475, 0, 0.335), bevel=0.006)
    for s in (-1, 1):
        box((0.15, 0.012, 0.13), GLASS, (0.36, s * 0.202, 0.345), bevel=0.008, segments=1)
        box((0.02, 0.07, 0.045), "fff1b8", (0.547, s * 0.13, 0.21), bevel=0.01)
        for x in (-0.3, 0.34):
            lathe([(0.05, 0), (0.1, 0.008), (0.1, 0.072), (0.05, 0.08)], INK, (x, s * 0.2 - 0.04, 0.1), (-pi / 2, 0, 0), n=18)
            lathe([(0.045, 0), (0.04, 0.09)], STEEL, (x, s * 0.2 - 0.045, 0.1), (-pi / 2, 0, 0), n=12)


def ship():
    """Kapal kontainer; haluan ke +x, garis air di z = 0."""
    n, long, wide = 17, 3.3, 0.5
    v, f = [], []
    levels = [(-0.24, 0.62), (-0.02, 0.9), (0.08, 0.96), (0.34, 1.0), (0.42, 1.02)]
    for z, k in levels:
        for i in range(n):
            u = i / (n - 1)
            half = wide * k * min(1, (1 - u) * 3.1) ** 0.55 * (0.86 + 0.14 * min(1, u * 6))
            x = -long / 2 + long * u * (0.93 + 0.07 * (z + 0.24) / 0.66)
            v.append((x, -half, z + 0.13 * max(0, u - 0.72) ** 1.3 * 3))
        for i in range(n):
            u = 1 - i / (n - 1)
            half = wide * k * min(1, (1 - u) * 3.1) ** 0.55 * (0.86 + 0.14 * min(1, u * 6))
            x = -long / 2 + long * u * (0.93 + 0.07 * (z + 0.24) / 0.66)
            v.append((x, half, z + 0.13 * max(0, u - 0.72) ** 1.3 * 3))
    m = 2 * n
    bands = [CORAL, CORAL, INK, INK]
    for lv in range(4):
        faces = [(lv * m + j, lv * m + (j + 1) % m, (lv + 1) * m + (j + 1) % m, (lv + 1) * m + j) for j in range(m)]
        add(v, faces, bands[lv])
    add(v, [tuple(range(4 * m, 5 * m))], (STEEL, "8b9da3", 3))
    add([(a, b, c + 0.005) for a, b, c in v[4 * m:5 * m]] + [(a * 0.985, b * 0.95, c + 0.075) for a, b, c in v[4 * m:5 * m]],
        [(j, (j + 1) % m, (j + 1) % m + m, j + m) for j in range(m)], WHITE)
    # anjungan di buritan
    box((0.56, 0.78, 0.42), WHITE, (-1.24, 0, 0.42), bevel=0.04, segments=3)
    box((0.46, 0.66, 0.3), WHITE, (-1.27, 0, 0.83), bevel=0.04, segments=3)
    box((0.475, 0.6, 0.12), INK, (-1.265, 0, 0.93), bevel=0.02)
    box((0.58, 0.78, 0.04), TEAL, (-1.25, 0, 1.13), bevel=0.015)
    for y in (-0.22, 0, 0.22):
        box((0.02, 0.1, 0.1), GLASS, (-0.955, y, 0.6), bevel=0.01, segments=1)
    lathe([(0.1, 0), (0.1, 0.26), (0.085, 0.28)], CORAL, (-1.38, 0, 1.16), n=18)
    lathe([(0.103, 0), (0.103, 0.06)], WHITE, (-1.38, 0, 1.28), n=18)
    rod((-1.1, 0, 1.16), (-1.1, 0, 1.55), 0.012, INK, 6)
    tints = [TEAL, AMBER, CORAL, BLUE, WHITE, ORANGE, TEAL, BLUE, CORAL, AMBER, TEAL, ORANGE]
    k = 0
    for lv, cols in ((0, (-0.55, 0.13, 0.8)), (1, (-0.55, 0.13))):
        for cx in cols:
            for cy in (-0.2, 0.2):
                container(cx, cy, 0.43 + 0.285 * lv, tints[k % 12], size=0.66)
                k += 1


def jukung():
    """Perahu bercadik dengan layar; haluan ke +x."""
    n, rows = 13, []
    for i in range(n):
        u = i / (n - 1)
        w = 0.13 * sin(pi * (0.06 + 0.88 * u)) ** 0.7
        lift = 0.16 * abs(2 * u - 1) ** 3
        rows.append((-0.7 + 1.4 * u, w, lift))
    v, f = [], []
    for x, w, lift in rows:
        v += [(x, -w, 0.14 + lift), (x, -w * 0.6, -0.03 + lift), (x, w * 0.6, -0.03 + lift), (x, w, 0.14 + lift), (x, w * 0.75, 0.1 + lift), (x, -w * 0.75, 0.1 + lift)]
    for i in range(n - 1):
        for j in range(6):
            a, b = i * 6 + j, i * 6 + (j + 1) % 6
            f.append((a, a + 6, b + 6, b))
    add(v, f, BLUE)
    for s in (-1, 1):
        rod((-0.5, s * 0.46, 0.02), (0.5, s * 0.46, 0.02), 0.028, WHITE, 8)
        for x in (-0.28, 0.26):
            rod((x, 0, 0.16), (x, s * 0.46, 0.04), 0.014, WOOD, 6)
    rod((0.08, 0, 0.1), (0.08, 0, 1.06), 0.016, WOOD_D, 7)
    sail = []
    for i in range(9):
        for j in range(6):
            u, t = i / 8, j / 5
            sail.append((0.07 - 0.64 * t * (1 - u), 0.13 * sin(pi * t) * (1 - u) + 0.01, 0.24 + 0.8 * u))
    faces = [(i * 6 + j, i * 6 + j + 1, i * 6 + j + 7, i * 6 + j + 6) for i in range(8) for j in range(5)]
    obj = add(sail, faces, WHITE)
    obj.modifiers.new("tebal", "SOLIDIFY").thickness = 0.014


def cloud(seed):
    for i, (x, y, z, r) in enumerate([(0, 0, 0, 0.5), (0.52, 0.06, -0.06, 0.38), (-0.52, 0, -0.08, 0.36), (0.2, -0.2, 0.17, 0.34), (-0.24, 0.1, 0.18, 0.32), (0.9, 0, -0.14, 0.22), (-0.86, 0, -0.15, 0.2)]):
        blob(r, "ffffff", (x, y, z), 0.78, 0.1, 3, seed + i)


# ---------- susunan ----------

group[0] = "gudang"
island("gudang", 1)
with placed(-5.2, 3.0, TOP - 0.02, 0):
    warehouse()
# jalan: pelataran gudang ke dermaga
road = (ROAD, "4c5a63", 2.5)
box((6.5, 0.86, 0.03), road, (-3.75, 0.72, TOP - 0.005), bevel=0.01)
for i in range(11):
    box((0.28, 0.05, 0.012), WHITE, (-6.6 + i * 0.58, 0.72, TOP + 0.024), bevel=0)
for s in (-1, 1):
    box((6.5, 0.07, 0.05), CONCRETE, (-3.75, 0.72 + s * 0.46, TOP - 0.005), bevel=0.015)
# dermaga beton dan derek
box((2.3, 2.9, 0.8), (CONCRETE, "c9c5b8", 2), (-0.35, 1.5, -0.32), bevel=0.05)
box((0.1, 2.9, 0.06), AMBER, (0.72, 1.5, 0.47), bevel=0.01)
for i in range(6):
    lathe([(0.1, 0), (0.115, 0.02), (0.115, 0.3), (0.1, 0.32)], INK, (0.84, 0.3 + i * 0.5, -0.02), n=14)
for y in (0.35, 2.7):
    lathe([(0.07, 0), (0.05, 0.1), (0.085, 0.13), (0.085, 0.16)], INK, (0.55, y, 0.48), n=12)
with placed(-0.25, 1.75, 0.48, 0, 0.98):
    crane()
for x, y, z, tint, turn in [(-2.1, 2.5, 0, TEAL, 0), (-2.1, 2.5, 0.43, AMBER, 0), (-2.1, 3.0, 0, CORAL, 0), (-2.1, 3.0, 0.43, BLUE, 0),
                            (-2.05, 3.5, 0, ORANGE, 0), (-0.95, 2.6, 0, BLUE, 90), (-0.9, 0.62 + 2.9, 0, WHITE, 4)]:
    container(x, y, TOP + 0.01 + z, tint, turn)
# bendera, lampu jalan, tumpukan kardus
rod((-7.55, 1.62, TOP), (-7.55, 1.62, TOP + 1.9), 0.024, WHITE)
for k, tint in enumerate((WHITE, "df3b36")):
    v = [(x / 8 * 0.62, 0.045 * sin(x / 8 * 6), z * 0.19) for z in range(2) for x in range(9)]
    flag = add(v, [(i, i + 1, i + 10, i + 9) for i in range(8)], tint, (-7.55, 1.62, TOP + 1.48 + k * 0.19))
    flag.modifiers.new("tebal", "SOLIDIFY").thickness = 0.014
for x in (-6.1, -3.1):
    rod((x, 0.12, TOP), (x, 0.12, TOP + 0.95), 0.022, INK)
    rod((x, 0.12, TOP + 0.94), (x, 0.36, TOP + 0.99), 0.016, INK, 6)
    box((0.08, 0.17, 0.035), "fff3c4", (x, 0.38, TOP + 0.965), bevel=0.012)
for i, (x, y, z) in enumerate([(-3.0, 1.62, 0), (-2.7, 1.66, 0), (-2.86, 1.64, 0.235), (-3.06, 1.95, 0)]):
    crate((x, y, TOP + z), 0.3)
# bukit dan tanaman
blob(1.5, (GRASS_2, LEAF_2, 1.3), (-7.5, 4.1, 0.25), 0.72, 0.25, 4, 5)
blob(1.05, (LEAF_2, GRASS, 1.3), (-6.2, 4.75, 0.3), 0.66, 0.2, 4, 9)
for i, (x, y, h) in enumerate([(-7.9, 2.9, 0.9), (-2.95, 4.5, 1.1), (-3.8, 4.8, 0.95), (-1.9, 4.45, 0.8), (-7.9, -0.1, 0.85), (-5.0, -0.95, 0.8)]):
    tree(x, y, h, i * 3)
for x, y, h, lean, turn in [(-6.9, -0.55, 1.55, 0.35, 3.6), (-3.1, -0.9, 1.5, 0.35, 5.2), (-8.35, 1.3, 1.35, 0.3, 2.9), (-1.35, -0.45, 1.25, 0.25, 5.6)]:
    palm(x, y, h, lean, turn)
for i, (x, y, r) in enumerate([(-6.3, -0.75, 0.2), (-3.9, -1.1, 0.22), (-2.3, -0.65, 0.17), (-7.2, 0.0, 0.16), (-8.0, 1.9, 0.2), (-1.3, 4.0, 0.2), (-4.5, -0.35, 0.14)]):
    bush(x, y, r, i)
for i, (x, y, r) in enumerate([(-8.55, 0.2, 0.3), (-8.2, -0.4, 0.18), (-4.6, -1.75, 0.26), (-4.1, -1.7, 0.15), (-2.0, 5.15, 0.25), (-5.9, -1.5, 0.16)]):
    rock(x, y, r, i)
tufts(-5.4, -0.55, 15, 1.7, 3)
tufts(-3.0, -0.75, 9, 1.0, 5)
mark("label_gudang", -5.2, 2.6, 2.85)
mark("pusat_gudang", -3.6, 1.8, 1.0)
mark("dermaga_gudang", 1.5, 1.35, 0)
for i, (x, y) in enumerate([(-6.75, 0.72), (-0.1, 0.72)]):
    mark(f"jalan_{i}", x, y, TOP + 0.03)

x, y, rx, ry = ISLANDS["suar"]
island("suar", 4)
lathe([(0.48, 0), (0.46, 0.08), (0.4, 0.1)], CONCRETE, (x, y, TOP), n=28)
for i in range(5):
    lathe([(0.34 - 0.032 * i, 0), (0.34 - 0.032 * (i + 1), 0.36)], CORAL if i % 2 else WHITE, (x, y, TOP + 0.08 + 0.36 * i), n=28)
lathe([(0.3, 0), (0.3, 0.05)], INK, (x, y, TOP + 1.88), n=24)
lathe([(0.15, 0), (0.15, 0.24)], "ffe9a3", (x, y, TOP + 1.93), n=18)
for i in range(8):
    rod((x + 0.26 * cos(i * tau / 8), y + 0.26 * sin(i * tau / 8), TOP + 1.93), (x + 0.26 * cos(i * tau / 8), y + 0.26 * sin(i * tau / 8), TOP + 2.08), 0.01, INK, 6)
lathe([(0.22, 0), (0.2, 0.06), (0.05, 0.22), (0.02, 0.32)], CORAL, (x, y, TOP + 2.17), n=24)
box((0.16, 0.05, 0.28), WOOD_D, (x, y - 0.33, TOP + 0.08), bevel=0.03)
palm(x - 0.62, y + 0.1, 1.05, 0.25, 2.8)
bush(x + 0.55, y - 0.15, 0.16, 3)
rock(x + 1.0, y - 0.5, 0.2, 2)
rock(x - 0.85, y - 0.62, 0.16, 6)

x, y, rx, ry = ISLANDS["palem"]
island("palem", 6)
palm(x - 0.15, y + 0.1, 1.5, 0.35, 0.3)
palm(x - 0.3, y + 0.02, 1.15, 0.4, 2.7)
bush(x + 0.35, y - 0.05, 0.17, 1)
rock(x + 0.75, y - 0.3, 0.17, 8)
rock(x - 0.72, y - 0.35, 0.13, 3)

x, y, rx, ry = shop_island("A", 2, TEAL, TEAL_D, 14)
palm(x - 1.55, y + 0.75, 1.55, 0.35, 2.5)
palm(x + 1.75, y + 0.85, 1.3, 0.3, 0.6)
tree(x - 0.9, y + 1.35, 0.8, 11)
bush(x + 0.6, y + 1.4, 0.2, 8)
rock(x + 2.1, y - 0.9, 0.22, 3)
rock(x + 1.7, y - 1.35, 0.13, 5)
x, y, rx, ry = shop_island("B", 9, ORANGE, "b8541f", 6)
palm(x - 1.5, y + 0.9, 1.4, 0.3, 2.3)
tree(x + 0.5, y + 1.4, 0.95, 14)
tree(x - 0.5, y + 1.42, 0.75, 17)
palm(x + 1.95, y + 0.35, 1.25, 0.3, 0.2)
rock(x + 2.2, y - 0.85, 0.2, 9)
rock(x - 0.2, y - 1.85, 0.16, 7)
x, y, rx, ry = shop_island("C", 12, BLUE, "1f5d92", 18)
palm(x - 1.35, y + 0.7, 1.3, 0.3, 2.4)
tree(x + 0.2, y + 1.15, 0.85, 21)
rock(x + 1.75, y - 0.9, 0.17, 4)

# benda bergerak: dibuat di pusatnya sendiri, dijauhkan saat bake supaya tidak saling membayangi
MOVING = {"Kapal": ship, "Truk": truck, "Jukung": jukung, "Kardus": lambda: crate((0, 0, 0), 0.34), "AwanA": lambda: cloud(1), "AwanB": lambda: cloud(8)}
for name, make in MOVING.items():
    group[0] = name
    make()


# ---------- satukan, cahaya, keluaran ----------

def join(name):
    """Terapkan semua pengubah lalu satukan menjadi satu objek."""
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    verts, faces, slots, smooth, mats = [], [], [], [], []
    for obj in parts[name]:
        ev = obj.evaluated_get(graph)
        mesh = ev.to_mesh()
        base, m = len(verts), obj.matrix_world
        flip = m.determinant() < 0
        verts += [m @ v.co for v in mesh.vertices]
        mat = obj.data.materials[0]
        if mat not in mats:
            mats.append(mat)
        for p in mesh.polygons:
            idx = [base + i for i in p.vertices]
            faces.append(idx[::-1] if flip else idx)
            slots.append(mats.index(mat))
            smooth.append(obj["halus"])
        ev.to_mesh_clear()
    for obj in parts[name]:
        bpy.data.objects.remove(obj)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    for mat in mats:
        mesh.materials.append(mat)
    mesh.polygons.foreach_set("material_index", slots)
    mesh.polygons.foreach_set("use_smooth", smooth)
    mesh.set_sharp_from_angle(angle=radians(42))
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


def cull(obj, around):
    """Buang sisi yang tidak pernah terlihat kamera, supaya tekstur dan geometrinya hanya untuk yang tampak."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    tree = BVHTree.FromBMesh(bm)
    views = [Vector((sin(radians(a)) * cos(radians(e)), -cos(radians(a)) * cos(radians(e)), sin(radians(e))))
             for a in around for e in (21, 34, 50)]
    hidden = []
    for face in bm.faces:
        center, normal = face.calc_center_median(), face.normal
        spots = [center] + [center.lerp(v.co, 0.85) for v in face.verts] + [center.lerp(v.co, 0.4) for v in face.verts]
        seen = center.z > -0.3 and any(
            normal.dot(way) > 0.02 and tree.ray_cast(spot + normal * 0.002, way)[0] is None for way in views for spot in spots)
        if not seen:
            hidden.append(face)
    bmesh.ops.delete(bm, geom=hidden, context="FACES")
    bm.to_mesh(obj.data)
    bm.free()


whole = {name: join(name) for name in list(parts)}
if MODE != "cek":
    for name, obj in whole.items():
        cull(obj, range(0, 360, 30) if name in MOVING else range(-72, 73, 18))
for name, obj in whole.items():
    print("SEGITIGA", name, sum(len(p.vertices) - 2 for p in obj.data.polygons))

sun = bpy.data.objects.new("matahari", bpy.data.lights.new("matahari", "SUN"))
sun.data.energy, sun.data.angle, sun.data.color = 3.0, radians(7), (1.0, 0.93, 0.82)
sun.rotation_euler = Vector((0.55, 0.62, -1.0)).to_track_quat("-Z", "Y").to_euler()
scene.collection.objects.link(sun)
world = bpy.data.worlds.new("langit")
world.use_nodes = True
sky = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
sky.inputs[0].default_value, sky.inputs[1].default_value = (0.70, 0.86, 1.0, 1), 0.62
scene.world = world
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.view_settings.view_transform = "Standard"

# laut hanya untuk pantulan warna dan gambar cek; laut di web digambar shader
bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, -0.06))
sea = bpy.context.object
sea.data.materials.append(material("46c6c9"))

if MODE == "cek":
    whole["Kapal"].location, whole["Kapal"].rotation_euler = (1.55, -0.9, 0), (0, 0, radians(-72))
    whole["Truk"].location = (-3.4, 0.72, TOP + 0.03)
    whole["Jukung"].location, whole["Jukung"].rotation_euler = (-4.6, -4.2, 0), (0, 0, 0.5)
    whole["AwanA"].location, whole["AwanB"].location = (-5.5, 5.5, 4.6), (6.0, 6.5, 4.4)
    whole["Kardus"].hide_render = True
    for obj in [o for o in scene.objects if o.name.startswith("kardus_")][:40:2]:
        twin = bpy.data.objects.new("k", whole["Kardus"].data)
        scene.collection.objects.link(twin)
        twin.location = obj.location
    cam = bpy.data.objects.new("kamera", bpy.data.cameras.new("kamera"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.resolution_x, scene.render.resolution_y = 1400, 900
    scene.cycles.samples = 40
    scene.cycles.use_denoising = True
    for name, at, look, lens in [("jauh", (9, -24, 17), (0.2, 0.3, 0), 50), ("dekat", (6.5, -12, 5.5), (3.6, -3.8, 0.7), 62)]:
        cam.location = at
        cam.rotation_euler = (Vector(look) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
        cam.data.lens = lens
        scene.render.filepath = str(OUT / f"cek-{name}.png")
        bpy.ops.render.render(write_still=True)
else:
    atlases = {"gudang": (["gudang"], 2048), "toko": (["toko"], 2048), "gerak": (list(MOVING), 1024)}
    for i, name in enumerate(MOVING):
        whole[name].location = (60 + i * 14, 0, 0.02 if name in ("Truk", "Kardus") else 0)
    only = args[2] if len(args) > 2 else None
    for atlas, (names, size) in atlases.items():
        bpy.ops.object.select_all(action="DESELECT")
        for name in names:
            whole[name].select_set(True)
            whole[name].data.uv_layers.new(name="UV")
        bpy.context.view_layer.objects.active = whole[names[0]]
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(angle_limit=radians(62), island_margin=0.001, area_weight=0.2, scale_to_bounds=False)
        bpy.ops.uv.select_all(action="SELECT")
        bpy.ops.uv.pack_islands(rotate=True, rotate_method="CARDINAL", margin_method="ADD", margin=0.0008, shape_method="CONCAVE")
        bpy.ops.object.mode_set(mode="OBJECT")
        layer = [(whole[n].data.uv_layers[0].uv, whole[n].data) for n in names]
        used = sum(abs(sum(uv[a].vector.cross(uv[b].vector) for a, b in zip(p.loop_indices, [*p.loop_indices][1:] + [p.loop_start]))) / 2
                   for uv, mesh in layer for p in mesh.polygons)
        print("TERISI", atlas, round(used, 3))
        if MODE == "uv" or (only and atlas != only):
            continue
        image = bpy.data.images.new(atlas, size, size)
        for name in names:
            for mat in whole[name].data.materials:
                node = mat.node_tree.nodes.new("ShaderNodeTexImage")
                node.image = image
                mat.node_tree.nodes.active = node
        scene.cycles.samples = 110
        scene.render.bake.margin = 12
        bpy.ops.object.bake(type="COMBINED", pass_filter={"DIRECT", "INDIRECT", "DIFFUSE", "EMIT"}, use_clear=True)
        image.filepath_raw, image.file_format = str(OUT / f"{atlas}.png"), "PNG"
        image.save()
        print("BAKE", atlas)
    for name in MOVING:
        whole[name].location = (0, 0, 0)
    bpy.data.objects.remove(sea)
    bpy.data.objects.remove(sun)
    if not only or only == "gudang":
        bpy.ops.export_scene.gltf(filepath=str(OUT / "kepulauan.glb"), export_format="GLB", export_materials="NONE",
                                  export_normals=False, export_animations=False, export_yup=True,
                                  export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
                                  export_draco_position_quantization=14, export_draco_texcoord_quantization=14)
        bpy.ops.wm.save_as_mainfile(filepath=str(OUT / "RePasok-kepulauan.blend"))
print("SELESAI")
