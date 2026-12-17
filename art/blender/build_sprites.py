"""SWARMFALL sprite builder.

Models every game sprite procedurally and renders it with Eevee to a transparent PNG.

Run headless:
  blender --background --python art/blender/build_sprites.py -- [asset names...]
With no names, every asset is built.
"""
import bpy, math, os, sys, random
from mathutils import Vector, Euler

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, '..', '..', 'assets', 'sprites'))
RAW = os.path.normpath(os.path.join(HERE, '..', 'raw'))
os.makedirs(OUT, exist_ok=True)
os.makedirs(RAW, exist_ok=True)
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ONLY = set(argv)
TAU = math.pi * 2


# ---------------------------------------------------------------- helpers
def hexc(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def scene():
    return bpy.context.scene


def reset(world=(0.32, 0.36, 0.46), world_str=0.55):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = scene()
    for eng in ('BLENDER_EEVEE', 'BLENDER_EEVEE_NEXT', 'CYCLES'):
        try:
            sc.render.engine = eng
            break
        except TypeError:
            pass
    if sc.render.engine == 'CYCLES':
        sc.cycles.samples = 48
    try:
        sc.eevee.taa_render_samples = 48
    except Exception:
        pass
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = 'PNG'
    sc.render.image_settings.color_mode = 'RGBA'
    sc.render.resolution_percentage = 100
    try:
        sc.view_settings.view_transform = 'Standard'
    except TypeError:
        pass
    w = bpy.data.worlds.new('W')
    sc.world = w
    try:
        w.use_nodes = True
    except Exception:
        pass
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND')
    bg.inputs[0].default_value = (*world, 1)
    bg.inputs[1].default_value = world_str


def link(o):
    scene().collection.objects.link(o)
    return o


def lights(key=3.2, rim=2.5, key_rot=(38, -18, -25), rim_rot=(-55, 10, 160), rim_col=(0.6, 0.8, 1.0)):
    s = bpy.data.lights.new('key', 'SUN')
    s.energy = key
    s.angle = math.radians(8)
    o = link(bpy.data.objects.new('key', s))
    o.rotation_euler = Euler([math.radians(a) for a in key_rot])
    r = bpy.data.lights.new('rim', 'SUN')
    r.energy = rim
    r.color = rim_col
    o2 = link(bpy.data.objects.new('rim', r))
    o2.rotation_euler = Euler([math.radians(a) for a in rim_rot])


def camera(scale, res=(256, 256), tilt=35, target=(0, 0, 0.6), yaw=0):
    cam = bpy.data.cameras.new('cam')
    cam.type = 'ORTHO'
    cam.ortho_scale = scale
    cam.clip_end = 200
    o = link(bpy.data.objects.new('cam', cam))
    t = math.radians(tilt)
    yw = math.radians(yaw)
    d = 50
    off = Vector((d * math.sin(t) * math.sin(yw), -d * math.sin(t) * math.cos(yw), d * math.cos(t)))
    o.location = Vector(target) + off
    o.rotation_euler = (Vector(target) - o.location).to_track_quat('-Z', 'Y').to_euler()
    sc = scene()
    sc.camera = o
    sc.render.resolution_x, sc.render.resolution_y = res
    return o


_mats = {}


def mat(name, color, metal=0.0, rough=0.5, emit=None, strength=0.0, alpha=1.0):
    m = bpy.data.materials.get(name)
    if m:
        return m
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = (*hexc(color), 1)
    b.inputs['Metallic'].default_value = metal
    b.inputs['Roughness'].default_value = rough
    if emit:
        b.inputs['Emission Color'].default_value = (*hexc(emit), 1)
        b.inputs['Emission Strength'].default_value = strength
    if alpha < 1:
        b.inputs['Alpha'].default_value = alpha
    return m


def empty(name='e', loc=(0, 0, 0), parent=None, rot=(0, 0, 0)):
    o = link(bpy.data.objects.new(name, None))
    o.location = loc
    o.rotation_euler = rot
    if parent:
        setp(o, parent)
    return o


def setp(o, parent):
    bpy.context.view_layer.update()
    o.parent = parent
    o.matrix_parent_inverse = parent.matrix_world.inverted()


def finish(o, m, parent, bevel=0.0, smooth=False):
    o.data.materials.append(m)
    if bevel:
        md = o.modifiers.new('bev', 'BEVEL')
        md.width = bevel
        md.segments = 2
        md.limit_method = 'ANGLE'
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    if parent:
        setp(o, parent)
    return o


def _apply_scale(o, sz):
    o.scale = sz
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)


def box(sz, loc, m, parent=None, rot=(0, 0, 0), bevel=0.03):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    _apply_scale(o, sz)
    return finish(o, m, parent, bevel)


def cyl(r, depth, loc, m, parent=None, rot=(0, 0, 0), verts=20, bevel=0.0, smooth=True):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    return finish(o, m, parent, bevel, smooth=smooth and verts > 8)


def sph(r, loc, m, parent=None, scale=(1, 1, 1), segs=24, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segs, ring_count=max(8, segs // 2), radius=r, location=loc, rotation=rot)
    o = bpy.context.active_object
    _apply_scale(o, scale)
    return finish(o, m, parent, smooth=True)


def cone(r1, r2, depth, loc, m, parent=None, rot=(0, 0, 0), verts=12):
    bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r1, radius2=r2, depth=depth, location=loc, rotation=rot)
    o = bpy.context.active_object
    return finish(o, m, parent, smooth=True)


def torus(R, r, loc, m, parent=None, rot=(0, 0, 0), scale=(1, 1, 1), seg=40):
    bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, major_segments=seg, minor_segments=10,
                                     location=loc, rotation=rot)
    o = bpy.context.active_object
    _apply_scale(o, scale)
    return finish(o, m, parent, smooth=True)


