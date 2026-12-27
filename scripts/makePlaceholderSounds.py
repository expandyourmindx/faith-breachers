"""Writes rough stand-in sounds for every event that has no real one yet: python scripts/makePlaceholderSounds.py

To replace one, drop your own files into its folder and delete the placeholder_*.wav. A folder that holds
anything else is skipped, so running this again never touches real sounds.
"""
import math, os, random, struct, wave
from concurrent.futures import ProcessPoolExecutor

RATE = 44100
ROOT = os.path.join(os.path.dirname(__file__), "..", "public", "audio")
TAU = 2 * math.pi


# --- Building blocks: each returns a list of samples ---

def silence(sec):
    return [0.0] * int(sec * RATE)


def tone(sec, start, end=None, decay=6.0, attack=0.003, partials=((1, 1.0),), curve=1.0, wobble=0.0, wobble_hz=6.0):
    """Sine partials gliding from `start` to `end` Hz with an exponential fade."""
    end = start if end is None else end
    n = int(sec * RATE)
    phase = [0.0] * len(partials)
    out = []
    for i in range(n):
        t = i / RATE
        f = start + (end - start) * (i / n) ** curve
        f *= 1 + wobble * math.sin(TAU * wobble_hz * t)
        s = 0.0
        for k, (ratio, amp) in enumerate(partials):
            phase[k] += TAU * f * ratio / RATE
            # Higher partials die sooner, like something struck
            s += math.sin(phase[k]) * amp * math.exp(-t * decay * (0.6 + 0.4 * ratio))
        out.append(s * min(1.0, t / attack) * min(1.0, (n - i) / 300))
    return out


def noise(sec, low, high=0.0, decay=8.0, attack=0.002, seed=1, low_end=None):
    """Noise between two cutoffs in Hz. `low_end` sweeps the upper cutoff."""
    rng = random.Random(seed)
    n = int(sec * RATE)
    low_end = low if low_end is None else low_end
    a = b = c = 0.0
    kh = 1 - math.exp(-TAU * high / RATE)
    out = []
    for i in range(n):
        t = i / RATE
        k = 1 - math.exp(-TAU * (low + (low_end - low) * i / n) / RATE)
        a += k * (rng.uniform(-1, 1) - a)
        b += k * (a - b)
        c += kh * (b - c)
        out.append((b - c) * min(1.0, t / attack) * math.exp(-t * decay) * min(1.0, (n - i) / 300))
    return out


def mix(*layers):
    """Layers are samples, or (samples, gain, start second). Each is brought to the same level first."""
    parts = [(l, 1.0, 0.0) if isinstance(l, list) else l for l in layers]
    out = [0.0] * max(len(s) + int(at * RATE) for s, _, at in parts)
    for s, gain, at in parts:
        g = gain / (max(map(abs, s)) or 1)
        o = int(at * RATE)
        for i, v in enumerate(s):
            out[o + i] += v * g
    return out


def drive(s, amount):
    peak = max(map(abs, s)) or 1
    return [math.tanh(v / peak * amount) for v in s]


def loop(sec, partials, seed, beat=1, noise_amp=0.0, cutoff=300):
    """A seamless loop: every partial and swell fits a whole number of times. partials: (Hz, amp)."""
    n = int(sec * RATE)
    rng = random.Random(seed)
    waves = [(round(f * sec), a, rng.random() * TAU, rng.randint(1, 3) * beat) for f, a in partials]
    out = [0.0] * n
    for cycles, a, ph, swell in waves:
        for i in range(n):
            x = i / n
            out[i] += a * math.sin(TAU * cycles * x + ph) * (0.75 + 0.25 * math.sin(TAU * swell * x + ph))
    if noise_amp:
        # Fold the tail over the head, so the noise joins up too
        extra = n // 4
        k = 1 - math.exp(-TAU * cutoff / RATE)
        a = b = 0.0
        raw = []
        for _ in range(n + extra):
            a += k * (rng.uniform(-1, 1) - a)
            b += k * (a - b)
            raw.append(b)
        top = max(map(abs, raw))
        for i in range(n):
            w = i / extra if i < extra else 1.0
            v = raw[i] * math.sqrt(w) + (raw[n + i] * math.sqrt(1 - w) if i < extra else 0)
            out[i] += v / top * noise_amp
    return out


