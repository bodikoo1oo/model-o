/**
 * How the stacked tissue layers look together (pure logic, no three.js).
 *
 * Rule: the outermost visible layer is opaque only when nothing inside
 * it is switched on. Any outer layer above a visible inner layer turns
 * into a single-surface fresnel "ghost" (edges visible, centre clear),
 * so a stack reads as one body with its inside showing, not as several
 * semi-transparent sheets painting over each other (shots 336/340/355).
 *
 * Order, outside → in: skin › fat › muscles / cartilage › bones / organs.
 * The schematic "Циліндр I" envelope and centres of mass count as inner.
 */
import type { Layers } from "./store.ts";

export type SurfaceLook = "hidden" | "opaque" | "ghost";

export type ViewLook = {
  skin: SurfaceLook;
  fat: SurfaceLook;
  /** No bone or muscle layer on: hide every real bone, including the
   *  cranial vault the head worker draws in bone colour / as a depth
   *  occluder for muscle views (it poked through the scalp and floated
   *  over the neck fat, shots b00/a02). */
  hideBonesUnderOpaqueSkin: boolean;
  /** Skin is a ghost over fat alone: where no subcutis is drawn under it
   *  (GHOST_BARE regions) only a faint rim is left. With muscles, bones or
   *  organs on, those regions do have something under the skin, so the
   *  full ghost stays. */
  bareSkinGhost: boolean;
};

const INNER_THAN_SKIN: (keyof Layers)[] = ["fat", "envelope", "bones", "muscles", "organs", "cartilage", "com"];
const INNER_THAN_FAT: (keyof Layers)[] = ["envelope", "bones", "muscles", "organs", "cartilage", "com"];

export function viewLook(layers: Layers): ViewLook {
  const anyOn = (ids: (keyof Layers)[]) => ids.some((id) => Boolean(layers[id]));
  const skin: SurfaceLook = !layers.skin ? "hidden" : anyOn(INNER_THAN_SKIN) ? "ghost" : "opaque";
  const fat: SurfaceLook = !layers.fat ? "hidden" : anyOn(INNER_THAN_FAT) ? "ghost" : "opaque";
  return {
    skin,
    fat,
    hideBonesUnderOpaqueSkin: !layers.bones && !layers.muscles,
    bareSkinGhost: skin === "ghost" && fat !== "hidden" && !anyOn(INNER_THAN_FAT),
  };
}

/** Fresnel ghost: alpha = mix(min, max, (1 − |N·V|)^power). Not tissue, only a see-through look. */
export const GHOST = {
  // lightMix: share of the colour pass replaced by the unlit, light rim
  // tone (rimColor). Lit translucent skin over the near-black background
  // or over the dark side of the muscles read as a brown halo beyond the
  // arm and buttock muscles in Наскрізь; half unlit keeps the envelope
  // visible as a pale glassy rim instead. Shading only, geometry unchanged.
  skin: { min: 0.035, max: 0.5, power: 2.6, color: 0xe2b49c, lightMix: 0.5, rimColor: 0xf0dccd },
  fat: { min: 0.1, max: 0.7, power: 2.2, color: 0xe9cc8e, lightMix: 0, rimColor: 0xe9cc8e },
} as const;

/** Ghost skin where no layer is drawn under it (the derived SAT has no
 *  region on the scalp/face, forearms, hands or feet): a faint rim only.
 *  The full ghost there read as a dark silhouette over the background
 *  in the skin + fat view (shot b10-skinfat-front): any lit, translucent
 *  skin tone over the near-black background is dark. Here the rim is
 *  thinner (power 4), mostly unlit light skin tone, and the face clear. */
export const GHOST_BARE = { min: 0.0, max: 0.2, power: 4.0, color: 0xead6c8, lightMix: 0.65 } as const;

/** Per skin vertex 1 = bare (SAT region "none"), 0 = has subcutis under it;
 *  relaxed over the mesh so the ghost fades between the two, not at an edge. */
export function bareSkinWeights(regions: readonly string[], indices: ArrayLike<number>, passes = 4): Float32Array {
  const n = regions.length;
  let w = new Float32Array(n);
  for (let i = 0; i < n; i++) w[i] = regions[i] === "none" ? 1 : 0;
  const nb: number[][] = Array.from({ length: n }, () => []);
  for (let t = 0; t + 2 < indices.length; t += 3) {
    const a = indices[t]!, b = indices[t + 1]!, c = indices[t + 2]!;
    if (a >= n || b >= n || c >= n) continue;
    nb[a]!.push(b, c); nb[b]!.push(a, c); nb[c]!.push(a, b);
  }
  for (let p = 0; p < passes; p++) {
    const next = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let sum = w[i]!, k = 1;
      for (const j of nb[i]!) { sum += w[j]!; k++; }
      next[i] = sum / k;
    }
    w = next;
  }
  return w;
}

export function fresnelAlpha(nDotV: number, g: { min: number; max: number; power: number }): number {
  const f = Math.pow(1 - Math.min(1, Math.abs(nDotV)), g.power);
  return g.min + (g.max - g.min) * f;
}

export type ViewPresetId = "body" | "fat" | "muscles" | "skeleton" | "organs" | "xray";

export type ViewPreset = { id: ViewPresetId; uk: string; title: string; layers: Partial<Layers> };

const OFF: Layers = {
  skin: false,
  envelope: false,
  bones: false,
  muscles: false,
  organs: false,
  fat: false,
  cartilage: false,
  com: false,
  links: false,
  ligaments: false,
};

export const VIEW_PRESETS: ViewPreset[] = [
  { id: "body", uk: "Тіло", title: "Непрозора шкіра, внутрішні шари сховані", layers: { skin: true } },
  { id: "fat", uk: "Підшкірний шар", title: "Жир і молочні залози (HRA) з розрахунковим SAT, без шкіри", layers: { fat: true } },
  { id: "muscles", uk: "М'язовий шар", title: "Офіційні м'язи й хрящі BodyParts3D, без шкіри та жиру", layers: { muscles: true, cartilage: true } },
  { id: "skeleton", uk: "Скелет", title: "Кістки й хрящі BodyParts3D", layers: { bones: true, cartilage: true } },
  { id: "organs", uk: "Органи в тілі", title: "Органи HRA у контурі шкіри та скелета", layers: { skin: true, bones: true, organs: true } },
  { id: "xray", uk: "Наскрізь", title: "Контур шкіри над м'язами і кістками", layers: { skin: true, muscles: true, bones: true, cartilage: true } },
];

export function presetLayers(id: ViewPresetId): Layers {
  const p = VIEW_PRESETS.find((item) => item.id === id);
  return { ...OFF, ...(p?.layers ?? { skin: true }) };
}

/** Which preset the current layer set equals, if any (to light its button). */
export function matchPreset(layers: Layers): ViewPresetId | null {
  for (const p of VIEW_PRESETS) {
    const want = presetLayers(p.id);
    if ((Object.keys(want) as (keyof Layers)[]).every((k) => Boolean(want[k]) === Boolean(layers[k]))) return p.id;
  }
  return null;
}

/** Default first view: the natural body. */
export const NATURAL_LAYERS: Layers = presetLayers("body");

/** Official HRA tissues that lie inside the breast fat (glands, Cooper ligaments). */
export const FAT_INNER_ID_RE = /^(mammary_[lr]|suspensory_ligament_breast_[lr])$/;
export function isFatInnerId(id: string): boolean {
  return FAT_INNER_ID_RE.test(id);
}
