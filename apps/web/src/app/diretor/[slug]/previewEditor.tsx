"use client";

import { useRef, useState } from "react";
import type { CustomSlot, Scene, SlotSource } from "@/lib/scene";
import { useDirector } from "./context";

// Edit the arrangement right on the PRÉVIA monitor: every window on screen
// (cameras, shared screens, chat, live table, scores, lineups, tier list)
// becomes a box to drag and resize. The first time, what is on screen is read
// as it is drawn and turned into a drawn layout; CORTAR takes it to air.

const COLORS = ["#DFFF00", "#38bdf8", "#f472b6", "#fb923c", "#a78bfa", "#34d399", "#f87171", "#facc15", "#94a3b8"];
const snap = (v: number) => Math.round(v * 200) / 200;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

const PANEL_LABEL: Partial<Record<SlotSource, string>> = {
  chat: "💬 Chat",
  tabela: "🏆 Classificação",
  placares: "⚽ Placares",
  tier: "📊 Tier list",
  "escalacao-casa": "📋 Escalação mandante",
  "escalacao-fora": "📋 Escalação visitante",
};

type Drag = { index: number; mode: "move" | "resize"; startX: number; startY: number; slot: CustomSlot };

// What the preview shows right now, as windows (fractions of the 16:9 frame).
export function readArrangement(monitor: HTMLElement): { slots: CustomSlot[]; hadChat: boolean } | null {
  const canvas = monitor.querySelector<HTMLElement>("[data-canvas]");
  if (!canvas) return null;
  const frame = canvas.getBoundingClientRect();
  if (!frame.width || !frame.height) return null;
  const slots: CustomSlot[] = [];
  const seen = new Set<string>();
  let hadChat = false;
  for (const el of canvas.querySelectorAll<HTMLElement>("[data-who], [data-panel]")) {
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) continue;
    const panel = el.dataset.panel as SlotSource | undefined;
    const source: SlotSource = panel ?? (el.dataset.src === "screen" ? "screen" : "camera");
    const key = panel ?? `${el.dataset.who}|${source}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (panel === "chat") hadChat = true;
    const w = clamp(r.width / frame.width, 0.05, 1);
    const h = clamp(r.height / frame.height, 0.05, 1);
    slots.push({
      x: snap(clamp((r.left - frame.left) / frame.width, 0, 1 - w)),
      y: snap(clamp((r.top - frame.top) / frame.height, 0, 1 - h)),
      w: snap(w),
      h: snap(h),
      who: panel ? null : (el.dataset.who ?? null),
      name: panel ? "" : (el.dataset.name ?? ""),
      source,
    });
  }
  return slots.length ? { slots: slots.slice(0, 12), hadChat } : null;
}

export function PreviewLayoutEditor({ onDone }: { onDone: () => void }) {
  const { scenes, patch } = useDirector();
  const draft: Scene = scenes.draft;
  const frame = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const [moving, setMoving] = useState<CustomSlot[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const slots = moving ?? draft.custom;

  function onPointerDown(e: React.PointerEvent, index: number, mode: Drag["mode"]) {
    e.preventDefault();
    e.stopPropagation();
    setSelected(index);
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { index, mode, startX: e.clientX, startY: e.clientY, slot: slots[index] };
    setMoving(slots);
  }
  function onPointerMove(e: React.PointerEvent) {
    const d = drag.current;
    const box = frame.current?.getBoundingClientRect();
    if (!d || !box) return;
    const dx = (e.clientX - d.startX) / box.width;
    const dy = (e.clientY - d.startY) / box.height;
    const s = d.slot;
    const next =
      d.mode === "move"
        ? { ...s, x: snap(clamp(s.x + dx, 0, 1 - s.w)), y: snap(clamp(s.y + dy, 0, 1 - s.h)) }
        : { ...s, w: snap(clamp(s.w + dx, 0.06, 1 - s.x)), h: snap(clamp(s.h + dy, 0.06, 1 - s.y)) };
    setMoving((all) => (all ?? slots).map((x, j) => (j === d.index ? next : x)));
  }
  function onPointerUp() {
    if (!drag.current) return;
    drag.current = null;
    const next = moving ?? slots;
    setMoving(null);
    void patch({ layout: "custom", custom: next });
  }
  function remove(i: number) {
    void patch({ layout: "custom", custom: slots.filter((_, j) => j !== i) });
    setSelected(null);
  }

  const label = (s: CustomSlot) => PANEL_LABEL[s.source] ?? `${s.name || "Próximo da fila"}${s.source === "screen" ? " · tela" : ""}`;

  return (
    <div
      ref={frame}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      className="absolute inset-0 z-[90] touch-none bg-black/25 select-none"
      onPointerDown={() => setSelected(null)}
    >
      {slots.map((s, i) => (
        <div
          key={i}
          onPointerDown={(e) => onPointerDown(e, i, "move")}
          className={`absolute flex cursor-move items-start justify-start rounded-md border-2 ${selected === i ? "ring-2 ring-white" : ""}`}
          style={{
            left: `${s.x * 100}%`,
            top: `${s.y * 100}%`,
            width: `${s.w * 100}%`,
            height: `${s.h * 100}%`,
            zIndex: i + 1,
            borderColor: COLORS[i % COLORS.length],
            background: `${COLORS[i % COLORS.length]}22`,
          }}
        >
          <span className="pointer-events-none m-1 max-w-[95%] truncate rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-bold text-white">{label(s)}</span>
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => remove(i)}
            className="absolute top-1 right-1 rounded bg-black/70 px-1.5 text-[11px] text-white hover:bg-red-700"
            title="Tirar este quadro da cena"
          >
            ✕
          </button>
          <span
            onPointerDown={(e) => onPointerDown(e, i, "resize")}
            className="absolute right-0 bottom-0 h-5 w-5 cursor-se-resize rounded-tl"
            style={{ background: COLORS[i % COLORS.length] }}
            title="Arraste para mudar o tamanho"
          />
        </div>
      ))}
      <div className="absolute bottom-2 left-1/2 z-[100] flex -translate-x-1/2 items-center gap-2 rounded-lg bg-black/85 px-3 py-1.5 text-xs text-white">
        <span className="text-neutral-300">Arraste para mover · canto colorido muda o tamanho · CORTAR leva ao ar</span>
        <button onPointerDown={(e) => e.stopPropagation()} onClick={onDone} className="rounded bg-[#DFFF00] px-2.5 py-1 font-bold text-black">
          Pronto
        </button>
      </div>
    </div>
  );
}
