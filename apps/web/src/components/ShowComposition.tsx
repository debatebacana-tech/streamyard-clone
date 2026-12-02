"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import {
  AudioTrack,
  VideoTrack,
  isTrackReference,
  useRoomContext,
  useTracks,
  type TrackReference,
  type TrackReferenceOrPlaceholder,
} from "@livekit/components-react";
import { RoomEvent, Track } from "livekit-client";
import { MediaLayer } from "./MediaLayer";
import { AUDIO_BLOCKED, AUDIO_UNLOCK, MusicLayer } from "./MusicLayer";
import { BoardScreen } from "./BoardScreen";
import { TransitionLayer } from "./TransitionLayer";
import { LineupPanel, MINI_W, MiniTable, RoundAlerts, RoundStrip, STRIP_H, ScoreBadge, isLiveBoard, withLiveRound } from "./RoundAlerts";
import { competition as findCompetition } from "@/lib/competitions";

const competitionLogo = (id: string | undefined) => (id ? (findCompetition(id)?.logo ?? null) : null);
import { TIER_W, TierPanel, TierScreen } from "./TierBoard";
import { SELECAO_W, SelecaoBoard, SelecaoScreen } from "./SelecaoBoard";
import { isPanelSlot, type LiveRoundData } from "@/lib/scene";
import { TWEET_W, TweetCardView } from "./TweetCard";
import { ProjectedMediaView } from "./ProjectedMedia";
import { ANIMATED_CLOSING, ClosingScreen } from "./ClosingScreen";
import { CONDENSED, DISPLAY, FRAME } from "./showStyle";
import {
  clockElapsedMs,
  formatClock,
  parseShowMetadata,
  shootoutState,
  type ChatMessage,
  type Clock,
  type CompetitionTheme,
  type ProgramBranding,
  type Scene,
  type CustomSlot,
  type ShowMetadata,
  type PersonLook,
  personKey,
  type Team,
} from "@/lib/scene";

// The output is designed on a fixed 720p canvas (what Egress records) and
// scaled to fit wherever it's shown, so preview monitors match the air exactly.
export const CANVAS_W = 1280;
export const CANVAS_H = 720;


// Room metadata (branding + on-air scene) is in the join response, so read it
// as soon as signaling connects instead of waiting for media to connect.
function useRoomMetadata(): string | undefined {
  const room = useRoomContext();
  const [metadata, setMetadata] = useState(room.metadata);
  useEffect(() => {
    const update = () => setMetadata(room.metadata);
    room.on(RoomEvent.SignalConnected, update).on(RoomEvent.Connected, update).on(RoomEvent.RoomMetadataChanged, update);
    return () => {
      room.off(RoomEvent.SignalConnected, update).off(RoomEvent.Connected, update).off(RoomEvent.RoomMetadataChanged, update);
    };
  }, [room]);
  return metadata;
}

function ScaledCanvas({ children }: { children: ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setScale(Math.min(width / CANVAS_W, height / CANVAS_H));
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={outer} className="relative h-full w-full overflow-hidden">
      <div
        data-canvas
        className="absolute top-1/2 left-1/2 overflow-hidden"
        style={{ width: CANVAS_W, height: CANVAS_H, transform: `translate(-50%, -50%) scale(${scale})` }}
      >
        {children}
      </div>
    </div>
  );
}

// Monitors let the director drag one window onto another to swap them.
const SwapContext = createContext<((from: string, to: string) => void) | null>(null);
// Crop applied to shared screens (Chrome's object-view-box: the cropped part
// then fits the window like a whole video would).
const CropContext = createContext<Scene["screenCrop"] | null>(null);
// Per-person photo (camera off) and camera colors, by name.
const LooksContext = createContext<Record<string, PersonLook>>({});

// Shows only the marked part of a shared screen, fitted to the window like a
// whole video would be. Done with plain positioning (the video is enlarged and
// shifted inside a clipping box) so every browser, the stream renderer
// included, shows exactly the area the director drew.
function CroppedScreen({ trackRef, crop, cover }: { trackRef: TrackReferenceOrPlaceholder; crop: Scene["screenCrop"]; cover: boolean }) {
  const dims = isTrackReference(trackRef) ? trackRef.publication.dimensions : undefined;
  const vw = dims?.width || 1920;
  const vh = dims?.height || 1080;
  const ratio = (crop.w * vw) / (crop.h * vh);
  return (
    <div className="flex h-full w-full items-center justify-center overflow-hidden bg-black" style={{ containerType: "size" }}>
      <div
        className="relative shrink-0 overflow-hidden"
        style={
          cover
            ? { width: "100%", height: "100%" }
            : { width: `min(100cqw, ${ratio} * 100cqh)`, height: `min(100cqh, 100cqw / ${ratio})` }
        }
      >
        <VideoTrack
          trackRef={trackRef as TrackReference}
          className="absolute max-w-none object-fill"
          style={{
            width: `${100 / crop.w}%`,
            height: `${100 / crop.h}%`,
            left: `${(-crop.x / crop.w) * 100}%`,
            top: `${(-crop.y / crop.h) * 100}%`,
          }}
        />
      </div>
    </div>
  );
}

const DRAG_TYPE = "application/x-studio-identity";

function Tile({
  trackRef,
  branding,
  framed = true,
  crop = false,
}: {
  trackRef: TrackReferenceOrPlaceholder;
  branding: ProgramBranding;
  framed?: boolean;
  // Fill the frame (cutting the sides) instead of letterboxing a screen share.
  crop?: boolean;
}) {
  const isScreen = trackRef.source === Track.Source.ScreenShare;
  const name = trackRef.participant.name || trackRef.participant.identity;
  const hasVideo = isTrackReference(trackRef) && !trackRef.publication.isMuted;
  const swap = useContext(SwapContext);
  const screenCrop = useContext(CropContext);
  const look = useContext(LooksContext)[personKey(name)];
  const [over, setOver] = useState(false);
  const identity = trackRef.participant.identity;
  const drag = swap
    ? {
        draggable: true,
        onDragStart: (e: React.DragEvent) => {
          e.dataTransfer.setData(DRAG_TYPE, identity);
          e.dataTransfer.effectAllowed = "move";
        },
        onDragOver: (e: React.DragEvent) => {
          if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
          e.preventDefault();
          setOver(true);
        },
        onDragLeave: () => setOver(false),
        onDrop: (e: React.DragEvent) => {
          e.preventDefault();
          setOver(false);
          const from = e.dataTransfer.getData(DRAG_TYPE);
          if (from && from !== identity) swap(from, identity);
        },
      }
    : {};

  return (
    <div
      {...drag}
      // Read by the preview's layout editor to turn what is on screen into windows.
      data-who={trackRef.participant.identity}
      data-name={trackRef.participant.name || ""}
      data-src={isScreen ? "screen" : "camera"}
      className={`relative h-full w-full overflow-hidden bg-neutral-900 ${framed ? "rounded-2xl" : ""} ${swap ? "cursor-grab active:cursor-grabbing" : ""} ${over ? "outline outline-[6px] outline-[#aedf02]" : ""}`}
      style={framed ? { border: `5px solid ${FRAME}`, boxShadow: "0 8px 24px rgba(0,0,0,.45)" } : undefined}
    >
      {hasVideo && isScreen && screenCrop?.enabled ? (
        <CroppedScreen trackRef={trackRef} crop={screenCrop} cover={crop} />
      ) : hasVideo ? (
        <VideoTrack
          trackRef={trackRef}
          className={`h-full w-full ${isScreen && !crop ? "bg-black object-contain" : "object-cover"}`}
        />
      ) : !isScreen && look?.photo ? (
        // Camera off: the person's photo (e.g. their caricature), always whole;
        // whatever the window shape, the rest is the same photo blurred behind.
        <div className="relative h-full w-full overflow-hidden bg-black">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={look.photo} alt="" aria-hidden className="absolute inset-0 h-full w-full scale-110 object-cover opacity-70 blur-xl" />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={look.photo} alt={name} className="relative h-full w-full object-contain" />
        </div>
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-neutral-800">
          <span
            className="flex h-28 w-28 items-center justify-center rounded-full text-6xl"
            style={{ ...DISPLAY, background: branding.primaryColor, color: branding.accentColor }}
          >
            {name.trim().charAt(0).toUpperCase()}
          </span>
        </div>
      )}
      {!isScreen && (
        <span
          className="absolute bottom-2 left-2 rounded px-3 py-0.5 text-2xl uppercase"
          style={{ ...CONDENSED, fontWeight: 700, background: FRAME, color: "#fff" }}
        >
          {name}
        </span>
      )}
    </div>
  );
}

