"""Run locally with Python + Pillow before building Keytako: python scripts/import-items.py [Growtopia folder]."""
import json, os, struct, sys, zlib
from functools import lru_cache
from pathlib import Path
from PIL import Image, ImageChops

root = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(os.environ['LOCALAPPDATA']) / 'Growtopia'
server = Path(__file__).resolve().parents[1] / 'server'
data = (root / 'cache/items.dat').read_bytes()
version, count = struct.unpack_from('<HI', data)
if version != 27 or not 0 < count <= 65536:
    raise ValueError(f'Unsupported items.dat v{version} ({count} items)')
offset = 6


def take(size):
    global offset
    offset += size
    if offset > len(data):
        raise ValueError('Incomplete items.dat')
    return data[offset-size:offset]


def string():
    return take(int.from_bytes(take(2), 'little'))


@lru_cache(maxsize=8)
def texture(name):
    if Path(name).name != name or not name.endswith('.rttex'):
        return None
    path = next((root / folder / name for folder in ('cache', 'game') if (root / folder / name).is_file()), None)
    if not path:
        return None
    raw = path.read_bytes()
    if raw.startswith(b'RTPACK'):
        raw = zlib.decompressobj().decompress(raw[32:], 64 * 1024 * 1024 + 124)
    if not raw.startswith(b'RTTXTR'):
        return None
    h, w = struct.unpack_from('<II', raw, 8)
    mode = 'RGBA' if raw[28] else 'RGB'
    if not 0 < w * h * len(mode) <= len(raw) - 124:
        return None
    return Image.frombytes(mode, (w, h), raw[124:]).transpose(Image.Transpose.FLIP_TOP_BOTTOM).convert('RGBA')


def icon(sheet, x, y):
    if sheet and (x + 1) * 32 <= sheet.width and (y + 1) * 32 <= sheet.height:
        return sheet.crop((x*32, y*32, x*32+32, y*32+32))


def seed_icon(seed):
    sheet = texture('seed.rttex')
    if not sheet:
        return None
    result = Image.new('RGBA', (16, 16))
    for row, index, color in ((0, seed[0], seed[4:8]), (1, seed[1], seed[8:12])):
        layer = sheet.crop((index*16, row*16, index*16+16, row*16+16))
        result.alpha_composite(ImageChops.multiply(layer, Image.new('RGBA', layer.size, tuple(color[::-1]))))
    return result.resize((32, 32), Image.Resampling.NEAREST)


catalog = []
pages = []
missing = []
for i in range(count):
    if int.from_bytes(take(4), 'little') != i:
        raise ValueError(f'Invalid item record {i}')
    action = take(4)[2]
    name = bytes(b ^ b'PBG892FXX982ABC*'[(i+j) % 16] for j, b in enumerate(string())).decode('utf8', 'replace').strip()
    filename = string().decode('utf8', 'replace')
    x, y = take(23)[9:11]
    string()
    take(8)
    for _ in range(4):
        string()
    seed = take(24)
    # Remaining v27 fields, grouped by fixed bytes preceding each string.
    for size in (0, 0, 0, 80, 46, 0, 19, 5, 5):
        take(size)
        string()
    sprite = seed_icon(seed) if action == 19 else icon(texture(filename), x, y)
    if i % 1024 == 0:
        pages.append(Image.new('RGBA', (1024, 1024)))
    available = bool(sprite and sprite.getbbox())
    if available:
        pages[-1].paste(sprite, (i % 32 * 32, i // 32 % 32 * 32))
    else:
        missing.append((i, name, filename, x, y))
    catalog.append({'name': name, 'icon': available})

if offset != len(data) or catalog[242]['name'] != 'World Lock' or not catalog[242]['icon']:
    raise ValueError('Invalid catalog or missing Growtopia textures')
out = server / 'assets' / 'vend'
out.mkdir(parents=True, exist_ok=True)
for i, page in enumerate(pages):
    page.save(out / f'{i}.png')
(server / 'items.json').write_text(json.dumps(catalog, separators=(',', ':')), encoding='utf8')
print(f'{count} items, {count-len(missing)} icons. Missing examples:', ascii(missing[:6]))
