"""The fortune teller's voice: seven mumbled syllables, one after another in a file (SLOT seconds to each), as
src/station/fortune/voice.ts plays them. -> public/sounds/FortuneTeller.wav

  PY="/c/Program Files/Blender Foundation/Blender 4.3/4.3/python/bin/python.exe"   (numpy only)
  "$PY" art/station/voice/render_voices.py render
  "$PY" art/station/voice/render_voices.py measure <lines.json> <Sirocco's assets/sounds/voices>

A copy (December 2026) of Sirocco's tools/render_voices.py, whose characters talk the same way. The rest of its cast is
kept here to measure her against: she's to be nobody else (the user: "Each character needs a unique voice"), and as loud.
lines.json: [{id, voice, mood, db, seconds, events: [[seconds, syllable, pitch]...]}...], hers planned by voice.ts and theirs
by the same sums with their own numbers.

How a syllable is made: harmonics of a gliding pitch weighed by three or four moving resonances (the vowels, the
glide out of the consonant), noise through the same resonances (breath) and through its own band (the consonants),
then what the character speaks through: here cloth, and a glass left ringing. Nothing sampled, no speech model.
Her recipe and its numbers are Claude's.
"""
import json
import os
import sys
import wave
import zlib

import numpy as np

SR = 22050
# files are kept at the rate the voice needs (memory): 22050 where its top end is heard, less where it has none
RATES = {"Ossuren_officer": 11025, "pirate": 16000, "Karst": 16000, "Vael": 16000, "keeper": 16000, "Corith": 16000, "teller": 12000}
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = ""  # (Sirocco's own files, given to `measure`)
HERS = os.path.join(HERE, "..", "..", "..", "public", "sounds", "FortuneTeller.wav")
SLOT = 0.5

V = {"a": (740, 1150, 2500), "e": (500, 1850, 2550), "i": (300, 2250, 3000), "o": (520, 860, 2450),
     "u": (350, 760, 2300), "A": (670, 1700, 2450), "U": (500, 1250, 2350), "y": (310, 1750, 2250),
     "O": (640, 960, 2500)}
# consonants: (where the second resonance starts, kind, noise band low, high, noise level, seconds)
C = {"b": (850, "stop", 200, 1400, .35, .008), "d": (1750, "stop", 1500, 4500, .4, .008), "g": (2000, "stop", 900, 2600, .5, .012),
     "p": (850, "stop", 400, 2500, .7, .014), "t": (1800, "stop", 2800, 8000, .9, .014), "k": (2100, "stop", 1300, 3600, 1., .018),
     "m": (900, "hum", 0, 0, 0, .035), "n": (1600, "hum", 0, 0, 0, .03), "w": (600, "glide", 0, 0, 0, .05),
     "l": (1150, "glide", 0, 0, 0, .03), "r": (1300, "glide", 0, 0, 0, .035), "j": (2300, "glide", 0, 0, 0, .045),
     "v": (1100, "hiss", 700, 5000, .2, .03), "z": (1800, "hiss", 3800, 9000, .4, .035), "s": (1800, "hiss", 4200, 10000, .6, .045),
     "S": (2000, "hiss", 2000, 6000, .7, .05), "h": (0, "hiss", 500, 3500, .4, .04), "x": (1500, "hiss", 800, 2600, .8, .045),
     "R": (1300, "trill", 0, 0, 0, .06), "": (0, "none", 0, 0, 0, 0)}

