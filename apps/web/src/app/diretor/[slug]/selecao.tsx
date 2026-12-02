"use client";

import { useEffect, useState } from "react";
import { FORMATIONS, SELECAO_GROUPS, type Selecao, type SelecaoGroup, type SelecaoPlayer } from "@/lib/scene";
import { ImagePicker } from "./assets";
import { useDirector } from "./context";

// "Seleção" panel: who can be picked for each line (with the club crest), the
// line being voted on screen, and the player picked for each spot. Every
// change goes straight to air (like the tier list), so the team builds live.

const input = "rounded-md border border-neutral-700 bg-neutral-800 px-2 py-1.5 text-sm outline-none focus:border-neutral-500";
const btn = "rounded-md bg-neutral-700 px-3 py-1.5 text-sm hover:bg-neutral-600 disabled:opacity-40";
const btnOn = "rounded-md bg-red-600 px-3 py-1.5 text-sm font-semibold hover:bg-red-500";
const btnLime = "rounded-md bg-[#DFFF00] px-3 py-1.5 text-sm font-bold text-black";

type Club = { id: string; name: string; logo: string | null };
type RosterPlayer = { name: string; short: string; number: string; line: "G" | "D" | "M" | "F" | "" };
type Leader = { name: string; team: string; value: number; kind: string };
const LINE: Record<SelecaoGroup, RosterPlayer["line"]> = { gol: "G", lat: "D", zag: "D", mei: "M", ata: "F", tec: "" };

// Leaders' club names differ from the table's ("Athletico Paranaense" / "Athletico-PR"): match on the first word.
const sameClub = (a: string, b: string) => {
  const w = (x: string) => x.toLowerCase().normalize("NFD").replace(/[^a-z ]/g, " ").trim().split(/\s+/)[0] ?? "";
  return w(a) !== "" && w(a) === w(b);
};

// Pick candidates from ESPN: a club's squad filtered by the line, and (for
// forwards / midfielders) the season's top scorers / assists.
function FromEspn({ group, clubs, onAdd, have }: { group: SelecaoGroup; clubs: Club[]; onAdd: (p: SelecaoPlayer) => void; have: Set<string> }) {
  if (group === "tec") return <p className="text-[11px] text-neutral-500">A ESPN não informa os técnicos: digite o nome e escolha o clube.</p>;
  return <FromEspnList group={group} clubs={clubs} onAdd={onAdd} have={have} />;
}

