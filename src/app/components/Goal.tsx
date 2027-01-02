// The yearly goal (Q100): a card at the top of the dashboard and a one-line strip
// on every other page. Always visible while a goal is set, nothing when none is.
import { safeHref } from "../../core/sayings/sayings";
import type { Goal } from "../../core/types";

function PlanLink({ goal }: { goal: Goal }) {
  const href = safeHref(goal.link);
  return href ? <a href={href} target="_blank" rel="noopener noreferrer">FULL PLAN ›</a> : null;
}

/** Dashboard: the goal, its reminders, and the links to the full plan and to edit it. */
export function GoalCard({ goal }: { goal?: Goal }) {
  if (!goal) return null;
  return (
    <section className="panel goal" aria-label="Goal">
      <div className="goal-head">
        <h2>{goal.title}</h2>
        <span className="goal-links small"><PlanLink goal={goal} /><a href="#/settings">EDIT ›</a></span>
      </div>
      <p className="goal-text">{goal.text}</p>
      {!!goal.reminders?.length && <ol className="goal-rules">{goal.reminders.map((r, i) => <li key={i}>{r}</li>)}</ol>}
    </section>
  );
}

/** Every other page: title and goal under the top bar. */
export function GoalStrip({ goal }: { goal?: Goal }) {
  if (!goal) return null;
  return (
    <aside className="goal-strip" aria-label="Goal">
      <span className="label">{goal.title}</span>
      <b>{goal.text}</b>
      <span className="goal-links small"><PlanLink goal={goal} /></span>
    </aside>
  );
}
