"""Render large 3/4 views of the procedural pod and pylon, as input pictures for TRELLIS image-to-3D."""
import os
HERE = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(HERE, 'build_sprites.py'), encoding='utf-8').read().split('# ---------------------------------------------------------------- main')[0]
g = {'__file__': os.path.join(HERE, 'build_sprites.py'), '__name__': 'bs'}
exec(compile(src, 'build_sprites.py', 'exec'), g)
OUT = os.path.normpath(os.path.join(HERE, '..', 'raw'))
cam = g['camera']
for name, fn, scale, tgt in (('pod', g['build_pod'], 2.6, (0, 0, 0.55)), ('pylon', g['build_pylon'], 3.2, (0, 0, 1.3))):
    g['camera'] = lambda *a, **k: cam(scale, (768, 768), tilt=62, target=tgt, yaw=25)
    g['render'] = lambda n, folder=None, _r=g['render']: _r('trellis_in_' + n, OUT)
    fn()
print('DONE')
