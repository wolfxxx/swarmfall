"""Render AI-generated 3D models (Tripo / TRELLIS .glb) into game sprites.

  blender --background --factory-startup --python art/blender/render_models.py -- [names...]

Each model is imported, joined, scaled so its largest dimension is 2 units, set on the ground, centred,
turned to face the right way, lit like the procedural sprites and rendered to assets/sprites/<name>_<frame>.png.
Extra frames are a small procedural wiggle (bob / squash / sway), since the models are static.
"""
import bpy, math, os, sys
from mathutils import Vector, Matrix

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
SRC = os.path.join(ROOT, 'art', 'models')
OUT = os.path.join(ROOT, 'assets', 'sprites')
argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []


# Per model: file, sprite base name, frames, facing (degrees about Z to make it face the camera = -Y,
# or +Y for the squad), camera tilt, resolution, rim colour, motion style.
MODELS = {
    'trooper':  dict(file='trooper.glb',  frames=4, yaw=180, res=192, rim=(0.6, 0.8, 1.0), motion='run', fill=1.45),
    'skitter':  dict(file='skitter.glb',  frames=2, yaw=0, res=160, rim=(1.0, 0.6, 0.8), motion='skitter'),
    'spitter':  dict(file='spitter.glb',  frames=2, yaw=0, res=160, rim=(0.6, 1.0, 0.6), motion='pulse'),
    'crawler':  dict(file='crawler.glb',  frames=2, yaw=270, res=192, rim=(1.0, 0.7, 0.5), motion='skitter'),
    'brute':    dict(file='brute.glb',    frames=2, yaw=0, res=224, rim=(1.0, 0.5, 0.4), motion='stomp'),
    'boss_queen':    dict(file='boss_queen.glb',    frames=2, yaw=0, res=448, rim=(1.0, 0.5, 0.8), motion='pulse'),
    'boss_colossus': dict(file='boss_colossus.glb', frames=2, yaw=0, res=448, rim=(1.0, 0.7, 0.4), motion='stomp'),
    'boss_overmind': dict(file='boss_overmind.glb', frames=2, yaw=0, res=448, rim=(0.7, 0.5, 1.0), motion='float'),
    'dart':      dict(file='dart.glb',      frames=2, yaw=0, res=160, rim=(0.5, 0.9, 1.0), motion='skitter'),
    'broodsac':  dict(file='broodsac.glb',  frames=2, yaw=90, res=192, rim=(0.7, 1.0, 0.5), motion='pulse'),
    'burrower':  dict(file='burrower.glb',  frames=2, yaw=0, res=160, rim=(1.0, 0.7, 0.4), motion='skitter'),
    'shellback': dict(file='shellback.glb', frames=2, yaw=0, res=208, rim=(0.5, 0.8, 1.0), motion='stomp'),
    'boss_matriarch': dict(file='boss_matriarch.glb', frames=2, yaw=0, res=448, rim=(0.6, 0.9, 1.0), motion='pulse'),
    'boss_titan':     dict(file='boss_titan.glb',     frames=2, yaw=0, res=448, rim=(1.0, 0.6, 0.3), motion='stomp'),
    'boss_devourer':  dict(file='boss_devourer.glb',  frames=2, yaw=0, res=448, rim=(0.5, 1.0, 0.7), motion='float'),
    'pod':      dict(file='pod.glb',      frames=1, yaw=0, res=160, rim=(0.6, 0.8, 1.0), motion=None, single=True, strip_floor=0.06),
    'pylon':    dict(file='pylon.glb',    frames=1, yaw=0, res=(128, 192), rim=(0.6, 0.8, 1.0), motion=None, single=True, tall=True),
}


DECIMATE = os.environ.get('SPRITE_DECIMATE') == '1'   # off: decimation speckled the Tripo meshes
TILT = 52   # camera angle from vertical: lower than the procedural sprites so the creatures' faces read


def load_helpers():
    # reuse reset/lights/camera from build_sprites without running its main block
    src = open(os.path.join(HERE, 'build_sprites.py'), encoding='utf-8').read()
    src = src.split('# ---------------------------------------------------------------- main')[0]
    g = {'__file__': os.path.join(HERE, 'build_sprites.py'), '__name__': 'bs'}
    exec(compile(src, 'build_sprites.py', 'exec'), g)
    return g


H = load_helpers()


