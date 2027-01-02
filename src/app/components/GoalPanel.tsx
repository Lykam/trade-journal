// Settings → Goal (Q100): add, edit or remove the goal the dashboard shows. It lives
// under `goal` in trade-history's config.json; COMMIT reads trade-history fresh,
// previews, then writes config.json in one commit (Q40), like an account balance.
//
// Everything that talks to GitHub lives in GoalCommit, which the demo build never
// renders, so the demo bundle carries no token or GitHub code (Q50).
import { useState } from "react";
import { goalError, MAX_REMINDERS, tidyGoal, type GoalCommitPlan } from "../../core/goal/commit";
import type { DataBundle, Goal } from "../../core/types";
import { DEMO_COMMIT_NOTE } from "../demo-text";
import { ACTIONS_URL, clientFor, feedsSite, useToken, watchDeploy } from "../github";

export function GoalPanel({ data }: { data: DataBundle }) {
  const goal = data.config.goal;
  const [editing, setEditing] = useState<"edit" | "remove" | null>(null);
  return (
    <section className="panel wide" aria-label="Goal">
      <div className="panel-head"><h2>Goal</h2></div>
      <div className="body">
        {editing ? (
          <GoalForm key={editing} goal={goal} remove={editing === "remove"} onClose={() => setEditing(null)} />
        ) : (
          <>
            {goal ? <GoalText goal={goal} /> : <p className="muted">No goal set. It shows at the top of every page.</p>}
            <div className="row">
              <button type="button" className="btn" onClick={() => setEditing("edit")}>{goal ? "EDIT" : "ADD GOAL +"}</button>
              {goal && <button type="button" className="btn ghost" onClick={() => setEditing("remove")}>REMOVE</button>}
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function GoalText({ goal }: { goal: Goal }) {
  return (
    <dl className="kv">
      <dt>Title</dt><dd>{goal.title}</dd>
      <dt>Goal</dt><dd>{goal.text}</dd>
      {!!goal.reminders?.length && <><dt>Reminders</dt><dd><ol className="goal-rules stacked">{goal.reminders.map((r, i) => <li key={i}>{r}</li>)}</ol></dd></>}
      {goal.link && <><dt>Full plan</dt><dd>{goal.link}</dd></>}
    </dl>
  );
}

function GoalForm({ goal, remove, onClose }: { goal?: Goal; remove: boolean; onClose: () => void }) {
  const [title, setTitle] = useState(goal?.title ?? "");
  const [text, setText] = useState(goal?.text ?? "");
  const [reminders, setReminders] = useState((goal?.reminders ?? []).join("\n"));
  const [link, setLink] = useState(goal?.link ?? "");
  const [busy, setBusy] = useState(false);

  const next = remove ? null : tidyGoal({ title, text, reminders: reminders.split("\n"), link });
  return (
    <div className="goal-form" role="group" aria-label={remove ? "Remove the goal" : "Edit the goal"}>
      {remove ? (
        <div className="text-2">Remove the goal? It disappears from every page.</div>
      ) : (
        <>
          <label className="field"><span className="label small">TITLE</span>
            <input className="input" value={title} disabled={busy} onChange={(e) => setTitle(e.target.value)} autoFocus />
          </label>
          <label className="field"><span className="label small">GOAL</span>
            <input className="input" value={text} disabled={busy} onChange={(e) => setText(e.target.value)} />
          </label>
          <label className="field"><span className="label small">REMINDERS (optional, one per line, up to {MAX_REMINDERS})</span>
            <textarea className="input" rows={MAX_REMINDERS} value={reminders} disabled={busy} onChange={(e) => setReminders(e.target.value)} />
          </label>
          <label className="field"><span className="label small">LINK TO THE FULL PLAN (optional)</span>
            <input className="input" type="url" value={link} disabled={busy} onChange={(e) => setLink(e.target.value)} placeholder="https://…" spellCheck={false} />
          </label>
        </>
      )}
      {__TJ_DEMO__ ? (
        <div className="row">
          <button type="button" className="btn primary" disabled>COMMIT…</button>
          <span className="note-line">{DEMO_COMMIT_NOTE}</span>
          <button type="button" className="btn ghost" onClick={onClose}>CANCEL</button>
        </div>
      ) : (
        <GoalCommit next={next} error={next && goalError(next)} onBusy={setBusy} onClose={onClose} />
      )}
    </div>
  );
}

type Remote = import("../remote").RemoteHistory;
type Phase =
  | { kind: "edit"; error?: string }
  | { kind: "reading" }
  | { kind: "review"; plan: GoalCommitPlan; remote: Remote; notice?: string }
  | { kind: "committing" }
  | { kind: "done"; url: string | null };

/** Read trade-history fresh, preview, then commit (never rendered in the demo). */
function GoalCommit({ next, error, onBusy, onClose }: {
  next: Goal | null;
  error: string | null;
  onBusy: (busy: boolean) => void;
  onClose: () => void;
}) {
  const token = useToken();
  const [phase, setPhaseRaw] = useState<Phase>({ kind: "edit" });
  const setPhase = (p: Phase) => {
    setPhaseRaw(p);
    onBusy(p.kind !== "edit");
  };
  if (token.status !== "ok") {
    return (
      <div className="row">
        <span className="dim small">{token.status === "loading" ? "…" : "To commit, add a GitHub token below."}</span>
        <button type="button" className="btn ghost" onClick={onClose}>CANCEL</button>
      </div>
    );
  }
  const record = token.record;

  const review = async () => {
    if (error) return setPhase({ kind: "edit", error });
    setPhase({ kind: "reading" });
    try {
      const { gh, repo } = clientFor(record);
      const remote = await import("../remote");
      const r = await remote.read(gh, repo);
      setPhase({ kind: "review", plan: remote.computeGoal(r, next), remote: r });
    } catch (e) {
      setPhase({ kind: "edit", error: (e as Error).message });
    }
  };

  const commit = async (p: Extract<Phase, { kind: "review" }>) => {
    setPhase({ kind: "committing" });
    try {
      const remote = await import("../remote");
      const out = await remote.commitGoal(clientFor(record).gh, p.remote, p.plan, next);
      if (out.commit) {
        const site = feedsSite(record);
        watchDeploy({
          label: "Goal committed",
          want: site ? { sha: out.commit.sha, date: out.commit.date } : { date: out.commit.date },
          link: `${ACTIONS_URL}/workflows/deploy.yml`,
          commitUrl: out.commit.url,
          note: site ? undefined : `Committed to ${record.repo}. The site doesn't read it, so the reload looks the same.`,
        });
      }
      setPhase({ kind: "done", url: out.commit?.url ?? null });
    } catch (e) {
      const err = e as Error & { plan?: GoalCommitPlan; remote?: Remote };
      if (err.name === "PreviewChangedError" && err.plan && err.remote) setPhase({ ...p, plan: err.plan, remote: err.remote, notice: err.message });
      else setPhase({ kind: "edit", error: err.message });
    }
  };

  switch (phase.kind) {
    case "done":
      return (
        <div className="row" role="status">
          <span className="gain small">
            COMMITTED{phase.url ? <> · <a href={phase.url} target="_blank" rel="noopener noreferrer">VIEW COMMIT ↗</a></> : " (nothing needed changing)"}
          </span>
          <button type="button" className="btn ghost" onClick={onClose}>CLOSE</button>
        </div>
      );
    case "committing":
      return <span className="accent small">COMMITTING…</span>;
    case "review": {
      const { plan, remote, notice } = phase;
      const none = plan.files.length === 0;
      return (
        <div className="commit-review" role="group" aria-label="Commit preview">
          {notice && <div className="half small">{notice}</div>}
          <div><span className="label small">COMMIT PREVIEW</span> against {record.repo} main @ <code>{remote.state.headSha.slice(0, 7)}</code></div>
          <div className="muted">config.json: goal ({plan.change})</div>
          {plan.after && <GoalText goal={plan.after} />}
          <div className="muted small">Message: <code>{plan.message}</code></div>
          <div className="row">
            <button type="button" className="btn primary" disabled={none} onClick={() => commit(phase)}>CONFIRM COMMIT</button>
            <button type="button" className="btn" onClick={() => setPhase({ kind: "edit" })}>BACK</button>
            {none && <span className="dim small">Nothing to change: trade-history already has this.</span>}
          </div>
        </div>
      );
    }
    default: {
      const reading = phase.kind === "reading";
      return (
        <>
          <div className="row">
            <button type="button" className="btn primary" disabled={reading} onClick={() => void review()}>{reading ? "READING…" : "COMMIT…"}</button>
            <button type="button" className="btn ghost" disabled={reading} onClick={onClose}>CANCEL</button>
          </div>
          {phase.kind === "edit" && phase.error && <div className="loss small">{phase.error}</div>}
        </>
      );
    }
  }
}
