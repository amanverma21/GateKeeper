"""Generates build/icon.png (1024x1024). Pure Python, no dependencies."""
import math, struct, zlib

N = 1024
SS = 2  # supersampling per axis
bg_top, bg_bot = (20, 26, 34), (11, 14, 18)
accent = (25, 195, 125)

def sdf_round_rect(x, y, cx, cy, hw, hh, r):
    qx, qy = abs(x - cx) - (hw - r), abs(y - cy) - (hh - r)
    return math.hypot(max(qx, 0), max(qy, 0)) + min(max(qx, qy), 0) - r

def pixel(px, py):
    # returns (r,g,b,a) 0-255 floats
    d = sdf_round_rect(px, py, N / 2, N / 2, N / 2 - 40, N / 2 - 40, 210)
    if d > 0:
        return (0, 0, 0, 0)
    t = py / N
    col = [bg_top[i] * (1 - t) + bg_bot[i] * t for i in range(3)]
    cx, cy = N / 2, N / 2 + 20
    dist = math.hypot(px - cx, py - cy)
    out = col
    alpha_layers = []
    # center dot
    if dist < 78:
        alpha_layers.append(1.0)
    # rings with fading alpha
    for radius, thick, a in ((190, 30, 0.75), (300, 30, 0.42), (410, 30, 0.2)):
        if abs(dist - radius) < thick / 2:
            ang = math.atan2(py - cy, px - cx)  # keep the upper-right arc like a signal
            if -2.45 < ang < 0.9 or radius == 190:
                alpha_layers.append(a)
    a = max(alpha_layers) if alpha_layers else 0
    if a:
        out = [out[i] * (1 - a) + accent[i] * a for i in range(3)]
    edge = min(1.0, max(0.0, -d / 1.5))
    return (out[0], out[1], out[2], 255 * edge)

rows = bytearray()
for y in range(N):
    rows.append(0)
    for x in range(N):
        r = g = b = a = 0.0
        for sy in range(SS):
            for sx in range(SS):
                pr = pixel(x + (sx + 0.5) / SS, y + (sy + 0.5) / SS)
                w = pr[3] / 255
                r += pr[0] * w; g += pr[1] * w; b += pr[2] * w; a += pr[3]
        a /= SS * SS
        if a > 0:
            k = (SS * SS) * (a / 255)
            r, g, b = r / k, g / k, b / k
        rows += bytes((int(min(255, r)), int(min(255, g)), int(min(255, b)), int(min(255, a))))

def chunk(tag, data):
    c = struct.pack('>I', len(data)) + tag + data
    return c + struct.pack('>I', zlib.crc32(tag + data) & 0xffffffff)

png = b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', N, N, 8, 6, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(bytes(rows), 9)) + chunk(b'IEND', b'')
open('build/icon.png', 'wb').write(png)
print('ok', len(png))
