import { create } from "zustand";
import { JOINTS, SLOTS, STATES, type Slot } from "@/model/catalog";
import { EXTRA_STATES } from "@/model/extra-states";

const KEY = "mannk-v1";

export type Layers = {
  skin: boolean;
  envelope: boolean;
  bones: boolean;
  muscles: boolean;
  organs: boolean;
  fat: boolean;
  cartilage: boolean;
  com: boolean;
  links: boolean;
  ligaments: boolean;
};

/** First view is the natural body: opaque skin, every inner layer off
 *  (fat + cartilage on had ghosted the skin over yellow SAT, shot 355). */
export const DEFAULT_LAYERS: Layers = {
  skin: true,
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

type Persisted = {
  pose: Record<string, number>;
  overrides: Record<string, string>;
  lhDay: number;
  mensesDay: number;
  ovDay: number;
  muscleId: string;
  stateId: string;
  layers: Layers;
  layersRev?: number;
  skinMode?: "makehuman" | "procedural";
  muscleDepth: MuscleDepth;
};

export type WorldRoot = { x: number; z: number; heading: number; active: boolean };

export type SkinMode = "makehuman" | "procedural";

/** Default atlas view vs every packed sheet (including platysma and deep layers). */
export type MuscleDepth = "superficial" | "all";

export type SelectedBone = {
  uk: string;
  latin: string;
  english: string;
  fma: string;
  fj: string;
  joint: string;
};

export type SelectedOrgan = {
  uk: string;
  latin: string;
  english: string;
  ontology: string;
  id: string;
  joint: string;
};

export type SelectedMuscle = {
  uk: string;
  latin: string;
  english: string;
  id: string;
  catalogId: string;
  joint: string;
};


type ModelState = Persisted & {
  hydrated: boolean;
  ligamentMm: Record<string, number>;
  playing: boolean;
  worldRoot: WorldRoot;
  setWorldRoot: (root: WorldRoot) => void;
  togglePlay: () => void;
  hydrate: () => void;
  setPose: (id: string, value: number) => void;
  setOverride: (id: string, value: string) => void;
  setLhDay: (day: number) => void;
  setMensesDay: (day: number) => void;
  setOvDay: (day: number) => void;
  setMuscle: (id: string) => void;
  applyState: (id: string) => void;
  setLayer: (id: keyof Layers, on: boolean) => void;
  setLayers: (layers: Layers) => void;
  skinMode: SkinMode;
  setSkinMode: (mode: SkinMode) => void;
  setMuscleDepth: (depth: MuscleDepth) => void;
  selectedBone: SelectedBone | null;
  setSelectedBone: (bone: SelectedBone | null) => void;
  selectedOrgan: SelectedOrgan | null;
  setSelectedOrgan: (organ: SelectedOrgan | null) => void;
  selectedMuscle: SelectedMuscle | null;
  setSelectedMuscle: (muscle: SelectedMuscle | null) => void;
  gaitPhase: number | null;
  setGaitPhase: (phase: number | null) => void;
  resetPose: () => void;
  applyPose: (pose: Record<string, number>, stateId?: string) => void;
  slotValue: (id: string) => string;
  resolvedSlots: () => Slot[];
};

function restPose(): Record<string, number> {
  return Object.fromEntries(JOINTS.map((joint) => [joint.id, joint.rest]));
}

function load(): Persisted {
  const base = blank();
  if (typeof window === "undefined") return base;
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return base;
    const parsed = JSON.parse(raw) as Partial<Persisted>;
    const savedLayers = parsed.layers ?? {};
    const layers = { ...DEFAULT_LAYERS, ...savedLayers };
    if (!("skin" in savedLayers)) {
      layers.skin = true;
      layers.envelope = false;
      layers.bones = false;
      layers.muscles = false;
      layers.organs = false;
      layers.com = false;
    }
    if ((parsed.layersRev ?? 0) < 2) layers.ligaments = false;
    if ((parsed.layersRev ?? 0) < 3 && !("cartilage" in savedLayers)) layers.cartilage = true;
    // Rev 4: the default view became the opaque natural body; reset once.
    if ((parsed.layersRev ?? 0) < 4) Object.assign(layers, DEFAULT_LAYERS);
    return {
      pose: { ...base.pose, ...(parsed.pose ?? {}) },
      overrides: parsed.overrides ?? {},
      lhDay: parsed.lhDay ?? 0,
      mensesDay: parsed.mensesDay ?? 1,
      ovDay: parsed.ovDay ?? 0,
      muscleId: parsed.muscleId || "RA_PU",
      stateId: parsed.stateId || "neutral",
      layers,
      skinMode: parsed.skinMode === "procedural" ? "procedural" : "makehuman",
      muscleDepth: parsed.muscleDepth === "all" ? "all" : "superficial",
    };
  } catch {
    return base;
  }
}

