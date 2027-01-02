// Editing the goal from Settings (Q100): the yearly goal and its main rules live
// under `goal` in config.json. One commit writes config.json (and trade-history's
// copy of its schema), like an account balance (Q68).
import { jsonText, type FileWrite, type HistorySnapshot } from "../history/files";
import { normalizeLink } from "../sayings/sayings";
import type { SchemaTexts, Validate } from "../schema-names";
import type { Config, Goal } from "../types";

/** Both also in config.schema.json. */
export const MAX_REMINDERS = 5;
export const MAX_REMINDER_LENGTH = 120;

const FIELDS = ["title", "text", "reminders", "link"] as const;

export interface GoalCommitPlan {
  config: Config;
  /** The goal before and after (null = none). */
  before: Goal | null;
  after: Goal | null;
  /** What the commit does, without the goal's own words: "add", "remove", or the edited fields. */
  change: string;
  files: FileWrite[];
  message: string;
  /** Equal for two plans that write the same goal (what the user approved, Q40). */
  fingerprint: string;
}

/** Trimmed, blank reminders dropped, empty optional fields left out. */
export function tidyGoal(g: Goal): Goal {
  const reminders = (g.reminders ?? []).map((r) => r.trim()).filter(Boolean);
  const link = g.link?.trim();
  return {
    title: g.title.trim(),
    text: g.text.trim(),
    ...(reminders.length ? { reminders } : {}),
    ...(link ? { link: normalizeLink(link) ?? link } : {}),
  };
}

/** A readable problem with a tidied goal, or null when it can be saved. */
export function goalError(g: Goal): string | null {
  if (!g.title) return "Enter a title.";
  if (!g.text) return "Enter the goal.";
  if ((g.reminders?.length ?? 0) > MAX_REMINDERS) return `At most ${MAX_REMINDERS} reminders.`;
  if (g.reminders?.some((r) => r.length > MAX_REMINDER_LENGTH)) return `Keep each reminder under ${MAX_REMINDER_LENGTH + 1} characters.`;
  if (g.link && !normalizeLink(g.link)?.startsWith("https://")) return "The link must be an https:// address.";
  return null;
}

function describe(before: Goal | null, after: Goal | null): string {
  if (!before && !after) return "no change";
  if (!before) return "add";
  if (!after) return "remove";
  const edited = FIELDS.filter((f) => JSON.stringify(before[f]) !== JSON.stringify(after[f]));
  return edited.length ? `edit ${edited.join(", ")}` : "no change";
}

/** The commit for a new goal (null removes it), against the current trade-history. */
export function planGoalCommit(snap: HistorySnapshot, next: Goal | null, ctx: { schemas: SchemaTexts }, validate: Validate): GoalCommitPlan {
  const after = next && tidyGoal(next);
  if (after) {
    const err = goalError(after);
    if (err) throw new Error(err);
  }
  const before = snap.config.goal ?? null;
  const config: Config = { ...snap.config };
  if (after) config.goal = after;
  else delete config.goal;
  validate("config", config, "config.json");
  const change = describe(before, after);
  return {
    config, before, after, change,
    files: change === "no change"
      ? []
      : [{ path: "config.json", content: jsonText(config) }, { path: "schema/config.schema.json", content: ctx.schemas.config }],
    message: `Goal: ${change}`,
    fingerprint: JSON.stringify(after),
  };
}