# One row a character. f0: pitch, Hz. bend: how far the pitch moves over a syllable, semitones (+ up), curve
# "line", "arch" (up and back) or "bloop" (a quick rise at the start). fk: how long the throat is (under 1 = bigger).
# tilt: dB an octave the buzz falls off. bw: how blurred the vowels are. breath: noise in the voice.
# creak: every other pulse weak; jit: uneven pitch; vib: (semitones, Hz). att / rel: seconds. len: seconds.
# extra voices: (ratio, level). then what it is heard through (fx, in order).
CAST = {
    # an old woman behind a veil: low, dry and a little amused, breath through cloth, long vowels that swoop, and a
    # glass left faintly ringing after
    "teller": dict(f0=172, bend=8, curve="arch", fk=1.05, tilt=5.0, bw=1.2, breath=1.0, creak=.75, jit=.028, vib=(.9, 5.6),
                   att=.060, rel=.07, len=.22, syl=["hAU", "mOa", "wUe", "nAo", "hOe", "lUa", "vAo"],
                   fx=[("cloth", 1500, .8), ("band", 220, 2500), ("glass", [(1864, .15, .10), (2794, .12, .075), (4186, .09, .05)])], press=1.0),
    # a hooded raider in a breather mask: gravel, low and open, down a short hose, a gulp of air after a word
    "pirate": dict(f0=88, bend=-3, curve="line", fk=.9, tilt=3, bw=1.3, breath=.35, creak=.75, jit=.05, vib=(0, 0),
                   att=.006, rel=.03, len=.11, syl=["gOr", "xO", "kaR", "gU", "Ra", "bOg", "ax"],
                   fx=[("hose", 4.3, .62), ("drive", 3.0), ("band", 260, 3000), ("gulp", .4)], gulps=(1, 6)),
    # a pale mask under a halo of pennants: air, hardly any voice, long and almost sung
    "Ossuren": dict(f0=208, bend=1.2, curve="arch", fk=.98, tilt=10, bw=.8, breath=.85, creak=0, jit=.004, vib=(.35, 5.2),
                    att=.05, rel=.08, len=.23, syl=["wo", "mu", "hOu", "wUo", "lo", "hu", "mOU"],
                    fx=[("mask", 1250, .75), ("band", 300, 5200)]),
    # the bone warden under a horned helm: the same round vowels, a big slow chest, a drum in front and a horn's ring
    "Ossuren_officer": dict(f0=112, bend=-1.5, curve="line", fk=.8, tilt=6, bw=.8, breath=.12, creak=0, jit=.008, vib=(.5, 6.0),
                            att=.012, rel=.05, len=.17, syl=["bo", "dUm", "bOm", "wo", "bUn", "do", "mOb"],
                            fx=[("thump", 150, .8), ("ring", [(410, .035, .5), (820, .03, .35)]), ("band", 180, 2100)]),
    # a stoker in a furnace helm: a rumble in an iron barrel, then the pressure let out
    "Karst": dict(f0=72, bend=-1, curve="line", fk=.72, tilt=4, bw=1.5, breath=.2, creak=.25, jit=.015, vib=(0, 0),
                  att=.02, rel=.05, len=.15, syl=["gun", "dok", "Ruk", "gom", "bUg", "do", "kun"],
                  fx=[("ring", [(285, .05, .9), (467, .045, .8), (763, .04, .7), (1210, .03, .4)]), ("band", 160, 2400), ("steam", .42, .11)]),
    # the ironclad under a stovepipe: flat, hammered, every syllable the same length, a clank and a buzz
    "Karst_officer": dict(f0=116, bend=0, curve="line", fk=.92, tilt=0, bw=1.1, breath=0, creak=0, jit=0, vib=(0, 0),
                          att=.002, rel=.008, len=.062, syl=["kat", "tek", "dak", "kot", "gek", "tak", "dek"],
                          fx=[("clang", 311, .5), ("buzz", 66, .8), ("ring", [(1130, .022, .45), (1790, .018, .4), (2870, .014, .35)]), ("drive", 2.0), ("band", 650, 3600)]),
    # a still face in a drop of glass: a clear thin tone that wells up like a bubble, wet, no edges
    "Vael": dict(f0=290, bend=6, curve="bloop", fk=1.12, tilt=8, bw=.6, breath=.0, creak=0, jit=0, vib=(.2, 4.0),
                 att=.045, rel=.07, len=.16, syl=["lu", "ji", "vy", "lyi", "ju", "nUy", "li"],
                 fx=[("ring", [(1320, .04, .15), (2640, .045, .1)]), ("band", 380, 3600)], press=.4),
    # steel in glass: clipped, dry, the end of every word rings on the visor
    "Vael_officer": dict(f0=188, bend=-2, curve="line", fk=1.02, tilt=6, bw=.8, breath=.05, creak=0, jit=.003, vib=(0, 0),
                         att=.003, rel=.012, len=.07, syl=["tys", "det", "vit", "sit", "del", "tin", "zet"],
                         fx=[("ring", [(2310, .036, .55), (3470, .034, .45), (4980, .025, .3)]), ("band", 420, 7000)]),
    # a grandee in a shell collar: high, plump, swooping, a purr on the tongue
    "Nacre": dict(f0=236, bend=8, curve="arch", fk=.92, tilt=2, bw=.8, breath=.06, creak=0, jit=.004, vib=(.8, 7.0),
                  att=.012, rel=.035, len=.12, syl=["mAi", "RA", "lae", "dAi", "nea", "RiA", "mAe"],
                  fx=[("band", 420, 7500)]),
    # a faceless pearl helm: a whisper and two close voices inside a shell, the sea behind them
    "Nacre_officer": dict(f0=214, bend=-3, curve="line", fk=1.06, tilt=6, bw=1.0, breath=.4, creak=0, jit=.004, vib=(0, 0),
                          att=.012, rel=.03, len=.1, syl=["SA", "si", "Se", "zeA", "sAs", "Sis", "zi"],
                          extra=[(1.022, .9), (.979, .8)],
                          fx=[("shell", 1.9, .7), ("bright", 4.0), ("band", 600, 9500)]),
    # the old highliner keeper: a slow dry creak, single pulses you can nearly count, thin and close
    "keeper": dict(f0=47, bend=-4, curve="line", fk=1.1, tilt=0, bw=.55, breath=.1, creak=.5, jit=.12, vib=(0, 0),
                   att=.01, rel=.04, len=.24, syl=["eU", "nA", "Ue", "he", "neU", "Am", "eA"],
                   fx=[("band", 650, 4200)], press=1.0),
    # the Emperor's officer under a gold sun: brass, organ-like octaves, level and grand, a hall behind it
    "Corith": dict(f0=131, bend=-1, curve="line", fk=.95, tilt=1, bw=.7, breath=.0, creak=0, jit=0, vib=(.15, 5.5),
                   att=.022, rel=.04, len=.17, syl=["tOr", "kAn", "dO", "rA", "vOn", "dA", "tan"],
                   extra=[(2.004, .8), (2.994, .7)],
                   fx=[("brass", 1.0), ("hall", 33, .3), ("band", 330, 4600)], press=.4),
}


