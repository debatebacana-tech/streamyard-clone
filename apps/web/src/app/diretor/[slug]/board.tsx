"use client";

import { useEffect, useState } from "react";
import { COMPETITIONS } from "@/lib/competitions";
import type { Board, BoardGroup, BoardMatch, BracketRound } from "@/lib/scene";
import { useDirector } from "./context";

// Round fixtures and standings pulled automatically (ESPN) and shown full
// screen in the show's look.

const input = "rounded-md border border-neutral-700 bg-neutral-800 px-2 py-1.5 text-sm outline-none focus:border-neutral-500";
const btn = "rounded-md bg-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-600 disabled:opacity-40";
const btnOn = "rounded-md bg-red-600 px-3 py-1.5 text-sm font-medium hover:bg-red-500 disabled:opacity-40";
const btnGo = "rounded-md bg-emerald-600 px-3 py-1.5 text-sm font-medium hover:bg-emerald-500 disabled:opacity-40";

type Kind = "tabela" | "jogos" | "chave";
type Data = { groups?: BoardGroup[]; matches?: BoardMatch[]; bracket?: BracketRound[]; logo: string | null; round?: number | null };

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });

async function fetchBoard(competition: string, kind: Kind, from: string, to: string): Promise<Data> {
  const q = new URLSearchParams({ competition, kind, from, to });
  const res = await fetch(`/api/football?${q}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? "Falha ao buscar");
  return data;
}

function boardPatch(kind: Kind, competition: string, title: string, subtitle: string, data: Data): Partial<Board> {
  return {
    kind,
    competition,
    title,
    subtitle,
    logo: data.logo,
    groups: kind === "tabela" ? (data.groups ?? []) : [],
    matches: kind === "jogos" ? (data.matches ?? []) : [],
    bracket: kind === "chave" ? (data.bracket ?? []) : [],
  };
}

const label = (id: string) => COMPETITIONS.find((c) => c.id === id)?.label ?? "";
const short = (id: string) => COMPETITIONS.find((c) => c.id === id)?.short ?? "";
const comp = (id: string) => COMPETITIONS.find((c) => c.id === id);

type RoundStatus = {
  running: boolean;
  competition: string | null;
  from: string | null;
  to: string | null;
  updatedAt: number | null;
  live: number;
  finished: number;
  error: string | null;
  games: { id: string; home: string; away: string; score: [number, number] | null; state: "pre" | "in" | "post"; manual: boolean }[];
  featuredId: string | null;
};

// Live round: the server follows the matches by itself; the screens update and
// goals pop up on the stream with the Gol Bacana sound.
const RANGES = [
  { label: "Libertadores (4º–9º)", from: 4, to: 9, title: "BRIGA PELA LIBERTADORES" },
  { label: "Rebaixamento (12º–18º)", from: 12, to: 18, title: "CONTRA O REBAIXAMENTO" },
  { label: "Rebaixamento (12º–20º)", from: 12, to: 20, title: "CONTRA O REBAIXAMENTO" },
];

// Over the cameras: scores strip at the bottom and a mini table in the corner.
function CameraOverlay() {
  const { scenes, patch } = useDirector();
  const o = scenes.live.roundOverlay;
  const set = (p: Partial<typeof o>) => patch({ roundOverlay: p }, { air: true });
  const toggle = (on: boolean) => (on ? btnOn : btn);
  return (
    <div className="space-y-2 rounded-md bg-neutral-900 p-2">
      <p className="text-xs font-semibold text-neutral-300">Na cena das câmeras (entra e sai na hora)</p>
      <p className="text-[11px] text-neutral-500">Aparecem quando as câmeras estão no ar: com os jogos ou a classificação em tela cheia, eles ficam por trás.</p>
      <div className="flex flex-wrap gap-2">
        <button className={toggle(o.badge)} onClick={() => set({ badge: !o.badge })}>
          {o.badge ? "✓ Etiqueta no canto" : "Etiqueta no canto"}
        </button>
        {o.badge && (
          <button className={toggle(o.badgeBig)} onClick={() => set({ badgeBig: !o.badgeBig })}>
            {o.badgeBig ? "✓ Etiqueta grande" : "Etiqueta grande"}
          </button>
        )}
        {o.badge && (
          <button className={toggle(o.badgeCenter)} onClick={() => set({ badgeCenter: !o.badgeCenter })}>
            {o.badgeCenter ? "✓ No meio, em cima" : "No meio, em cima"}
          </button>
        )}
        <button className={toggle(o.strip)} onClick={() => set({ strip: !o.strip })}>
          {o.strip ? "✓ Faixa de placares" : "Faixa de placares"}
        </button>
        <button className={toggle(o.table)} onClick={() => set({ table: !o.table })}>
          {o.table ? "✓ Mini tabela" : "Mini tabela"}
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
        {RANGES.map((r) => (
          <button
            key={r.label}
            className={`rounded-md px-2 py-1 ${o.from === r.from && o.to === r.to ? "bg-[#DFFF00] font-bold text-black" : "bg-neutral-800 hover:bg-neutral-700"}`}
            onClick={() => set({ from: r.from, to: r.to, title: r.title, table: true })}
          >
            {r.label}
          </button>
        ))}
        <span>
          do <input type="number" min={1} max={20} className={`${input} w-14`} value={o.from} onChange={(e) => set({ from: Number(e.target.value) || 1 })} />º ao{" "}
          <input type="number" min={1} max={20} className={`${input} w-14`} value={o.to} onChange={(e) => set({ to: Number(e.target.value) || 1 })} />º
        </span>
      </div>
      <input className={`${input} w-full`} value={o.title} maxLength={40} placeholder="Título da mini tabela" onChange={(e) => set({ title: e.target.value })} />
    </div>
  );
}

function LiveRoundBox({
  competition,
  from,
  to,
  setFrom,
  setTo,
  title,
  subtitle,
}: {
  competition: string;
  from: string;
  to: string;
  setFrom: (v: string) => void;
  setTo: (v: string) => void;
  title: string;
  subtitle: string;
}) {
  const { slug, patch } = useDirector();
  const [status, setStatus] = useState<RoundStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    const load = async () => {
      const res = await fetch(`/api/programs/${slug}/round`).catch(() => null);
      const data = await res?.json().catch(() => null);
      if (alive && data?.status) setStatus(data.status);
      if (alive) setNow(Date.now());
    };
    void load();
    const id = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [slug]);

  async function act(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/programs/${slug}/round`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    if (!res?.ok) setError(data?.error ?? "Falha");
    if (data?.status) setStatus(data.status);
    setBusy(false);
  }

  const running = status?.running ?? false;
  const followed = status?.competition ?? competition;
  const onAir = (kind: "jogos" | "tabela") =>
    patch(
      {
        board: {
          kind,
          competition: followed,
          title: title || (kind === "jogos" ? "JOGOS AO VIVO" : "AO VIVO"),
          subtitle: subtitle || short(followed),
          logo: comp(followed)?.logo ?? null,
          groups: [],
          matches: [],
          bracket: [],
        },
      },
      { air: true },
    );
  const ago = status?.updatedAt ? Math.max(0, Math.round((now - status.updatedAt) / 1000)) : null;

  return (
    <div className="space-y-2 rounded-md border-2 border-[#DFFF00]/60 bg-neutral-950 p-3">
      <p className="text-sm font-bold">⚽ Rodada ao vivo (placares, tabela e gols sozinhos)</p>
      {!running ? (
        <>
          <p className="text-[11px] text-neutral-400">
            Usa a competição e as datas acima. Ligue antes dos jogos começarem: o servidor acompanha os placares (a cada ~20 s), recalcula a classificação “se
            terminasse agora” e avisa cada gol na tela, com o som do Gol Bacana.
          </p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
            Jogos de <input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} />
            até <input type="date" className={input} value={to} onChange={(e) => setTo(e.target.value)} />
            <button className="rounded-md bg-neutral-800 px-2 py-1 hover:bg-neutral-700" onClick={() => (setFrom(isoDay(0)), setTo(isoDay(0)))}>
              Só hoje
            </button>
          </div>
          <button className={btnGo} disabled={busy} onClick={() => act({ action: "start", competition, from, to })}>
            {busy ? "Ligando..." : `Ligar rodada ao vivo · ${short(competition) || label(competition)}`}
          </button>
        </>
      ) : (
        <>
          <p className="text-xs text-neutral-300">
            <span className="font-bold text-emerald-400">● Acompanhando</span> {label(followed)} · {status?.live ?? 0} ao vivo · {status?.finished ?? 0} encerrados
            {ago !== null && <span className="text-neutral-500"> · atualizado há {ago}s</span>}
            {status?.from && (
              <span className="text-neutral-500">
                {" "}
                · jogos de {status.from.split("-").reverse().join("/")}
                {status.to !== status.from && ` a ${status.to?.split("-").reverse().join("/")}`} (para trocar: Desligar)
              </span>
            )}
          </p>
          {status?.error && <p className="text-xs text-amber-400">{status.error}</p>}
          {(status?.games.length ?? 0) > 1 && (
            <label className="flex flex-wrap items-center gap-2 text-xs text-neutral-300">
              <span className="font-semibold">Jogo das escalações, cartões e substituições:</span>
              <select className={input} value={status?.featuredId ?? ""} onChange={(e) => act({ action: "feature", match: e.target.value })}>
                <option value="">Automático (o primeiro em andamento)</option>
                {(status?.games ?? []).map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.home} x {g.away}
                  </option>
                ))}
              </select>
            </label>
          )}
          {(status?.games ?? []).some((g) => g.state !== "post") && (
            <div className="space-y-1 rounded-md bg-neutral-900 p-2">
              <p className="text-xs font-semibold text-neutral-300">⚽ Gol agora (viu no campinho? clique: o aviso entra na hora; quando a ESPN confirmar, não repete)</p>
              {(status?.games ?? [])
                .filter((g) => g.state !== "post")
                .map((g) => (
                  <div key={g.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <button className={btnGo} disabled={busy} onClick={() => act({ action: "goal", match: g.id, side: "home" })}>
                      ⚽ Gol {g.home}
                    </button>
                    <span className="w-14 text-center font-bold tabular-nums">{g.score ? `${g.score[0]} x ${g.score[1]}` : "x"}</span>
                    <button className={btnGo} disabled={busy} onClick={() => act({ action: "goal", match: g.id, side: "away" })}>
                      ⚽ Gol {g.away}
                    </button>
                    {g.manual && (
                      <button className={btn} disabled={busy} onClick={() => act({ action: "undo", match: g.id })}>
                        Desfazer gol manual
                      </button>
                    )}
                  </div>
                ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button className={btnOn} onClick={() => onAir("jogos")}>
              No ar: jogos ao vivo
            </button>
            <button className={btnOn} onClick={() => onAir("tabela")}>
              No ar: classificação ao vivo
            </button>
            <button className={btnGo} onClick={() => patch({ board: { kind: "none" } }, { air: true })}>
              Voltar para as câmeras
            </button>
            <button className={btn} disabled={busy} onClick={() => act({ action: "test" })}>
              Testar aviso de gol
            </button>
            <button className={btn} disabled={busy} onClick={() => act({ action: "stop" })}>
              Desligar
            </button>
          </div>
          <CameraOverlay />
          <p className="text-[11px] text-neutral-500">
            Os avisos de gol aparecem em qualquer cena, até com as câmeras. A fonte (ESPN) costuma atrasar 30 a 60 s em relação à TV.
          </p>
        </>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
    </div>
  );
}

export function BoardPanel() {
  const { scenes, patch, direct } = useDirector();
  const [competition, setCompetition] = useState(scenes.draft.board.competition || "bra.1");
  const [from, setFrom] = useState(() => isoDay(-3));
  const [to, setTo] = useState(() => isoDay(3));
  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState(() => short(scenes.draft.board.competition || "bra.1"));
  const [busy, setBusy] = useState<Kind | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<{ kind: Kind; data: Data } | null>(null);
  const live = scenes.live.board;
  const draft = scenes.draft.board;

  async function load(kind: Kind) {
    setBusy(kind);
    setError(null);
    try {
      const data = await fetchBoard(competition, kind, from, to);
      setData({ kind, data });
      // Suggest the round from the table (leagues only); the director can edit it.
      if (!title.trim() && kind !== "chave") {
        const table = kind === "tabela" ? data : await fetchBoard(competition, "tabela", from, to).catch(() => null);
        const played = table?.round;
        const ahead = kind === "jogos" && (data.matches ?? []).some((m) => m.state === "pre");
        if (played) setTitle(`${played + (ahead ? 1 : 0)}ª RODADA`);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Falha");
    }
    setBusy(null);
  }

  function show(air: boolean) {
    if (!data) return;
    patch({ board: boardPatch(data.kind, competition, title.trim(), subtitle.trim(), data.data) }, { air });
  }

  function pickCompetition(id: string) {
    setCompetition(id);
    setSubtitle(short(id));
    setTitle("");
    setData(null);
  }

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-[1fr_1.1fr]">
      <div className="space-y-3">
        <label className="block space-y-1">
          <span className="text-xs text-neutral-400">Competição</span>
          <select className={`${input} w-full`} value={competition} onChange={(e) => pickCompetition(e.target.value)}>
            {COMPETITIONS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>

        <div className="grid grid-cols-2 gap-2">
          <label className="space-y-1">
            <span className="text-xs text-neutral-400">Competição (texto espaçado)</span>
            <input className={`${input} w-full`} value={subtitle} maxLength={80} onChange={(e) => setSubtitle(e.target.value)} />
          </label>
          <label className="space-y-1">
            <span className="text-xs text-neutral-400">Rodada (preenche sozinho)</span>
            <input className={`${input} w-full`} value={title} maxLength={60} placeholder="ex: 33ª RODADA" onChange={(e) => setTitle(e.target.value)} />
          </label>
        </div>

        {!comp(competition)?.cup && <LiveRoundBox competition={competition} from={from} to={to} setFrom={setFrom} setTo={setTo} title={title.trim()} subtitle={subtitle.trim()} />}

        {comp(competition)?.knockout && (
          <div className="space-y-2 rounded-md bg-neutral-950 p-3">
            <p className="text-sm font-semibold">Chaveamento (mata-mata)</p>
            <button className={btn} disabled={busy !== null} onClick={() => load("chave")}>
              {busy === "chave" ? "Buscando..." : "Buscar chaveamento atualizado"}
            </button>
            <p className="text-[11px] text-neutral-500">Das quartas (ou oitavas) até a final, com o placar agregado e os pênaltis.</p>
          </div>
        )}

        {!comp(competition)?.cup && (
          <div className="space-y-2 rounded-md bg-neutral-950 p-3">
            <p className="text-sm font-semibold">Classificação</p>
            <button className={btn} disabled={busy !== null} onClick={() => load("tabela")}>
              {busy === "tabela" ? "Buscando..." : "Buscar tabela atualizada"}
            </button>
          </div>
        )}

        <div className="space-y-2 rounded-md bg-neutral-950 p-3">
          <p className="text-sm font-semibold">Jogos da rodada</p>
          <div className="flex flex-wrap items-center gap-2 text-xs text-neutral-400">
            de <input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} />
            até <input type="date" className={input} value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <button className={btn} disabled={busy !== null} onClick={() => load("jogos")}>
            {busy === "jogos" ? "Buscando..." : "Buscar jogos"}
          </button>
          <p className="text-[11px] text-neutral-500">Pegue as datas da rodada (ex: sábado a quarta). Placares ao vivo atualizam sozinhos enquanto a tela estiver no ar.</p>
        </div>

        {error && <p className="text-xs text-red-400">{error}</p>}

        <div className="space-y-2 rounded-md bg-neutral-950 p-3 text-sm">
          <p>
            <span className="text-neutral-400">No ar: </span>
            {live.kind === "none" ? "nenhuma" : live.kind === "tabela" ? "Classificação" : live.kind === "chave" ? "Chaveamento" : "Jogos da rodada"}
            {live.kind !== "none" && <span className="text-neutral-500"> · {label(live.competition)}</span>}
          </p>
          <div className="flex flex-wrap gap-2">
            {draft.kind !== "none" && !direct && (
              <button className={btn} onClick={() => patch({ board: { kind: "none" } })}>
                Tirar da prévia
              </button>
            )}
            {live.kind !== "none" && (
              <button className={btn} onClick={() => patch({ board: { kind: "none" } }, { air: true })}>
                Tirar do ar
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex max-h-[520px] flex-col overflow-hidden rounded-md border border-neutral-800">
        <div className="flex items-center gap-2 border-b border-neutral-800 px-3 py-2">
          <p className="flex-1 text-xs font-semibold text-neutral-400">
            {data ? (data.kind === "tabela" ? "CLASSIFICAÇÃO" : data.kind === "chave" ? "CHAVEAMENTO" : "JOGOS") : "PRÉVIA DOS DADOS"}
          </p>
          {data && !direct && (
            <button className={btnGo} onClick={() => show(false)}>
              Mandar para a prévia
            </button>
          )}
          {data && (
            <button className={btnOn} onClick={() => show(true)}>
              Pôr no ar
            </button>
          )}
        </div>
        <div className="flex-1 overflow-y-auto p-2 text-sm">
          {!data && <p className="p-3 text-neutral-500">Escolha a competição e clique em buscar.</p>}
          {data?.kind === "tabela" &&
            (data.data.groups ?? []).map((g, gi) => (
              <div key={gi} className="mb-2">
                {g.name && <p className="px-1 text-xs font-bold text-neutral-400">{g.name}</p>}
                {g.rows.map((r) => (
                  <p key={r.rank + r.team.name} className="flex gap-2 px-1 py-0.5">
                    <span className="w-6 text-right text-neutral-500">{r.rank}</span>
                    <span className="flex-1">{r.team.name}</span>
                    <span className="w-10 text-right text-neutral-500">{r.played}j</span>
                    <span className="w-10 text-right font-bold">{r.points}</span>
                  </p>
                ))}
              </div>
            ))}
          {data?.kind === "chave" &&
            (data.data.bracket ?? []).map((r) => (
              <div key={r.name} className="mb-2">
                <p className="px-1 text-xs font-bold text-neutral-400">{r.name}</p>
                {r.ties.map((t, i) => (
                  <p key={i} className="flex gap-2 px-1 py-0.5">
                    <span className={`flex-1 text-right ${t.winner === "a" ? "font-bold text-emerald-300" : ""}`}>{t.a?.name ?? "A definir"}</span>
                    <span className="w-14 text-center font-bold">{t.a?.agg ?? "–"} × {t.b?.agg ?? "–"}</span>
                    <span className={`flex-1 ${t.winner === "b" ? "font-bold text-emerald-300" : ""}`}>{t.b?.name ?? "A definir"}</span>
                    {t.note && <span className="text-xs text-neutral-500">{t.note}</span>}
                  </p>
                ))}
              </div>
            ))}
          {data?.kind === "jogos" &&
            ((data.data.matches ?? []).length === 0 ? (
              <p className="p-3 text-neutral-500">Nenhum jogo nessas datas.</p>
            ) : (
              (data.data.matches ?? []).map((m, i) => (
                <p key={i} className="flex gap-2 px-1 py-0.5">
                  <span className="w-24 text-neutral-500">
                    {new Date(m.date).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                  </span>
                  <span className="flex-1 text-right">{m.home.name}</span>
                  <span className="w-14 text-center font-bold">{m.home.score === null ? "×" : `${m.home.score} - ${m.away.score}`}</span>
                  <span className="flex-1">{m.away.name}</span>
                  {m.state === "in" && <span className="text-red-400">● {m.detail}</span>}
                </p>
              ))
            ))}
        </div>
      </div>
    </div>
  );
}

// Keeps live scores fresh while the fixtures board is on air (mounted for the
// whole director session, whatever tab is open).
export function BoardAutoRefresh() {
  const { scenes, sceneRequest } = useDirector();
  const board = scenes.live.board;
  const live = board.kind === "jogos" && board.matches.some((m) => m.state !== "post");
  const dates = board.matches.map((m) => m.date);
  const range = dates.length
    ? [Math.min(...dates), Math.max(...dates)].map((d) => new Date(d).toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" }))
    : null;
  const key = live && range ? `${board.competition}|${range[0]}|${range[1]}` : null;

  useEffect(() => {
    if (!key) return;
    const [competition, from, to] = key.split("|");
    const id = setInterval(async () => {
      try {
        const data = await fetchBoard(competition, "jogos", from, to);
        await sceneRequest({ action: "patch", target: "both", patch: { board: { matches: data.matches ?? [] } } });
      } catch {}
    }, 60_000);
    return () => clearInterval(id);
  }, [key, sceneRequest]);

  return null;
}
