"""Neck girth to ANSUR II with a smooth radial field on the neck band.

Called from build-mh-skin.py after the trunk covers. The MakeHuman neck at
the ANSUR II tape (plane through y 1.403 m, z 0.03 m, perpendicular to the
C7-C3 axis, 5 mm below the laryngeal prominence) measured 289.7 mm against
the ANSUR II female neckcircumference 329.79 +- 19.2 mm (Gordon et al. 2014,
NATICK/TR-15/007): -2.1 SD.

Field. Every neck vertex moves radially away from the neck axis (C7-C3
body centroids, 12.7 deg forward of vertical) by

    d = s * PROFILE(theta) * band(t, theta) * (1 - head)^2 * radial(r)

  theta  angle about the axis, 0 = front (throat), +-180 deg = back
  t      height along the axis from the tape origin
  s      one scale, solved (bisection) so the tape girth hits the ANSUR mean

PROFILE (relative, interpolated periodically, smooth): the front stays near
the larynx (the thyroid prominence wants a few mm of cover, not a thicker
throat) while the sides and back take the bulk: the lateral neck (SCM,
levator scapulae, scalenes) and the posterior neck (trapezius, splenius,
semispinalis) carry the soft tissue that MakeHuman's thin female neck lacks.
Here the BodyParts3D trapezius / levator scapulae / platysma stand up to
5-11 mm outside the MakeHuman skin on the sides and back of the upper neck
(runtime seat), and the skin -> ligamentum flavum depth at C5-6 / C6-7 /
C7-T1 is checked against the female MRI/needle means 40 / 46 / 50 +- 6 mm
(Han et al., Reg Anesth Pain Med 28(2):95, 2003); the cover over the neck
muscles is at least the posterior-neck total skin thickness 3.2 mm (Micheels
et al., J Clin Cosmet Dermatol 4(3), 2020, US at C5-C6, 2 cm off midline).

band(t, theta): 1 on the neck, smoothstep to 0 into the shoulders/trapezius
slope below and toward the jaw (front) / occiput (back) above; the upper
edge is lower at the front so the submandibular skin and the jaw line do not
move. (1 - head weight)^2 keeps every head-weighted (face, jaw) vertex fixed.
radial(r) fades the field out beyond the neck (r > 0.07 m: shoulders).
"""
from __future__ import annotations

import numpy as np

# Neck frame (same landmarks as NECK_TAPE_* in build-mh-skin.py).
NECK_ORIGIN = np.array([0.0, 1.403, 0.03])
_AX = np.array([0.0, 1.4354 - 1.3818, 0.0360 - 0.0239])
NECK_AXIS = _AX / np.linalg.norm(_AX)
NECK_FRONT = np.array([0.0, -NECK_AXIS[2], NECK_AXIS[1]])  # in-plane, toward +z

# Relative radial profile (theta deg -> weight); front ~1/3 of the sides.
PROFILE_DEG = np.array([0.0, 30.0, 60.0, 90.0, 120.0, 150.0, 180.0])
PROFILE_W = np.array([0.35, 0.55, 0.85, 1.0, 1.0, 0.9, 0.8])

# Band along the axis (m from the tape origin): fade in from the neck base,
# fade out toward the jaw (front) / occiput (back).
BAND_LO0, BAND_LO1 = -0.05, -0.022
BAND_HI_FRONT = (0.012, 0.03)
BAND_HI_BACK = (0.045, 0.085)
RADIAL_R0, RADIAL_R1 = 0.065, 0.085


def _smooth(t):
    u = np.clip(t, 0.0, 1.0)
    return u * u * (3 - 2 * u)


def neck_frame(p):
    d = p - NECK_ORIGIN
    t = d @ NECK_AXIS
    rad = d - t[:, None] * NECK_AXIS
    u = rad[:, 0]
    v = rad @ NECK_FRONT
    r = np.hypot(u, v)
    th = np.arctan2(u, v)
    return t, r, th, rad


def profile(th):
    a = np.degrees(np.abs(th))
    return np.interp(a, PROFILE_DEG, PROFILE_W)


def band(t, th):
    lo = _smooth((t - BAND_LO0) / (BAND_LO1 - BAND_LO0))
    back = 0.5 * (1 - np.cos(th))  # 0 front, 1 back
    h0 = BAND_HI_FRONT[0] + back * (BAND_HI_BACK[0] - BAND_HI_FRONT[0])
    h1 = BAND_HI_FRONT[1] + back * (BAND_HI_BACK[1] - BAND_HI_FRONT[1])
    hi = 1 - _smooth((t - h0) / (h1 - h0))
    return lo * hi


def neck_field_unit(verts, head_w, mask):
    """Per-vertex radial displacement vectors for scale s = 1 (m)."""
    t, r, th, rad = neck_frame(verts)
    w = profile(th) * band(t, th) * (1 - np.clip(head_w, 0, 1)) ** 2
    w *= 1 - _smooth((r - RADIAL_R0) / (RADIAL_R1 - RADIAL_R0))
    w = np.where(mask & (r > 1e-6), w, 0.0)
    dirs = rad / np.maximum(r, 1e-9)[:, None]
    return w[:, None] * dirs


def fit_neck_girth(verts, faces, head_w, mask, measure, target, *, n, s_max=0.03, iters=30):
    """Scale the unit field so measure(verts) == target; returns (s, girth)."""
    base = verts[:n].copy()
    unit = neck_field_unit(base, head_w[:n], mask[:n])
    g0 = measure(verts)
    if g0 >= target:
        return 0.0, g0
    lo, hi = 0.0, s_max
    for _ in range(iters):
        s = 0.5 * (lo + hi)
        verts[:n] = base + s * unit
        if measure(verts) < target:
            lo = s
        else:
            hi = s
    s = 0.5 * (lo + hi)
    verts[:n] = base + s * unit
    return s, measure(verts)
