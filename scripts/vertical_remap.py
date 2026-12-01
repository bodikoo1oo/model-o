"""Same vertical field as src/model/vertical-remap.ts. See vertical-remap.json."""
from __future__ import annotations

import json
from pathlib import Path

_FIELD = json.loads((Path(__file__).resolve().parent.parent / "src/model/vertical-remap.json").read_text())
KNEE_Y = float(_FIELD["knee"])
HIP_JOINT_Y = float(_FIELD["hip_joint"])
ILIOCRISTALE_Y = float(_FIELD["iliocristale"])
SUPRASTERNALE_Y = float(_FIELD["suprasternale"])
ILIOCRISTALE_TARGET_Y = float(_FIELD["iliocristale_target"])
HIP_RAISE_M = float(_FIELD["delta"])
BLEND_H = float(_FIELD["blend_h"])
BREAST_Y0 = float(_FIELD["breast_lo"])
BREAST_Y1 = float(_FIELD["breast_hi"])
BREAST_DELTA = float(_FIELD["breast_delta"])
_SHAFT0 = HIP_JOINT_Y - KNEE_Y
_SHAFT1 = HIP_JOINT_Y + HIP_RAISE_M - KNEE_Y
_SHAFT_SLOPE = _SHAFT1 / _SHAFT0
_ABDO_SLOPE = (BREAST_Y0 + BREAST_DELTA - ILIOCRISTALE_TARGET_Y) / (BREAST_Y0 - ILIOCRISTALE_Y)


def _abdo_linear(y: float) -> float:
    return ILIOCRISTALE_TARGET_Y + (y - ILIOCRISTALE_Y) * _ABDO_SLOPE


def _hermite(y, y0, f0, s0, y1, f1, s1):
    dx = y1 - y0
    t = (y - y0) / dx
    t2 = t * t
    t3 = t2 * t
    return (2 * t3 - 3 * t2 + 1) * f0 + (t3 - 2 * t2 + t) * dx * s0 + (-2 * t3 + 3 * t2) * f1 + (t3 - t2) * dx * s1


def _shaft_linear(y: float) -> float:
    return KNEE_Y + (y - KNEE_Y) * _SHAFT_SLOPE


def map_y(y: float) -> float:
    if y <= KNEE_Y:
        return y
    knee_blend = KNEE_Y + BLEND_H
    if y <= knee_blend:
        return _hermite(y, KNEE_Y, KNEE_Y, 1.0, knee_blend, _shaft_linear(knee_blend), _SHAFT_SLOPE)
    hip_blend = HIP_JOINT_Y - BLEND_H
    if y <= hip_blend:
        return _shaft_linear(y)
    if y <= HIP_JOINT_Y:
        return _hermite(y, hip_blend, _shaft_linear(hip_blend), _SHAFT_SLOPE, HIP_JOINT_Y, HIP_JOINT_Y + HIP_RAISE_M, 1.0)
    if y <= ILIOCRISTALE_Y:
        return y + HIP_RAISE_M
    abdo_lo = ILIOCRISTALE_Y + BLEND_H
    abdo_hi = BREAST_Y0 - BLEND_H
    if y <= abdo_lo:
        return _hermite(y, ILIOCRISTALE_Y, ILIOCRISTALE_TARGET_Y, 1.0, abdo_lo, _abdo_linear(abdo_lo), _ABDO_SLOPE)
    if y <= abdo_hi:
        return _abdo_linear(y)
    if y <= BREAST_Y0:
        return _hermite(y, abdo_hi, _abdo_linear(abdo_hi), _ABDO_SLOPE, BREAST_Y0, BREAST_Y0 + BREAST_DELTA, 1.0)
    if y <= BREAST_Y1:
        return y + BREAST_DELTA
    if y <= SUPRASTERNALE_Y:
        return y
    return y


def map_positions(y, weight=None):
    """Return remapped y array. `y` is 1-D. Optional per-vertex weight."""
    import numpy as np
    y = np.asarray(y, dtype=np.float64)
    out = np.empty_like(y)
    for i, yi in enumerate(y):
        out[i] = map_y(float(yi))
    if weight is not None:
        w = np.clip(np.asarray(weight, dtype=np.float64), 0.0, 1.0)
        out = y + w * (out - y)
    return out