BELL = ((1, 1), (2.01, 0.6), (2.76, 0.45), (4.1, 0.3), (5.4, 0.2))
METAL = ((1, 1), (1.83, 0.7), (2.91, 0.6), (4.37, 0.4), (6.1, 0.3))
HORN = ((1, 1), (2, 0.6), (3, 0.45), (4, 0.25), (5, 0.15))


def chord(notes, sec, gap, decay, partials=BELL):
    return mix(*[(tone(sec, f, decay=decay, partials=partials), 0.8, i * gap) for i, f in enumerate(notes)])


# --- Event folder -> (peak level, variations) ---

def sounds(v):
    """`v` is the variation number; it shifts pitch and noise a little."""
    p = 1 + (v - 1) * 0.07
    return {
        # Weapons
        "player_fire_mp-18_submachine_gun": (0.95, 3, lambda: drive(mix((noise(0.2, 6500 * p, 250, 26, 0.0005, v), 1, 0), (tone(0.16, 190 * p, 55, 24, 0.0005), 0.9, 0), (noise(0.24, 1300, 90, 15, 0.001, v + 9), 0.5, 0)), 2.4)),
        "player_fire_double_barrel_shotgun": (1.0, 3, lambda: drive(mix((noise(0.5, 4200 * p, 90, 10, 0.0005, v), 1, 0), (tone(0.4, 120 * p, 32, 10, 0.0005), 1, 0), (noise(0.6, 700, 60, 7, 0.001, v + 9), 0.7, 0.01)), 3)),
        "player_fire_swiss_vetterli_m78_infantry_rifle": (1.0, 3, lambda: drive(mix((noise(0.3, 9000 * p, 200, 20, 0.0003, v), 1, 0), (tone(0.35, 170 * p, 42, 12, 0.0005), 1, 0), (noise(0.7, 1600, 90, 6, 0.001, v + 9), 0.55, 0.01), (noise(0.05, 4200, 700, 55, 0.0005, v + 3), 0.18, 0.32), (noise(0.05, 5200, 900, 55, 0.0005, v + 5), 0.18, 0.55)), 2.6)),
        "player_reload": (0.5, 2, lambda: mix((noise(0.05, 5200, 900, 60, 0.0005, v), 0.8, 0), (tone(0.09, 720 * p, 500, 45, partials=METAL), 0.6, 0), (noise(0.1, 1500, 250, 26, 0.004, v + 3), 0.6, 0.13))),
        "player_reload_end": (0.55, 2, lambda: mix((noise(0.05, 4200, 500, 55, 0.0005, v), 0.9, 0), (tone(0.08, 410 * p, 300, 42, partials=METAL), 0.8, 0.005), (noise(0.04, 6500, 1200, 75, 0.0005, v + 5), 0.8, 0.14), (tone(0.1, 930 * p, 760, 40, partials=METAL), 0.6, 0.14))),
        # Handling a gun: the markers in its animations
        "foley_mag_out": (0.5, 2, lambda: mix((noise(0.05, 5200, 900, 60, 0.0005, v), 0.8, 0), (noise(0.13, 1900 * p, 300, 20, 0.01, v + 3), 0.7, 0.04))),
        "foley_mag_in": (0.6, 2, lambda: mix((noise(0.08, 2100 * p, 300, 30, 0.006, v), 0.5, 0), (noise(0.05, 4200, 500, 55, 0.0005, v + 2), 1, 0.07), (tone(0.08, 390 * p, 300, 42, partials=METAL), 0.8, 0.07))),
        "foley_bolt_back": (0.55, 2, lambda: mix((noise(0.05, 5600, 900, 60, 0.0005, v), 0.8, 0), (noise(0.1, 3000 * p, 700, 22, 0.01, v + 2), 0.6, 0.03), (tone(0.08, 640 * p, 560, 44, partials=METAL), 0.6, 0.1))),
        "foley_bolt_forward": (0.6, 2, lambda: mix((noise(0.08, 3300 * p, 700, 24, 0.008, v), 0.6, 0), (noise(0.05, 5000, 700, 55, 0.0005, v + 2), 1, 0.07), (tone(0.1, 520 * p, 430, 40, partials=METAL), 0.8, 0.07))),
        "foley_open": (0.55, 2, lambda: mix((noise(0.04, 4800, 800, 65, 0.0005, v), 0.8, 0), (tone(0.12, 300 * p, 220, 28, partials=METAL), 0.9, 0.05), (noise(0.1, 1300, 200, 24, 0.002, v + 2), 0.7, 0.05))),
        "foley_close": (0.7, 2, lambda: mix((noise(0.07, 3800 * p, 260, 38, 0.0005, v), 1, 0), (tone(0.13, 240 * p, 190, 26, partials=METAL), 1, 0), (tone(0.08, 880, 760, 50, partials=METAL), 0.4, 0.02))),
        "foley_shell_in": (0.5, 3, lambda: mix((noise(0.07, 1700 * p, 400, 30, 0.006, v), 0.7, 0), (tone(0.06, 760 * p, 600, 55, partials=METAL), 0.7, 0.05), (noise(0.04, 3600, 600, 65, 0.0005, v + 2), 0.7, 0.05))),
        "foley_grab": (0.35, 2, lambda: mix((noise(0.09, 1200 * p, 200, 30, 0.002, v), 1, 0), (tone(0.06, 180 * p, 120, 45), 0.5, 0))),
        "foley_cloth": (0.25, 3, lambda: mix((noise(0.28, 1500 * p, 500, 9, 0.06, v, 2400), 1, 0))),
        "player_melee": (0.6, 2, lambda: mix((noise(0.26, 900, 260, 7, 0.07, v, 2600), 1, 0))),
        "player_impact": (0.55, 3, lambda: mix((noise(0.12, 3600 * p, 300, 34, 0.0005, v), 1, 0), (tone(0.09, 240 * p, 90, 38), 0.6, 0), (noise(0.3, 1700, 500, 14, 0.02, v + 4), 0.25, 0.03))),
        "player_swap": (0.55, 1, lambda: mix((noise(0.07, 3600, 500, 45, 0.001, v), 0.7, 0), (tone(0.14, 330, 260, 24, partials=METAL), 0.8, 0.07), (noise(0.05, 6000, 1200, 65, 0.0005, 5), 0.7, 0.2))),
        "player_shove": (0.65, 2, lambda: mix((noise(0.18, 1200 * p, 130, 20, 0.002, v), 1, 0), (tone(0.14, 150 * p, 70, 24), 0.8, 0))),
        # Powers
        "power_gain": (0.8, 1, lambda: mix((tone(2.2, 73.5, 73.5, 1.5, partials=BELL), 1, 0), (chord((220, 330, 494), 1.8, 0.14, 2), 0.7, 0.1))),
        "power_last_rites": (0.8, 2, lambda: drive(mix((noise(0.4, 3200 * p, 160, 10, 0.0005, v, 500), 1, 0), (tone(0.4, 130 * p, 48, 9), 1, 0), (tone(0.5, 392 * p, 380, 8, partials=BELL), 0.35, 0)), 2)),
        "power_hammerfall": (1.0, 1, lambda: drive(mix((tone(1.3, 70, 24, 3.5), 1, 0), (noise(1.4, 900, 30, 4, 0.001, v), 1, 0), (tone(1.2, 110, 105, 3, partials=BELL), 0.4, 0.02)), 2.2)),
        "power_die_first": (1.0, 2, lambda: drive(mix((noise(1.6, 1500 * p, 30, 4.5, 0.001, v, 200), 1, 0), (tone(1.0, 78 * p, 24, 4.5), 1, 0), (tone(0.9, 233, 180, 6, partials=METAL), 0.45, 0.02)), 2.4)),
        "power_faith": (0.6, 2, lambda: mix((tone(1.1, 196 * p, 392 * p, 2.4, 0.08, HORN, 0.6), 0.8, 0), (tone(1.4, 784 * p, 784 * p, 3, partials=BELL), 0.5, 0.1))),
        "power_fuel_lit": (0.8, 2, lambda: mix((noise(0.5, 2600 * p, 80, 7, 0.03, v, 300), 1, 0), (noise(2.0, 700 * p, 60, 1.6, 0.12, v + 9), 0.6, 0.08))),
        "relic_halo": (0.95, 1, lambda: drive(mix((tone(1.5, 196, 190, 2.6, partials=METAL), 1, 0), (noise(0.12, 4200, 200, 28, 0.0005, v), 1, 0), (tone(0.6, 90, 40, 8), 0.8, 0)), 1.8)),
        "power_refill": (0.8, 1, lambda: mix((noise(0.05, 5200, 900, 60, 0.0005, v), 1, 0), (tone(0.5, 440, 440, 7, partials=METAL), 0.8, 0.02), (tone(0.7, 660, 660, 5, partials=BELL), 0.7, 0.1))),
        # Movement
        "player_jump": (0.3, 2, lambda: mix((noise(0.17, 700 * p, 150, 15, 0.015, v), 1, 0))),
        "player_land": (0.5, 2, lambda: mix((tone(0.16, 110 * p, 48, 22), 1, 0), (noise(0.16, 900, 100, 24, 0.001, v), 0.7, 0))),
        "player_slam": (0.9, 1, lambda: drive(mix((tone(0.6, 95, 30, 7), 1, 0), (noise(0.5, 1100, 50, 9, 0.001, v), 0.8, 0)), 1.7)),
        "player_dash": (0.5, 2, lambda: mix((noise(0.32, 2600 * p, 350, 8, 0.03, v, 500), 1, 0))),
        "player_slide": (0.4, 1, lambda: mix((noise(0.65, 1500, 260, 3.5, 0.05, v, 600), 1, 0))),
        "player_sprint_start": (0.25, 1, lambda: mix((noise(0.3, 600, 150, 8, 0.08, v, 1300), 1, 0))),
        "player_stamina_low": (0.3, 1, lambda: mix((noise(0.3, 1300, 420, 7, 0.09, v), 1, 0), (noise(0.32, 900, 320, 7, 0.09, 8), 0.8, 0.38))),
        "player_stamina_exhausted": (0.42, 1, lambda: mix(*[(noise(0.42, 1500 - i * 200, 380, 6, 0.1, v + i), 1 - i * 0.2, i * 0.45) for i in range(3)])),
        "player_stamina_recovered": (0.3, 1, lambda: mix((noise(0.5, 700, 260, 4, 0.22, v, 1600), 1, 0))),
        "player_gas": (0.55, 1, lambda: mix((noise(1.4, 5200, 1500, 1.8, 0.2, v), 0.6, 0), (noise(0.16, 1300, 260, 20, 0.004, 4), 1, 0.35), (noise(0.18, 1100, 220, 18, 0.004, 6), 0.9, 0.62))),
        "player_biome": (0.25, 1, lambda: mix((tone(2.2, 98, 110, 1.2, 0.7, HORN), 1, 0), (noise(2, 500, 90, 1.2, 0.8, v), 0.6, 0))),
        # Being hurt
        "player_damage": (0.75, 3, lambda: drive(mix((tone(0.2, 150 * p, 62, 16), 1, 0), (noise(0.14, 1500, 120, 26, 0.001, v), 0.8, 0), (tone(0.22, 205 * p, 128, 13, 0.02, HORN), 0.45, 0.02)), 1.7)),
        "player_death": (0.85, 1, lambda: drive(mix((tone(2.4, 130, 34, 1.6, 0.01, HORN), 1, 0), (tone(2.6, 62, 41, 1.4, partials=BELL), 0.9, 0.1), (noise(1.4, 700, 60, 3, 0.01, v), 0.5, 0)), 1.6)),
        # Enemies
        "enemy_hit": (0.6, 3, lambda: mix((noise(0.09, 1900 * p, 180, 38, 0.0005, v), 1, 0), (tone(0.08, 290 * p, 130, 40), 0.6, 0))),
        "enemy_kill": (0.8, 4, lambda: mix((noise(0.1, 1700 * p, 150, 32, 0.0005, v), 1, 0), (tone(0.13, 170 * p, 60, 25), 0.8, 0), (noise(0.42, 1000, 190, 8, 0.07, v + 7), 0.55, 0.05), (tone(0.4, 300 * p, 170, 8, 0.05, ((1, 1), (1.5, 0.4), (2.02, 0.3)), wobble=0.04, wobble_hz=9), 0.25, 0.02))),
        "enemy_wheel_spawn": (0.95, 2, lambda: mix((tone(1.5, 294 * p, 587 * p, 1.6, 0.25, METAL, 1.6, 0.02, 11), 1, 0), (tone(1.6, 147 * p, 147 * p, 2, partials=BELL), 0.8, 0), (noise(0.9, 3000, 700, 3, 0.3, v, 6000), 0.25, 0))),
        "enemy_kill_wheel": (0.95, 1, lambda: drive(mix((tone(1.6, 233, 180, 3, partials=METAL), 1, 0), (tone(1.3, 147, 120, 3.4, partials=METAL), 0.8, 0.11), (tone(1, 311, 280, 5, partials=METAL), 0.6, 0.29), (noise(0.4, 3000, 100, 10, 0.001, v), 0.8, 0)), 1.5)),
        "enemy_knockdown": (0.8, 2, lambda: mix((tone(0.45, 88 * p, 34, 8), 1, 0), (noise(0.7, 800 * p, 110, 5, 0.03, v), 0.9, 0.04), *[(noise(0.16, 1300, 170, 20, 0.004, v * 10 + i), 0.4, 0.12 + i * 0.07) for i in range(5)])),
        "enemy_moan": (0.55, 4, lambda: mix((tone(1.3 + v * 0.12, 104 * p, 82 * p, 1.7, 0.35, ((1, 1), (2, 0.8), (3, 0.5), (5.1, 0.25)), wobble=0.025, wobble_hz=4.5), 1, 0), (noise(1.3, 520, 170, 1.8, 0.4, v), 0.5, 0))),
        "enemy_hunt_start": (0.8, 1, lambda: mix((tone(4, 73, 72, 0.9, partials=BELL), 1, 0), (tone(2.6, 110, 104, 1, 0.5, HORN), 0.6, 0.25))),
        "enemy_sighting": (0.7, 1, lambda: mix((tone(0.8, 190, 420, 3, 0.05, METAL, 2), 1, 0))),
        "enemy_alarm_spread": (0.35, 1, lambda: mix((tone(0.3, 620, 560, 13, partials=METAL), 1, 0))),
        "enemy_patrol": (0.3, 2, lambda: mix((tone(0.8, 130 * p, 112 * p, 3, 0.18, METAL, wobble=0.05), 1, 0))),
        # Rewards
        "xp_pickup": (0.45, 1, lambda: mix((tone(0.16, 880, 890, 22, partials=((1, 1), (2, 0.35), (3.01, 0.2))), 1, 0), (tone(0.05, 2640, 2640, 70), 0.25, 0))),
        "player_levelup": (0.75, 1, lambda: chord((294, 440, 587, 880), 1.5, 0.075, 3)),
        "poi_captured": (0.8, 1, lambda: mix((tone(0.4, 90, 55, 12), 0.9, 0), (noise(0.25, 1700, 200, 16, 0.002, v), 0.5, 0), (chord((220, 330, 440), 1.7, 0.12, 2.4), 1, 0.12))),
        "relic_pickup": (0.8, 1, lambda: mix((chord((392, 587, 784, 1175), 2.2, 0.1, 1.8), 1, 0), (tone(2.2, 98, 98, 1.4, 0.2, HORN), 0.6, 0))),
        "ui_pick": (0.6, 1, lambda: chord((440, 659), 0.5, 0.06, 8)),
        "ui_click": (0.4, 1, lambda: mix((noise(0.03, 3500, 600, 90, 0.0005, v), 0.8, 0), (tone(0.05, 520, 430, 65), 0.7, 0))),
        # The run
        "portal_cross": (0.8, 1, lambda: mix((noise(1.5, 300, 60, 1.5, 0.35, v, 4200), 0.9, 0), (tone(1.6, 60, 240, 1.4, 0.3, ((1, 1), (1.5, 0.5), (2.02, 0.4)), 2), 0.8, 0), (tone(0.9, 70, 32, 4), 1, 0.95))),
        "soul_rise": (0.6, 2, lambda: mix((noise(0.6, 1500, 400, 6, 0.12, v, 3200), 0.7, 0), (tone(0.6, 420, 760, 5, 0.12, wobble=0.01, wobble_hz=7), 0.5, 0))),
        "soul_crate": (0.8, 2, lambda: mix((tone(0.45, 190, 95, 11), 1, 0), (tone(0.7, 523, 520, 6, 0.004, BELL), 0.45, 0), (noise(0.25, 700, 120, 16, 0.002, v), 0.5, 0))),
        "slot_pull": (0.8, 2, lambda: mix((noise(0.12, 2600, 500, 30, 0.001, v), 1, 0), (tone(0.2, 150, 70, 20), 0.8, 0.02), *[(noise(0.05, 4200, 1400, 60, 0.001, v + k), 0.35, 0.1 + 0.06 * k + 0.004 * k * k) for k in range(7)])),
        "slot_win": (0.7, 1, lambda: mix((noise(0.08, 2200, 400, 40, 0.001, v), 0.6, 0), (tone(0.6, 587, 587, 6, 0.003, BELL), 0.8, 0.02), (tone(0.7, 880, 880, 6, 0.003, BELL), 0.6, 0.1))),
        "slot_jackpot": (0.95, 1, lambda: mix((tone(1.6, 73, 55, 2.5), 1, 0), (noise(0.5, 600, 80, 7, 0.003, v), 0.6, 0), *[(tone(1.8, f, f, 2.2, 0.004, BELL), 0.6, 0.09 * k) for k, f in enumerate((294, 440, 587, 880))])),
        "slot_broke": (0.6, 2, lambda: mix((noise(0.07, 1800, 300, 40, 0.001, v), 1, 0), (tone(0.16, 120, 80, 22), 0.8, 0), (noise(0.06, 1500, 300, 45, 0.001, v + 5), 0.7, 0.11))),
        "drop_fall": (0.75, 2, lambda: mix((noise(2.1, 500, 60, 0.4, 1.2, v, 3200 * p), 1, 0), (tone(2, 520 * p, 140, 0.4, 0.9, HORN), 0.35, 0))),
        "drop_land": (1.0, 2, lambda: drive(mix((noise(0.3, 5000, 300, 12, 0.001, v + 2), 0.8, 0), (tone(1.3, 70 * p, 24, 3.6), 1, 0), (noise(2.2, 620, 28, 2.2, 0.005, v), 1, 0.02), (noise(1.4, 2400, 300, 4, 0.1, v + 5), 0.3, 0.25)), 2)),
        "gate_tear": (0.95, 2, lambda: drive(mix((noise(0.5, 6000, 500, 9, 0.002, v, 900), 1, 0), (noise(1.3, 1500 * p, 160, 3, 0.05, v + 3), 0.6, 0.05), (tone(1.7, 110 * p, 104 * p, 1.6, 0.06, HORN), 0.8, 0.08), (tone(1.6, 440 * p, 466 * p, 2, 0.12, BELL), 0.3, 0.1)), 1.5)),
        "gate_tear_quiet": (0.8, 2, lambda: mix((noise(0.35, 5000, 600, 12, 0.002, v + 1, 1200), 1, 0), (noise(0.6, 1300 * p, 200, 6, 0.03, v + 4), 0.6, 0.03))),
        "wild_pop": (0.8, 3, lambda: drive(mix((noise(0.22, 1300 * p, 120, 18, 0.0008, v), 1, 0), (tone(0.2, 170 * p, 55, 18), 1, 0), (noise(0.2, 500, 90, 14, 0.01, v + 5), 0.6, 0.04)), 1.6)),
        "wild_bounce": (0.6, 3, lambda: mix((tone(0.3, 1900 * p, 900 * p, 13, 0.001, METAL), 0.7, 0), (noise(0.06, 6000, 1500, 50, 0.0005, v), 0.8, 0))),
        "wild_dash": (0.45, 2, lambda: mix((noise(0.22, 900 * p, 4200, 12, 0.03, v), 0.9, 0), (tone(0.25, 420 * p, 840 * p, 10), 0.6, 0))),
        "wild_retaliate": (0.95, 1, lambda: drive(mix((tone(0.7, 120, 32, 6), 1, 0), (noise(0.6, 1700, 60, 8, 0.001, v), 0.9, 0), (tone(0.8, 196, 190, 5, partials=METAL), 0.4, 0.01)), 2)),
        "soul_obelisk": (0.8, 2, lambda: mix((tone(0.9, 110, 55, 6), 1, 0), (tone(1.3, 262, 260, 3.5, 0.004, BELL), 0.5, 0), (noise(0.5, 420, 70, 8, 0.004, v), 0.6, 0))),
        "obelisk_awaken": (1.0, 1, lambda: drive(mix((noise(5.5, 160, 18, 0.55, 0.5, v, 420), 1, 0), (tone(5, 34, 52, 0.5, 0.6, HORN, 0.7), 1, 0), (tone(4.6, 65, 98, 0.6, 1.1, HORN, 0.6, 0.006, 5), 0.7, 0.4), (tone(5, 73.5, 73.5, 0.7, partials=BELL), 0.8, 0.05), *[(noise(0.5, 900, 60, 9, 0.004, v * 10 + i), 0.45, 0.2 + i * 0.43) for i in range(7)]), 1.7)),
        "altar_start": (0.9, 1, lambda: drive(mix((tone(3.4, 55, 52, 1, partials=BELL), 1, 0), (tone(2.8, 82, 78, 1, 0.4, HORN), 0.8, 0.15), (noise(1.8, 420, 40, 2, 0.15, v), 0.6, 0)), 1.4)),
        "altar_lightning": (1.0, 1, lambda: drive(mix((noise(0.35, 9000, 400, 12, 0.0005, v), 1, 0), (noise(2.6, 480, 30, 1.7, 0.02, 3), 1, 0.04), (tone(1.2, 85, 28, 3.5), 0.9, 0)), 2.2)),
        "breach_open": (0.8, 1, lambda: mix((tone(2.4, 110, 330, 1, 0.6, ((1, 1), (1.5, 0.6), (2.01, 0.5), (3.02, 0.2)), 1.6, 0.012), 1, 0), (noise(2.2, 900, 160, 1.2, 0.7, v, 3000), 0.5, 0))),
        "run_victory": (0.8, 1, lambda: mix((chord((294, 370, 440, 587, 740, 880), 3, 0.17, 1.2), 1, 0), (tone(3.6, 73.5, 73.5, 0.7, 0.3, HORN), 0.7, 0))),
        # Far away
        "airship_fire": (0.7, 2, lambda: drive(mix((tone(0.7, 90 * p, 36, 6), 1, 0), (noise(0.9, 700, 40, 5, 0.003, v), 0.8, 0)), 1.6)),
        "airship_impact": (0.85, 2, lambda: drive(mix((tone(1, 64 * p, 26, 4), 1, 0), (noise(1.8, 520, 25, 2.4, 0.006, v), 1, 0)), 1.8)),
        "artillery_flash": (0.7, 3, lambda: mix((noise(2.4, 260 * p, 22, 1.7, 0.05, v), 1, 0), (tone(1.3, 48 * p, 26, 2.8, 0.03), 0.8, 0))),
        # Loops
        "loop_beacon_drone": (0.6, 1, lambda: loop(6, ((55, 1), (55.5, 0.8), (82.5, 0.5), (110.17, 0.4), (165, 0.2), (220.5, 0.12)), v, noise_amp=0.35, cutoff=240)),
        "loop_wheel_hum": (0.6, 1, lambda: loop(3, ((92, 1), (138.33, 0.6), (207, 0.45), (311, 0.3), (467, 0.15)), v, 3, 0.3, 700)),
    }


def build(job):
    folder, v = job
    level, _, make = sounds(v)[folder]
    s = make()
    peak = max(map(abs, s)) or 1
    with wave.open(os.path.join(ROOT, folder, f"placeholder_{v}.wav"), "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(RATE)
        f.writeframes(b"".join(struct.pack("<h", int(x / peak * level * 32000)) for x in s))


if __name__ == "__main__":
    jobs = []
    for folder, (_, count, _) in sounds(1).items():
        path = os.path.join(ROOT, folder)
        os.makedirs(path, exist_ok=True)
        real = [f for f in os.listdir(path) if not f.startswith(("placeholder_", "."))]
        if real:
            print(f"Skipped {folder}: it has its own files ({', '.join(real)})")
        else:
            jobs += [(folder, v) for v in range(1, count + 1)]
    with ProcessPoolExecutor() as pool:
        list(pool.map(build, jobs))
    print(f"Wrote {len(jobs)} placeholders")