function FromEspnList({ group, clubs, onAdd, have }: { group: SelecaoGroup; clubs: Club[]; onAdd: (p: SelecaoPlayer) => void; have: Set<string> }) {
  const [club, setClub] = useState("");
  const [players, setPlayers] = useState<RosterPlayer[] | null>(null);
  const [leaders, setLeaders] = useState<Leader[] | null>(null);
  const c = clubs.find((x) => x.id === club);
  useEffect(() => {
    if (!club) return;
    let alive = true;
    fetch(`/api/football?competition=bra.1&kind=elenco&team=${encodeURIComponent(club)}`)
      .then((r) => r.json())
      .then((d: { players?: RosterPlayer[] }) => alive && setPlayers(d.players ?? []))
      .catch(() => alive && setPlayers([]));
    return () => {
      alive = false;
    };
  }, [club]);
  useEffect(() => {
    if (group !== "ata" && group !== "mei") return;
    let alive = true;
    fetch("/api/football?competition=bra.1&kind=destaques")
      .then((r) => r.json())
      .then((d: { leaders?: Leader[] }) => alive && setLeaders(d.leaders ?? []))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [group]);
  const line = LINE[group];
  const shown = (players ?? []).filter((p) => !line || p.line === line);
  const tops = (leaders ?? []).filter((l) => (group === "ata" ? l.kind === "gols" : l.kind === "assistências")).slice(0, 8);
  return (
    <div className="space-y-2 rounded-md bg-neutral-900 p-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs font-semibold text-neutral-300">Puxar da ESPN:</span>
        <select className={input} value={club} onChange={(e) => setClub(e.target.value)}>
          <option value="">Escolha o clube…</option>
          {clubs.map((x) => (
            <option key={x.id} value={x.id}>
              {x.name}
            </option>
          ))}
        </select>
        {club && players === null && <span className="text-xs text-neutral-500">Carregando elenco…</span>}
      </div>
      {c && players && (
        <div className="flex flex-wrap gap-1.5">
          {shown.length === 0 && <span className="text-xs text-neutral-500">Nenhum jogador dessa posição no elenco da ESPN.</span>}
          {shown.map((p) => {
            const added = have.has(`${p.name}|${c.name}`);
            return (
              <button
                key={p.name}
                disabled={added}
                onClick={() => onAdd({ name: p.name, team: c.name, logo: c.logo })}
                className="rounded-md bg-neutral-800 px-2 py-1 text-xs hover:bg-neutral-700 disabled:opacity-40"
                title={p.name}
              >
                {p.number && <span className="text-neutral-500">{p.number} </span>}
                {p.name}
                {added ? " ✓" : " +"}
              </button>
            );
          })}
        </div>
      )}
      {tops.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-xs font-semibold text-neutral-300">{group === "ata" ? "Artilheiros:" : "Garçons (assistências):"}</span>
          {tops.map((l) => {
            const club2 = clubs.find((x) => sameClub(x.name, l.team));
            const team = club2?.name ?? l.team;
            const added = have.has(`${l.name}|${team}`);
            return (
              <button
                key={`${l.name}-${l.kind}`}
                disabled={added}
                onClick={() => onAdd({ name: l.name, team, logo: club2?.logo ?? null, info: `${l.value} ${l.kind}` })}
                className="rounded-md bg-neutral-800 px-2 py-1 text-xs hover:bg-neutral-700 disabled:opacity-40"
              >
                {l.name} · {team} · <b>{l.value}</b> {added ? "✓" : "+"}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

// The Brasileirão clubs with their crests (from the standings), for the pickers.
function useClubs(): Club[] {
  const [clubs, setClubs] = useState<Club[]>([]);
  useEffect(() => {
    let alive = true;
    fetch("/api/football?competition=bra.1&kind=tabela")
      .then((r) => r.json())
      .then((d: { groups?: { rows: { team: { id?: string; name: string; logo: string | null } }[] }[] }) => {
        const rows = d.groups?.[0]?.rows ?? [];
        if (alive) setClubs(rows.map((r) => ({ id: r.team.id ?? r.team.name, name: r.team.name, logo: r.team.logo })).sort((a, b) => a.name.localeCompare(b.name)));
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  return clubs;
}

function AddCandidate({ clubs, onAdd, placeholder }: { clubs: Club[]; onAdd: (p: SelecaoPlayer) => void; placeholder: string }) {
  const [name, setName] = useState("");
  const [club, setClub] = useState("");
  const add = () => {
    if (!name.trim()) return;
    const c = clubs.find((x) => x.name === club);
    onAdd({ name: name.trim().slice(0, 40), team: c?.name ?? club, logo: c?.logo ?? null });
    setName("");
  };
  return (
    <div className="flex flex-wrap gap-2">
      <input className={`${input} w-44`} placeholder={placeholder} value={name} maxLength={40} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
      <select className={input} value={club} onChange={(e) => setClub(e.target.value)}>
        <option value="">Clube…</option>
        {clubs.map((c) => (
          <option key={c.name} value={c.name}>
            {c.name}
          </option>
        ))}
      </select>
      <button className={btn} onClick={add} disabled={!name.trim()}>
        + Candidato
      </button>
    </div>
  );
}

export function SelecaoPanel() {
  const { slug, scenes, sceneRequest, assets, addAsset } = useDirector();
  const sel: Selecao = scenes.live.selecao;
  // Candidate whose photo is being chosen ("group|index").
  const [photoFor, setPhotoFor] = useState<string | null>(null);
  const clubs = useClubs();
  const spots = FORMATIONS[sel.formation];
  const update = (p: Partial<Selecao>) => sceneRequest({ action: "patch", target: "both", patch: { selecao: p } });
  const key = (p: SelecaoPlayer | null) => (p ? `${p.name}|${p.team}` : "");

  const setCandidates = (g: SelecaoGroup, list: SelecaoPlayer[]) => update({ candidates: { ...sel.candidates, [g]: list.slice(0, 16) } });
  const pick = (i: number, p: SelecaoPlayer | null) => {
    const picks = Array.from({ length: 12 }, (_, j) => sel.picks[j] ?? null);
    picks[i] = p;
    void update({ picks });
  };

  return (
    <div className="space-y-4 text-sm">
      <div className="flex flex-wrap items-end gap-3 rounded-md bg-neutral-950 p-3">
        <label className="space-y-1">
          <span className="block text-xs text-neutral-400">Título</span>
          <input className={`${input} w-56`} value={sel.title} maxLength={40} onChange={(e) => update({ title: e.target.value })} />
        </label>
        <div className="space-y-1">
          <span className="block text-xs text-neutral-400">Formação</span>
          <div className="flex gap-1">
            {(Object.keys(FORMATIONS) as Selecao["formation"][]).map((f) => (
              <button key={f} className={sel.formation === f ? btnLime : btn} onClick={() => update({ formation: f, picks: [] })}>
                {f}
              </button>
            ))}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className={sel.visible && sel.mode === "full" ? btnOn : btn} onClick={() => update({ visible: true, mode: "full" })}>
            No ar: tela cheia
          </button>
          <button className={sel.visible && sel.mode === "split" ? btnOn : btn} onClick={() => update({ visible: true, mode: "split" })}>
            No ar: ao lado das câmeras
          </button>
          {sel.visible && (
            <button className={btn} onClick={() => update({ visible: false })}>
              Tirar do ar
            </button>
          )}
          <button
            className={btn}
            onClick={() => {
              if (confirm("Zerar os escolhidos da seleção? (os candidatos ficam)")) void update({ picks: [], voting: null });
            }}
          >
            Zerar escolhidos
          </button>
        </div>
        <p className="w-full text-[11px] text-neutral-500">
          Tudo aqui vai direto para o ar. Também dá para pôr a seleção como janela num layout montado (Cenas → Montar layout → ⭐ Seleção).
        </p>
      </div>

      {SELECAO_GROUPS.map((g) => {
        const list = sel.candidates[g.id];
        const mySpots = spots.map((s, i) => ({ ...s, i })).filter((s) => s.group === g.id);
        const voting = sel.voting === g.id;
        return (
          <div key={g.id} className={`space-y-2 rounded-md p-3 ${voting ? "border-2 border-[#DFFF00] bg-neutral-900" : "bg-neutral-950"}`}>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-base font-bold">{g.label}</p>
              <span className="text-xs text-neutral-500">
                {mySpots.length} vaga{mySpots.length === 1 ? "" : "s"} na {sel.formation}
              </span>
              <button className={`ml-auto ${voting ? btnLime : btn}`} onClick={() => update({ voting: voting ? null : g.id })}>
                {voting ? "🗳 Em votação na tela (clique para tirar)" : "🗳 Votar agora (mostrar selecionáveis)"}
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {list.map((p, j) => (
                <span key={`${p.name}-${j}`} className="flex items-center gap-1.5 rounded-md bg-neutral-800 px-2 py-1">
                  {p.logo && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={p.logo} alt="" className="h-5 w-5 object-contain" />
                  )}
                  <span>{p.name}</span>
                  <span className="text-xs text-neutral-500">
                    {p.team}
                    {p.info ? ` · ${p.info}` : ""}
                  </span>
                  <button
                    className="px-1 text-xs text-neutral-500 hover:text-white"
                    title="Mudar o nome que aparece na tela (ex: Puma Rodrigues)"
                    onClick={() => {
                      const name = prompt("Nome que aparece na tela:", p.name)?.trim().slice(0, 40);
                      if (!name || name === p.name) return;
                      void setCandidates(
                        g.id,
                        list.map((x, k) => (k === j ? { ...x, name } : x)),
                      );
                      const picks = Array.from({ length: 12 }, (_, k) => sel.picks[k] ?? null).map((x) => (x && x.name === p.name && x.team === p.team ? { ...x, name } : x));
                      void update({ picks });
                    }}
                  >
                    ✏️
                  </button>
                  <button
                    className={`px-1 text-xs ${p.photo ? "text-emerald-400" : "text-neutral-500"} hover:text-white`}
                    onClick={() => setPhotoFor(photoFor === `${g.id}|${j}` ? null : `${g.id}|${j}`)}
                    title="Foto do jogador (opcional; sem foto aparece o escudo)"
                  >
                    📷
                  </button>
                  <button className="px-1 text-xs text-neutral-500 hover:text-red-400" onClick={() => setCandidates(g.id, list.filter((_, k) => k !== j))} title="Tirar dos candidatos">
                    ✕
                  </button>
                </span>
              ))}
              {list.length === 0 && <span className="text-xs text-neutral-500">Nenhum candidato ainda.</span>}
            </div>
            {photoFor?.startsWith(`${g.id}|`) && list[Number(photoFor.split("|")[1])] && (
              <div className="flex items-center gap-2 rounded-md bg-neutral-900 p-2 text-xs">
                <span className="text-neutral-400">Foto de {list[Number(photoFor.split("|")[1])].name}:</span>
                <ImagePicker
                  slug={slug}
                  assets={assets}
                  value={list[Number(photoFor.split("|")[1])].photo ?? null}
                  onUploaded={addAsset}
                  onChange={(photo) => {
                    const j = Number(photoFor.split("|")[1]);
                    const next = list.map((p, k) => (k === j ? { ...p, photo } : p));
                    void setCandidates(g.id, next);
                    // A picked player shows the new photo too.
                    const old = list[j];
                    const picks = Array.from({ length: 12 }, (_, k) => sel.picks[k] ?? null).map((x) => (x && x.name === old.name && x.team === old.team ? { ...x, photo } : x));
                    void update({ picks });
                  }}
                />
              </div>
            )}
            <FromEspn group={g.id} clubs={clubs} have={new Set(list.map((p) => `${p.name}|${p.team}`))} onAdd={(p) => setCandidates(g.id, [...list, p])} />
            <AddCandidate clubs={clubs} placeholder={g.id === "tec" ? "Nome do técnico" : "Nome do jogador"} onAdd={(p) => setCandidates(g.id, [...list, p])} />

            <div className="flex flex-wrap gap-3 border-t border-neutral-800 pt-2">
              {mySpots.map((s) => (
                <label key={s.i} className="flex items-center gap-2">
                  <span className="w-10 text-xs font-bold text-[#DFFF00]">{s.pos}</span>
                  <select
                    className={input}
                    value={key(sel.picks[s.i] ?? null)}
                    onChange={(e) => pick(s.i, list.find((p) => key(p) === e.target.value) ?? null)}
                  >
                    <option value="">— escolher —</option>
                    {list.map((p, j) => (
                      <option key={j} value={key(p)}>
                        {p.name} ({p.team || "sem clube"})
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