// useTracks can return both a placeholder and the real track for the same
// participant/source while publications settle; keep the real one.
export function dedupeTracks(tracks: TrackReferenceOrPlaceholder[]): TrackReferenceOrPlaceholder[] {
  const byKey = new Map<string, TrackReferenceOrPlaceholder>();
  for (const t of tracks) {
    const key = `${t.participant.identity}-${t.source}`;
    const seen = byKey.get(key);
    if (!seen || (!isTrackReference(seen) && isTrackReference(t))) byKey.set(key, t);
  }
  return [...byKey.values()];
}

function pickFeatured(stage: TrackReferenceOrPlaceholder[], scene: Scene) {
  if (scene.featured) {
    const own = stage.filter((t) => t.participant.identity === scene.featured);
    const pick = own.find((t) => t.source === Track.Source.ScreenShare) ?? own[0];
    if (pick) return pick;
  }
  return stage.find((t) => t.source === Track.Source.ScreenShare) ?? stage[0];
}

type Box = { top: number; left: number; right: number; bottom: number };

// A projected photo/video takes the stage: big with the cameras in a column
// ("destaque"), or full screen with the cameras in small windows ("pip").
function MediaStage({ stage, scene, branding, box, withSound }: {
  stage: TrackReferenceOrPlaceholder[];
  scene: Scene;
  branding: ProgramBranding;
  box: Box;
  withSound: boolean;
}) {
  const key = (t: TrackReferenceOrPlaceholder) => `${t.participant.identity}-${t.source}`;
  const cams = stage.filter((t) => t.source !== Track.Source.ScreenShare);
  if (scene.media.mode === "pip") {
    return (
      <>
        <div className="absolute inset-0 bg-black">
          <ProjectedMediaView media={scene.media} withSound={withSound} />
        </div>
        <div className="absolute flex gap-4" style={{ right: 28, bottom: box.bottom }}>
          {cams.slice(0, 3).map((t) => (
            <div key={key(t)} style={{ width: 256, height: 144 }}>
              <Tile trackRef={t} branding={branding} />
            </div>
          ))}
        </div>
      </>
    );
  }
  return (
    <div className={`absolute flex gap-4 ${scene.featuredSide === "right" ? "flex-row-reverse" : ""}`} style={box}>
      <div
        className="min-w-0 flex-[2.6] overflow-hidden rounded-2xl bg-black"
        style={{ border: `5px solid ${FRAME}`, boxShadow: "0 8px 24px rgba(0,0,0,.45)" }}
      >
        <ProjectedMediaView media={scene.media} withSound={withSound} />
      </div>
      {cams.length > 0 && (
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {cams.slice(0, 3).map((t) => (
            <div key={key(t)} className="min-h-0 flex-1">
              <Tile trackRef={t} branding={branding} />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// Fills the drawn windows of a "Personalizado" layout: a window tied to a
// person shows them (found by identity, or by name from another browser);
// an open window takes the next person on stage.
export function resolveCustom(scene: Scene, stage: TrackReferenceOrPlaceholder[], pool: TrackReferenceOrPlaceholder[]) {
  const used = new Set<TrackReferenceOrPlaceholder>();
  const wantScreen = (s: CustomSlot) => s.source === "screen";
  const fits = (s: CustomSlot, t: TrackReferenceOrPlaceholder) => (t.source === Track.Source.ScreenShare) === wantScreen(s);
  const picks: (TrackReferenceOrPlaceholder | null)[] = scene.custom.map((slot) => {
    if (!slot.who || isPanelSlot(slot)) return null;
    const mine = (t: TrackReferenceOrPlaceholder) =>
      t.participant.identity === slot.who ||
      (slot.name !== "" && (t.participant.name || "").trim().toLowerCase() === slot.name.trim().toLowerCase());
    const pick = pool.find((t) => mine(t) && fits(slot, t) && !used.has(t)) ?? (wantScreen(slot) ? undefined : pool.find((t) => mine(t) && !used.has(t)));
    if (pick) used.add(pick);
    return pick ?? null;
  });
  return scene.custom.map((slot, i) => {
    if (isPanelSlot(slot)) return null;
    if (slot.who) return picks[i];
    const pick = stage.find((t) => !used.has(t) && fits(slot, t));
    if (pick) used.add(pick);
    return pick ?? null;
  });
}

// Someone dropped out (or is missing): the people still there share the whole
// area of the camera windows in an even grid, so no hole is left; when they
// come back, the drawn layout returns. Only when that area is free of other
// windows (pitch, table...), otherwise the empty window just stays empty.
export function reflowCameras(slots: CustomSlot[], tracks: (TrackReferenceOrPlaceholder | null)[]): CustomSlot[] {
  const cams = slots.map((s, i) => i).filter((i) => slots[i].source === "camera");
  const present = cams.filter((i) => tracks[i]);
  if (present.length === 0 || present.length === cams.length) return slots;
  const left = Math.min(...cams.map((i) => slots[i].x));
  const top = Math.min(...cams.map((i) => slots[i].y));
  const right = Math.max(...cams.map((i) => slots[i].x + slots[i].w));
  const bottom = Math.max(...cams.map((i) => slots[i].y + slots[i].h));
  const overlaps = slots.some(
    (s) => s.source !== "camera" && s.x < right - 0.005 && s.x + s.w > left + 0.005 && s.y < bottom - 0.005 && s.y + s.h > top + 0.005,
  );
  if (overlaps) return slots;
  // The grid with the biggest tiles (camera tiles look best about 4:3).
  const W = (right - left) * CANVAS_W;
  const H = (bottom - top) * CANVAS_H;
  const gap = 12;
  const n = present.length;
  let best = { cols: 1, rows: n, size: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const tw = (W - gap * (cols - 1)) / cols;
    const th = (H - gap * (rows - 1)) / rows;
    const size = Math.min(tw / 1.33, th);
    if (size > best.size) best = { cols, rows, size };
  }
  const tw = (W - gap * (best.cols - 1)) / best.cols;
  const th = (H - gap * (best.rows - 1)) / best.rows;
  const next = [...slots];
  present.forEach((idx, k) => {
    const r = Math.floor(k / best.cols);
    const inRow = r === best.rows - 1 ? n - r * best.cols : best.cols;
    // A shorter last row is centered.
    const offset = ((best.cols - inRow) * (tw + gap)) / 2;
    const c = k % best.cols;
    next[idx] = {
      ...slots[idx],
      x: left + (offset + c * (tw + gap)) / CANVAS_W,
      y: top + (r * (th + gap)) / CANVAS_H,
      w: tw / CANVAS_W,
      h: th / CANVAS_H,
    };
  });
  return next;
}

// A drawn layout never goes under the scoreboard (top-left) or the bottom
// graphics (scoreboard bar, GC, ticker): when they are on and the windows
// reach their area, the whole layout is squeezed vertically to fit between.
export function fitBetween(slots: CustomSlot[], topPx: number, bottomPx: number): CustomSlot[] {
  if (!slots.length) return slots;
  const minY = Math.min(...slots.map((s) => s.y));
  const maxB = Math.max(...slots.map((s) => s.y + s.h));
  const top = Math.max(minY, topPx / CANVAS_H);
  const bottom = Math.min(maxB, 1 - bottomPx / CANVAS_H);
  if (top <= minY + 0.002 && bottom >= maxB - 0.002) return slots;
  if (bottom - top < 0.2) return slots;
  const k = (bottom - top) / (maxB - minY);
  return slots.map((s) => ({ ...s, y: top + (s.y - minY) * k, h: s.h * k }));
}

function CustomStage({ scene, stage, pool, branding, chat, round, box }: {
  scene: Scene;
  stage: TrackReferenceOrPlaceholder[];
  pool: TrackReferenceOrPlaceholder[];
  branding: ProgramBranding;
  chat: ChatMessage[];
  round: LiveRoundData | null;
  box: Box;
}) {
  const tracks = resolveCustom(scene, stage, pool);
  const bugOn = scene.scoreboard.visible && scene.scoreboard.style === "bug";
  const topPx = bugOn ? box.top : scene.roundOverlay.badge && scene.roundOverlay.badgeBig ? 112 : 0;
  // The bottom stack (bar, GC, ticker) only when something is in it.
  const bottomPx = box.bottom > 30 ? box.bottom : 0;
  const slots = reflowCameras(fitBetween(scene.custom, topPx, bottomPx), tracks);
  return (
    <>
      {slots.map((slot, i) => {
        const rect = { left: slot.x * CANVAS_W, top: slot.y * CANVAS_H, width: slot.w * CANVAS_W, height: slot.h * CANVAS_H, zIndex: i + 1 };
        if (slot.source === "chat") return <ChatPanel key={`chat-${i}`} messages={chat} branding={branding} rect={rect} />;
        if (slot.source === "tabela") {
          const o = scene.roundOverlay;
          const rows = (round?.table[0]?.rows ?? []).filter((r) => r.rank >= o.from && r.rank <= o.to);
          // No live round yet: no empty box on air.
          if (!rows.length) return null;
          return <MiniTable key={`tabela-${i}`} rows={rows} title={o.title} logo={competitionLogo(round?.competition)} rect={rect} />;
        }
        if (slot.source === "placares" && !round?.matches.length) return null;
        if (slot.source === "placares") return <RoundStrip key={`placares-${i}`} matches={round?.matches ?? []} logo={competitionLogo(round?.competition)} rect={rect} />;
        if (slot.source === "tier") return <TierPanel key={`tier-${i}`} list={scene.tierList} rect={rect} />;
        if (slot.source === "selecao") return <SelecaoBoard key={`selecao-${i}`} sel={scene.selecao} rect={rect} />;
        if (slot.source === "escalacao-casa" || slot.source === "escalacao-fora") {
          const lineup = round?.lineups ? (slot.source === "escalacao-casa" ? round.lineups.home : round.lineups.away) : null;
          return <LineupPanel key={`${slot.source}-${i}`} lineup={lineup} rect={rect} side={slot.source === "escalacao-casa" ? "casa" : "fora"} />;
        }
        const t = tracks[i];
        if (!t) return null;
        const full = slot.w > 0.98 && slot.h > 0.98;
        return (
          <div
            key={`${i}-${t.participant.identity}-${t.source}`}
            className="absolute"
            style={{ left: slot.x * CANVAS_W, top: slot.y * CANVAS_H, width: slot.w * CANVAS_W, height: slot.h * CANVAS_H, zIndex: i + 1 }}
          >
            <Tile trackRef={t} branding={branding} framed={!full} />
          </div>
        );
      })}
    </>
  );
}

function Stage({ stage, scene, branding, box, pool, chat, round }: {
  stage: TrackReferenceOrPlaceholder[];
  scene: Scene;
  branding: ProgramBranding;
  box: Box;
  pool: TrackReferenceOrPlaceholder[];
  chat: ChatMessage[];
  round: LiveRoundData | null;
}) {
  if (scene.layout === "custom") return <CustomStage scene={scene} stage={stage} pool={pool} branding={branding} chat={chat} round={round} box={box} />;
  if (stage.length === 0) return null;
  const featured = pickFeatured(stage, scene);
  const others = stage.filter((t) => t !== featured);
  const key = (t: TrackReferenceOrPlaceholder) => `${t.participant.identity}-${t.source}`;

  if (scene.layout === "pip") {
    return (
      <>
        <div className="absolute inset-0">
          <Tile trackRef={featured} branding={branding} framed={false} />
        </div>
        <div className="absolute flex gap-4" style={{ right: 28, bottom: box.bottom }}>
          {others.slice(0, 3).map((t) => (
            <div key={key(t)} style={{ width: 288, height: 162 }}>
              <Tile trackRef={t} branding={branding} />
            </div>
          ))}
        </div>
      </>
    );
  }

  // Tall frame for a shared phone/Twitter screen (center of the share), cameras beside it.
  if (scene.layout === "vertical") {
    const height = CANVAS_H - box.top - box.bottom;
    const width = Math.round(height * 0.6);
    const cols = others.length <= 2 ? 1 : 2;
    return (
      <div className={`absolute flex gap-4 ${scene.featuredSide === "right" ? "flex-row-reverse" : ""}`} style={box}>
        <div className="shrink-0" style={{ width, height }}>
          <Tile trackRef={featured} branding={branding} crop />
        </div>
        {others.length > 0 && (
          <div
            className="grid min-w-0 flex-1 gap-4"
            style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: "minmax(0, 1fr)" }}
          >
            {others.slice(0, 6).map((t) => (
              <Tile key={key(t)} trackRef={t} branding={branding} />
            ))}
          </div>
        )}
      </div>
    );
  }

  if (scene.layout === "solo" || (scene.layout === "spotlight" && others.length === 0)) {
    return (
      <div className="absolute" style={box}>
        <Tile trackRef={featured} branding={branding} />
      </div>
    );
  }

  // Only the shared window (falls back to whoever is featured).
  if (scene.layout === "screen") {
    const screen = stage.find((t) => t.source === Track.Source.ScreenShare && t.participant.identity === scene.featured)
      ?? stage.find((t) => t.source === Track.Source.ScreenShare)
      ?? featured;
    return (
      <div className="absolute" style={box}>
        <Tile trackRef={screen} branding={branding} />
      </div>
    );
  }

  // Window in the middle, presenters stacked on both sides: one edge-to-edge
  // band (TV-panel style), tiles touching with thin dividers.
  if (scene.layout === "center") {
    const left = box.left > 24 ? box.left : 0;
    const right = box.right > 24 ? box.right : 0;
    const width = CANVAS_W - left - right;
    const cams = others.slice(0, 4);
    // Side tiles ~1.45:1 next to a 16:9 window fill the width exactly.
    const sides = cams.length ? 2 : 0;
    let h = Math.floor(width / (16 / 9 + sides * 0.725));
    h = Math.min(h, CANVAS_H - box.top - box.bottom);
    const sideW = cams.length ? Math.floor((width - (h * 16) / 9) / 2) : 0;
    const top = box.top + Math.max(0, Math.floor((CANVAS_H - box.top - box.bottom - h) / 2));
    const half = Math.ceil(cams.length / 2);
    const column = (list: TrackReferenceOrPlaceholder[]) => (
      <div className="flex shrink-0 flex-col gap-[3px]" style={{ width: sideW }}>
        {list.map((t) => (
          <div key={key(t)} className="min-h-0 flex-1">
            <Tile trackRef={t} branding={branding} framed={false} />
          </div>
        ))}
      </div>
    );
    return (
      <div
        className="absolute flex gap-[3px] p-[3px] shadow-2xl"
        style={{ top, left, width, height: h, background: FRAME, justifyContent: "center" }}
      >
        {cams.length > 0 && column(cams.slice(0, half))}
        <div className="min-w-0 flex-1">
          <Tile trackRef={featured} branding={branding} framed={false} />
        </div>
        {cams.length > 1 && column(cams.slice(half))}
      </div>
    );
  }

  if (scene.layout === "spotlight") {
    return (
      <div className={`absolute flex gap-4 ${scene.featuredSide === "right" ? "flex-row-reverse" : ""}`} style={box}>
        <div className="min-w-0 flex-[2.6]">
          <Tile trackRef={featured} branding={branding} />
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-4">
          {others.slice(0, 3).map((t) => (
            <div key={key(t)} className="min-h-0 flex-1">
              <Tile trackRef={t} branding={branding} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Grid: a single row up to 4 (like the reference), two rows beyond that.
  const cols = stage.length <= 4 ? stage.length : Math.ceil(stage.length / 2);
  return (
    <div
      className="absolute grid gap-4"
      style={{ ...box, gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, gridAutoRows: "minmax(0, 1fr)" }}
    >
      {stage.map((t) => (
        <Tile key={key(t)} trackRef={t} branding={branding} />
      ))}
    </div>
  );
}

function useNow(active: boolean) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

function ClockText({ clock }: { clock: Clock }) {
  const now = useNow(clock.running);
  return <>{formatClock(clockElapsedMs(clock, now))}</>;
}

function Crest({ team, size }: { team: Team; size: number }) {
  return team.crestUrl ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={team.crestUrl} alt="" className="object-contain" style={{ width: size, height: size }} />
  ) : (
    <span className="rounded-full" style={{ width: size * 0.7, height: size * 0.7, background: team.color }} />
  );
}

function CompetitionTab({ theme, className = "" }: { theme: CompetitionTheme; className?: string }) {
  if (!theme.name && !theme.logoUrl) return null;
  return (
    <div
      className={`flex h-9 items-center gap-2 rounded-t-md px-3 text-lg whitespace-nowrap uppercase ${className}`}
      style={{ ...CONDENSED, fontWeight: 700, background: theme.dark, color: theme.accent }}
    >
      {theme.logoUrl && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={theme.logoUrl}
          alt=""
          className="h-[30px] w-auto object-contain"
          // A thin light outline keeps dark logos readable on a dark tab.
          style={{ filter: "drop-shadow(0 0 1px rgba(255,255,255,0.85)) drop-shadow(0 0 6px rgba(255,255,255,0.25))" }}
        />
      )}
      {theme.name}
    </div>
  );
}

// Sent-off players: small red cards next to the team (TV style).
function RedCards({ n, size = 14 }: { n: number; size?: number }) {
  if (n <= 0) return null;
  return (
    <span className="flex gap-[3px]">
      {Array.from({ length: n }, (_, i) => (
        <span key={i} className="rounded-[2px] bg-[#e11d2a] shadow" style={{ width: size * 0.68, height: size }} />
      ))}
    </span>
  );
}

// Stoppage time chip ("+3") next to the clock.
function Extra({ minutes, theme }: { minutes: number; theme: CompetitionTheme }) {
  if (minutes <= 0) return null;
  return (
    <span className="rounded px-1 text-[18px] leading-tight" style={{ ...DISPLAY, background: theme.accent, color: theme.dark }}>
      +{minutes}
    </span>
  );
}

function KickDot({ kick, next, size }: { kick: "goal" | "miss" | undefined; next: boolean; size: number }) {
  const base = { width: size, height: size, fontSize: size * 0.62 } as const;
  if (kick === "goal")
    return (
      <span className="chat-in flex items-center justify-center rounded-full bg-[#16a34a] font-black text-white shadow" style={base}>
        ✓
      </span>
    );
  if (kick === "miss")
    return (
      <span className="chat-in flex items-center justify-center rounded-full bg-[#dc2626] font-black text-white shadow" style={base}>
        ✕
      </span>
    );
  return <span className={`rounded-full border-2 ${next ? "live-dot border-white bg-white/40" : "border-white/45"}`} style={base} />;
}

// Shootout panel: one row per team with a dot per kick, the shootout score,
// and the winner line once it's decided.
function PenaltyStrip({ scene, width }: { scene: Scene; width?: number }) {
  const { home, away, penalties, theme } = scene.scoreboard;
  const st = shootoutState(penalties);
  const shown = Math.min(st.rounds, 10);
  const offset = st.rounds - shown;
  const size = shown > 7 ? 20 : 24;
  const row = (team: Team, side: "home" | "away") => {
    const goals = side === "home" ? st.homeGoals : st.awayGoals;
    const won = st.winner === side;
    return (
      <div className="flex items-center gap-2 px-3 py-1" style={won ? { background: "rgba(255,255,255,0.12)" } : undefined}>
        <Crest team={team} size={26} />
        <span className="w-14 text-2xl uppercase" style={{ ...CONDENSED, fontWeight: 700 }}>
          {team.name.slice(0, 3)}
        </span>
        <span className="flex flex-1 gap-1.5">
          {Array.from({ length: shown }, (_, i) => (
            <KickDot key={i} kick={penalties[side][offset + i]} next={st.next === side && penalties[side].length === offset + i} size={size} />
          ))}
        </span>
        <span className="w-8 text-right text-3xl tabular-nums" style={{ ...DISPLAY, color: won ? theme.accent : "#fff" }}>
          {goals}
        </span>
      </div>
    );
  };
  return (
    <div className="chat-panel overflow-hidden rounded-lg shadow-2xl" style={{ width, background: theme.dark, color: "#fff", border: `3px solid ${theme.dark}` }}>
      <div className="px-3 pt-1 text-sm tracking-[0.25em] uppercase" style={{ ...CONDENSED, fontWeight: 700, color: theme.accent }}>
        Disputa de pênaltis
      </div>
      {row(home, "home")}
      {row(away, "away")}
      {st.winner && (
        <div className="chat-in px-3 py-1.5 text-center text-xl uppercase" style={{ ...CONDENSED, fontWeight: 700, background: theme.accent, color: theme.dark }}>
          {(st.winner === "home" ? home : away).name} vence nos pênaltis
        </div>
      )}
    </div>
  );
}

export function ScoreboardBug({ scene, branding }: { scene: Scene; branding: ProgramBranding }) {
  const { home, away, clock, theme } = scene.scoreboard;
  const team = (t: Team) => (
    <div className="relative z-10 flex items-center gap-2 px-3">
      <Crest team={t} size={40} />
      <span className="text-3xl uppercase" style={{ ...CONDENSED, fontWeight: 700 }}>{t.name.slice(0, 3)}</span>
      <RedCards n={t.redCards} />
    </div>
  );
  const pens = scene.scoreboard.penalties;
  const st = pens.active ? shootoutState(pens) : null;
  const aggregate = scene.scoreboard.aggregate.trim();
  return (
    <div className="absolute top-6 left-6 flex flex-col items-start">
      <CompetitionTab theme={theme} className="ml-2" />
      <div className="relative flex h-14 items-stretch rounded-lg shadow-2xl" style={{ background: theme.light, color: theme.dark, border: `3px solid ${theme.dark}` }}>
        {team(home)}
        <div className="relative z-10 flex items-center gap-2 px-4 text-4xl" style={{ ...DISPLAY, background: theme.dark, color: "#fff" }}>
          {/* Two-legged tie: the aggregate hangs right under the score. */}
          {aggregate && !st && (
            <span
              className="absolute top-full left-1/2 -translate-x-1/2 rounded-b-md px-2.5 pt-[3px] pb-0.5 text-[15px] leading-none whitespace-nowrap uppercase"
              style={{ ...CONDENSED, fontWeight: 700, background: theme.dark, color: theme.accent }}
            >
              {aggregate}
            </span>
          )}
          <span>{home.score}</span>
          {st && <span className="text-2xl" style={{ color: theme.accent }}>({st.homeGoals})</span>}
          <span className="text-xl" style={{ color: theme.accent }}>x</span>
          {st && <span className="text-2xl" style={{ color: theme.accent }}>({st.awayGoals})</span>}
          <span>{away.score}</span>
        </div>
        {team(away)}
        {clock.visible && (
          <div
            // Time and period stacked and centered inside the bar height.
            className="relative z-10 -my-[3px] -mr-[3px] flex min-w-[88px] flex-col items-center justify-center gap-[3px] rounded-r-lg px-3"
            style={{ background: theme.clock ?? branding.primaryColor, color: theme.clock ? "#fff" : branding.accentColor }}
          >
            {st ? (
              <span className="text-2xl leading-none" style={DISPLAY}>PÊNALTIS</span>
            ) : (
              <span className="flex items-center gap-1.5 text-[27px] leading-none tabular-nums" style={DISPLAY}>
                <ClockText clock={clock} />
                <Extra minutes={clock.extra} theme={theme} />
              </span>
            )}
            {!st && (
              <span className="text-[12px] leading-none tracking-wider uppercase" style={{ ...CONDENSED, fontWeight: 700 }}>
                {clock.period}
              </span>
            )}
          </div>
        )}
      </div>
      {st && (
        <div className="mt-2">
          <PenaltyStrip scene={scene} width={420} />
        </div>
      )}
    </div>
  );
}

const BAR_H = 92;

function ScoreboardBar({ scene, bottom }: { scene: Scene; bottom: number }) {
  const { home, away, clock, theme } = scene.scoreboard;
  const name = (t: Team, side: "home" | "away") => (
    <div
      className={`relative flex flex-1 items-center overflow-hidden px-8 text-5xl uppercase ${side === "away" ? "justify-end" : ""}`}
      style={{ ...DISPLAY, background: theme.light, color: theme.dark }}
    >
      <span className={`relative z-10 flex items-center gap-3 ${side === "away" ? "flex-row-reverse" : ""}`}>
        {t.name}
        <RedCards n={t.redCards} size={26} />
      </span>
    </div>
  );
  const pens = scene.scoreboard.penalties;
  const st = pens.active ? shootoutState(pens) : null;
  const aggregate = scene.scoreboard.aggregate.trim();
  const crest = (t: Team, side: "home" | "away") => (
    <div
      className={`z-10 flex items-center justify-center rounded-full bg-white shadow-xl ${side === "home" ? "-mr-6" : "-ml-6"}`}
      style={{ width: BAR_H + 12, height: BAR_H + 12, border: `4px solid ${theme.dark}` }}
    >
      <Crest team={t} size={BAR_H - 12} />
    </div>
  );
  return (
    <div className="absolute right-6 left-6 flex items-center" style={{ bottom, height: BAR_H }}>
      {crest(home, "home")}
      <div className="relative flex h-[70px] flex-1 items-stretch rounded-md shadow-2xl" style={{ border: `4px solid ${theme.dark}` }}>
        <div className="absolute -top-9 left-1/2 -translate-x-1/2">
          <CompetitionTab theme={theme} />
        </div>
        <div className="flex flex-1 items-stretch overflow-hidden rounded-[3px]">
          {name(home, "home")}
          <div className="flex flex-col items-center justify-center px-6" style={{ background: theme.dark, color: "#fff" }}>
            <span className="text-5xl leading-none" style={DISPLAY}>
              {home.score}
              {st && <span className="text-3xl" style={{ color: theme.accent }}> ({st.homeGoals})</span>}{" "}
              <span className="text-2xl" style={{ color: theme.accent }}>vs</span>
              {st && <span className="text-3xl" style={{ color: theme.accent }}> ({st.awayGoals})</span>} {away.score}
            </span>
            {st ? (
              <span className="text-lg uppercase" style={{ ...CONDENSED, fontWeight: 700 }}>Pênaltis</span>
            ) : (
              clock.visible && (
                <span className="text-lg tabular-nums uppercase" style={{ ...CONDENSED, fontWeight: 700, color: "#fff" }}>
                  <ClockText clock={clock} />
                  {clock.extra > 0 && <span style={{ color: theme.accent }}> +{clock.extra}</span>} · {clock.period}
                </span>
              )
            )}
            {aggregate && !st && (
              <span className="text-sm uppercase" style={{ ...CONDENSED, fontWeight: 700, color: theme.accent }}>{aggregate}</span>
            )}
          </div>
          {name(away, "away")}
        </div>
      </div>
      {crest(away, "away")}
      {st && (
        <div className="absolute left-1/2 -translate-x-1/2" style={{ bottom: BAR_H + 30 }}>
          <PenaltyStrip scene={scene} width={480} />
        </div>
      )}
    </div>
  );
}

const SIDE_W = 340;

// An embedded page (e.g. a live pitch widget). It's rendered at 1/zoom size and
// scaled, so a widget designed for a big page can be shrunk to fit the slot.
function WebOverlay({ scene, box }: { scene: Scene; box: Box }) {
  const { url, position, zoom } = scene.web;
  const rect =
    position === "full"
      ? { top: 0, left: 0, width: CANVAS_W, height: CANVAS_H }
      : position === "center"
        ? { top: 110, left: 190, width: 900, height: 500 }
        : {
            top: box.top,
            left: position === "left" ? 24 : CANVAS_W - 24 - SIDE_W,
            width: SIDE_W,
            height: CANVAS_H - box.top - box.bottom,
          };
  const framed = position !== "full";
  return (
    <div
      className={`absolute overflow-hidden bg-white ${framed ? "rounded-2xl" : ""}`}
      style={{ ...rect, ...(framed && { border: `5px solid ${FRAME}`, boxShadow: "0 8px 24px rgba(0,0,0,.45)" }) }}
    >
      <iframe
        src={url}
        title="overlay"
        sandbox="allow-scripts allow-same-origin allow-popups"
        allow="autoplay"
        className="origin-top-left border-0"
        style={{ width: rect.width / zoom, height: rect.height / zoom, transform: `scale(${zoom})` }}
      />
    </div>
  );
}

const GC_H = 84;

// A logo or picture with the TV-channel touch: a light sweeps across it every
// few seconds (masked to its own shape) with a small pop. Transform-only, so
// the stream renderer doesn't repaint it every frame.
function AnimatedImage({ src, className, delay = 0 }: { src: string; className: string; delay?: number }) {
  const mask = `url(${JSON.stringify(src)})`;
  const timing = delay ? { animationDelay: `${delay}s` } : undefined;
  return (
    <span className="logo-anim relative inline-block" style={timing}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" className={`block w-auto object-contain ${className}`} />
      <span
        aria-hidden
        className="pointer-events-none absolute inset-0 overflow-hidden"
        style={{
          WebkitMaskImage: mask,
          maskImage: mask,
          WebkitMaskSize: "contain",
          maskSize: "contain",
          WebkitMaskRepeat: "no-repeat",
          maskRepeat: "no-repeat",
          WebkitMaskPosition: "center",
          maskPosition: "center",
        }}
      >
        <span className="logo-shine absolute inset-y-0 left-0 w-1/2" style={timing} />
      </span>
    </span>
  );
}

// Pix QR code card on one side of the screen, in the show's look (dark card,
// lime frame and label): a picture of the code, or the LivePix QR widget page
// enlarged so its code fills the card instead of floating in white.
const QR_W = 236;
function PixQrBox({ qr, branding, top, inset = 24 }: { qr: NonNullable<ShowMetadata["qr"]>; branding: ProgramBranding; top: number; inset?: number }) {
  const SIZE = QR_W - 22;
  const PAGE = 400;
  const scale = (SIZE / PAGE) * qr.zoom;
  const offset = (SIZE - PAGE * scale) / 2;
  return (
    <div
      className="chat-in absolute z-[32] flex flex-col overflow-hidden rounded-2xl"
      style={{ top, [qr.side]: inset, width: QR_W, background: "#111", border: `4px solid ${branding.accentColor === "#FFFFFF" ? "#DFFF00" : branding.accentColor}`, boxShadow: "0 0 24px rgba(223,255,0,0.25), 0 10px 28px rgba(0,0,0,0.5)" }}
    >
      <span className="py-1.5 text-center text-[22px] leading-none uppercase" style={{ ...CONDENSED, fontWeight: 700, background: "#DFFF00", color: "#0b0b0b" }}>
        {qr.label}
      </span>
      <div className="relative m-[7px] overflow-hidden rounded-lg bg-white" style={{ width: SIZE, height: SIZE }}>
        {qr.code ? (
          <QrCode text={qr.code} />
        ) : qr.image ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={qr.image} alt="QR Code Pix" className="h-full w-full object-contain" />
        ) : (
          <iframe
            src={qr.url!}
            title="QR Code Pix"
            className="pointer-events-none absolute border-0"
            style={{ width: PAGE, height: PAGE, left: offset, top: offset, transform: `scale(${scale})`, transformOrigin: "0 0" }}
          />
        )}
      </div>
      {qr.code && !qr.code.startsWith("000201") && (
        <span className="-mt-0.5 mb-1.5 truncate px-2 text-center text-[15px] text-white" style={{ ...CONDENSED, fontWeight: 700 }}>
          {qr.code.replace(/^https?:\/\//, "").replace(/\/$/, "")}
        </span>
      )}
    </div>
  );
}

// A clean black-on-white QR drawn here (any phone camera or bank app reads it).
function QrCode({ text }: { text: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    import("qrcode")
      .then((q) => q.toString(text, { type: "svg", margin: 1, errorCorrectionLevel: "M", color: { dark: "#000000", light: "#ffffff" } }))
      .then((out) => alive && setSvg(out))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [text]);
  if (!svg) return null;
  return <div className="h-full w-full [&>svg]:h-full [&>svg]:w-full" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function GcBar({ scene, branding, bottom }: { scene: Scene; branding: ProgramBranding; bottom: number }) {
  const { gc } = scene;
  return (
    // Slides in like the highlighted chat message (also when it comes back after one).
    <div className="chat-in absolute right-6 left-6 flex items-stretch shadow-2xl" style={{ bottom, height: GC_H }}>
      <div className="flex items-center justify-center rounded-l-md px-3" style={{ background: FRAME, minWidth: GC_H }}>
        {gc.imageUrl ? (
          // Same light sweep and pop as the corner logo, a few seconds apart.
          <AnimatedImage src={gc.imageUrl} className="h-[72px]" delay={3.5} />
        ) : (
          <span className="h-10 w-3 rounded" style={{ background: branding.primaryColor }} />
        )}
      </div>
      <div className="relative flex flex-1 flex-col justify-center rounded-r-md px-8" style={{ background: "#f4f1ea", border: `4px solid ${FRAME}`, borderLeft: "none" }}>
        {gc.subtitle.trim() && (
          <span
            className="absolute -top-5 left-6 rounded px-3 py-0.5 text-xl uppercase"
            style={{ ...CONDENSED, fontWeight: 700, background: branding.primaryColor, color: branding.accentColor }}
          >
            {gc.subtitle}
          </span>
        )}
        <span className="truncate text-[44px] leading-none uppercase" style={{ ...DISPLAY, color: FRAME }}>
          {gc.title}
        </span>
      </div>
    </div>
  );
}

const TICKER_H = 44;

function Ticker({ scene, branding }: { scene: Scene; branding: ProgramBranding }) {
  return (
    <div
      className="absolute right-0 bottom-0 left-0 flex items-center overflow-hidden"
      style={{ height: TICKER_H, background: branding.primaryColor, color: branding.accentColor }}
    >
      <div className="ticker-scroll text-2xl whitespace-nowrap uppercase" style={{ ...CONDENSED, fontWeight: 700 }}>
        {scene.ticker.text}
      </div>
    </div>
  );
}

// TV-style live bug in the top-right corner: red "AO VIVO" with a pulsing dot
// and, under it, a smaller strip alternating "Inscreva-se!" / "Deixe o like!".
function LiveBug() {
  return (
    <div className="flex flex-col items-end pt-1" style={CONDENSED}>
      <div className="flex items-center gap-2 rounded-t-md rounded-bl-md bg-[#e10600] px-3.5 py-1 text-[26px] leading-none font-bold tracking-wide text-white uppercase shadow-[0_6px_18px_rgba(0,0,0,0.45)]">
        <span className="live-dot h-3 w-3 rounded-full bg-white shadow-[0_0_8px_#fff]" />
        Ao vivo
      </div>
      <div className="relative h-[26px] w-[150px] overflow-hidden rounded-b-md bg-[#111] text-[16px] font-bold tracking-wider text-white uppercase shadow-[0_6px_18px_rgba(0,0,0,0.45)]">
        <span className="bug-swap absolute inset-0 flex items-center justify-center gap-1.5">
          <span className="text-[#ff2b2b]">▶</span> Inscreva-se!
        </span>
        <span className="bug-swap bug-swap-2 absolute inset-0 flex items-center justify-center gap-1.5">
          <span>👍</span> Deixe o like!
        </span>
      </div>
    </div>
  );
}

function Header({ scene, branding, live = true }: { scene: Scene; branding: ProgramBranding; bugOn: boolean; live?: boolean }) {
  const sponsorOn = scene.sponsor.visible && scene.sponsor.imageUrl;
  // Top-right corner, TV style: the program's logo right beside the live bug.
  return (
    <>
      <div className="absolute top-4 right-6 z-[30] flex items-start gap-3">
        {scene.showLogo &&
          (branding.logoUrl ? (
            // TV-channel style: a light sweeps across the logo every few seconds
            // (masked to the logo's own shape) with a small pop.
            <AnimatedImage src={branding.logoUrl} className="h-[70px] max-w-[230px] drop-shadow-xl" />
          ) : (
            <span
              className="pt-1 text-4xl whitespace-nowrap uppercase"
              style={{ ...DISPLAY, color: "#fff", WebkitTextStroke: `2px ${FRAME}`, textShadow: `3px 3px 0 ${FRAME}` }}
            >
              {branding.name}
            </span>
          ))}
        {live && <LiveBug />}
      </div>
      {sponsorOn && (
        <div className="absolute top-[98px] right-6 rounded-md bg-white px-3 py-2 shadow-xl" style={{ border: `3px solid ${FRAME}` }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={scene.sponsor.imageUrl!} alt="" className="h-12 max-w-[150px] object-contain" />
        </div>
      )}
    </>
  );
}

const CHAT_W = 330;

// Latest YouTube chat messages beside the cameras ("Todos + chat").
function ChatPanel({
  messages,
  branding,
  top,
  bottom,
  rect,
}: {
  messages: ChatMessage[];
  branding: ProgramBranding;
  top?: number;
  bottom?: number;
  // A window of a drawn layout (instead of the right-side column).
  rect?: React.CSSProperties;
}) {
  return (
    <div
      data-panel="chat"
      className="chat-panel absolute flex flex-col overflow-hidden rounded-2xl shadow-2xl"
      style={{ ...(rect ?? { right: 24, top, bottom, width: CHAT_W }), background: "#f4f1ea", border: `5px solid ${FRAME}` }}
    >
      <span className="px-4 py-2 text-xl uppercase" style={{ ...CONDENSED, fontWeight: 700, background: branding.primaryColor, color: branding.accentColor }}>
        Chat ao vivo
      </span>
      <div className="flex flex-1 flex-col justify-end gap-2 overflow-hidden p-3">
        {messages.length === 0 && (
          <span className="text-center text-lg text-neutral-500" style={CONDENSED}>
            Mande sua mensagem no chat!
          </span>
        )}
        {messages.slice(-7).map((m) => (
          <div key={m.id} className="chat-in flex items-start gap-2">
            {m.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={m.avatarUrl} alt="" className="mt-0.5 h-8 w-8 shrink-0 rounded-full" />
            ) : (
              <span className="mt-0.5 h-8 w-8 shrink-0 rounded-full" style={{ background: branding.primaryColor }} />
            )}
            <div className="min-w-0 leading-tight">
              <span className="text-[15px] uppercase" style={{ ...CONDENSED, fontWeight: 700, color: FRAME }}>
                {m.author}
              </span>
              <p className="line-clamp-3 text-[17px] text-neutral-800" style={{ ...CONDENSED, fontWeight: 500 }}>
                {m.text}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

// A chat message picked by the director, in the lower third slot.
function HighlightBar({ scene, branding, bottom }: { scene: Scene; branding: ProgramBranding; bottom: number }) {
  const h = scene.highlight;
  return (
    <div className="chat-in absolute right-6 left-6 flex items-stretch shadow-2xl" style={{ bottom, height: GC_H }}>
      <div className="flex items-center justify-center rounded-l-md px-3" style={{ background: FRAME, minWidth: GC_H }}>
        {h.avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={h.avatarUrl} alt="" className="h-[60px] w-[60px] rounded-full" />
        ) : (
          <span className="text-4xl" style={{ ...DISPLAY, color: "#fff" }}>💬</span>
        )}
      </div>
      <div className="relative flex flex-1 flex-col justify-center rounded-r-md px-8" style={{ background: "#f4f1ea", border: `4px solid ${FRAME}`, borderLeft: "none" }}>
        <span
          className="absolute -top-5 left-6 rounded px-3 py-0.5 text-xl uppercase"
          style={{ ...CONDENSED, fontWeight: 700, background: branding.primaryColor, color: branding.accentColor }}
        >
          Pergunta do chat · {h.author}
        </span>
        <span className="line-clamp-2 text-[28px] leading-tight" style={{ ...CONDENSED, fontWeight: 700, color: FRAME }}>
          {h.text}
        </span>
      </div>
    </div>
  );
}

function Countdown({ to }: { to: number }) {
  const now = useNow(true);
  return <>{formatClock(Math.max(0, to - now))}</>;
}

// The team's own pre-live / break / closing art: an image, or a looping video
// (heard only where the composition plays media: Egress and the air monitor).
// A looping video that never stays frozen: if the browser blocks sound, it
// plays muted and the air monitor offers "Ativar som".
function LoopVideo({ src, withSound }: { src: string; withSound: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.muted = !withSound;
    const unlock = () => {
      el.muted = false;
      el.play().catch(() => {});
    };
    el.play().catch((err: DOMException) => {
      if (err?.name !== "NotAllowedError") return;
      el.muted = true;
      el.play().catch(() => {});
      if (withSound) {
        window.dispatchEvent(new Event(AUDIO_BLOCKED));
        window.addEventListener(AUDIO_UNLOCK, unlock, { once: true });
      }
    });
    return () => window.removeEventListener(AUDIO_UNLOCK, unlock);
  }, [withSound]);
  return <video ref={ref} src={src} loop playsInline preload="auto" className="h-full w-full object-cover" />;
}

function ScreenMedia({ scene, withSound }: { scene: Scene; withSound: boolean }) {
  const s = scene.screen;
  const isVideo = /\.(mp4|webm)$/i.test(s.mediaUrl ?? "");
  return (
    <div className="absolute inset-0 z-40 bg-black">
      {isVideo ? (
        // The pre-live video is always silent: the waiting track plays over it.
        <LoopVideo key={s.mediaUrl} src={s.mediaUrl!} withSound={withSound && s.kind !== "espera"} />
      ) : (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={s.mediaUrl!} alt="" className="h-full w-full object-cover" />
      )}
      {s.kind === "espera" && s.countdownTo && (
        <span
          className="absolute right-8 bottom-8 rounded-xl px-5 py-2 text-5xl tabular-nums shadow-2xl"
          style={{ ...DISPLAY, background: FRAME, color: "#fff" }}
        >
          <Countdown to={s.countdownTo} />
        </span>
      )}
    </div>
  );
}

// Fallback rundown screens (pré-live, intervalo, encerramento) in the show's own look.
function InstitutionalScreen({ scene, branding }: { scene: Scene; branding: ProgramBranding }) {
  const s = scene.screen;
  return (
    <div
      className="absolute inset-0 z-40"
      style={{
        background: branding.backgroundUrl
          ? `center / cover no-repeat url(${JSON.stringify(branding.backgroundUrl)})`
          : `radial-gradient(circle at 50% 0%, ${branding.primaryColor}, #0b0b0b 75%)`,
      }}
    >
      <div className="absolute top-8 left-1/2 flex h-[110px] -translate-x-1/2 items-center">
        {branding.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={branding.logoUrl} alt="" className="max-h-full w-auto object-contain drop-shadow-xl" />
        ) : (
          <span
            className="text-6xl whitespace-nowrap uppercase"
            style={{ ...DISPLAY, color: "#fff", WebkitTextStroke: `3px ${FRAME}`, textShadow: `5px 5px 0 ${FRAME}` }}
          >
            {branding.name}
          </span>
        )}
      </div>
      <div className="absolute flex flex-col items-start" style={{ left: 80, top: 230, width: 700 }}>
        <span
          className="rounded px-3 py-1 text-2xl uppercase"
          style={{ ...CONDENSED, fontWeight: 700, background: branding.primaryColor, color: branding.accentColor }}
        >
          {s.label}
        </span>
        <span
          className="mt-4 text-[92px] leading-[0.95] uppercase"
          style={{ ...DISPLAY, color: "#fff", WebkitTextStroke: `3px ${FRAME}`, textShadow: `6px 6px 0 ${FRAME}` }}
        >
          {s.title}
        </span>
        <span className="mt-5 text-3xl text-white/85" style={{ ...CONDENSED, fontWeight: 500 }}>
          {s.subtitle}
        </span>
      </div>
      <div
        className="absolute flex flex-col overflow-hidden rounded-2xl shadow-2xl"
        style={{ right: 80, top: 250, width: 360, background: "#f4f1ea", border: `5px solid ${FRAME}` }}
      >
        <span
          className="px-5 py-2 text-xl uppercase"
          style={{ ...CONDENSED, fontWeight: 700, background: branding.primaryColor, color: branding.accentColor }}
        >
          {s.panelLabel}
        </span>
        <span className="px-5 pt-4 text-[64px] leading-none tabular-nums uppercase" style={{ ...DISPLAY, color: FRAME }}>
          {s.kind === "espera" && s.countdownTo ? <Countdown to={s.countdownTo} /> : s.panelTitle}
        </span>
        <span className="px-5 pt-2 pb-5 text-xl uppercase" style={{ ...CONDENSED, fontWeight: 700, color: "#444" }}>
          {s.panelText}
        </span>
      </div>
    </div>
  );
}

export function ShowComposition({
  scene: sceneOverride,
  withAudio = false,
  media = "off",
  emptyHint,
  onArrange,
  offline = false,
}: {
  // An offline recording: no "AO VIVO" badge.
  offline?: boolean;
  // Renders this scene instead of the on-air one (preview monitor).
  scene?: Scene;
  // Plays on-stage participants' audio (the Egress output needs it).
  withAudio?: boolean;
  // Sound pads, stingers and background track: played, shown muted, or ignored.
  media?: "play" | "silent" | "off";
  emptyHint?: string;
  // Dragging a window onto another calls this with the scene change to apply.
  onArrange?: (patch: Partial<Scene>) => void;
}) {
  const show = parseShowMetadata(useRoomMetadata());
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );
  const audioTracks = useTracks([Track.Source.Microphone, Track.Source.ScreenShareAudio], { onlySubscribed: true });

  if (!show) {
    return (
      <ScaledCanvas>
        <div className="h-full w-full bg-black" />
      </ScaledCanvas>
    );
  }

  const branding = show.program;
  const scene = sceneOverride ?? show.scene;
  const all = dedupeTracks(tracks);
  // "all": everyone in the room, in join order; otherwise the director's picks.
  // In "all", the director's own browser only counts once it shows a camera.
  const showsVideo = (t: TrackReferenceOrPlaceholder) => isTrackReference(t) && !t.publication.isMuted;
  const onStageIds =
    scene.stageMode === "all"
      ? [
          ...new Set(
            all
              // The stream's own renderer (Egress) is in the room too: never a window.
              .filter((t) => !t.participant.identity.startsWith("layout-viewer"))
              // A director with the camera off stays on screen if they have a photo.
              .filter(
                (t) =>
                  !t.participant.identity.startsWith("host-") ||
                  showsVideo(t) ||
                  Boolean(show.looks?.[personKey(t.participant.name || t.participant.identity)]?.photo),
              )
              .map((t) => t.participant.identity),
          ),
        ]
      : scene.onStage;
  // "all" follows the order the director arranged by dragging; newcomers go last.
  const ranked =
    scene.stageMode === "all" && scene.order.length
      ? [...onStageIds].sort((a, b) => {
          const ia = scene.order.indexOf(a);
          const ib = scene.order.indexOf(b);
          return (ia < 0 ? 1e6 + onStageIds.indexOf(a) : ia) - (ib < 0 ? 1e6 + onStageIds.indexOf(b) : ib);
        })
      : onStageIds;
  const order = new Map(ranked.map((id, i) => [id, i]));
  const stage = all
    .filter((t) => order.has(t.participant.identity))
    // The grid ("Todos") is people only: a shared screen never takes a window.
    .filter((t) => scene.layout !== "auto" || t.source !== Track.Source.ScreenShare)
    .sort((a, b) => order.get(a.participant.identity)! - order.get(b.participant.identity)!);
  // Everyone in the room (a drawn window can show someone not "on stage").
  const pool = all.filter((t) => !t.participant.identity.startsWith("layout-viewer"));
  // Who is heard: the people on stage, plus anyone shown in a drawn window.
  const audible = new Set(order.keys());
  if (scene.layout === "custom") for (const t of resolveCustom(scene, stage, pool)) if (t) audible.add(t.participant.identity);

  // Swap two windows: with the big window involved, the other becomes the
  // featured one; otherwise they trade places in the order.
  const swap = onArrange
    ? (from: string, to: string) => {
        const featuredLayout = scene.layout !== "auto";
        const featuredId = featuredLayout ? pickFeatured(stage, scene)?.participant.identity : undefined;
        if (featuredId && (from === featuredId || to === featuredId)) {
          onArrange({ featured: from === featuredId ? to : from });
          return;
        }
        // Manual: swap inside the director's list (keeps people who are offline).
        const ids = scene.stageMode === "manual" ? [...scene.onStage] : [...new Set(stage.map((s) => s.participant.identity))];
        const a = ids.indexOf(from);
        const b = ids.indexOf(to);
        if (a < 0 || b < 0) return;
        [ids[a], ids[b]] = [ids[b], ids[a]];
        onArrange(scene.stageMode === "manual" ? { onStage: ids } : { order: ids });
      }
    : null;

  const tickerOn = scene.ticker.visible && scene.ticker.text.trim() !== "";
  const highlightOn = scene.highlight.visible && scene.highlight.text.trim() !== "";
  // The highlighted chat question takes the lower third slot while it's up.
  const gcOn = !highlightOn && scene.gc.visible && scene.gc.title.trim() !== "";
  const chatOn = scene.chat.visible;
  const barOn = scene.scoreboard.visible && scene.scoreboard.style === "bar";
  const bugOn = scene.scoreboard.visible && scene.scoreboard.style === "bug";
  const themeTab = Boolean(scene.scoreboard.theme.name || scene.scoreboard.theme.logoUrl);
  const webOn = scene.web.visible && scene.web.url !== "";
  const tierOn = scene.tierList.visible;
  const tierSplit = tierOn && scene.tierList.mode === "split";
  // Seleção: whole screen, or a pitch panel on the left with the cameras on the right.
  const selOn = scene.selecao.visible;
  const selSplit = selOn && scene.selecao.mode === "split" && !tierSplit;
  // The tier list panel takes the left side; a side web widget then goes right.
  const webSide = webOn && (scene.web.position === "left" || scene.web.position === "right") ? scene.web.position : null;
  const side = tierSplit && webSide ? "right" : webSide;
  const tweet = scene.tweet.visible ? scene.tweet.card : null;
  const mediaOn = scene.media.visible && scene.media.url !== null;
  // Beside the cameras: left, or right when the tier list panel holds the left.
  const tweetSide = tweet && scene.tweet.mode === "side" ? (tierSplit || side === "left" ? "right" : "left") : null;

  // Bottom-up stack: ticker, scoreboard bar, GC; the stage fills what's left.
  let y = tickerOn ? TICKER_H + 12 : 18;
  // Live round over the cameras: the scores strip sits just above the ticker.
  const round = show.round;
  const drawn = (src: string) => scene.layout === "custom" && scene.custom.some((c) => c.source === src);
  const stripOn = scene.roundOverlay.strip && !drawn("placares") && Boolean(round?.matches.length);
  const stripBottom = y;
  if (stripOn) y += STRIP_H + 12;
  const miniRows = scene.roundOverlay.table && !drawn("tabela") ? (round?.table[0]?.rows ?? []).filter((r) => r.rank >= scene.roundOverlay.from && r.rank <= scene.roundOverlay.to) : [];
  const miniOn = miniRows.length > 0;
  const barBottom = y;
  if (barOn) y += BAR_H + (themeTab ? 40 : 14);
  const gcBottom = y;
  if (gcOn || highlightOn) y += GC_H + 22;
  const headerOn = scene.showLogo;
  // The logo + live bug sit in the top-right corner (about 96 px tall).
  // Room under the scoreboard (competition tab + score bar) so it never touches a window.
  const top = bugOn ? (themeTab ? 140 : 108) : headerOn ? 104 : 90;
  // The Pix QR card takes its own column, like the chat (the cameras make room).
  const qrSide = show.qr?.side ?? null;
  const box: Box = {
    top,
    left: (selSplit ? 24 + SELECAO_W + 16 : tierSplit ? 24 + TIER_W + 16 : side === "left" ? 24 + SIDE_W + 16 : tweetSide === "left" ? 24 + TWEET_W + 16 : 24) + (qrSide === "left" ? QR_W + 16 : 0),
    right:
      (side === "right" ? 24 + SIDE_W + 16 : 24) +
      (chatOn ? CHAT_W + 16 : 0) +
      (tweetSide === "right" ? TWEET_W + 16 : 0) +
      (qrSide === "right" ? QR_W + 16 : 0) +
      (miniOn ? MINI_W + 16 : 0),
    bottom: Math.max(y, 24),
  };
  // Re-keys the stage when the arrangement changes, so a cut fades in.
  const arrangement = `${scene.layout}:${scene.featuredSide}:${scene.layout === "custom" ? JSON.stringify(scene.custom) : ""}|${stage.map((t) => `${t.participant.identity}:${t.source}`).join(",")}|${chatOn}|${qrSide}|${side}|${tierSplit}|${tweetSide}|${mediaOn ? `${scene.media.mode}:${scene.media.url}` : ""}|${stripOn}|${miniOn}|${selSplit}`;

  return (
    <ScaledCanvas>
      <div
        className="relative h-full w-full"
        style={{
          background: branding.backgroundUrl
            ? `center / cover no-repeat url(${JSON.stringify(branding.backgroundUrl)})`
            : `radial-gradient(circle at 50% 0%, ${branding.primaryColor}, #0b0b0b 75%)`,
        }}
      >
        <SwapContext.Provider value={swap}>
        <LooksContext.Provider value={show.looks ?? {}}>
        <CropContext.Provider value={scene.screenCrop}>
        <div key={arrangement} className="scene-fade absolute inset-0">
          {mediaOn && scene.media.mode !== "full" ? (
            <MediaStage stage={stage} scene={scene} branding={branding} box={box} withSound={media === "play"} />
          ) : (
            <Stage stage={stage} scene={scene} branding={branding} box={box} pool={pool} chat={show.chat ?? []} round={show.round ?? null} />
          )}
        </div>
        </CropContext.Provider>
        </LooksContext.Provider>
        </SwapContext.Provider>
        {mediaOn && scene.media.mode === "full" && (
          <div className="scene-fade absolute inset-0 z-[31]">
            <ProjectedMediaView media={scene.media} withSound={media === "play"} />
          </div>
        )}
        {tierSplit && <TierPanel list={scene.tierList} top={box.top} bottom={box.bottom} />}
        {selSplit && <SelecaoBoard sel={scene.selecao} rect={{ left: 24, top: box.top, width: SELECAO_W, height: CANVAS_H - box.top - box.bottom }} />}
        {tweet && tweetSide && (
          <TweetCardView
            key={tweet.id}
            card={tweet}
            style={{
              top: box.top,
              height: CANVAS_H - box.top - box.bottom,
              width: TWEET_W,
              ...(tweetSide === "left" ? { left: 24 } : { right: 24 + (chatOn ? CHAT_W + 16 : 0) }),
            }}
          />
        )}
        {tweet && !tweetSide && (
          <>
            <div className="scene-fade absolute inset-0 z-[33] bg-black/55" />
            <div className="absolute inset-0 z-[33] flex items-center justify-center">
              <TweetCardView
                key={tweet.id}
                big
                card={tweet}
                style={{ position: "relative", width: tweet.photo ? 700 : 800, height: tweet.photo ? 648 : undefined, maxHeight: 648 }}
              />
            </div>
          </>
        )}
        {chatOn && <ChatPanel messages={show.chat ?? []} branding={branding} top={box.top} bottom={box.bottom} />}
        {webOn && <WebOverlay scene={scene} box={box} />}
        <Header scene={scene} branding={branding} bugOn={bugOn} live={!offline} />
        {bugOn && <ScoreboardBug scene={scene} branding={branding} />}
        {barOn && <ScoreboardBar scene={scene} bottom={barBottom} />}
        {gcOn && <GcBar key={`${scene.gc.subtitle}|${scene.gc.title}`} scene={scene} branding={branding} bottom={gcBottom} />}
        {highlightOn && <HighlightBar scene={scene} branding={branding} bottom={gcBottom} />}
        {tickerOn && <Ticker scene={scene} branding={branding} />}
        {stage.length === 0 && emptyHint && (
          <div className="absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-3xl text-white/70" style={CONDENSED}>
            {emptyHint}
          </div>
        )}
        {/* Preview monitor: the tag alone (on air, the alerts layer draws it, so goals grow out of it). */}
        {sceneOverride && scene.roundOverlay.badge && round && round.matches.length > 0 && <ScoreBadge matches={round.matches} logo={competitionLogo(round.competition)} big={scene.roundOverlay.badgeBig} center={scene.roundOverlay.badgeCenter} featuredId={round.featuredId} />}
        {stripOn && round && (
          <RoundStrip matches={round.matches} logo={competitionLogo(round.competition)} rect={{ left: 24, width: CANVAS_W - 48, top: CANVAS_H - stripBottom - STRIP_H, height: STRIP_H }} />
        )}
        {miniOn && (
          <MiniTable
            rows={miniRows}
            title={scene.roundOverlay.title}
            logo={competitionLogo(round?.competition)}
            rect={{
              top,
              left: CANVAS_W - MINI_W - (24 + (chatOn ? CHAT_W + 16 : 0) + (qrSide === "right" ? QR_W + 16 : 0)),
              width: MINI_W,
              height: CANVAS_H - top - box.bottom,
            }}
          />
        )}
        {selOn && scene.selecao.mode === "full" && <SelecaoScreen sel={scene.selecao} branding={branding} />}
        {tierOn && !tierSplit && <TierScreen list={scene.tierList} branding={branding} />}
        {scene.board.kind !== "none" && <BoardScreen board={withLiveRound(scene.board, show.round)} branding={branding} live={isLiveBoard(scene.board, show.round)} />}
        {scene.screen.kind !== "none" &&
          (scene.screen.mediaUrl ? (
            <ScreenMedia scene={scene} withSound={media === "play"} />
          ) : scene.screen.kind === "encerramento" && ANIMATED_CLOSING.has(branding.slug) ? (
            <ClosingScreen branding={branding} />
          ) : (
            <InstitutionalScreen scene={scene} branding={branding} />
          ))}
        {show.qr && <PixQrBox qr={show.qr} branding={branding} top={top} inset={show.qr.side === "right" && chatOn ? 24 + CHAT_W + 16 : 24} />}
        {/* Donation alerts (LivePix overlay), made for a 1920x1080 browser
            source: drawn at that size and scaled to the canvas. Only where the
            show plays (stream and air monitor), so the alert isn't heard twice. */}
        {show.alerts && media === "play" && (
          <iframe
            src={show.alerts}
            title="Alertas"
            allow="autoplay"
            className="pointer-events-none absolute top-0 left-0 z-[56] origin-top-left border-0"
            style={{ width: 1920, height: 1080, transform: `scale(${CANVAS_W / 1920})`, background: "transparent", colorScheme: "normal" }}
          />
        )}
        {!sceneOverride && (
          <RoundAlerts
            alerts={show.round?.alerts ?? []}
            withSound={media === "play"}
            badge={scene.roundOverlay.badge && show.round ? { matches: show.round.matches, logo: competitionLogo(show.round.competition), big: scene.roundOverlay.badgeBig, center: scene.roundOverlay.badgeCenter, featuredId: show.round.featuredId } : null}
          />
        )}
        {media !== "off" && <MediaLayer silent={media === "silent"} preload={show.sounds} step={scene.step} />}
        {!sceneOverride && media !== "off" && (
          <TransitionLayer at={scene.transitionAt} config={show.transition} branding={branding} withSound={media === "play"} />
        )}
      </div>
      {media === "play" && <MusicLayer music={scene.music} />}
      {withAudio &&
        audioTracks
          .filter((t) => audible.has(t.participant.identity))
          .map((t) => <AudioTrack key={t.publication.trackSid} trackRef={t} />)}
    </ScaledCanvas>
  );
}
