// The yearly goal (Q100, Q101): one line with the title and goal, at the top of every
// page. A click opens the reminders and the links. Nothing when no goal is set.
import { safeHref } from "../../core/sayings/sayings";
import type { Goal } from "../../core/types";

/** `strip`: full width under the top bar, for every page but the dashboard, which has it as a card. */
export function GoalCard({ goal, strip = false }: { goal?: Goal; strip?: boolean }) {
  if (!goal) return null;
  const href = safeHref(goal.link);
  return (
    <details className={strip ? "goal goal-strip" : "panel goal"} aria-label="Goal">
      <summary>
        <span className="label">{goal.title}</span>
        <b className="goal-text">{goal.text}</b>
      </summary>
      <div className="goal-more">
        {!!goal.reminders?.length && <ol className="goal-rules">{goal.reminders.map((r, i) => <li key={i}>{r}</li>)}</ol>}
        <div className="row">
          {href && <a className="btn primary" href={href} target="_blank" rel="noopener noreferrer">FULL PLAN ›</a>}
          <a className="btn ghost" href="#/settings">EDIT ›</a>
        </div>
      </div>
    </details>
  );
}