def limb(p0, p1, r, m, parent=None, r_end=None, joint=True):
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    rot = d.to_track_quat('Z', 'Y').to_euler()
    mid = (p0 + p1) / 2
    if r_end is None:
        o = cyl(r, d.length, mid, m, parent, rot=rot, verts=12)
    else:
        o = cone(r, r_end, d.length, mid, m, parent, rot=rot, verts=12)
    if joint:
        sph(r * 1.05, p1, m, parent, segs=12)
    return o


def spike(base, direction, length, r, m, parent=None):
    base, direction = Vector(base), Vector(direction).normalized()
    rot = direction.to_track_quat('Z', 'Y').to_euler()
    return cone(r, 0, length, base + direction * length / 2, m, parent, rot=rot, verts=10)


def render(name, folder=None):
    sc = scene()
    sc.render.filepath = os.path.join(folder or OUT, name + '.png')
    bpy.ops.render.render(write_still=True)
    print('RENDERED', sc.render.filepath)


# ---------------------------------------------------------------- squad
def trooper(phase):
    root = empty('root')
    armor = mat('armor', '#e3e9f1', 0.15, 0.35)
    dark = mat('dark', '#2a3444', 0.6, 0.4)
    cyan = mat('cyan', '#24dcff', 0, 0.3, '#24dcff', 6)
    sw = math.sin(phase * TAU) * 0.55
    for side, s in ((-1, sw), (1, -sw)):
        hip = empty('hip', (side * 0.17, 0, 0.86), root, rot=(s, 0, 0))
        box((0.21, 0.25, 0.8), (side * 0.17, 0, 0.47), armor, hip, bevel=0.05)
        box((0.24, 0.36, 0.16), (side * 0.17, 0.05, 0.08), dark, hip)
        box((0.22, 0.05, 0.14), (side * 0.17, 0.14, 0.52), cyan, hip, bevel=0.0)
    bob = abs(math.sin(phase * TAU)) * 0.06
    up = empty('up', (0, 0, bob), root)
    box((0.64, 0.42, 0.58), (0, 0, 1.16), armor, up, bevel=0.07)
    box((0.6, 0.4, 0.12), (0, 0, 0.88), dark, up)
    box((0.52, 0.3, 0.6), (0, -0.33, 1.2), dark, up, bevel=0.05)
    box((0.38, 0.04, 0.07), (0, -0.49, 1.38), cyan, up, bevel=0)
    for side in (-1, 1):
        cyl(0.075, 0.24, (side * 0.14, -0.4, 0.86), cyan, up)
        sph(0.18, (side * 0.41, 0, 1.4), armor, up, scale=(1, 1.1, 0.75))
        box((0.06, 0.3, 0.05), (side * 0.5, 0, 1.47), cyan, up, bevel=0)
        limb((side * 0.42, 0.02, 1.32), (0.3 + side * 0.06, 0.35, 1.18), 0.085, dark, up)
    sph(0.24, (0, 0.02, 1.64), armor, up)
    box((0.07, 0.34, 0.07), (0, -0.03, 1.88), cyan, up, bevel=0)
    box((0.32, 0.06, 0.12), (0, 0.22, 1.64), cyan, up, bevel=0)
    box((0.16, 1.05, 0.18), (0.34, 0.55, 1.3), dark, up)
    box((0.07, 0.6, 0.06), (0.34, 0.5, 1.41), cyan, up, bevel=0)
    cyl(0.07, 0.16, (0.34, 1.1, 1.3), cyan, up, rot=(math.pi / 2, 0, 0))
    return root


def build_trooper():
    for i in range(4):
        reset()
        lights()
        camera(2.7, (192, 192), target=(0, 0.15, 0.95))
        trooper(i / 4)
        render(f'trooper_{i}')


# ---------------------------------------------------------------- hive enemies
def hive_mats():
    return dict(
        shell=mat('shell', '#2c1a3c', 0.35, 0.22),
        shell2=mat('shell2', '#47263f', 0.3, 0.3),
        bronze=mat('bronze', '#5a3a22', 0.6, 0.3),
        bone=mat('bone', '#c9b9a6', 0.0, 0.55),
        pink=mat('pink', '#ff2f78', 0, 0.3, '#ff2f78', 5),
        red=mat('red', '#ff2a2a', 0, 0.3, '#ff3020', 9),
        orange=mat('orange', '#ff8a1c', 0, 0.3, '#ff7a10', 5),
        green=mat('green', '#7dff3a', 0, 0.25, '#6cff2a', 2.5),
        wing=mat('wing', '#8a3a66', 0.2, 0.15, '#ff5aa0', 0.35),
        violet=mat('violet', '#b04dff', 0, 0.3, '#a640ff', 5),
        yellow=mat('yellow', '#ffe14a', 0, 0.3, '#ffd52a', 7),
    )


def insect_legs(root, M, n, ys, reach, height, phase, r=0.06, mat_key='shell', spread=1.0):
    for side in (-1, 1):
        for i, y in enumerate(ys):
            off = math.sin(phase * TAU + i * math.pi + (0 if side > 0 else math.pi)) * 0.18 * spread
            hip = (side * 0.25 * spread, y, height * 0.6)
            knee = (side * reach * 0.7, y + off, height)
            foot = (side * reach, y + off * 1.6 + (i - 1) * 0.15, 0.02)
            limb(hip, knee, r, M[mat_key], root)
            limb(knee, foot, r, M[mat_key], root, r_end=0.01, joint=False)