def fft_gain(x, f):
    """x through a gain curve f(Hz)."""
    n = len(x) + 1024
    s = np.fft.rfft(x, n)
    return np.fft.irfft(s * f(np.fft.rfftfreq(n, 1 / SR)), n)[:len(x)]


def band(x, lo, hi, p=4):
    def f(h):
        h = np.maximum(h, 1.)
        a = 1 / np.sqrt(1 + (lo / h) ** (2 * p)) if lo > 0 else 1.
        return a / np.sqrt(1 + (h / hi) ** (2 * p))
    return fft_gain(x, f)


def conv(x, h):
    n = len(x) + len(h)
    return np.fft.irfft(np.fft.rfft(x, n) * np.fft.rfft(h, n), n)


def rms(x):
    return float(np.sqrt(np.mean(x * x)) + 1e-9)


def resonances(freqs, F, bw, fk):
    """Gain at freqs (..., N) of formants F (3+, N)."""
    g = 0.012
    for j in range(len(F)):
        b = (60 + 45 * j) * bw
        g = g + (1 - .22 * j) * b / np.sqrt((freqs - F[j] * fk) ** 2 + b * b)
    return g


def syllable(r, s, rng):
    """One syllable of recipe r: s is (consonant)(vowel)(vowel)(consonant)."""
    on = s[0] if s[0] in C else ""
    rest = s[len(on):]
    coda = rest[-1] if rest[-1] in C else ""
    vow = rest[:len(rest) - len(coda)]
    v1, v2 = np.array(V[vow[0]], float), np.array(V[vow[-1]], float)
    c_f2, kind, nlo, nhi, nlev, ndur = C[on]
    dur = r["len"] * rng.uniform(.9, 1.1) * (1.12 if len(vow) > 1 else 1.)
    lead = ndur * (.6 if kind == "stop" else .75) if kind in ("stop", "hiss") else 0.
    n = int(dur * SR)
    t = np.arange(n) / SR
    u = t / dur
    # pitch
    if r["curve"] == "line":
        bend = r["bend"] * (u - .4)
    elif r["curve"] == "arch":
        bend = r["bend"] * (np.sin(np.pi * np.clip(u * 1.05, 0, 1)) - .6) * rng.choice([1., 1., -.6])
    else:
        bend = r["bend"] * (1 - np.exp(-t / (dur * .33)) - .8)
    st = bend + r["vib"][0] * np.sin(2 * np.pi * r["vib"][1] * t + rng.uniform(0, 6.28))
    if r["jit"] > 0:
        w = np.convolve(rng.standard_normal(n + 400), np.hanning(200) / 100, "same")[200:200 + n]
        st = st + 12 * r["jit"] * w * 2.2
    f0 = r["f0"] * 2 ** (st / 12)
    # the mouth: consonant to vowel, across to the second vowel, toward the last consonant
    g = np.clip(t / max(.028, ndur), 0, 1)
    g = g * g * (3 - 2 * g)
    m = np.clip((u - .3) / .45, 0, 1)
    F = v1[:, None] * (1 - m) + v2[:, None] * m
    if kind not in ("none",) and c_f2:
        F[0] = 260 * (1 - g) + F[0] * g
        F[1] = c_f2 * (1 - g) + F[1] * g
    if on in ("r", "R"):
        F[2] = 1650 * (1 - g) + F[2] * g
    left = dur - t
    q = np.zeros(n)
    if coda:
        q = np.clip(1 - left / .04, 0, 1)
        F[0] = F[0] * (1 - q) + 290 * q
        F[1] = F[1] * (1 - q) + (C[coda][0] or 1500) * q
    F = np.vstack([F, np.full(n, 3500.)])
    # the voice
    x = np.zeros(n)
    for ratio, lev in [(1., 1.)] + list(r.get("extra", [])):
        ff = f0 * ratio
        ph = 2 * np.pi * np.cumsum(ff) / SR + rng.uniform(0, 6.28) * (ratio != 1.)
        hs = np.arange(1, int(min(9500, SR * .47) / ff.min()) + 1)[:, None]
        fr = hs * ff
        a = resonances(fr, F, r["bw"], r["fk"]) * hs ** (-r["tilt"] / 6.02) * (fr < SR * .47)
        # cosines (all in step) give sharp pulses; rough voices keep them, soft ones get their phases spread
        off = 0 if r["tilt"] < 5 else (hs * hs * .35)
        x += lev * np.sum(a * np.cos(hs * ph + off), 0)
        if ratio == 1. and r["creak"] > 0:
            x *= 1 - r["creak"] * .5 * (1 + np.cos(ph * .5))
    x /= rms(x)
    if r["breath"] > 0:
        w = rng.standard_normal(n + 512)
        # noise through the vowel (its middle place: the glides are heard in the voice)
        Fm = F.mean(1)
        w = fft_gain(w, lambda h: resonances(h, Fm, r["bw"] * 2.2, r["fk"]))[256:256 + n]
        x += r["breath"] * w / rms(w)
    # loudness over the syllable
    env = np.clip(t / r["att"], 0, 1) ** 1.5 * np.clip(left / r["rel"], 0, 1)
    if kind in ("hum", "glide"):
        env *= .4 + .6 * g
    if kind == "trill" or coda == "R":
        zone = (t < .075) if kind == "trill" else (left < .085)
        env *= np.where(zone, .55 + .45 * np.cos(2 * np.pi * 30 * (t if kind == "trill" else left)), 1)
    if coda:
        env *= 1 - .6 * q
    x *= env
    y = np.zeros(int((dur + lead + .01) * SR) + 1)
    o = int(lead * SR)
    y[o:o + n] += x
    for c, at in [(on, 0), (coda, max(0, o + n - int(.02 * SR)))]:
        if not c or C[c][4] == 0:
            continue
        lo, hi, lev, d = C[c][2:]
        k = int((d + .014) * SR)
        w = band(rng.standard_normal(k + 600), lo, hi)[300:300 + k]
        tt = np.arange(k) / SR
        e = np.exp(-tt / (d * .45)) * np.clip(tt / .001, 0, 1) if C[c][1] == "stop" else np.sin(np.pi * np.clip(tt / tt[-1], 0, 1)) ** .7
        w = w / rms(w) * e * lev * (1. if c == on else .7)
        if at + k > len(y):
            y = np.pad(y, (0, at + k - len(y)))
        y[at:at + k] += w
    for f in r["fx"]:
        if f[0] != "gulp" or r["syl"].index(s) in r["gulps"]:
            y = effect(y, f, rng, r)
    # a soft limit, so a peaky voice (the keeper's pulses) can be as loud as a smooth one without a higher peak
    y = band(np.pad(y, (0, 200)), 120, 9500, 1)
    y = np.tanh(y / rms(y[np.abs(y) > .05 * np.abs(y).max()]) * r.get("press", .55))
    return trim(y)


