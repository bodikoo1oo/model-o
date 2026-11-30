import { useEffect, useMemo, useRef, useState } from "react";
import { VIEW_PRESETS, matchPreset, presetLayers } from "@/model/view-look";
import { createFileRoute } from "@tanstack/react-router";
import { MannequinView } from "@/components/MannequinView";
import { DEFAULT_MASS_KG, DEFAULT_STATURE_MM,
  KNEE_LIGAMENTS,
  MUSCLE_PHYS,
  ROUND_LIGAMENT_MM,
  SEGMENTS,
  flexTorqueNm,
  inertiaAboutCom,
  statureScale,
  tendonForceN,
} from "@/model/body";
import { HORMONE_DAY_MAX, HORMONE_DAY_MIN, JOINTS, SLOTS, STATES, endometriumOn, nearestHormone, type Slot } from "@/model/catalog";
import { EXTRA_LIGAMENTS } from "@/model/extra-ligaments";
import { EXTRA_STATES } from "@/model/extra-states";
import { GRAPH_EDGES, GRAPH_NODES, GRAPH_SUMMARY } from "@/model/structure-graph";
import { getState, stepGait } from "@/model/biomech";
import { createWalker, scaleHabitual, type Walker, type WalkerSnapshot } from "@/model/gait";
import { LIMB_MUSCLES } from "@/model/limb-muscles";
import { numSlot, useModel } from "@/model/store";

export const Route = createFileRoute("/")({ component: Home });

type Tab = "states" | "graph" | "slots" | "joints" | "physics" | "cycle";