def skitter(phase):
    M = hive_mats()
    root = empty('root')
    sph(0.45, (0, 0.15, 0.48), M['shell'], root, scale=(0.95, 1.3, 0.6))
    sph(0.28, (0, 0.62, 0.5), M['pink'], root, scale=(1, 1.2, 0.8))
    for i, y in enumerate((-0.1, 0.2, 0.45)):
        spike((0, y, 0.72), (0, 0.4, 1), 0.28 - i * 0.05, 0.08, M['bone'], root)
    sph(0.27, (0, -0.48, 0.44), M['shell2'], root)
    for side in (-1, 1):
        sph(0.07, (side * 0.11, -0.7, 0.52), M['red'], root)
        spike((side * 0.1, -0.68, 0.36), (side * 0.3, -1, -0.1), 0.32, 0.05, M['bone'], root)
        flap = math.sin(phase * TAU) * 0.25
        sph(0.45, (side * 0.4, 0.3, 0.82), M['wing'], root, scale=(0.55, 1.0, 0.04),
            rot=(0, side * (0.3 + flap), side * 0.35))
    insect_legs(root, M, 3, (-0.25, 0.1, 0.45), 0.95, 0.62, phase)
    return root


def build_skitter():
    for i in range(2):
        reset()
        lights(rim_col=(1.0, 0.6, 0.8))
        camera(2.6, (160, 160), target=(0, 0, 0.35))
        skitter(i / 2)
        render(f'skitter_{i}')


def crawler(phase):
    M = hive_mats()
    root = empty('root')
    sph(0.85, (0, 0.2, 0.55), M['orange'], root, scale=(0.95, 1.25, 0.42))
    for y in (-0.45, 0.2, 0.85):
        sph(0.82, (0, y, 0.68), M['bronze'], root, scale=(1.05, 0.48, 0.52))
    for y in (-0.45, 0.2, 0.85):
        spike((0, y, 1.05), (0, 0.3, 1), 0.35, 0.1, M['bone'], root)
    sph(0.42, (0, -1.0, 0.48), M['shell'], root, scale=(1.25, 0.85, 0.75))
    spike((0, -1.15, 0.7), (0, -0.6, 1), 0.7, 0.14, M['bone'], root)
    for side in (-1, 1):
        sph(0.07, (side * 0.22, -1.32, 0.55), M['orange'], root)
        spike((side * 0.25, -1.25, 0.35), (side * 0.2, -1, 0), 0.45, 0.08, M['bone'], root)
    insect_legs(root, M, 3, (-0.5, 0.2, 0.85), 1.45, 0.75, phase, r=0.09, spread=1.3)
    return root


def build_crawler():
    for i in range(2):
        reset()
        lights(rim_col=(1.0, 0.7, 0.5))
        camera(3.8, (192, 192), target=(0, 0, 0.4))
        crawler(i / 2)
        render(f'crawler_{i}')


def spitter(phase):
    M = hive_mats()
    root = empty('root')
    pulse = 1 + math.sin(phase * TAU) * 0.06
    sph(0.68, (0, 0.2, 0.9), M['green'], root, scale=(pulse, pulse, 0.9 * pulse))
    for y in (-0.15, 0.2, 0.55):
        torus(0.7, 0.06, (0, y, 0.9), M['shell'], root, rot=(math.pi / 2, 0, 0), scale=(1.02, 1, 0.92))
    torus(0.72, 0.07, (0, 0.2, 0.9), M['shell'], root, rot=(0, math.pi / 2, 0), scale=(1, 1.1, 0.92))
    cyl(0.22, 0.6, (0, -0.55, 0.75), M['shell2'], root, rot=(math.pi / 2 + 0.25, 0, 0))
    cyl(0.16, 0.05, (0, -0.86, 0.68), M['green'], root, rot=(math.pi / 2 + 0.25, 0, 0))
    for side in (-1, 1):
        sph(0.06, (side * 0.18, -0.6, 1.02), M['red'], root)
    insect_legs(root, M, 2, (-0.2, 0.5), 0.95, 0.55, phase, r=0.07)
    return root


def build_spitter():
    for i in range(2):
        reset()
        lights(rim_col=(0.6, 1.0, 0.6))
        camera(2.8, (160, 160), target=(0, 0, 0.6))
        spitter(i / 2)
        render(f'spitter_{i}')