def effect(x, f, rng, r):
    k = f[0]
    if k == "band":
        return band(np.pad(x, (0, 200)), f[1], f[2])
    if k == "drive":
        g = f[1] / (np.abs(x).max() + 1e-9)
        return np.tanh(x * g)
    if k == "ring":  # struck things the voice sets ringing: (Hz, seconds to die away, level)
        t = np.arange(int(max(p[1] for p in f[1]) * 3 * SR)) / SR
        y = np.pad(x, (0, len(t)))
        for hz, d, lev in f[1]:
            h = np.sin(2 * np.pi * hz * t) * np.exp(-t / d)
            w = conv(x, h)[:len(y)]
            y = y + lev * w / rms(w) * rms(x) * np.sqrt(len(x) / len(y))
        return y
    if k == "cloth":  # a veil over the mouth: the top end soaked up, and a rustle with the voice
        soft = fft_gain(x, lambda h: 1 / (1 + (h / f[1]) ** 2) ** .75)
        e = np.convolve(np.abs(x), np.hanning(500) / 250, "same")
        w = band(rng.standard_normal(len(x) + 600), 1500, 4200, 2)[300:300 + len(x)]
        return soft + w / rms(w) * e * f[2] * .22
    if k == "glass":  # set ringing by the voice, and left to: (Hz, seconds to die away, level)
        t = np.arange(int(.34 * SR)) / SR
        y = np.pad(x, (0, len(t)))
        for hz, d, lev in f[1]:
            for beat in (1., 1.004):
                w = conv(x, np.sin(2 * np.pi * hz * beat * t) * np.exp(-t / d))[:len(y)]
                y = y + lev * w / rms(w) * rms(x)
        return y
    if k == "hose":  # a short pipe: echoes f[1] ms apart, each duller
        d = int(f[1] * .001 * SR)
        y = np.pad(x, (0, d * 6))
        out = y.copy()
        for i in range(1, 6):
            y = band(np.roll(y, d), 0, 2600, 1) * -f[2]
            out += y
        return out
    if k == "gulp":  # the breather's intake: a short rising wheeze after the word
        n = int(.075 * SR)
        w = band(rng.standard_normal(n + 600), 900, 2600, 3)[300:300 + n]
        w2 = band(rng.standard_normal(n + 600), 1900, 3300, 3)[300:300 + n]
        u = np.arange(n) / n
        w = (w / rms(w) * (1 - u) + w2 / rms(w2) * u) * np.sin(np.pi * u) ** 1.2
        return np.concatenate([x, w * f[1] * rms(x)])
    if k == "steam":  # a valve: hiss swelling under the word's end and let go
        n = int(f[2] * SR)
        w = band(rng.standard_normal(n + 600), 3000, 9000, 3)[300:300 + n]
        u = np.arange(n) / n
        w = w / rms(w) * np.clip(u / .15, 0, 1) * np.exp(-u * 3.2) * np.clip((1 - u) / .2, 0, 1)
        at = max(0, trim_end(x) - int(.055 * SR))
        y = np.pad(x, (0, max(0, at + n - len(x))))
        y[at:at + n] += w * f[1] * rms(x[:at + 1]) * 2
        return y
    if k == "thump":  # a drum's skin under the first moment
        n = int(.05 * SR)
        t = np.arange(n) / SR
        y = x.copy()
        d = np.sin(2 * np.pi * (f[1] * t + 40 * .012 * (1 - np.exp(-t / .012)))) * np.exp(-t / .018)
        m = min(n, len(y))
        y[:m] += d[:m] * f[2] * np.abs(x).max()
        return y
    if k == "mask":  # a hollow behind a plate: a notch and a soft hump under it
        return fft_gain(x, lambda h: (1 - f[2] * np.exp(-((h - f[1]) / 260) ** 2)) * (1 + .8 * np.exp(-((h - 620) / 180) ** 2)))
    if k == "clang":  # the voice against a steady tone: a sheet-iron rattle, off the notes
        t = np.arange(len(x)) / SR
        return x * (1 - f[2]) + f[2] * 1.4 * x * np.sin(2 * np.pi * f[1] * t)
    if k == "buzz":
        t = np.arange(len(x)) / SR
        return x * (1 - f[2] * (np.sin(2 * np.pi * f[1] * t) > 0))
    if k == "shell":  # close walls: a comb that drifts, as the sea in a shell
        d = f[1] * .001 * SR
        i = np.arange(len(x))
        dl = d * (1 + .35 * np.sin(2 * np.pi * i / len(x) * .7 + rng.uniform(0, 6.28)))
        return x + f[2] * np.interp(i - dl, i, x, left=0) + f[2] * .6 * np.interp(i - 2.3 * dl, i, x, left=0)
    if k == "bright":
        return fft_gain(x, lambda h: 1 + f[1] * np.clip((h - 2500) / 2500, 0, 1))
    if k == "brass":  # louder is brighter: the top end follows the swell
        e = np.convolve(np.abs(x), np.hanning(300) / 150, "same")
        e = e / e.max()
        hi = x - band(x, 0, 1100, 2)
        return x - hi + hi * (.3 + 1.7 * e * f[1])
    if k == "hall":
        d = int(f[1] * .001 * SR)
        y = np.pad(x, (0, d * 3))
        z = band(y, 0, 2200, 2)
        for i, g in [(1, 1.), (2, .5), (3, .25)]:
            y = y + np.roll(z, d * i) * f[2] * g * (np.arange(len(y)) >= d * i)
        return y
    raise ValueError(k)