function Home() {
  const hydrate = useModel((s) => s.hydrate);
  const pose = useModel((s) => s.pose);
  const setPose = useModel((s) => s.setPose);
  const overrides = useModel((s) => s.overrides);
  const setOverride = useModel((s) => s.setOverride);
  const lhDay = useModel((s) => s.lhDay);
  const mensesDay = useModel((s) => s.mensesDay);
  const ovDay = useModel((s) => s.ovDay);
  const setLhDay = useModel((s) => s.setLhDay);
  const setMensesDay = useModel((s) => s.setMensesDay);
  const setOvDay = useModel((s) => s.setOvDay);
  const layers = useModel((s) => s.layers);
  const setLayer = useModel((s) => s.setLayer);
  const setLayers = useModel((s) => s.setLayers);
  const activePreset = matchPreset(layers);
  const skinMode = useModel((s) => s.skinMode);
  const setSkinMode = useModel((s) => s.setSkinMode);
  const muscleDepth = useModel((s) => s.muscleDepth);
  const setMuscleDepth = useModel((s) => s.setMuscleDepth);
  const selectedBone = useModel((s) => s.selectedBone);
  const selectedOrgan = useModel((s) => s.selectedOrgan);
  const selectedMuscle = useModel((s) => s.selectedMuscle);
  const applyState = useModel((s) => s.applyState);
  const resetPose = useModel((s) => s.resetPose);
  const stateId = useModel((s) => s.stateId);
  const playing = useModel((s) => s.playing);
  const togglePlay = useModel((s) => s.togglePlay);
  const muscleId = useModel((s) => s.muscleId);
  const setMuscle = useModel((s) => s.setMuscle);
  const sceneKey = useModel((s) => `${s.hydrated}:${s.skinMode}:${JSON.stringify(s.overrides)}`);
  const [tab, setTab] = useState<Tab>("states");
  const [group, setGroup] = useState("Усі");
  const [walking, setWalking] = useState(false);
  const [walkSpeed, setWalkSpeed] = useState<number | "habit">("habit");
  const [walkTurn, setWalkTurn] = useState(0);
  const [walkSnap, setWalkSnap] = useState<WalkerSnapshot | null>(null);
  const [walkHalt, setWalkHalt] = useState(false);
  const [anatomyFull, setAnatomyFull] = useState(false);
  const walkerRef = useRef<Walker | null>(null);
  const walkInputRef = useRef({ walkSpeed, walkTurn, walkHalt });
  walkInputRef.current = { walkSpeed, walkTurn, walkHalt };

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (walking) return;
    if (!playing) return;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const periodS = 1.2;
      const step = stepGait((now - start) / 1000, { periodS });
      useModel.getState().applyPose(step.pose, `gait_${step.phase}`);
      useModel.getState().setGaitPhase(step.cycleT / periodS);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [playing, walking]);

  useEffect(() => {
    if (!walking) {
      walkerRef.current = null;
      setWalkSnap(null);
      useModel.getState().setGaitPhase(null);
      return;
    }
    const walker = createWalker({ statureMm, massKg: massKgBody });
    walkerRef.current = walker;
    useModel.getState().setWorldRoot({ x: 0, z: 0, heading: 0, active: true });
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;
      const inp = walkInputRef.current;
      const speed = inp.walkHalt ? 0 : inp.walkSpeed === "habit" ? undefined : inp.walkSpeed;
      const snap = walker.step(dt, { speed, turnRate: inp.walkTurn });
      useModel.getState().applyPose(snap.pose, snap.mode === "stand" ? "neutral" : "gait_walk");
      useModel.getState().setGaitPhase(snap.mode === "stand" ? null : snap.phase);
      useModel.getState().setWorldRoot({ x: snap.com.x, z: snap.com.z, heading: snap.heading, active: true });
      setWalkSnap(snap);
      raf = window.requestAnimationFrame(tick);
    };
    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
    // stature/mass are read once when walking starts; speed/turn go through the ref
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [walking]);

  const slots = useMemo<Slot[]>(
    () =>
      SLOTS.map((slot) => {
        const override = overrides[slot.id];
        if (!override) return slot;
        return { ...slot, value: override, status: "filled" as const, source: slot.source ? `${slot.source}; правка` : "правка" };
      }),
    [overrides],
  );
  const groups = useMemo(() => ["Усі", ...new Set(slots.map((slot) => slot.group))], [slots]);
  const visible = slots.filter((slot) => group === "Усі" || slot.group === group);
  const empty = slots.filter((slot) => slot.status === "empty").length;
  const hormone = nearestHormone(lhDay);
  const lining = endometriumOn(mensesDay);
  const statureMm = numSlot("stature_mm", DEFAULT_STATURE_MM);
  const massKgBody = numSlot("body_mass_kg", DEFAULT_MASS_KG);
  const snapshot = useMemo(
    () => getState(pose, { statureMm, massKg: massKgBody }),
    // overrides change slot-driven stature/mass
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [pose, statureMm, massKgBody, overrides],
  );

  return (
    <main className={anatomyFull ? "flex h-dvh flex-col overflow-hidden bg-bg" : "mx-auto flex min-h-screen max-w-6xl flex-col gap-4 p-4 md:p-6"}>
      <header className={anatomyFull ? "hidden" : "flex flex-wrap items-end justify-between gap-3"}>
        <div>
          <p className="font-mono text-xs tracking-widest text-primary">MANN-K</p>
          <h1 className="text-2xl font-medium">Манекен</h1>
          <p className="max-w-xl text-sm text-muted">
            За замовчуванням — сітка MakeHuman (CC0), підігнана до зросту й обхватів ANSUR II. Циліндр інерції, кістки й органи вмикаються окремо і не замінюють форму.
          </p>
        </div>
        <p className="font-mono text-sm text-warn">
          порожніх слотів: {empty}
        </p>
      </header>

      <div className={anatomyFull ? "flex min-h-0 flex-1 flex-col" : "grid gap-4 lg:grid-cols-[minmax(0,1.2fr)_minmax(18rem,0.8fr)]"}>
        <section className={`overflow-hidden rounded-xl border border-border bg-surface ${anatomyFull ? "flex min-h-0 flex-1 flex-col" : ""}`}>
          <div className="flex items-center justify-between gap-3 border-b border-border px-4 py-2">
            <p className="text-sm">Шкіра фігури</p>
            <p className={`font-mono text-xs ${
              walkSnap
                ? walkSnap.dynamicallyBalanced
                  ? "text-primary"
                  : "text-warn"
                : snapshot.balanced
                  ? "text-primary"
                  : "text-warn"
            }`}>
              {walkSnap
                ? walkSnap.dynamicallyBalanced
                  ? `динамічна рівновага · CP запас ${(walkSnap.supportWorld.marginM * 100).toFixed(1)} см · ${walkSnap.speedMps.toFixed(2)} м/с`
                  : `CP поза опорою · ${(walkSnap.supportWorld.marginM * 100).toFixed(1)} см`
                : snapshot.balanced
                  ? `рівновага · запас ${(snapshot.support.marginM * 100).toFixed(1)} см`
                  : snapshot.support.contactingFeet.length === 0
                    ? "немає опори"
                    : `поза опорою · ${(snapshot.support.marginM * 100).toFixed(1)} см`}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1 border-b border-border px-3 py-2" aria-label="Вигляд">
            <span className="mr-1 text-xs text-muted">Вигляд</span>
            {VIEW_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                title={preset.title}
                aria-pressed={activePreset === preset.id}
                className={`min-h-11 rounded-md px-3 text-sm ${activePreset === preset.id ? "bg-primary text-primary-ink" : "border border-border text-muted"}`}
                onClick={() => setLayers(presetLayers(preset.id))}
              >
                {preset.uk}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-1 border-b border-border px-3 py-2">
            {(
              [
                ["skin", "Оболонка"],
                ["envelope", "Циліндр I"],
                ["bones", "Кістки"],
                ["muscles", "М'язи"],
                ["cartilage", "Хрящі"],
                ["fat", "Жир і молочні залози"],
                ["organs", "Органи"],
                ["com", "Центри мас"],
                ["links", "Зв'язки"],
                ["ligaments", "Зв'язки коліна"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`min-h-11 rounded-md px-3 text-sm ${layers[id] ? "bg-primary text-primary-ink" : "text-muted"}`}
                onClick={() => setLayer(id, !layers[id])}
                title={id === "fat"
                  ? "Офіційний жир і молочні залози (HRA) та підшкірний жир (розрахунковий) — не атласна тканина, товщина за цитованою жіночою SAT"
                  : undefined}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              className={`min-h-11 rounded-md px-3 text-sm ${skinMode === "procedural" ? "bg-primary text-primary-ink" : "text-muted"}`}
              onClick={() => setSkinMode(skinMode === "procedural" ? "makehuman" : "procedural")}
              title="Перемкнути на процедурну оболонку (об’єм з обхватів) або сітку MakeHuman"
            >
              {skinMode === "procedural" ? "Процедурна оболонка" : "Сітка MakeHuman"}
            </button>
            <button
              type="button"
              className={`min-h-11 rounded-md px-3 text-sm ${muscleDepth === "superficial" ? "bg-primary text-primary-ink" : "text-muted"}`}
              onClick={() => setMuscleDepth(muscleDepth === "superficial" ? "all" : "superficial")}
              title="Поверхневий розтин як у OpenStax 1105, або всі запаковані шари (включно з platysma і глибокими м'язами)"
            >
              {muscleDepth === "superficial" ? "Поверхневі" : "Усі шари"}
            </button>
            <button
              type="button"
              className={`min-h-11 rounded-md px-3 text-sm ${anatomyFull ? "bg-primary text-primary-ink" : "text-muted"}`}
              onClick={() => setAnatomyFull((v) => !v)}
              title="Розгорнути фігуру на весь екран для огляду анатомії"
            >
              {anatomyFull ? "Закрити кадр" : "Повний кадр"}
            </button>
          </div>
          {(layers.bones || layers.organs || layers.muscles || layers.cartilage) && (
            <p className="border-b border-border px-4 py-2 text-xs text-muted">
              {selectedMuscle
                ? `${selectedMuscle.uk} · ${selectedMuscle.latin}`
                : selectedOrgan
                ? `${selectedOrgan.uk} · ${selectedOrgan.latin}`
                : selectedBone
                  ? `${selectedBone.uk} · ${selectedBone.latin}`
                  : "Натисніть м'яз, кістку або орган, щоб побачити українську та латинську назву."}
            </p>
          )}
          <p className={anatomyFull ? "hidden" : "px-3 pb-2 text-xs text-muted"}>
            {[...STATES, ...EXTRA_STATES].find((item) => item.id === stateId)?.note ?? "Кут змінено вручну, це вже не іменований стан."}
          </p>
          <div className={anatomyFull ? "min-h-0 flex-1" : "h-[42vh] min-h-72 lg:h-[70vh]"}>
            <MannequinView key={sceneKey} />
          </div>
          <p className={anatomyFull ? "hidden" : "border-t border-border px-4 py-2 text-xs text-muted"}>
            Рука виходить з-під плеча, не з його середини.
          </p>
        </section>

        <section className={`flex min-h-0 flex-col rounded-xl border border-border bg-surface ${anatomyFull ? "hidden" : ""}`}>
          <div className="flex gap-1 border-b border-border p-2">
            {(
              [
                ["states", "Стани"],
                ["graph", "Граф"],
                ["slots", "Слоти"],
                ["joints", "Суглоби"],
                ["physics", "Фізика"],
                ["cycle", "Цикл"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`min-h-11 flex-1 rounded-md px-2 text-sm ${tab === id ? "bg-primary text-primary-ink" : "text-muted"}`}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "states" && (
              <StatesPanel
                stateId={stateId}
                playing={playing}
                onPlay={togglePlay}
                onState={applyState}
                walking={walking}
                onWalk={() => {
                  if (!walking) {
                    if (playing) togglePlay();
                    setWalkHalt(false);
                    setWalking(true);
                    return;
                  }
                  if (walkSnap && (walkSnap.mode === "walk" || walkSnap.mode === "initiate")) {
                    setWalkHalt(true);
                    return;
                  }
                  setWalking(false);
                }}
                walkSpeed={walkSpeed}
                onWalkSpeed={setWalkSpeed}
                walkTurn={walkTurn}
                onWalkTurn={setWalkTurn}
                walkSnap={walkSnap}
                statureMm={statureMm}
              />
            )}
          {tab === "graph" && <GraphPanel stateId={stateId} />}

          {tab === "slots" && (
            <div className="flex flex-col gap-3 p-3">
              <div className="flex flex-wrap gap-1">
                {groups.map((name) => (
                  <button
                    key={name}
                    type="button"
                    className={`min-h-11 rounded-md px-3 text-sm ${group === name ? "bg-surface-2 text-fg" : "text-muted"}`}
                    onClick={() => setGroup(name)}
                  >
                    {name}
                  </button>
                ))}
              </div>
              <ul className="flex max-h-[58vh] flex-col gap-2 overflow-auto pr-1">
                {visible.map((slot) => (
                  <li key={slot.id} className="rounded-md border border-border bg-bg px-3 py-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <p className="text-sm">{slot.label}</p>
                      <span
                        className={`font-mono text-xs ${slot.status === "empty" ? "text-warn" : slot.status === "partial" ? "text-muted" : "text-primary"}`}
                      >
                        {slot.status === "empty" ? "порожньо" : slot.status === "partial" ? "частково" : "є"}
                      </span>
                    </div>
                    <label className="mt-2 flex items-center gap-2 text-sm">
                      <input
                        className="min-h-11 w-full rounded-md border border-border bg-surface px-2 font-mono"
                        value={slot.value}
                        placeholder="немає числа"
                        inputMode="decimal"
                        onChange={(event) => setOverride(slot.id, event.target.value)}
                      />
                      <span className="w-8 shrink-0 text-muted">{slot.unit}</span>
                    </label>
                    {(slot.source || slot.note) && (
                      <p className="mt-1 text-xs text-muted">
                        {slot.source}
                        {slot.source && slot.note ? " · " : ""}
                        {slot.note}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {tab === "joints" && (
            <ul className="flex max-h-[70vh] flex-col gap-3 overflow-auto p-3">
              {JOINTS.map((joint) => (
                <li key={joint.id}>
                  <div className="flex justify-between text-sm">
                    <span>{joint.label}</span>
                    <span className="font-mono text-primary">{Math.round(pose[joint.id] ?? joint.rest)}°</span>
                  </div>
                  <input
                    className="mt-1 h-11 w-full accent-primary"
                    type="range"
                    min={joint.min}
                    max={joint.max}
                    value={pose[joint.id] ?? joint.rest}
                    onChange={(event) => setPose(joint.id, Number(event.target.value))}
                  />
                  <p className="font-mono text-xs text-muted">
                    {joint.min} … {joint.max}
                  </p>
                </li>
              ))}
            </ul>
          )}

          {tab === "physics" && <PhysicsPanel muscleId={muscleId} onMuscle={setMuscle} />}

          {tab === "cycle" && (
            <div className="flex flex-col gap-4 p-3 text-sm">
              <label className="block">
                <span className="flex justify-between">
                  День відносно піку LH
                  <span className="font-mono text-primary">{lhDay}</span>
                </span>
                <input
                  className="mt-1 h-11 w-full accent-primary"
                  type="range"
                  min={HORMONE_DAY_MIN}
                  max={HORMONE_DAY_MAX}
                  value={lhDay}
                  onChange={(event) => setLhDay(Number(event.target.value))}
                />
              </label>
              <dl className="grid grid-cols-2 gap-2 font-mono text-xs">
                <div className="rounded-md bg-bg p-2">E2 {hormone.oestr} pmol/L</div>
                <div className="rounded-md bg-bg p-2">P4 {hormone.prog} ng/mL</div>
                <div className="rounded-md bg-bg p-2">LH {hormone.lh}</div>
                <div className="rounded-md bg-bg p-2">FSH {hormone.fsh}</div>
              </dl>
              <p className="text-xs text-muted">
                Денне середнє, день {hormone.day} відносно піку LH (n={hormone.nLh} для LH). Не інтерполяція. Після дня +11 дві когорти розходяться — див. примітку в джерелі.
              </p>
              <label className="block">
                <span className="flex justify-between">
                  День місячних
                  <span className="font-mono text-primary">{mensesDay}</span>
                </span>
                <input
                  className="mt-1 h-11 w-full accent-primary"
                  type="range"
                  min={1}
                  max={30}
                  value={mensesDay}
                  onChange={(event) => setMensesDay(Number(event.target.value))}
                />
              </label>
              <p>
                Ендометрій, медіана:{" "}
                <span className="font-mono text-primary">
                  {lining ? `${lining.median} мм (n=${lining.n}, дні ${lining.from}–${lining.to})` : "немає біна"}
                </span>
              </p>
              <p className="text-xs text-muted">
                Два годинники не зведені. Зсув пік LH → овуляція досі припущення 24–36 год.
              </p>
              <label className="block">
                <span className="flex justify-between">
                  День до овуляції, фолікул
                  <span className="font-mono text-primary">{ovDay}</span>
                </span>
                <input
                  className="mt-1 h-11 w-full accent-primary"
                  type="range"
                  min={-11}
                  max={0}
                  value={ovDay}
                  onChange={(event) => setOvDay(Number(event.target.value))}
                />
              </label>
              <p className="text-xs text-muted">
                Діаметр фолікула — окремий ряд, день 0 це день до овуляції, не пік LH.
              </p>
            </div>
          )}
        </section>
      </div>
    </main>
  );
}

function GraphPanel({ stateId }: { stateId: string }) {
  const kinds = ["segment", "muscle", "organ", "ligament", "joint", "state"] as const;
  const labels: Record<(typeof kinds)[number], string> = {
    segment: "сегменти",
    muscle: "м’язи",
    organ: "органи",
    ligament: "зв’язки",
    joint: "суглоби",
    state: "стани",
  };
  const touched = GRAPH_EDGES.filter((edge) => edge.from === stateId || edge.to === stateId);
  return (
    <div className="flex max-h-[70vh] flex-col gap-3 overflow-auto p-3 text-sm">
      <p>{GRAPH_SUMMARY}</p>
      <ul className="flex flex-col gap-1 font-mono text-xs">
        {kinds.map((kind) => (
          <li key={kind} className="flex justify-between rounded-md bg-bg px-2 py-1">
            <span>{labels[kind]}</span>
            <span>{GRAPH_NODES.filter((node) => node.kind === kind).length}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">Ребра вибраного стану. Нові стани з другого агента в цей граф ще не ввійшли.</p>
      <ul className="flex flex-col gap-1 text-xs">
        {touched.length === 0 && <li className="text-muted">Для цього стану ребер немає.</li>}
        {touched.map((edge) => (
          <li key={`${edge.from}-${edge.to}-${edge.via}`} className="rounded-md bg-bg px-2 py-1 font-mono">
            {edge.from} → {edge.to}
            <span className="text-muted"> · {edge.via}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StatesPanel({
  stateId,
  playing,
  onPlay,
  onState,
  walking,
  onWalk,
  walkSpeed,
  onWalkSpeed,
  walkTurn,
  onWalkTurn,
  walkSnap,
  statureMm,
}: {
  stateId: string;
  playing: boolean;
  onPlay: () => void;
  onState: (id: string) => void;
  walking: boolean;
  onWalk: () => void;
  walkSpeed: number | "habit";
  onWalkSpeed: (v: number | "habit") => void;
  walkTurn: number;
  onWalkTurn: (v: number) => void;
  walkSnap: WalkerSnapshot | null;
  statureMm: number;
}) {
  const ligamentMm = useModel((s) => s.ligamentMm);
  const allStates = [...STATES, ...EXTRA_STATES];
  const groups = [
    ["Поза", allStates.filter((item) => item.kind !== "cycle" && !item.id.startsWith("gait"))],
    ["Хода", allStates.filter((item) => item.id.startsWith("gait"))],
    ["Цикл", allStates.filter((item) => item.kind === "cycle")],
  ] as const;
  const drawn = new Set(["ATFL", "CFL"]);
  const rows = [
    ...KNEE_LIGAMENTS.map((item) => ({ id: item.id, label: item.label, rest: item.lengthMm, note: item.note })),
    ...EXTRA_LIGAMENTS.filter((item) => drawn.has(item.id)).map((item) => ({ id: item.id, label: item.label, rest: item.lengthMm, note: item.n })),
    { id: "round", label: "Кругла зв’язка", rest: ROUND_LIGAMENT_MM, note: "труп, n=8; напрям не зі знімка" },
  ];
  const tableOnly = EXTRA_LIGAMENTS.filter((item) => !drawn.has(item.id));
  return (
    <div className="flex max-h-[70vh] flex-col gap-3 overflow-auto p-3 text-sm">
      <div className="flex flex-wrap gap-1">
        <button type="button" className={`min-h-11 rounded-md px-3 text-sm font-medium ${playing && !walking ? "bg-primary text-primary-ink" : "bg-bg text-muted"}`} onClick={onPlay} disabled={walking}>
          {playing && !walking ? "Зупинити ходу" : "Грати ключі ходи"}
        </button>
        <button type="button" className={`min-h-11 rounded-md px-3 text-sm font-medium ${walking ? "bg-primary text-primary-ink" : "bg-bg text-muted"}`} onClick={onWalk}>
          {!walking
            ? "Йти контролером"
            : walkSnap?.mode === "stop"
              ? "Зупиняється…"
              : walkSnap?.mode === "stand"
                ? "Вимкнути контролер"
                : "Зупинитись"}
        </button>
        <button type="button" className="min-h-11 rounded-md bg-bg px-3 text-sm text-muted" onClick={() => useModel.getState().resetPose()}>
          Скинути позу
        </button>
      </div>
      {walking && (
        <div className="flex flex-col gap-2 rounded-md border border-border bg-bg px-3 py-2 text-xs text-muted">
          <p>
            Звичайна швидкість {scaleHabitual(statureMm).speedMps.toFixed(2)} м/с (DP69K11, масштабовано до зросту).
            {walkSnap
              ? ` ${{ stand: "стоячи", initiate: "розгін (APA)", walk: "хода", stop: "зупинка" }[walkSnap.mode]} · ЦМ ${walkSnap.com.x.toFixed(2)}, ${walkSnap.com.z.toFixed(2)} м · CP ${walkSnap.capturePoint.x.toFixed(2)}, ${walkSnap.capturePoint.z.toFixed(2)} м · курс ${((walkSnap.heading * 180) / Math.PI).toFixed(0)}°.`
              : ""}
          </p>
          <label className="flex items-center gap-2">
            <span className="w-20">Швидкість</span>
            <input
              type="range"
              min={0}
              max={1.6}
              step={0.05}
              value={walkSpeed === "habit" ? scaleHabitual(statureMm).speedMps : walkSpeed}
              onChange={(e) => onWalkSpeed(Number(e.target.value))}
            />
            <span className="font-mono">{(walkSpeed === "habit" ? scaleHabitual(statureMm).speedMps : walkSpeed).toFixed(2)} м/с</span>
          </label>
          <label className="flex items-center gap-2">
            <span className="w-20">Поворот</span>
            <input type="range" min={-1} max={1} step={0.05} value={walkTurn} onChange={(e) => onWalkTurn(Number(e.target.value))} />
            <span className="font-mono">{walkTurn.toFixed(2)} рад/с</span>
          </label>
        </div>
      )}
      {groups.map(([name, items]) => (
        <div key={name}>
          <p className="mb-1 text-xs text-muted">{name}</p>
          <div className="flex flex-wrap gap-1">
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`min-h-11 rounded-md px-3 text-sm ${stateId === item.id ? "bg-primary font-medium text-primary-ink" : "bg-bg text-muted"}`}
                onClick={() => onState(item.id)}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>
      ))}
      <p className="text-xs text-muted">{allStates.find((item) => item.id === stateId)?.note}</p>
      <ul className="flex flex-col gap-1 font-mono text-xs">
        {rows.map((row) => {
          const now = ligamentMm[row.id];
          const delta = now ? now - row.rest : 0;
          return (
            <li key={row.id} className="rounded-md bg-bg px-2 py-1">
              <span className="flex justify-between">
                <span>{row.label}</span>
                <span>
                  {now ? now.toFixed(1) : "—"} / {row.rest} мм
                </span>
              </span>
              <span className="text-muted">
                {now ? `пряма ${delta >= 0 ? "+" : ""}${delta.toFixed(1)} мм, це не виміряна деформація` : row.note}
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted">Є довжина, але на фігуру не ставив: точок кріплення в таблиці немає.</p>
      <ul className="flex flex-col gap-1 font-mono text-xs text-muted">
        {tableOnly.map((item) => (
          <li key={item.id}>
            {item.label}: {item.lengthMm} мм · {item.n}
            {item.stiffnessNperMm != null ? ` · k ${item.stiffnessNperMm} Н/мм` : ""}
          </li>
        ))}
      </ul>
    </div>
  );
}

function PhysicsPanel({ muscleId, onMuscle }: { muscleId: string; onMuscle: (id: string) => void }) {
  useModel((s) => s.overrides);
  const pose = useModel((s) => s.pose);
  const massKg = numSlot("body_mass_kg", DEFAULT_MASS_KG);
  const statureMm = numSlot("stature_mm", DEFAULT_STATURE_MM);
  const scale = statureScale(statureMm);
  const snapshot = getState(pose, { statureMm, massKg });
  const muscle = MUSCLE_PHYS.find((item) => item.id === muscleId) ?? MUSCLE_PHYS[0];
  const force = tendonForceN(muscle);
  const focusTorques = snapshot.joints.filter((joint) =>
    /^(lumbar_flex|thoracic_flex|hip_flex_|knee_flex_|ankle_|shoulder_flex_)/.test(joint.id),
  );

  return (
    <div className="flex max-h-[70vh] flex-col gap-3 overflow-auto p-3 text-sm">
      <p className="text-xs text-muted">
        I = m k² відносно центра мас. k — радіус інерції de Leva (сагітальний / поперечний / поздовжній), не обхват. Довжина на сцені = таблиця × зріст/1735.
      </p>
      <ul className="flex flex-col gap-1 font-mono text-xs">
        {SEGMENTS.map((seg) => {
          const lengthM = (numSlot(seg.slot, seg.lengthMm) * scale) / 1000;
          const mass = (seg.massPct / 100) * massKg;
          const sag = inertiaAboutCom(lengthM, mass, seg.rSag);
          const trans = inertiaAboutCom(lengthM, mass, seg.rTrans);
          const long = inertiaAboutCom(lengthM, mass, seg.rLong);
          return (
            <li key={seg.id} className="rounded-md bg-bg px-2 py-1">
              <span className="flex justify-between">
                <span>{seg.label}</span>
                <span>{mass.toFixed(2)} кг</span>
              </span>
              <span className="text-muted">
                I {sag.toFixed(3)} / {trans.toFixed(3)} / {long.toFixed(3)} кг·м²
              </span>
            </li>
          );
        })}
      </ul>
      <p className="text-xs text-muted">
        Моменти сили ваги відносно осі суглоба, з поточної пози. Доповнюють, а не замінюють, таблицю пучків тулуба нижче (та не перераховується з пози). ЦМ на висоті {(snapshot.com.y * 100).toFixed(1)} см.
      </p>
      <ul className="flex flex-col gap-1 font-mono text-xs">
        {focusTorques.map((joint) => (
          <li key={joint.id} className="flex justify-between rounded-md bg-bg px-2 py-1">
            <span>{joint.label}</span>
            <span className="text-primary">{joint.gravityTorqueNm.toFixed(2)} Н·м</span>
          </li>
        ))}
      </ul>
      <label className="block">
        <span>Пучок тулуба</span>
        <select
          className="mt-1 min-h-11 w-full rounded-md border border-border bg-bg px-2"
          value={muscle.id}
          onChange={(event) => onMuscle(event.target.value)}
        >
          {MUSCLE_PHYS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <p className="font-mono text-xs">
        F0 {muscle.f0} Н · Lopt {muscle.lopt} мм · пір’я {muscle.penn}°
        <br />
        F сухожилля {force.toFixed(1)} Н = F0·cos(пір’я), a=1, один бік
      </p>
      <ul className="flex flex-col gap-1 font-mono text-xs">
        {muscle.arms.map((arm) => (
          <li key={arm.level} className="flex justify-between rounded-md bg-bg px-2 py-1">
            <span>
              {arm.level} · {arm.flexMm} мм
            </span>
            <span className="text-primary">{flexTorqueNm(muscle, arm.level)?.toFixed(2)} Н·м</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">
        Плече зі статичної таблиці рівнів L3, T12, J1, J2. Повзунки пози його не перераховують. Додатне плече — згинач. Лінія пучка на схемі підсвічена.
      </p>
      <p className="text-xs text-muted">М’язи кінцівок: довжини й PCSA з каталогу, без вигаданих ліній шляху.</p>
      <ul className="flex max-h-64 flex-col gap-1 overflow-auto font-mono text-xs">
        {LIMB_MUSCLES.map((item) => (
          <li key={item.id} className="rounded-md bg-bg px-2 py-1">
            <span className="flex justify-between gap-2">
              <span>{item.label}</span>
              <span className="text-muted">{item.region === "lower" ? "нога" : "рука"}</span>
            </span>
            <span className="text-muted">
              {item.lengthMm != null ? `L ${item.lengthMm} мм` : "L —"}
              {item.pcsaCm2 != null ? ` · PCSA ${item.pcsaCm2} см²` : ""}
              {item.volumeMl != null ? ` · V ${item.volumeMl} мл` : ""}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
