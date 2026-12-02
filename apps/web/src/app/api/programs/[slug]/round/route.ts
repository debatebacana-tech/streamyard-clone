import { NextResponse } from "next/server";
import { hostProgram } from "@/lib/hostProgram";
import { liveRoundStatus, manualGoal, setFeatured, startLiveRound, stopLiveRound, testGoalAlert, undoManualGoal } from "@/lib/liveRound";
import { configOf, getProgram, listPrograms, syncProgramRoom } from "@/lib/programs";

type Params = { params: Promise<{ slug: string }> };

// Live round (scores, live table, goal alerts): followed by the server while on.
async function pushToRoom(slug: string) {
  const program = await getProgram(slug);
  if (program) await syncProgramRoom(program).catch((err) => console.error("round sync failed", err));
}

const GOL = /gol/i;

// The team's own goal call for the live round (shipped with the studio).
const GOAL_SOUND = "/sounds/gol-rodada.mp3";

// Fallback: the program's "Gol Bacana" quick sound, or the first program that has one.
async function goalSoundFallback(slug: string): Promise<string | null> {
  const programs = await listPrograms();
  const own = programs.find((p) => p.slug === slug);
  for (const p of own ? [own, ...programs.filter((x) => x !== own)] : programs) {
    const sounds = configOf(p).hotSounds.filter((s) => s.url);
    const hit = sounds.find((s) => s.id === "gol-bacana") ?? sounds.find((s) => GOL.test(s.label));
    if (hit?.url) return hit.url;
  }
  return null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export async function GET(_request: Request, { params }: Params) {
  const { program, error } = await hostProgram(params);
  if (error) return error;
  return NextResponse.json({ status: liveRoundStatus(program.slug) });
}

export async function POST(request: Request, { params }: Params) {
  const { program, error } = await hostProgram(params);
  if (error) return error;
  const body = await request.json().catch(() => null);

  if (body?.action === "start") {
    const { competition, from, to } = body as { competition?: unknown; from?: unknown; to?: unknown };
    if (typeof competition !== "string" || typeof from !== "string" || typeof to !== "string" || !DAY.test(from) || !DAY.test(to)) {
      return NextResponse.json({ error: "Escolha a competição e as datas da rodada" }, { status: 400 });
    }
    try {
      const status = startLiveRound(program.slug, { competition, from, to, sound: GOAL_SOUND ?? (await goalSoundFallback(program.slug)) }, (slug) => void pushToRoom(slug));
      return NextResponse.json({ status });
    } catch (err) {
      return NextResponse.json({ error: err instanceof Error ? err.message : "Falha" }, { status: 400 });
    }
  }
  if (body?.action === "stop") {
    stopLiveRound(program.slug);
    return NextResponse.json({ status: liveRoundStatus(program.slug) });
  }
  if (body?.action === "feature") {
    setFeatured(program.slug, typeof body.match === "string" && body.match ? body.match : null);
    return NextResponse.json({ status: liveRoundStatus(program.slug) });
  }
  if (body?.action === "goal" && typeof body.match === "string" && (body.side === "home" || body.side === "away")) {
    if (!manualGoal(program.slug, body.match, body.side)) return NextResponse.json({ error: "Jogo não encontrado na rodada ao vivo" }, { status: 404 });
    return NextResponse.json({ status: liveRoundStatus(program.slug) });
  }
  if (body?.action === "undo" && typeof body.match === "string") {
    undoManualGoal(program.slug, body.match);
    return NextResponse.json({ status: liveRoundStatus(program.slug) });
  }
  if (body?.action === "test") {
    if (!testGoalAlert(program.slug)) return NextResponse.json({ error: "Ligue a rodada ao vivo e espere os jogos carregarem" }, { status: 409 });
    return NextResponse.json({ status: liveRoundStatus(program.slug) });
  }
  return NextResponse.json({ error: "Ação inválida" }, { status: 400 });
}