def trim_end(x, th=.02):
    w = np.nonzero(np.abs(x) > th * np.abs(x).max())[0]
    return int(w[-1]) + 1


def trim(x):
    """Ends at silence both sides; peak -3 dBFS."""
    w = np.nonzero(np.abs(x) > .025 * np.abs(x).max())[0]
    x = x[max(0, w[0] - 20):w[-1] + 1].copy()
    a, b = int(.0015 * SR), int(.02 * SR)
    x[:a] *= np.linspace(0, 1, a)
    x[-b:] *= np.linspace(1, 0, b)
    return x / np.abs(x).max() * .708


def rate(x, a, b):
    """x from a to b samples a second."""
    if a == b:
        return x
    n = int(len(x) * b / a)
    s = np.fft.rfft(np.pad(x, (0, a - len(x))))
    m = b // 2 + 1
    s = s[:m] if m <= len(s) else np.pad(s, (0, m - len(s)))
    return np.fft.irfft(s, b)[:n] * b / a


def write(path, x, sr=SR):
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes((np.clip(x, -1, 1) * 32767).astype("<i2").tobytes())


def read(path):
    with wave.open(path, "rb") as w:
        return rate(np.frombuffer(w.readframes(w.getnframes()), "<i2") / 32767., w.getframerate(), SR)


