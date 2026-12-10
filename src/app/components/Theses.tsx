// Trade theses on Trade detail and the Daily journal (SPEC §6.7j, Q94): the
// thesis written on the phone at entry, shown read-only beside the review, and
// PAIR THESIS / ARCHIVE for one that didn't pair by its entry date.
import { useState } from "react";
import type { Journal } from "../../core/journal/journal";
import { pairCandidates, thesesOn, thesesBetween, thesisState, type Thesis, type ThesisPairing } from "../../core/theses/theses";
import type { ViewState } from "../../core/journal/filter";
import type { DataBundle, Idea, Trade } from "../../core/types";
import { DEMO_COMMIT_NOTE } from "../demo-text";
import { ACTIONS_URL, PLAYBOOK_REPO, useToken, watchDeploy } from "../github";
import { setSavedThesis, useTheses } from "../theses";
import { addDays } from "../../core/calendar";
import { mmdd, price } from "../format";
import { tradeLink } from "../pages/TradesPage";

const METHOD_LABEL = { "idea-id": "paired by hand", "entry-date": "paired by entry date", "re-entry": "paired by re-entry date" } as const;

function ThesisFacts({ th }: { th: Thesis }) {
  return (
    <>
      <div className="row small">
        {th.tradeType && <span className="chip">{th.tradeType.toUpperCase()}</span>}
        <span className="muted">ENTRY {th.entryDate ? mmdd(th.entryDate) : "UNDEFINED"}</span>
        {th.play && <span>SETUP <b>{th.play}</b></span>}
        {th.tactic && <span>TACTIC <b>{th.tactic}</b></span>}
        {th.stop !== null && <span>STOP <b>{price(th.stop)}</b></span>}
      </div>
      {th.body && <div className="thesis-body">{th.body}</div>}
    </>
  );
}

const written = (th: Thesis) => `${th.createdDate ? mmdd(th.createdDate) : "?"}${th.createdTime ? ` ${th.createdTime}` : ""}`;

/** Trade detail: the idea's theses, or the ones it could be paired with. Nothing when there are neither. */
export function ThesisPanel({ data, journal: j, t }: { data: DataBundle; journal: Journal; t: Trade }) {
  const p = useTheses(data, j);
  const idea = j.ideaById.get(t.ideaId);
  if (!idea) return null;
  const paired = p.byIdea.get(idea.id) ?? [];
  if (paired.length) {
    return (
      <section className="panel notes" aria-label="Thesis at entry">
        {paired.map((th) => (
          <div key={th.id}>
            <div className="panel-head">
              <h2>At entry · thesis {written(th)}</h2>
              <span className="grow" />
              <span className="dim small">{METHOD_LABEL[p.method.get(th.id)!].toUpperCase()}</span>
            </div>
            <div className="notes-body"><ThesisFacts th={th} /></div>
          </div>
        ))}
      </section>
    );
  }
  const candidates = pairCandidates(p, idea);
  if (!candidates.length) return null;
  return (
    <section className="panel notes" aria-label="Unpaired theses">
      <div className="panel-head"><h2>Thesis · not paired</h2><span className="grow" /><span className="dim small">{candidates.length} FOR {idea.underlying}</span></div>
      <div className="notes-body">
        <div className="dim small">No thesis was written for {mmdd(idea.date)}. Pair one from nearby days, or archive ones you passed on.</div>
        {candidates.map((th) => <Candidate key={th.id} th={th} idea={idea} />)}
      </div>
    </section>
  );
}

type Phase = { kind: "idle" } | { kind: "confirm"; action: "pair" | "archive" } | { kind: "saving" } | { kind: "error"; message: string } | { kind: "done"; url: string };

function Candidate({ th, idea }: { th: Thesis; idea: Idea }) {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  return (
    <div className="thesis-candidate">
      <div className="row">
        <b>{th.ticker}</b> <span className="muted small">written {written(th)}</span>
        <span className="grow" />
        {phase.kind === "idle" && (
          <>
            <button type="button" className="btn primary" onClick={() => setPhase({ kind: "confirm", action: "pair" })}>PAIR</button>
            <button type="button" className="btn" onClick={() => setPhase({ kind: "confirm", action: "archive" })}>ARCHIVE</button>
          </>
        )}
      </div>
      <ThesisFacts th={th} />
      {phase.kind === "confirm" && (
        <div className="row small">
          <span className="muted">
            {phase.action === "pair" ? <>Adds <code>Idea ID: {idea.id}</code> to</> : <>Sets Status to Archived in</>} <code>{th.path}</code>, one Playbook commit.
          </span>
          <ConfirmButton th={th} idea={idea} action={phase.action} onPhase={setPhase} />
          <button type="button" className="btn" onClick={() => setPhase({ kind: "idle" })}>CANCEL</button>
        </div>
      )}
      {phase.kind === "saving" && <div className="dim small">Committing…</div>}
      {phase.kind === "error" && <div className="loss small" role="alert">{phase.message} <button type="button" className="btn" onClick={() => setPhase({ kind: "idle" })}>OK</button></div>}
      {phase.kind === "done" && <div className="gain small" role="status">SAVED · <a href={phase.url} target="_blank" rel="noopener noreferrer">VIEW COMMIT ↗</a></div>}
    </div>
  );
}

