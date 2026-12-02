"use client";

import type { CSSProperties } from "react";
import { FORMATIONS, SELECAO_GROUPS, type ProgramBranding, type Selecao, type SelecaoPlayer } from "@/lib/scene";
import { BrandHeader, Corners, LIME } from "./BoardScreen";
import { CONDENSED, DISPLAY } from "./showStyle";

// "Seleção": the team of the season built live. A vertical pitch in the chosen
// formation (each spot shows the picked player's crest and name, or the open
// position), and beside it the candidates of the line being voted now.

export const SELECAO_W = 560;

type Rect = { left: number; top: number; width: number; height: number; zIndex?: number };

// The player's photo (round) with the club crest on its corner, or just the crest.
function Face({ p, size }: { p: SelecaoPlayer; size: number }) {
  if (!p.photo) return <Badge logo={p.logo} size={size} />;
  return (
    <span className="relative inline-block" style={{ width: size, height: size }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={p.photo} alt="" className="h-full w-full rounded-full object-cover" style={{ border: `3px solid ${LIME}` }} />
      {p.logo && (
        <span className="absolute -right-1 -bottom-1 rounded-full bg-black/70 p-0.5">
          <Badge logo={p.logo} size={Math.round(size * 0.42)} />
        </span>
      )}
    </span>
  );
}

function Badge({ logo, size }: { logo: string | null; size: number }) {
  return logo ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logo} alt="" style={{ width: size, height: size }} className="object-contain drop-shadow-[0_3px_6px_rgba(0,0,0,0.6)]" />
  ) : (
    <span style={{ width: size * 0.8, height: size * 0.8 }} className="rounded-full bg-neutral-700" />
  );
}