def brute(phase):
    M = hive_mats()
    M['hide'] = mat('hide', '#3a1418', 0.25, 0.35)
    root = empty('root')
    sway = math.sin(phase * TAU) * 0.18
    for side in (-1, 1):
        hip = (side * 0.45, 0.15, 1.25)
        knee = (side * 0.6, -0.25, 0.7)
        foot = (side * 0.6, 0.15, 0.08)
        limb(hip, knee, 0.2, M['hide'], root)
        limb(knee, foot, 0.17, M['hide'], root)
        box((0.35, 0.5, 0.15), (side * 0.6, 0.0, 0.08), M['bone'], root)
    sph(0.5, (0, 0.15, 1.3), M['hide'], root, scale=(1.1, 0.8, 0.7))
    sph(0.85, (0, 0.2, 1.95), M['hide'], root, scale=(1.25, 0.9, 0.95))
    sph(0.28, (0, -0.52, 1.9), M['red'], root)
    torus(0.3, 0.06, (0, -0.5, 1.9), M['bone'], root, rot=(math.pi / 2, 0, 0))
    for x in (-0.5, 0, 0.5):
        spike((x, 0.55, 2.4), (x * 0.4, 0.8, 1), 0.7 - abs(x) * 0.4, 0.14, M['bone'], root)
    sph(0.36, (0, -0.45, 2.55), M['shell'], root, scale=(1.1, 1, 0.85))
    for side in (-1, 1):
        sph(0.07, (side * 0.15, -0.75, 2.6), M['red'], root)
        spike((side * 0.25, -0.4, 2.8), (side * 0.5, 0.2, 1), 0.5, 0.09, M['bone'], root)
        sph(0.48, (side * 1.0, 0.1, 2.35), M['bronze'], root, scale=(1, 1, 0.7))
        s = sway * side
        sh = Vector((side * 1.05, 0.0, 2.15))
        el = Vector((side * 1.35, -0.35 + s, 1.45))
        cl = Vector((side * 1.15, -0.95 + s, 0.95))
        limb(sh, el, 0.2, M['hide'], root)
        limb(el, cl, 0.18, M['hide'], root)
        for k in (-1, 0, 1):
            spike(cl, (side * 0.1 + k * 0.35, -1, -0.4), 0.55, 0.07, M['bone'], root)
    return root


def build_brute():
    for i in range(2):
        reset()
        lights(rim_col=(1.0, 0.5, 0.4))
        camera(4.6, (224, 224), target=(0, -0.1, 1.3))
        brute(i / 2)
        render(f'brute_{i}')


# ---------------------------------------------------------------- bosses
def queen(phase):
    M = hive_mats()
    root = empty('root')
    breathe = 1 + math.sin(phase * TAU) * 0.04
    sph(2.1, (0, 2.0, 1.5), M['pink'], root, scale=(breathe, 1.35 * breathe, 0.75))
    for y in (1.0, 1.8, 2.6, 3.3):
        r = 2.1 * math.sqrt(max(0.05, 1 - ((y - 2.0) / (2.1 * 1.35)) ** 2))
        torus(r * 1.0, 0.16, (0, y, 1.5), M['shell'], root, rot=(math.pi / 2, 0, 0), scale=(1, 1, 0.75))
    for side in (-1, 1):
        for y in (1.4, 2.4):
            sph(0.35, (side * 1.7, y, 2.0), M['yellow'], root)
    sph(1.25, (0, -0.4, 1.8), M['shell'], root, scale=(1, 0.9, 0.85))
    sph(0.85, (0, -1.8, 1.7), M['shell2'], root, scale=(1.1, 0.9, 0.85))
    for k in range(5):
        a = (k - 2) * 0.45
        spike((math.sin(a) * 0.6, -1.7, 2.3), (math.sin(a) * 0.8, -0.3, 1), 1.0 - abs(k - 2) * 0.15, 0.17,
              M['bone'], root)
    for side in (-1, 1):
        for j in range(3):
            sph(0.09, (side * (0.18 + j * 0.17), -2.55, 1.95 - j * 0.12), M['red'], root)
        spike((side * 0.35, -2.4, 1.3), (side * 0.25, -1, -0.15), 1.1, 0.16, M['bone'], root)
        sw = math.sin(phase * TAU) * 0.3 * side
        sh = Vector((side * 1.0, -1.0, 2.0))
        el = Vector((side * 2.3, -1.8 + sw, 2.6))
        tip = Vector((side * 1.7, -3.4 + sw, 0.8))
        limb(sh, el, 0.22, M['shell'], root)
        limb(el, tip, 0.2, M['bone'], root, r_end=0.02, joint=False)
    insect_legs(root, M, 4, (-0.9, -0.1, 0.7, 1.6), 3.4, 2.2, phase, r=0.16, spread=2.2)
    return root


def colossus(phase):
    M = hive_mats()
    metal = mat('gun', '#3c4048', 0.8, 0.3)
    root = empty('root')
    recoil = math.sin(phase * TAU) * 0.15
    for sx in (-1, 1):
        for sy in (-1, 1):
            hip = (sx * 1.6, sy * 1.0, 2.0)
            knee = (sx * 2.9, sy * 1.6, 2.4)
            foot = (sx * 3.1, sy * 1.9, 0.2)
            limb(hip, knee, 0.32, M['bronze'], root)
            limb(knee, foot, 0.28, metal, root)
            box((0.8, 0.8, 0.3), (sx * 3.1, sy * 1.9, 0.15), metal, root, bevel=0.08)
    box((4.0, 3.4, 1.1), (0, 0, 2.2), metal, root, bevel=0.25)
    sph(1.9, (0, 0.3, 2.7), M['bronze'], root, scale=(1.1, 1.0, 0.5))
    for x in (-0.9, 0, 0.9):
        spike((x, 0.9, 3.4), (0, 0.5, 1), 0.8, 0.2, M['bone'], root)
    sph(0.62, (0, -1.6, 2.5), M['orange'], root)
    torus(0.68, 0.12, (0, -1.6, 2.5), metal, root, rot=(math.pi / 2, 0, 0))
    for side in (-1, 1):
        box((1.1, 1.9, 1.1), (side * 2.5, 0.0, 2.5), metal, root, bevel=0.15)
        for dx in (-0.25, 0.25):
            cyl(0.22, 3.0, (side * 2.5 + dx, -1.6 + recoil, 3.25), metal, root, rot=(math.pi / 2, 0, 0))
            cyl(0.28, 0.35, (side * 2.5 + dx, -2.9 + recoil, 3.25), M['bronze'], root, rot=(math.pi / 2, 0, 0))
            cyl(0.17, 0.06, (side * 2.5 + dx, -3.1 + recoil, 3.25), M['orange'], root, rot=(math.pi / 2, 0, 0))
        box((1.2, 1.2, 0.5), (side * 2.5, -0.3, 3.15), M['bronze'], root, bevel=0.12)
        cyl(0.25, 1.4, (side * 1.0, 1.4, 3.3), metal, root)
        cyl(0.2, 0.06, (side * 1.0, 1.4, 4.02), M['orange'], root)
    return root