def render():
    r, sr = CAST["teller"], RATES["teller"]
    rng = np.random.default_rng(zlib.crc32(b"teller"))
    slot = int(SLOT * sr)
    whole = np.zeros(slot * len(r["syl"]))
    for k, s in enumerate(r["syl"]):
        x = rate(syllable(r, s, rng), SR, sr)[:slot - 40]
        fade = int(.05 * sr)
        x[-fade:] *= np.linspace(1, 0, fade)
        whole[k * slot:k * slot + len(x)] = x / np.abs(x).max() * .708
        print("%s %.0f ms" % (s, len(x) / sr * 1000))
    write(HERS, whole, sr)
    print("%.0f KB" % (os.path.getsize(HERS) / 1024))


def clip(voice, k):
    if voice != "teller":
        return read(os.path.join(OUT, "%s_%d.wav" % (voice, k)))
    with wave.open(HERS, "rb") as w:
        sr = w.getframerate()
        x = np.frombuffer(w.readframes(w.getnframes()), "<i2") / 32767.
    x = rate(x[int(k * SLOT * sr):int((k + 1) * SLOT * sr)], sr, SR)
    return x[:trim_end(x, .004) + 1]


# ---------------------------------------------------------------- lines as the game speaks them, and measuring them

def mix(line, tail=.35):
    x = np.zeros(int((line["seconds"] + tail) * SR))
    g = 10 ** (line["db"] / 20)
    for t, k, p in line["events"]:
        s = clip(line["voice"], k)
        y = np.interp(np.arange(0, len(s) - 1, p), np.arange(len(s)), s) * g
        o = int(t * SR)
        if o + len(y) > len(x):
            x = np.pad(x, (0, o + len(y) - len(x)))
        x[o:o + len(y)] += y
    return x


