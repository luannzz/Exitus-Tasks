import sys, glob
from PIL import Image, ImageDraw
files = sys.argv[2:]
W = 960; cols = 2
ims = []
for f in files:
    im = Image.open(f).convert('RGB'); im.thumbnail((W, W)); ims.append((f, im))
rows = (len(ims)+cols-1)//cols
H = max(i.size[1] for _, i in ims) + 24
sheet = Image.new('RGB', (W*cols, H*rows), 'white')
d = ImageDraw.Draw(sheet)
for k, (f, im) in enumerate(ims):
    x, y = (k%cols)*W, (k//cols)*H
    sheet.paste(im, (x, y+24)); d.text((x+6, y+4), f.split('/')[-1], fill='red')
sheet.save(sys.argv[1])
