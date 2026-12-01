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
_SHAFT0 = HIP_JOINT_Y - KNEE_Y
_SHAFT1 = HIP_JOINT_Y + HIP_RAISE_M - KNEE_Y
_ABDO0 = SUPRASTERNALE_Y - ILIOCRISTALE_Y
_ABDO1 = SUPRASTERNALE_Y - (ILIOCRISTALE_Y + HIP_RAISE_M)


def map_y(y: float) -> float:
    if y <= KNEE_Y:
        return y
    if y <= HIP_JOINT_Y:
        return KNEE_Y + (y - KNEE_Y) * (_SHAFT1 / _SHAFT0)
    if y <= ILIOCRISTALE_Y:
        return y + HIP_RAISE_M
    if y <= SUPRASTERNALE_Y:
        return ILIOCRISTALE_Y + HIP_RAISE_M + (y - ILIOCRISTALE_Y) * (_ABDO1 / _ABDO0)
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