def frames(x, n=1024, hop=256):
    k = max(1, (len(x) - n) // hop + 1)
    return np.stack([x[i * hop:i * hop + n] for i in range(k)])


def phone(x):
    """A phone's speaker: little under 450 Hz."""
    return band(x, 450, 9000, 2)


def aweight(h):
    h = np.maximum(h, 1.) ** 2
    return 1.2589 * 12194 ** 2 * h ** 2 / ((h + 20.6 ** 2) * np.sqrt((h + 107.7 ** 2) * (h + 737.9 ** 2)) * (h + 12194 ** 2))


def loud(x):
    """A-weighted level while sounding, dB."""
    e = np.mean(frames(fft_gain(phone(x), aweight), 512, 256) ** 2, 1)
    e = e[e > e.max() * .003]
    return 10 * np.log10(e.mean())


def pitch(x):
    """Pitch per loud frame by autocorrelation (Hz)."""
    out = []
    fr = frames(x, 1100, 220)
    e = np.sqrt(np.mean(fr ** 2, 1))
    for f, v in zip(fr, e):
        if v < e.max() * .3:
            continue
        f = f - f.mean()
        s = np.fft.irfft(np.abs(np.fft.rfft(f * np.hanning(1100), 4096)) ** 2)
        w = np.fft.irfft(np.abs(np.fft.rfft(np.hanning(1100), 4096)) ** 2)
        a = s[:620] / np.maximum(w[:620], 1e-9)
        a = a / a[0]
        lo, hi = int(SR / 700), int(SR / 38)
        a = a[lo:hi]
        m = a.max()
        pk = [i for i in range(1, len(a) - 1) if a[i] >= a[i - 1] and a[i] >= a[i + 1] and a[i] > .88 * m]
        if m > .35 and pk:
            out.append(SR / (pk[0] + lo))
    return np.array(out) if out else np.array([np.nan])


F0 = {"trader": (162, 1.5)}  # its recipe is the first set's
FEAT = [("pitch", 2.5), ("range", 3.), ("rate", 1.3), ("length", .28), ("bright", 3.), ("noise", 5.), ("attack", 9.), ("rough", .11)]


def features(line):
    x = mix(line)
    x = x / rms(x)
    ev = line["events"]
    heard = pitch(x)
    heard = heard[~np.isnan(heard)]
    # pitch and range as made (the recipe's pitch at each syllable's playback pitch, with its bend): autocorrelation
    # hears the ringing metal and loses the whispers, so it is only printed beside them
    f0, bend = F0.get(line["voice"]) or (CAST[line["voice"]]["f0"], abs(CAST[line["voice"]]["bend"]))
    f = np.array([f0 * p * 2 ** (b / 12) for t, k, p in ev for b in (-bend / 2, 0, bend / 2)])
    y = phone(x)
    fr = frames(y, 1024, 256) * np.hanning(1024)
    P = np.abs(np.fft.rfft(fr)) ** 2
    e = P.sum(1)
    P = P[e > e.max() * .02]
    h = np.fft.rfftfreq(1024, 1 / SR)
    cen = float((P * h).sum() / P.sum())
    m = (h > 400) & (h < 8000)
    flat = 10 * np.log10(np.mean(np.exp(np.mean(np.log(P[:, m] + 1e-12), 1)) / np.mean(P[:, m], 1)))
    mel = np.linspace(2595 * np.log10(1 + 350 / 700), 2595 * np.log10(1 + 9000 / 700), 24)
    hz = 700 * (10 ** (mel / 2595) - 1)
    S = np.array([P[:, (h >= a) & (h < b)].mean() + 1e-9 for a, b in zip(hz[:-2], hz[2:])])
    S = 10 * np.log10(S / S.sum())
    S = np.maximum(S, S.max() - 40)
    # each syllable by itself: attack (10 to 80% of its peak), length (above a tenth of it), roughness (30-90 Hz wobble)
    att, ln, ro = [], [], []
    for t, k, p in ev:
        s = clip(line["voice"], k)
        en = np.convolve(np.abs(s), np.hanning(130) / 65, "same")
        pk = en.max()
        a = np.nonzero(en > .1 * pk)[0]
        b = np.nonzero(en > .8 * pk)[0]
        att.append((b[0] - a[0]) / SR / p * 1000)
        ln.append((a[-1] - a[0]) / SR / p * 1000)
        w = np.abs(np.fft.rfft((en - en.mean()) * np.hanning(len(en)), 16384)) ** 2
        fh = np.fft.rfftfreq(16384, 1 / SR)
        ro.append(np.sqrt(w[(fh > 25) & (fh < 110)].sum() / (w[fh < 110].sum() + 1e-12)))
    talk = ev[-1][0] - ev[0][0] + .15
    lf = 12 * np.log2(f / 100)
    return dict(hz=float(np.median(f)), heard=float(np.median(heard)) if len(heard) else 0., pitch=float(np.median(lf)), range=float(np.percentile(lf, 90) - np.percentile(lf, 10)),
                rate=len(ev) / talk, length_ms=float(np.mean(ln)), length=float(np.log2(np.mean(ln) / 100)), cen=cen,
                bright=float(12 * np.log2(cen / 1000)), noise=max(-30., float(flat)), attack=float(np.mean(att)), rough=float(np.mean(ro)),
                spec=S, loud=loud(x * 1.) , level=loud(mix(line)), peak=float(np.abs(mix(line)).max()))


def distance(a, b):
    """1 = about what an ear just takes for another speaker (the FEAT scales are Claude's): a mean over the eight
    measures (each held at 4, so one alone cannot carry a pair) and the spectrum's shape."""
    d = [min(4., abs(a[k] - b[k]) / s) for k, s in FEAT]
    sp = min(4., float(np.sqrt(np.mean((a["spec"] - b["spec"]) ** 2))) / 5.)
    return float(np.sqrt((np.sum(np.square(d)) + 3 * sp * sp) / (len(d) + 3)))


def measure(path):
    lines = json.load(open(path))
    by = {}
    for l in lines:
        by.setdefault(l["voice"], []).append(l)
    names = [n for n in by]
    avg = {}
    print("%-16s %6s %6s %6s %5s %6s %7s %6s %6s %6s %6s %6s" % ("voice", "pitch", "heard", "range", "rate", "length", "bright", "noise", "attack", "rough", "level", "peak"))
    print("%-16s %6s %6s %6s %5s %6s %7s %6s %6s %6s %6s %6s" % ("", "Hz", "Hz", "semi", "/s", "ms", "Hz", "dB", "ms", "", "dBA", "dBFS"))
    own = {}
    for n in names:
        fs = [features(l) for l in by[n]]
        plain = [f for f, l in zip(fs, by[n]) if l["mood"] == "" and l["id"].startswith("cast")] or fs
        a = {k: np.mean([f[k] for f in plain], 0) for k in plain[0]}
        avg[n] = a
        own[n] = max([distance(f, a) for f, l in zip(fs, by[n]) if l["id"].startswith("name")] or [0])
        print("%-16s %6.0f %6.0f %6.1f %5.1f %6.0f %7.0f %6.1f %6.0f %6.2f %6.1f %6.1f" % (n, a["hz"], a["heard"], a["range"], a["rate"], a["length_ms"],
              a["cen"], a["noise"], a["attack"], a["rough"], a["level"], 20 * np.log10(max(f["peak"] for f in fs))))
    print("\ndistances (1 = just another speaker); last column: the same character's own names, furthest")
    print(" " * 16 + " ".join("%5s" % n.replace("_officer", "*")[:5] for n in names) + "   own")
    pairs = []
    for i, a in enumerate(names):
        row = []
        for j, b in enumerate(names):
            d = distance(avg[a], avg[b])
            row.append("%5.2f" % d if i != j else "    .")
            if j > i:
                pairs.append((d, a, b))
        print("%-16s" % a + " ".join(row) + "  %5.2f" % own[a])
    good = 0
    for l in lines:
        f = features(l)
        near = min(names, key=lambda n: distance(f, avg[n]))
        good += near == l["voice"]
        if near != l["voice"]:
            print("  %s sounds nearest to %s" % (l["id"], near))
    print("\nevery line, under any name or mood, nearest to its own character: %d of %d" % (good, len(lines)))
    pairs.sort()
    print("\nclosest: " + ", ".join("%s-%s %.2f" % (a, b, d) for d, a, b in pairs[:8]))


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "render":
        render()
    elif cmd == "measure":
        OUT = sys.argv[3]
        measure(sys.argv[2])
    else:
        print(__doc__)