// The pitch (vertical, own goal at the bottom) with the formation's spots.
function Pitch({ sel, width, height }: { sel: Selecao; width: number; height: number }) {
  const spots = FORMATIONS[sel.formation];
  const line = "rgba(255,255,255,0.55)";
  // A box wider than tall gets the pitch lying down (own goal on the left).
  const lying = width > height * 1.1;
  const long = lying ? width : height;
  const short = lying ? height : width;
  const crest = Math.round(Math.min(short / 7.5, long / 9.5));
  const nameSize = Math.max(12, Math.round(crest * 0.34));
  const stripes = `repeating-linear-gradient(${lying ? 90 : 180}deg, #1f6b2c 0 8.33%, #237633 8.33% 16.66%)`;
  const abs = (style: CSSProperties): CSSProperties => ({ position: "absolute", ...style });
  const b = `2px solid ${line}`;
  return (
    <div className="relative overflow-hidden rounded-xl" style={{ width, height, background: stripes, border: `3px solid ${LIME}` }}>
      {/* Lines */}
      <div style={abs({ inset: 10, border: b })} />
      {lying ? (
        <>
          <div style={abs({ top: 10, bottom: 10, left: "50%", width: 2, background: line })} />
          <div style={abs({ left: "50%", top: "50%", width: height * 0.26, height: height * 0.26, transform: "translate(-50%,-50%)", border: b, borderRadius: "50%" })} />
          <div style={abs({ top: "22%", bottom: "22%", left: 10, width: "15%", border: b, borderLeft: "none" })} />
          <div style={abs({ top: "36%", bottom: "36%", left: 10, width: "6%", border: b, borderLeft: "none" })} />
          <div style={abs({ top: "22%", bottom: "22%", right: 10, width: "15%", border: b, borderRight: "none" })} />
          <div style={abs({ top: "36%", bottom: "36%", right: 10, width: "6%", border: b, borderRight: "none" })} />
        </>
      ) : (
        <>
          <div style={abs({ left: 10, right: 10, top: "50%", height: 2, background: line })} />
          <div style={abs({ left: "50%", top: "50%", width: width * 0.26, height: width * 0.26, transform: "translate(-50%,-50%)", border: b, borderRadius: "50%" })} />
          <div style={abs({ left: "22%", right: "22%", bottom: 10, height: "15%", border: b, borderBottom: "none" })} />
          <div style={abs({ left: "36%", right: "36%", bottom: 10, height: "6%", border: b, borderBottom: "none" })} />
          <div style={abs({ left: "22%", right: "22%", top: 10, height: "15%", border: b, borderTop: "none" })} />
          <div style={abs({ left: "36%", right: "36%", top: 10, height: "6%", border: b, borderTop: "none" })} />
        </>
      )}
      {spots.map((spot, i) => {
        const p = sel.picks[i] ?? null;
        const voting = sel.voting === spot.group && !p;
        return (
          <div
            key={`${i}-${p?.name ?? ""}`}
            className={`absolute flex flex-col items-center ${p ? "selecao-pick" : ""}`}
            style={{ left: `${lying ? 100 - spot.y : spot.x}%`, top: `${lying ? spot.x : spot.y}%`, transform: "translate(-50%,-50%)", width: crest * 2.2 }}
          >
            {p ? (
              <Face p={p} size={crest} />
            ) : (
              <span
                className={`flex items-center justify-center rounded-full ${voting ? "live-dot" : ""}`}
                style={{
                  width: crest * 0.9,
                  height: crest * 0.9,
                  border: `2px dashed ${voting ? LIME : "rgba(255,255,255,0.7)"}`,
                  background: "rgba(0,0,0,0.35)",
                  color: voting ? LIME : "#fff",
                  ...CONDENSED,
                  fontWeight: 700,
                  fontSize: Math.round(crest * 0.3),
                }}
              >
                {spot.pos}
              </span>
            )}
            <span
              className="mt-1 max-w-full truncate rounded px-1.5 text-center uppercase"
              style={{ ...CONDENSED, fontWeight: 700, fontSize: nameSize, lineHeight: 1.25, background: p ? "#0c0c0c" : "transparent", color: p ? "#fff" : "rgba(255,255,255,0.75)" }}
            >
              {p ? (spot.group === "tec" ? `TÉC · ${p.name}` : p.name) : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

// The candidates of the line being voted (picked ones marked).
function Candidates({ sel, width, height }: { sel: Selecao; width: number; height: number }) {
  const group = SELECAO_GROUPS.find((g) => g.id === sel.voting);
  const list: SelecaoPlayer[] = sel.voting ? sel.candidates[sel.voting] : [];
  if (!group) return null;
  const picked = new Set(sel.picks.filter((p): p is SelecaoPlayer => Boolean(p)).map((p) => `${p.name}|${p.team}`));
  const head = 54;
  // As many columns as needed to keep every name readable (rows at least 36 px).
  const avail = height - head - 8;
  const fit = Math.max(1, Math.floor(avail / 36));
  const cols = Math.min(4, Math.max(1, Math.ceil(list.length / fit), width > 700 && list.length > 8 ? 2 : 1));
  const perCol = Math.max(1, Math.ceil(list.length / cols));
  const rowH = Math.min(60, Math.floor(avail / perCol));
  // Short rows: one line (name), bigger than it would scale to.
  const compact = rowH < 46 || cols > 2;
  return (
    <div className="flex flex-col overflow-hidden rounded-xl" style={{ width, height, background: "#0c0c0c", border: `3px solid ${LIME}` }}>
      <div className="flex shrink-0 items-center gap-2 px-4" style={{ height: head, background: "#141414", borderBottom: `2px solid ${LIME}` }}>
        <span className="uppercase" style={{ ...CONDENSED, fontWeight: 700, fontSize: 15, color: "#bdbdbd", letterSpacing: "0.2em" }}>
          Selecionáveis
        </span>
        <span className="ml-auto uppercase" style={{ ...DISPLAY, fontSize: 28, color: LIME }}>
          {group.label}
        </span>
      </div>
      {list.length === 0 && (
        <p className="p-4 text-center text-white/60 uppercase" style={{ ...CONDENSED, fontWeight: 700, fontSize: 18 }}>
          Sem candidatos ainda
        </p>
      )}
      <div className="grid min-h-0 flex-1" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoFlow: "column", gridTemplateRows: `repeat(${perCol}, ${rowH}px)` }}>
      {list.map((p, i) => {
        const chosen = picked.has(`${p.name}|${p.team}`);
        return (
          <div
            key={`${p.name}-${i}`}
            className={`board-row flex shrink-0 items-center ${compact ? "gap-2 px-2" : "gap-3 px-4"}`}
            style={{ height: rowH, background: chosen ? "rgba(223,255,0,0.16)" : i % 2 ? "#181818" : "#121212", animationDelay: `${i * 60}ms` }}
          >
            <Face p={p} size={compact ? Math.min(28, rowH - 8) : Math.min(46, rowH - 12)} />
            <span className="flex min-w-0 flex-1 flex-col leading-tight">
              <span className="truncate text-white uppercase" style={{ ...CONDENSED, fontWeight: 700, fontSize: compact ? Math.min(19, rowH * 0.55) : Math.min(26, rowH * 0.42) }}>
                {p.name}
              </span>
              {!compact && (p.team || p.info) && (
                <span className="truncate text-white/55 uppercase" style={{ ...CONDENSED, fontWeight: 600, fontSize: Math.min(15, rowH * 0.26) }}>
                  {p.team}
                  {p.info && <span style={{ color: LIME }}> · {p.info}</span>}
                </span>
              )}
            </span>
            {chosen && (
              <span className="shrink-0 rounded px-1.5 py-0.5 text-black uppercase" style={{ ...CONDENSED, fontWeight: 700, fontSize: compact ? 12 : 14, background: LIME }}>
                {compact ? "✓" : "✓ Eleito"}
              </span>
            )}
          </div>
        );
      })}
      </div>
    </div>
  );
}

// The pitch and (while a line is voted) its candidates inside a box: side by
// side when the box is wide, the list under the pitch when it is narrow.
export function SelecaoBoard({ sel, rect }: { sel: Selecao; rect: Rect }) {
  const gap = 16;
  const listOn = Boolean(sel.voting);
  const wide = rect.width > rect.height * 1.15;
  let pitchW: number;
  let pitchH: number;
  if (listOn && wide) {
    pitchH = rect.height;
    pitchW = Math.min(rect.width * 0.58, pitchH * 0.78);
  } else if (listOn) {
    pitchW = rect.width;
    const n = sel.voting ? sel.candidates[sel.voting].length : 0;
    pitchH = Math.min(rect.height * (n > 10 ? 0.45 : n > 6 ? 0.52 : 0.62), pitchW * 1.25);
  } else {
    pitchH = rect.height;
    pitchW = Math.min(rect.width, pitchH * 0.78);
  }
  const listW = listOn ? (wide ? rect.width - pitchW - gap : rect.width) : 0;
  const listH = listOn ? (wide ? rect.height : rect.height - pitchH - gap) : 0;
  return (
    <div data-panel="selecao" className="absolute" style={{ zIndex: 31, ...rect }}>
      <div className={`flex h-full ${wide ? "flex-row" : "flex-col"} items-start justify-center`} style={{ gap }}>
        <Pitch sel={sel} width={pitchW} height={pitchH} />
        {listOn && <Candidates sel={sel} width={listW} height={listH} />}
      </div>
    </div>
  );
}

// Whole screen, in the show's board look.
export function SelecaoScreen({ sel, branding }: { sel: Selecao; branding: ProgramBranding }) {
  const spots = FORMATIONS[sel.formation];
  const picked = spots.filter((spot, i) => spot.group !== "tec" && sel.picks[i]).length;
  return (
    <div className="absolute inset-0 z-[34] overflow-hidden" style={{ background: "radial-gradient(ellipse at 50% 35%, #161616, #050505 75%)" }}>
      <Corners />
      <BrandHeader
        branding={branding}
        over={
          <span style={{ letterSpacing: "0.18em" }}>
            BRASILEIRÃO <span style={{ color: LIME }}>• {sel.formation} • {picked}/11</span>
          </span>
        }
        big={sel.title || "SELEÇÃO BACANA"}
        size={sel.title.length > 16 ? 64 : 84}
        logo="/brand/competicoes/brasileirao.png"
      />
      <SelecaoBoard sel={sel} rect={{ left: 40, top: 184, width: 1200, height: 516 }} />
    </div>
  );
}
