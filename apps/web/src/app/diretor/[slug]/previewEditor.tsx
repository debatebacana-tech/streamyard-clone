"use client";

import { useCallback, useEffect, useRef, useState } from "react";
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
  selecao: "⭐ Seleção",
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
  // Undo / redo (Ctrl+Z, Ctrl+Y or Ctrl+Shift+Z) of the changes made here.
  const past = useRef<CustomSlot[][]>([]);
  const future = useRef<CustomSlot[][]>([]);
  const apply = useCallback(
    (next: CustomSlot[], from: CustomSlot[]) => {
      past.current = [...past.current, from].slice(-50);
      future.current = [];
      void patch({ layout: "custom", custom: next });
    },
    [patch],
  );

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
    apply(next, draft.custom);
  }
  function remove(i: number) {
    apply(
      slots.filter((_, j) => j !== i),
      slots,
    );
    setSelected(null);
  }

  // Keyboard while editing: Ctrl+C / Ctrl+V duplicates the selected window
  // (same size, a bit offset; a person's window takes the next in line),
  // Delete / Backspace removes it, arrows nudge it. Handled before the
  // studio's own shortcuts, which then don't fire.
  const clipboard = useRef<CustomSlot | null>(null);
  const latest = useRef({ slots, selected });
  useEffect(() => {
    latest.current = { slots, selected };
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      const { slots: all, selected: sel } = latest.current;
      const ctrl = e.ctrlKey || e.metaKey;
      const key = e.key.toLowerCase();
      let next: CustomSlot[] | null = null;
      let pick: number | null = sel;
      if (ctrl && (key === "z" || key === "y")) {
        const redo = key === "y" || e.shiftKey;
        const from = redo ? future.current : past.current;
        const to = redo ? past.current : future.current;
        const target = from.pop();
        if (!target) {
          e.preventDefault();
          e.stopImmediatePropagation();
          return;
        }
        to.push(all);
        e.preventDefault();
        e.stopImmediatePropagation();
        void patch({ layout: "custom", custom: target });
        setSelected(null);
        return;
      }
      if (ctrl && key === "c" && sel !== null && all[sel]) {
        clipboard.current = all[sel];
      } else if (ctrl && key === "v" && clipboard.current) {
        if (all.length >= 12) return;
        const c = clipboard.current;
        const person = c.source === "camera" || c.source === "screen";
        const copy: CustomSlot = {
          ...c,
          x: snap(clamp(c.x + 0.03, 0, 1 - c.w)),
          y: snap(clamp(c.y + 0.03, 0, 1 - c.h)),
          who: person ? null : c.who,
          name: person ? "" : c.name,
        };
        clipboard.current = copy;
        next = [...all, copy];
        pick = next.length - 1;
      } else if ((e.key === "Delete" || e.key === "Backspace") && sel !== null && all[sel]) {
        next = all.filter((_, j) => j !== sel);
        pick = null;
      } else if (e.key.startsWith("Arrow") && sel !== null && all[sel]) {
        const step = e.shiftKey ? 0.02 : 0.005;
        const sl = all[sel];
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        next = all.map((x, j) => (j === sel ? { ...sl, x: snap(clamp(sl.x + dx, 0, 1 - sl.w)), y: snap(clamp(sl.y + dy, 0, 1 - sl.h)) } : x));
      } else if (e.key === "Escape") {
        onDone();
      } else {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      if (next) apply(next, all);
      setSelected(pick);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [patch, onDone, apply]);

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
        <span className="text-neutral-300">
          Arraste para mover · canto colorido muda o tamanho · <b>Ctrl+C / Ctrl+V</b> duplica · <b>Delete</b> apaga · <b>Ctrl+Z</b> desfaz · setas ajustam · CORTAR leva ao ar
        </span>
        <button onPointerDown={(e) => e.stopPropagation()} onClick={onDone} className="rounded bg-[#DFFF00] px-2.5 py-1 font-bold text-black">
          Pronto
        </button>
      </div>
    </div>
  );
}
