"""Contact sheet of sprites on a dark background, for review. Usage: python sheet.py out.png a.png b.png ..."""
import sys
from PIL import Image

out, files = sys.argv[1], sys.argv[2:]
ims = [Image.open(f).convert('RGBA') for f in files]
cell = max(max(i.size) for i in ims)
cell = min(cell, 448)
cols = min(len(ims), 4)
rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGBA', (cols * cell, rows * cell), (34, 38, 48, 255))
for k, im in enumerate(ims):
    im.thumbnail((cell, cell))
    x = (k % cols) * cell + (cell - im.width) // 2
    y = (k // cols) * cell + (cell - im.height) // 2
    sheet.alpha_composite(im, (x, y))
sheet.save(out)