def import_model(path, strip_floor=0.0):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == 'MESH']
    root = bpy.data.objects.new('model_root', None)
    bpy.context.scene.collection.objects.link(root)
    bpy.context.view_layer.update()
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    for o in new:
        if o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()
    # bounds in world space
    lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
    for o in meshes:
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
    size = hi - lo
    if strip_floor:
        # TRELLIS sometimes builds a flat backing plate under the object: cut everything near the floor
        import bmesh
        cut = lo.z + size.z * strip_floor
        for o in meshes:
            bm = bmesh.new(); bm.from_mesh(o.data)
            mw = o.matrix_world
            bmesh.ops.delete(bm, geom=[v for v in bm.verts if (mw @ v.co).z < cut], context='VERTS')
            bm.to_mesh(o.data); bm.free()
        lo = Vector((1e9, 1e9, 1e9)); hi = Vector((-1e9, -1e9, -1e9))
        for o in meshes:
            for v in o.data.vertices:
                w = o.matrix_world @ v.co
                lo = Vector(map(min, lo, w)); hi = Vector(map(max, hi, w))
        size = hi - lo
    s = 2.0 / max(size)
    centre = Vector(((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, lo.z))
    for o in meshes:
        o.matrix_world = Matrix.Translation(-centre) @ o.matrix_world
        o.parent = root
    root.scale = (s, s, s)
    # sprites are tiny: decimate very dense AI meshes so rendering stays quick
    tris = sum(len(o.data.polygons) for o in meshes)
    if DECIMATE and tris > 250000:
        for o in meshes:
            bpy.context.view_layer.objects.active = o
            o.select_set(True)
            try:
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
            except Exception as e:
                print('normals', e)
            d = o.modifiers.new('dec', 'DECIMATE')
            d.ratio = 250000 / tris
            d.use_collapse_triangulate = True
            for p in o.data.polygons:
                p.use_smooth = True
    print('MODEL', os.path.basename(path), 'faces', tris, 'size', tuple(round(v, 2) for v in size))
    bpy.context.view_layer.update()
    return root, size * s


def boost_emission(strength=1.0):
    # Tripo bakes glow into base colour; add a little emission from the same texture so glowing parts pop.
    # Also tame metallic/roughness maps, which sparkle badly at sprite size.
    for m in bpy.data.materials:
        if not m.node_tree:
            continue
        b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not b:
            continue
        for key, val in (('Metallic', 0.15), ('Roughness', 0.55)):
            for l in list(b.inputs[key].links):
                m.node_tree.links.remove(l)
            b.inputs[key].default_value = val
        link = b.inputs['Base Color'].links
        if link and strength > 0:
            m.node_tree.links.new(link[0].from_socket, b.inputs['Emission Color'])
            b.inputs['Emission Strength'].default_value = strength


def pose(root, motion, k, n):
    t = k / max(1, n)
    a = t * 2 * math.pi
    root.location = (0, 0, 0)
    root.rotation_euler = (0, 0, 0)
    base = root.scale[0] / root['sq'][0] if 'sq' in root else root.scale[0]
    sx = sy = sz = 1.0
    if motion == 'run':
        root.location.z = abs(math.sin(a)) * 0.07
        root.rotation_euler.y = math.sin(a) * 0.06
        sz = 1 - abs(math.sin(a)) * 0.03
    elif motion == 'skitter':
        root.rotation_euler.z = math.sin(a) * 0.06
        root.location.x = math.sin(a) * 0.03
        sz = 1 + math.sin(a) * 0.03
    elif motion == 'pulse':
        sx = sy = 1 + math.sin(a) * 0.035
        sz = 1 - math.sin(a) * 0.025
    elif motion == 'stomp':
        root.rotation_euler.y = math.sin(a) * 0.05
        root.location.z = abs(math.sin(a)) * 0.03
    elif motion == 'float':
        root.location.z = math.sin(a) * 0.06
        root.rotation_euler.z = math.sin(a) * 0.04
    root['sq'] = (sx, sy, sz)
    root.scale = (base * sx, base * sy, base * sz)


def render_model(name, cfg):
    path = os.path.join(SRC, cfg['file'])
    if not os.path.exists(path):
        print('SKIP (missing)', path)
        return
    H['reset']()
    H['lights'](key=3.4, rim=2.8, rim_col=cfg['rim'])
    root, size = import_model(path, cfg.get('strip_floor', 0.0))
    root.rotation_mode = 'XYZ'
    holder = bpy.data.objects.new('holder', None)
    bpy.context.scene.collection.objects.link(holder)
    root.parent = holder
    holder.rotation_euler = (0, 0, math.radians(cfg['yaw']))
    boost_emission(0.25 if not cfg.get('single') else 0.15)
    res = cfg['res'] if isinstance(cfg['res'], tuple) else (cfg['res'], cfg['res'])
    # fit the projected bounds (camera tilted 35 degrees from vertical) with a small margin
    sz = size.copy()
    if cfg['yaw'] % 180:
        sz.x, sz.y = sz.y, sz.x
    t = math.radians(TILT)
    vert = sz.y * math.cos(t) + sz.z * math.sin(t)
    aspect = res[0] / res[1]
    scale = max(sz.x, vert * aspect) * 1.12 / cfg.get('fill', 1.0)
    H['camera'](scale, res, tilt=TILT, target=(0, 0, sz.z * 0.5))
    bpy.context.scene.view_settings.exposure = 0.55
    n = cfg['frames']
    for k in range(n):
        pose(root, cfg['motion'], k, n)
        H['render'](name if cfg.get('single') else f'{name}_{k}')


names = argv or list(MODELS)
for nm in names:
    # debug form: name@yaw renders one big frame to art/raw/debug_<name>_<yaw>.png
    if '@' in nm:
        nm, yaw = nm.split('@')
        cfg = dict(MODELS[nm], yaw=int(yaw), frames=1, res=384, single=True)
        OUT_SAVE = H['OUT']
        H['OUT'] = os.path.join(ROOT, 'art', 'raw')
        render_model(f'debug_{nm}_{yaw}', dict(cfg, file=MODELS[nm]['file']))
        H['OUT'] = OUT_SAVE
        continue
    render_model(nm, MODELS[nm])
print('DONE')