function ConfirmButton({ th, idea, action, onPhase }: { th: Thesis; idea: Idea; action: "pair" | "archive"; onPhase: (p: Phase) => void }) {
  if (__TJ_DEMO__) return <span className="dim small">{DEMO_COMMIT_NOTE}</span>;
  const token = useToken();
  if (token.status !== "ok") {
    return <span className="dim small">{token.status === "loading" ? "…" : <>To save, add a GitHub token in <a href="#/settings">SETTINGS</a>.</>}</span>;
  }
  if (token.record.playbook === false) {
    return <span className="half small">The saved token can't write to {PLAYBOOK_REPO.repo}. Give it Contents: read and write there, then save it again in <a href="#/settings">SETTINGS</a>.</span>;
  }
  const record = token.record;
  const save = async () => {
    onPhase({ kind: "saving" });
    try {
      const [{ commitThesisChange }, { GitHubClient }] = await Promise.all([import("../../core/theses/commit"), import("../../core/github/client")]);
      const change = action === "pair" ? { kind: "pair" as const, ideaId: idea.id, label: `${idea.underlying} ${idea.date}` } : { kind: "archive" as const, label: "" };
      const out = await commitThesisChange(new GitHubClient(record.token), PLAYBOOK_REPO, th.path, th.markdown, change);
      setSavedThesis(th.path, out.markdown);
      watchDeploy({ label: action === "pair" ? "Thesis paired" : "Thesis archived", want: { date: out.date }, link: `${ACTIONS_URL}/workflows/deploy.yml`, commitUrl: out.url });
      onPhase({ kind: "done", url: out.url });
    } catch (e) {
      onPhase({ kind: "error", message: (e as Error).message });
    }
  };
  return <button type="button" className="btn primary" onClick={() => void save()}>CONFIRM</button>;
}

/** Daily journal: theses written that day, TAKEN (with a link to the trade) or still watching. */
export function DayTheses({ data, journal: j, date, view }: { data: DataBundle; journal: Journal; date: string; view: ViewState }) {
  const p = useTheses(data, j);
  const list = thesesOn(p, date);
  if (!list.length) return null;
  return (
    <section className="panel" aria-label="Theses">
      <div className="panel-head"><h2>THESES · {list.length}</h2><span className="muted small">FROM THE PHONE</span></div>
      <ThesisList p={p} j={j} list={list} view={view} />
    </section>
  );
}

export function ThesisList({ p, j, list, view }: { p: ThesisPairing; j: Journal; list: Thesis[]; view: ViewState }) {
  return (
    <div className="scroll-x">
      <table className="grid">
        <tbody>
          {list.map((th) => {
            const state = thesisState(p, th);
            const idea = j.ideaById.get(p.ideaOf.get(th.id) ?? "");
            const first = idea?.tradeIds[0];
            return (
              <tr key={th.id}>
                <td className="small muted">{written(th)}</td>
                <td><b>{th.ticker}</b></td>
                <td>
                  {state === "taken" && first ? <a className="chip gain" href={tradeLink(first, view)}>TAKEN</a> : <span className={`chip ${state === "archived" ? "" : "accent"}`}>{state.toUpperCase()}</span>}
                </td>
                <td className="small">{[th.play, th.tactic].filter(Boolean).join(" · ")}</td>
                <td className="small thesis-cell" title={th.body}>{th.body}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/** Weekly film study: the week's theses never taken (still watching, or archived), the trades passed on. */
export function WeekTheses({ data, journal: j, monday, view }: { data: DataBundle; journal: Journal; monday: string; view: ViewState }) {
  const p = useTheses(data, j);
  const all = thesesBetween(p, monday, addDays(monday, 6));
  const passed = all.filter((th) => thesisState(p, th) !== "taken");
  if (!all.length) return null;
  return (
    <section className="panel" aria-label="Watched, not taken">
      <div className="panel-head">
        <h2>WATCHED, NOT TAKEN <span className="muted">· {passed.length}</span></h2>
        <span className="dim small">{all.length - passed.length} of {all.length} theses this week were taken. Did the passes work?</span>
      </div>
      {passed.length ? <ThesisList p={p} j={j} list={passed} view={view} /> : <div className="dim small">Every thesis this week was taken.</div>}
    </section>
  );
}