def overmind(phase):
    M = hive_mats()
    flesh = mat('flesh', '#5c2550', 0.1, 0.45)
    root = empty('root')
    sway = math.sin(phase * TAU)
    sph(2.2, (0, 0.2, 3.2), flesh, root, scale=(1, 0.95, 0.9))
    rnd = random.Random(7)
    for k in range(9):
        torus(2.18, 0.05, (0, 0.2, 3.2), M['violet'], root,
              rot=(rnd.uniform(0, math.pi), rnd.uniform(0, math.pi), rnd.uniform(0, math.pi)), scale=(1, 0.95, 0.9))
    sph(0.95, (0, -1.6, 3.0), M['bone'], root)
    sph(0.5, (0, -2.35, 3.0), M['yellow'], root, scale=(1, 0.35, 1))
    sph(0.22, (0, -2.52, 3.0), mat('pupil', '#080308', 0, 0.2), root, scale=(0.6, 0.3, 1.2))
    for k in range(8):
        a = k / 8 * TAU
        spike((math.cos(a) * 1.4, 0.2 + math.sin(a) * 1.3, 4.6), (math.cos(a) * 0.6, math.sin(a) * 0.6, 1), 1.0, 0.2,
              M['bone'], root)
    torus(3.3, 0.09, (0, 0.2, 3.0), M['violet'], root, rot=(math.radians(15), 0, 0))
    for k in range(8):
        a = k / 8 * TAU + 0.2
        for j in range(9):
            t = j / 8
            rr = 1.6 + t * 1.8
            wob = math.sin(sway * 1.5 + k + j * 0.6) * 0.35 * t
            x = math.cos(a + wob) * rr
            y = 0.2 + math.sin(a + wob) * rr
            z = 1.6 - t * 1.4
            sph(0.42 - t * 0.3, (x, y, z), flesh if j % 3 else M['violet'], root, segs=12)
    return root


def build_bosses():
    for name, fn, scale, tgt, rim in (
            ('boss_queen', queen, 9.5, (0, 0.2, 1.2), (1.0, 0.5, 0.8)),
            ('boss_colossus', colossus, 9.0, (0, 0, 1.8), (1.0, 0.7, 0.4)),
            ('boss_overmind', overmind, 9.5, (0, 0, 2.4), (0.7, 0.5, 1.0))):
        if ONLY and name not in ONLY and 'bosses' not in ONLY:
            continue
        for i in range(2):
            reset()
            lights(key=3.5, rim=3, rim_col=rim)
            camera(scale, (448, 448), target=tgt)
            fn(i / 2)
            render(f'{name}_{i}')


# ---------------------------------------------------------------- props
def build_pod():
    reset()
    lights()
    camera(2.4, (160, 160), target=(0, 0, 0.55))
    root = empty('root')
    metal = mat('gun', '#59606c', 0.85, 0.3)
    dark = mat('dark', '#252a33', 0.6, 0.4)
    amber = mat('amber', '#ffb020', 0, 0.3, '#ffa010', 5)
    cyl(0.85, 0.8, (0, 0, 0.45), metal, root, verts=6, bevel=0.04, smooth=False)
    cyl(0.88, 0.14, (0, 0, 0.3), amber, root, verts=6, smooth=False)
    cyl(0.88, 0.08, (0, 0, 0.62), dark, root, verts=6, smooth=False)
    cyl(0.62, 0.14, (0, 0, 0.9), dark, root, verts=6, bevel=0.02, smooth=False)
    sph(0.32, (0, 0, 1.0), amber, root)
    for k in range(6):
        a = k / 6 * TAU + math.pi / 6
        box((0.08, 0.3, 0.3), (math.cos(a) * 0.78, math.sin(a) * 0.78, 0.82), metal, root, rot=(0, 0, a))
    render('pod')


def build_pylon():
    reset()
    lights()
    camera(3.0, (128, 192), target=(0, 0, 1.2))
    root = empty('root')
    metal = mat('gun', '#59606c', 0.85, 0.3)
    dark = mat('dark', '#252a33', 0.6, 0.4)
    white = mat('glow', '#ffffff', 0, 0.3, '#ffffff', 6)
    cyl(0.5, 0.3, (0, 0, 0.15), dark, root, verts=8, bevel=0.04, smooth=False)
    cyl(0.22, 2.0, (0, 0, 1.2), metal, root)
    for z in (0.6, 1.2, 1.8):
        torus(0.27, 0.05, (0, 0, z), white, root)
    cyl(0.34, 0.2, (0, 0, 2.25), dark, root, verts=8, smooth=False)
    sph(0.24, (0, 0, 2.5), white, root)
    render('pylon')


