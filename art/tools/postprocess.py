"""Make the rendered ground strips tile seamlessly in Y and write them to assets/sprites.

Raw renders are TILE + OVER rows tall (OVER extra rows at the top). The bottom OVER rows of the
final tile are crossfaded into the extra top rows, so the tile's last row continues into its first.
"""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
RAW = os.path.join(HERE, '..', 'raw')
OUT = os.path.join(HERE, '..', '..', 'assets', 'sprites')
H = 1024

for name in ('bg_wastes', 'bg_hive'):
    r = Image.open(os.path.join(RAW, name + '_raw.png')).convert('RGB')
    w, rh = r.size
    O = rh - H
    tile = r.crop((0, O, w, O + H))
    for k in range(O):
        a = k / (O - 1)
        row_nat = r.crop((0, H + k, w, H + k + 1))
        row_top = r.crop((0, k, w, k + 1))
        tile.paste(Image.blend(row_nat, row_top, a), (0, H - O + k))
    tile.save(os.path.join(OUT, name + '.png'))
    print('wrote', name, tile.size)