function blank(): Persisted {
  return { pose: restPose(), overrides: {}, lhDay: -16, mensesDay: 2, ovDay: -11, muscleId: "RA_PU", stateId: "neutral", layers: { ...DEFAULT_LAYERS }, skinMode: "makehuman", muscleDepth: "superficial" };
}

function save(state: Persisted) {
  if (typeof window === "undefined") return;
  localStorage.setItem(
    KEY,
    JSON.stringify({
      pose: state.pose,
      overrides: state.overrides,
      lhDay: state.lhDay,
      mensesDay: state.mensesDay,
      ovDay: state.ovDay,
      muscleId: state.muscleId,
      stateId: state.stateId,
      layers: state.layers,
      layersRev: 4,
      skinMode: state.skinMode ?? "makehuman",
      muscleDepth: state.muscleDepth ?? "superficial",
    }),
  );
}

export const useModel = create<ModelState>((set, get) => ({
  ...blank(),
  ligamentMm: {},
  playing: false,
  worldRoot: { x: 0, z: 0, heading: 0, active: false },
  setWorldRoot: (worldRoot) => set({ worldRoot }),
  hydrated: false,
  hydrate: () => {
    if (get().hydrated) return;
    set({ ...load(), hydrated: true });
  },
  setPose: (id, value) => {
    const pose = { ...get().pose, [id]: value };
    set({ pose, stateId: "custom" });
    save({ ...get(), pose, stateId: "custom" });
  },
  setOverride: (id, value) => {
    const overrides = { ...get().overrides, [id]: value };
    set({ overrides });
    save({ ...get(), overrides });
  },
  setLhDay: (lhDay) => {
    set({ lhDay });
    save({ ...get(), lhDay });
  },
  setMensesDay: (mensesDay) => {
    set({ mensesDay });
    save({ ...get(), mensesDay });
  },
  setOvDay: (ovDay) => {
    set({ ovDay });
    save({ ...get(), ovDay });
  },
  setMuscle: (muscleId) => {
    set({ muscleId });
    save({ ...get(), muscleId });
  },
  applyState: (id) => {
    const spec = STATES.find((item) => item.id === id) ?? EXTRA_STATES.find((item) => item.id === id);
    if (!spec) return;
    const pose = spec.pose ? { ...restPose(), ...spec.pose } : get().pose;
    const lhDay = spec.lhDay ?? get().lhDay;
    const mensesDay = spec.mensesDay ?? get().mensesDay;
    const ovDay = spec.ovDay ?? get().ovDay;
    set({ pose, lhDay, mensesDay, ovDay, stateId: id });
    save({ ...get(), pose, lhDay, mensesDay, ovDay, stateId: id });
  },
  togglePlay: () => set({ playing: !get().playing }),
  skinMode: "makehuman",
  setSkinMode: (skinMode) => {
    set({ skinMode });
    save({ ...get(), skinMode });
  },
  muscleDepth: "superficial",
  setMuscleDepth: (muscleDepth) => {
    set({ muscleDepth });
    save({ ...get(), muscleDepth });
  },
  selectedBone: null,
  setSelectedBone: (selectedBone) => set({ selectedBone }),
  selectedOrgan: null,
  setSelectedOrgan: (selectedOrgan) => set({ selectedOrgan }),
  selectedMuscle: null,
  setSelectedMuscle: (selectedMuscle) => set({ selectedMuscle }),
  gaitPhase: null,
  setGaitPhase: (gaitPhase) => set({ gaitPhase }),
  setLayer: (id, on) => {
    const layers = { ...get().layers, [id]: on };
    set({ layers });
    save({ ...get(), layers });
  },
  setLayers: (next) => {
    const layers = { ...next };
    set({ layers });
    save({ ...get(), layers });
  },
  resetPose: () => {
    const pose = restPose();
    set({ pose, stateId: "neutral", worldRoot: { x: 0, z: 0, heading: 0, active: false } });
    save({ ...get(), pose, stateId: "neutral" });
  },
  applyPose: (partial, stateId = "custom") => {
    const pose = { ...restPose(), ...partial };
    set({ pose, stateId });
    save({ ...get(), pose, stateId });
  },
  slotValue: (id) => {
    const override = get().overrides[id];
    if (override !== undefined && override !== "") return override;
    return SLOTS.find((slot) => slot.id === id)?.value ?? "";
  },
  resolvedSlots: () =>
    SLOTS.map((slot) => {
      const override = get().overrides[slot.id];
      if (override === undefined || override === "") return slot;
      return {
        ...slot,
        value: override,
        status: "filled" as const,
        source: slot.source ? `${slot.source}; правка` : "правка",
      };
    }),
}));

export function numSlot(id: string, fallback: number): number {
  const raw = useModel.getState().slotValue(id);
  const n = Number(raw);
  return Number.isFinite(n) && raw !== "" ? n : fallback;
}