def gun_icon(kind):
    root = empty('root')
    metal = mat('gun', '#5b636f', 0.85, 0.28)
    dark = mat('dark', '#222831', 0.6, 0.4)
    glow_col = {'pulse': '#24dcff', 'twin': '#5aff6a', 'plasma': '#c050ff', 'rail': '#ffe040', 'tesla': '#7ab8ff', 'flamer': '#ff7a1a', 'rockets': '#ff4040'}[kind]
    g = mat('g', glow_col, 0, 0.3, glow_col, 7)
    X = (0, math.pi / 2, 0)
    if kind == 'pulse':
        box((1.6, 0.3, 0.42), (0, 0, 0), dark)
        box((0.5, 0.26, 0.7), (-0.45, 0, -0.45), dark, rot=(0, 0.3, 0))
        cyl(0.1, 1.2, (1.2, 0, 0.05), metal, rot=X)
        box((1.2, 0.32, 0.06), (0, 0, 0.12), g, bevel=0)
        box((0.6, 0.2, 0.18), (0.1, 0, 0.32), metal)
    elif kind == 'twin':
        box((1.6, 0.36, 0.6), (0, 0, 0), dark)
        box((0.5, 0.3, 0.7), (-0.5, 0, -0.5), dark, rot=(0, 0.3, 0))
        for z in (0.14, -0.14):
            cyl(0.11, 1.4, (1.3, 0, z), metal, rot=X)
            cyl(0.08, 0.06, (2.0, 0, z), g, rot=X)
        box((1.0, 0.38, 0.06), (0, 0, 0.0), g, bevel=0)
    elif kind == 'plasma':
        box((1.4, 0.5, 0.6), (-0.2, 0, 0), dark, bevel=0.1)
        sph(0.38, (-0.1, 0, 0.3), g)
        cone(0.15, 0.45, 0.8, (1.0, 0, 0), metal, rot=X, verts=16)
        cyl(0.42, 0.05, (1.42, 0, 0), g, rot=X)
        box((0.45, 0.3, 0.7), (-0.6, 0, -0.5), dark, rot=(0, 0.3, 0))
    elif kind == 'rail':
        box((1.4, 0.34, 0.5), (-0.4, 0, 0), dark)
        for z in (0.17, -0.17):
            box((2.2, 0.12, 0.1), (1.3, 0, z), metal, bevel=0.02)
        for x in (0.6, 1.1, 1.6, 2.1):
            torus(0.25, 0.04, (x, 0, 0), g, rot=X)
        box((0.45, 0.28, 0.7), (-0.8, 0, -0.5), dark, rot=(0, 0.3, 0))
    elif kind == 'tesla':
        box((1.3, 0.5, 0.7), (-0.2, 0, 0), dark, bevel=0.1)
        cyl(0.18, 1.0, (0.8, 0, 0), metal, rot=X)
        for x in (0.5, 0.75, 1.0):
            torus(0.26, 0.06, (x, 0, 0), mat('copper', '#c87533', 0.9, 0.3), rot=X)
        sph(0.3, (1.45, 0, 0), g)
        box((0.45, 0.3, 0.7), (-0.6, 0, -0.55), dark, rot=(0, 0.3, 0))
    elif kind == 'flamer':
        box((1.2, 0.4, 0.5), (-0.2, 0, 0), dark, bevel=0.06)
        cyl(0.3, 0.9, (-0.2, 0, -0.45), mat('tank', '#b8401c', 0.7, 0.35), rot=X)   # fuel tank
        cyl(0.12, 1.1, (0.9, 0, 0.05), metal, rot=X)
        cone(0.14, 0.24, 0.3, (1.55, 0, 0.05), metal, rot=X, verts=16)
        sph(0.22, (1.78, 0, 0.05), g)
        box((0.45, 0.3, 0.7), (-0.6, 0, -0.5), dark, rot=(0, 0.3, 0))
    elif kind == 'rockets':
        box((1.5, 0.62, 0.62), (0.2, 0, 0.05), dark, bevel=0.08)
        for y in (-0.15, 0.15):
            for z in (-0.1, 0.2):
                cyl(0.12, 0.34, (1.08, y, z), metal, rot=X)
                cone(0.11, 0.0, 0.34, (1.42, y, z), mat('nose', '#d82828', 0.3, 0.4), rot=X, verts=16)
        box((1.3, 0.64, 0.07), (0.2, 0, 0.2), g, bevel=0)
        box((0.45, 0.3, 0.7), (-0.5, 0, -0.55), dark, rot=(0, 0.3, 0))
    return root


def build_icons():
    for kind in ('pulse', 'twin', 'flamer', 'plasma', 'rockets', 'rail', 'tesla'):
        reset()
        lights(key=3.5, key_rot=(50, 0, -40))
        camera(3.4, (192, 192), tilt=75, target=(0.5, 0, 0), yaw=-15)
        gun_icon(kind)
        render(f'icon_{kind}')


