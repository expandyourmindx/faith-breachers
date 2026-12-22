"""Writes the ram wind-up and lunge cues into public/audio. Swap the WAVs for recorded sounds any time."""
import math, random, struct, wave

RATE = 44100


def save(path, samples):
    peak = max(abs(s) for s in samples)
    with wave.open(path, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(b"".join(struct.pack("<h", int(s / peak * 29000)) for s in samples))


def windup(base, seed):
    """Metal straining upwards: detuned inharmonic partials rising over the 0.55 s wind-up."""
    rng = random.Random(seed)
    n = int(0.6 * RATE)
    ratios = [1, 1.51, 2.27, 3.13, 4.41]
    phase = [rng.random() * 6 for _ in ratios]
    out = []
    for i in range(n):
        t = i / n
        freq = base * (1 + 1.6 * t * t)
        s = 0
        for k, ratio in enumerate(ratios):
            phase[k] += 2 * math.pi * freq * ratio / RATE
            s += math.sin(phase[k]) / (1 + k * 0.7)
        s *= 0.7 + 0.3 * math.sin(2 * math.pi * (14 + 26 * t) * i / RATE)
        out.append(math.tanh(s * 1.6) * min(1, t * 12) * (0.35 + 0.65 * t) * min(1, (1 - t) * 14))
    return out


def lunge(seed):
    """A short, heavy rush of air with a low thump in front."""
    rng = random.Random(seed)
    n = int(0.7 * RATE)
    low = band = 0.0
    out = []
    for i in range(n):
        t = i / n
        cut = 0.03 + 0.2 * math.exp(-((t - 0.22) ** 2) / 0.02)
        low += cut * (rng.uniform(-1, 1) - low)
        band += 0.02 * (low - band)
        thump = math.sin(2 * math.pi * (38 * t + 9 * (1 - math.exp(-t * 14)))) * math.exp(-t * 9)
        out.append(((low - band) * 2.2 * math.exp(-t * 4) + thump * 0.8) * min(1, t * 60) * (1 - t))
    return out


for i, base in enumerate((210, 236)):
    save(f"public/audio/enemy_windup/windup_{i + 1}.wav", windup(base, i))
for i in range(2):
    save(f"public/audio/enemy_lunge/lunge_{i + 1}.wav", lunge(i + 10))
