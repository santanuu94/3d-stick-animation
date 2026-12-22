import sys, numpy as np, subprocess

src, dst, th, minpause, keep = (
    sys.argv[1],
    sys.argv[2],
    float(sys.argv[3]),
    float(sys.argv[4]),
    float(sys.argv[5]),
)
sr = 44100
raw = subprocess.run(
    ["ffmpeg", "-loglevel", "error", "-i", src, "-ac", "2", "-ar", str(sr), "-f", "f32le", "-"],
    capture_output=True,
    check=True,
).stdout
x = np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).copy()
w = int(sr * 0.01)
n = len(x) // w
db = 20 * np.log10(np.sqrt((x[: n * w].mean(1).reshape(n, w) ** 2).mean(1)) + 1e-9)
quiet = db < th
runs = []
i = 0
while i < n:
    if quiet[i]:
        j = i
        while j < n and quiet[j]:
            j += 1
        runs.append((i, j))
        i = j
    else:
        i += 1
fade = int(sr * 0.015)
pieces = []
pos = 0
removed = 0
cnt = 0
for a, b in runs:
    s, e = a * w, b * w
    dur = (e - s) / sr
    if a == 0 or b == n:
        k = 0.15
    else:
        if dur < minpause:
            continue
        k = keep
    if dur <= k:
        continue
    if a == 0:
        cs, ce = 0, e - int(sr * k)
    elif b == n:
        cs, ce = s + int(sr * k), len(x)
    else:
        cs, ce = s + int(sr * k / 2), e - int(sr * k / 2)
    pieces.append((pos, cs))
    pos = ce
    removed += ce - cs
    cnt += 1
pieces.append((pos, len(x)))
out = []
for idx, (s, e) in enumerate(pieces):
    seg = x[s:e].copy()
    if len(seg) == 0:
        continue
    f = min(fade, len(seg) // 2)
    r = np.linspace(0, 1, f, dtype=np.float32)[:, None]
    if idx > 0:
        seg[:f] *= r
    if idx < len(pieces) - 1:
        seg[-f:] *= r[::-1]
    out.append(seg)
y = np.concatenate(out)
print(f"shortened {cnt} pauses, removed {removed/sr:.1f}s: {len(x)/sr:.1f}s -> {len(y)/sr:.1f}s")
codec = ["-c:a", "pcm_f32le"] if dst.endswith(".wav") else ["-c:a", "libmp3lame", "-q:a", "2"]
subprocess.run(
    ["ffmpeg", "-y", "-loglevel", "error", "-f", "f32le", "-ar", str(sr), "-ac", "2", "-i", "-", *codec, dst],
    input=y.tobytes(),
    check=True,
)