def build_logo():
    reset(world=(0.2, 0.25, 0.35), world_str=0.4)
    lights(key=4, rim=4, key_rot=(60, 0, -20), rim_rot=(-70, 0, 0), rim_col=(0.3, 0.8, 1.0))
    camera(11, (1024, 300), tilt=80, target=(0, 0, 0))
    font = None
    for f in ('C:/Windows/Fonts/impact.ttf', 'C:/Windows/Fonts/bahnschrift.ttf', 'C:/Windows/Fonts/arialbd.ttf'):
        if os.path.exists(f):
            font = bpy.data.fonts.load(f)
            break
    bpy.ops.object.text_add(location=(0, 0, 0), rotation=(math.pi / 2, 0, 0))
    t = bpy.context.active_object
    t.data.body = 'SWARMFALL'
    if font:
        t.data.font = font
    t.data.align_x = 'CENTER'
    t.data.align_y = 'CENTER'
    t.data.size = 3.2
    t.data.extrude = 0.25
    t.data.bevel_depth = 0.05
    t.data.space_character = 1.05
    t.data.materials.append(mat('chrome', '#cfe8ff', 0.95, 0.18, '#1aa8ff', 0.6))
    bpy.ops.object.text_add(location=(0, 0.05, 0), rotation=(math.pi / 2, 0, 0))
    t2 = bpy.context.active_object
    t2.data.body = 'SWARMFALL'
    if font:
        t2.data.font = font
    t2.data.align_x = 'CENTER'
    t2.data.align_y = 'CENTER'
    t2.data.size = 3.2
    t2.data.space_character = 1.05
    t2.data.offset = 0.06
    t2.data.extrude = 0.18
    t2.data.materials.append(mat('edge', '#24dcff', 0, 0.3, '#24dcff', 8))
    t2.location.y = 0.12
    render('logo')


# ---------------------------------------------------------------- backgrounds
def ground_material(name, base, dark, bump_scale, glow=None, glow_str=0, voronoi_glow=False, noise_scale=3):
    m = bpy.data.materials.new(name)
    try:
        m.use_nodes = True
    except Exception:
        pass
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tc = nt.nodes.new('ShaderNodeTexCoord')
    noise = nt.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = noise_scale
    noise.inputs['Detail'].default_value = 8
    nt.links.new(tc.outputs['Object'], noise.inputs['Vector'])
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = (*hexc(dark), 1)
    ramp.color_ramp.elements[1].color = (*hexc(base), 1)
    nt.links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    nt.links.new(ramp.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.8
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = bump_scale
    nt.links.new(noise.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    if voronoi_glow:
        vor = nt.nodes.new('ShaderNodeTexVoronoi')
        vor.feature = 'DISTANCE_TO_EDGE'
        vor.inputs['Scale'].default_value = 1.2
        nt.links.new(tc.outputs['Object'], vor.inputs['Vector'])
        r2 = nt.nodes.new('ShaderNodeValToRGB')
        r2.color_ramp.elements[0].position = 0.0
        r2.color_ramp.elements[0].color = (1, 1, 1, 1)
        r2.color_ramp.elements[1].position = 0.05
        r2.color_ramp.elements[1].color = (0, 0, 0, 1)
        nt.links.new(vor.outputs['Distance'], r2.inputs['Fac'])
        nt.links.new(r2.outputs['Color'], b.inputs['Emission Strength'])
        b.inputs['Emission Color'].default_value = (*hexc(glow), 1)
        mul = nt.nodes.new('ShaderNodeMath')
        mul.operation = 'MULTIPLY'
        mul.inputs[1].default_value = glow_str
        nt.links.new(r2.outputs['Color'], mul.inputs[0])
        nt.links.new(mul.outputs[0], b.inputs['Emission Strength'])
    return m


TILE_W, TILE_H, OVER = 8, 16, 2   # world units; rendered at 64 px / unit


def bg_camera(extra=0):
    h = TILE_H + extra
    cam = camera(h, (TILE_W * 64, h * 64), tilt=0, target=(0, extra / 2, 0))
    return cam


def build_deck():
    reset(world=(0.4, 0.45, 0.55), world_str=0.35)
    lights(key=2.6, rim=0.8, key_rot=(18, 8, 0), rim_rot=(-20, 0, 0))
    bg_camera()
    rnd = random.Random(3)
    base = mat('base', '#12171f', 0.7, 0.5)
    pans = [mat('p1', '#363e4a', 0.75, 0.42), mat('p2', '#2c333d', 0.75, 0.45), mat('p3', '#414955', 0.7, 0.4)]
    dark = mat('dark', '#181c22', 0.5, 0.6)
    hz_y = mat('hz', '#e0a820', 0.2, 0.5)
    cyan = mat('cyan', '#24dcff', 0, 0.3, '#24dcff', 3)
    dim = mat('dim', '#1a90c0', 0, 0.3, '#1a90c0', 1.5)
    box((TILE_W + 4, TILE_H + 4, 0.2), (0, 0, -0.1), base, bevel=0)
    for gx in (-3, -1, 1, 3):
        for gy in range(8):
            cy = -7 + gy * 2
            box((1.9, 1.9, 0.08), (gx, cy, 0.04), rnd.choice(pans), bevel=0.02)
            r = rnd.random()
            if r < 0.25:
                for k in range(5):
                    box((1.3, 0.08, 0.03), (gx, cy - 0.5 + k * 0.25, 0.09), dark, bevel=0)
            elif r < 0.37:
                for k in range(6):
                    box((0.22, 1.5, 0.02), (gx - 0.62 + k * 0.25, cy, 0.09), hz_y if k % 2 == 0 else dark, bevel=0)
            elif r < 0.5:
                box((0.5, 0.5, 0.03), (gx + rnd.uniform(-0.5, 0.5), cy + rnd.uniform(-0.5, 0.5), 0.09), dim, bevel=0)
            elif r < 0.62:
                cyl(0.55, 0.04, (gx, cy, 0.09), dark, verts=24)
                cyl(0.4, 0.05, (gx, cy, 0.1), pans[2], verts=24)
            for sx in (-0.82, 0.82):
                for sy in (-0.82, 0.82):
                    cyl(0.04, 0.03, (gx + sx, cy + sy, 0.09), dark, verts=8)
    for x in (-3.97, 3.97):
        box((0.1, TILE_H + 4, 0.14), (x, 0, 0.07), cyan, bevel=0)
    for gy in range(8):
        box((0.06, 0.7, 0.03), (0, -7 + gy * 2, 0.1), dim, bevel=0)
    render('bg_deck')


def scatter_rocks(rnd, m, n, extra, ymin, ymax, smin=0.15, smax=0.6):
    for _ in range(n):
        s = rnd.uniform(smin, smax)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=s,
                                              location=(rnd.uniform(-3.8, 3.8), rnd.uniform(ymin, ymax), 0))
        o = bpy.context.active_object
        o.rotation_euler = (rnd.uniform(0, 3), rnd.uniform(0, 3), rnd.uniform(0, 3))
        o.scale = (rnd.uniform(0.8, 1.4), rnd.uniform(0.8, 1.4), rnd.uniform(0.3, 0.7))
        finish(o, m, None)


def build_wastes():
    reset(world=(0.55, 0.42, 0.35), world_str=0.35)
    lights(key=3.0, rim=0.6, key_rot=(35, 15, 30), rim_rot=(-30, 0, 0), rim_col=(1, 0.6, 0.4))
    bg_camera(OVER)
    rnd = random.Random(11)
    g = ground_material('ground', '#7a4a32', '#3a2018', 0.6, noise_scale=1.5)
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, OVER / 2, 0))
    p = bpy.context.active_object
    _apply_scale(p, (TILE_W + 4, TILE_H + OVER + 4, 1))
    finish(p, g, None)
    rock = mat('rock', '#4a2e22', 0.1, 0.85)
    crater = mat('crater', '#2a1610', 0.0, 0.9)
    lava = mat('lava', '#ff6a20', 0, 0.4, '#ff5a10', 4)
    for _ in range(6):
        x, y, r = rnd.uniform(-3, 3), rnd.uniform(-7, 7 + OVER), rnd.uniform(0.5, 1.2)
        torus(r, r * 0.25, (x, y, 0), rock, scale=(1, 1, 0.5))
        cyl(r * 0.95, 0.02, (x, y, 0.0), crater, verts=24)
        if rnd.random() < 0.4:
            cyl(r * 0.4, 0.03, (x, y, 0.01), lava, verts=24)
    scatter_rocks(rnd, rock, 40, OVER, -8, 8 + OVER)
    for x in (-3.95, 3.95):
        box((0.14, TILE_H + OVER + 4, 0.1), (x, OVER / 2, 0.05), mat('edge', '#ff8a30', 0, 0.3, '#ff7a20', 2), bevel=0)
    render('bg_wastes_raw', RAW)


