"""Generates the PNG app icons (candlesticks on a dark tile) with no dependencies."""
import struct, zlib, sys, os

def png(path, size):
    bg_top, bg_bot = (20, 28, 40), (8, 11, 16)
    up, down = (34, 195, 142), (255, 90, 102)
    px = [[(0, 0, 0)] * size for _ in range(size)]
    for y in range(size):
        t = y / size
        c = tuple(int(bg_top[i] * (1 - t) + bg_bot[i] * t) for i in range(3))
        px[y] = [c] * size
    # candles: (x center frac, body top, body bottom, wick top, wick bottom, color)
    candles = [(0.24, .58, .74, .50, .80, down), (0.41, .46, .64, .38, .70, up),
               (0.58, .50, .60, .44, .66, down), (0.75, .26, .50, .18, .56, up)]
    s = size
    for cx, bt, bb, wt, wb, col in candles:
        bw, ww = int(s * .11), max(2, int(s * .022))
        x0 = int(cx * s - bw / 2)
        for y in range(int(wt * s), int(wb * s)):
            for x in range(int(cx * s - ww / 2), int(cx * s + ww / 2) + 1):
                px[y][x] = col
        for y in range(int(bt * s), int(bb * s)):
            for x in range(x0, x0 + bw):
                px[y][x] = col
    raw = b''.join(b'\x00' + bytes(v for p in row for v in p) for row in px)
    def chunk(t, d): return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    data = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b'')
    open(path, 'wb').write(data)

out = sys.argv[1] if len(sys.argv) > 1 else 'public/icons'
for n in (180, 192, 512):
    png(os.path.join(out, f'icon-{n}.png'), n)
print('ok')