def build_hive():
    reset(world=(0.45, 0.3, 0.5), world_str=0.3)
    lights(key=2.2, rim=0.8, key_rot=(30, -10, 20), rim_rot=(-30, 0, 0), rim_col=(1, 0.5, 1))
    bg_camera(OVER)
    rnd = random.Random(21)
    g = ground_material('flesh', '#4a1c46', '#1c0a20', 0.8, glow='#d040ff', glow_str=3.0, voronoi_glow=True,
                        noise_scale=2.5)
    bpy.ops.mesh.primitive_plane_add(size=1, location=(0, OVER / 2, 0))
    p = bpy.context.active_object
    _apply_scale(p, (TILE_W + 4, TILE_H + OVER + 4, 1))
    finish(p, g, None)
    shell = mat('shell', '#2c1a3c', 0.35, 0.25)
    pod = mat('pod', '#ff3aa0', 0, 0.3, '#ff3a9a', 3)
    bone = mat('bone', '#a08a7a', 0, 0.6)
    for _ in range(10):
        x, y = rnd.uniform(-3.3, 3.3), rnd.uniform(-7.5, 7.5 + OVER)
        s = rnd.uniform(0.25, 0.5)
        sph(s, (x, y, 0.1), pod, scale=(1, 1.2, 0.6))
        torus(s * 1.1, s * 0.25, (x, y, 0.1), shell, scale=(1, 1.2, 0.8))
    for _ in range(14):
        x, y = rnd.uniform(-3.6, 3.6), rnd.uniform(-7.5, 7.5 + OVER)
        spike((x, y, 0), (rnd.uniform(-0.5, 0.5), rnd.uniform(-0.5, 0.5), 1), rnd.uniform(0.3, 0.7), 0.12, bone)
    for x in (-3.95, 3.95):
        box((0.14, TILE_H + OVER + 4, 0.1), (x, OVER / 2, 0.05), mat('edge', '#d040ff', 0, 0.3, '#c030ff', 2.5),
            bevel=0)
    render('bg_hive_raw', RAW)


# ---------------------------------------------------------------- main
BUILDERS = dict(trooper=build_trooper, skitter=build_skitter, crawler=build_crawler, spitter=build_spitter,
                brute=build_brute, pod=build_pod, pylon=build_pylon, icons=build_icons, logo=build_logo,
                deck=build_deck, wastes=build_wastes, hive=build_hive)

for k, fn in BUILDERS.items():
    if not ONLY or k in ONLY:
        fn()
if not ONLY or ONLY & {'bosses', 'boss_queen', 'boss_colossus', 'boss_overmind'}:
    build_bosses()
print('DONE')
