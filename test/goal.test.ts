// The yearly goal (Q100): schema, commit plan, card and strip. Made-up goal only.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { schemaTexts, validate } from "../cli/lib/history";
import { GoalCard } from "../src/app/components/Goal";
import { goalError, planGoalCommit, tidyGoal } from "../src/core/goal/commit";
import type { HistorySnapshot } from "../src/core/history/files";
import type { Goal } from "../src/core/types";
import { config } from "./helpers";

const goal: Goal = { title: "TEST GOAL", text: "Finish the sample project.", reminders: ["First rule.", "Second rule."], link: "https://example.com/plan" };
const minimal: Goal = { title: "TEST GOAL", text: "Finish the sample project." };

describe("goal in config.schema.json", () => {
  const check = (g?: unknown) => () => validate("config", g === undefined ? config : { ...config, goal: g }, "config.json");

  it("is optional, and so are its reminders and link", () => {
    expect("goal" in config).toBe(false);
    expect(check()).not.toThrow();
    expect(check(minimal)).not.toThrow();
    expect(check(goal)).not.toThrow();
  });

  it("rejects a missing title or text, a 6th reminder, a link that isn't https, and unknown fields", () => {
    expect(check({ text: "x" })).toThrow();
    expect(check({ title: "x" })).toThrow();
    expect(check({ ...minimal, title: "" })).toThrow();
    expect(check({ ...minimal, reminders: ["1", "2", "3", "4", "5"] })).not.toThrow();
    expect(check({ ...minimal, reminders: ["1", "2", "3", "4", "5", "6"] })).toThrow();
    expect(check({ ...minimal, reminders: ["x".repeat(121)] })).toThrow();
    expect(check({ ...minimal, link: "http://example.com" })).toThrow();
    expect(check({ ...minimal, link: "javascript:alert(1)" })).toThrow();
    expect(check({ ...minimal, color: "red" })).toThrow();
  });
});

describe("goal commit", () => {
  const snap = (g?: Goal): HistorySnapshot => ({
    config: g ? { ...config, goal: g } : config, symbols: {}, overrides: { trades: {}, openingPositions: [] }, fills: [], derived: null,
    sayings: { schemaVersion: 1, sayings: [] },
  });
  const plan = (was: Goal | undefined, next: Goal | null) => planGoalCommit(snap(was), next, { schemas: schemaTexts() }, validate);
  const written = (p: ReturnType<typeof plan>) => JSON.parse(p.files[0]!.content as string);

  it("adds a goal: config.json and trade-history's copy of the schema, the rest untouched", () => {
    const p = plan(undefined, goal);
    expect(p.files.map((f) => f.path)).toEqual(["config.json", "schema/config.schema.json"]);
    expect(written(p)).toEqual({ ...config, goal });
    expect(p.message).toBe("Goal: add");
  });

  it("edits a goal, naming the fields but not their text", () => {
    const p = plan(goal, { ...goal, text: "Another sample.", reminders: [] });
    expect(written(p).goal).toEqual({ title: "TEST GOAL", text: "Another sample.", link: "https://example.com/plan" });
    expect(p.message).toBe("Goal: edit text, reminders");
  });

  it("removes a goal", () => {
    const p = plan(goal, null);
    expect(written(p)).toEqual(config);
    expect(p.message).toBe("Goal: remove");
  });

  it("writes nothing when the goal is the same", () => {
    expect(plan(goal, { ...goal, title: " TEST GOAL " }).files).toEqual([]);
    expect(plan(undefined, null).files).toEqual([]);
  });

  it("tidies the form's text, and refuses a goal that can't be saved", () => {
    expect(tidyGoal({ title: " Title ", text: " Text ", reminders: ["", " one ", ""], link: "example.com/plan" })).toEqual({ title: "Title", text: "Text", reminders: ["one"], link: "https://example.com/plan" });
    expect(tidyGoal({ ...minimal, reminders: [" "], link: " " })).toEqual(minimal);
    expect(goalError(goal)).toBeNull();
    expect(goalError({ ...goal, title: "" })).toMatch(/title/);
    expect(goalError({ ...goal, text: "" })).toMatch(/goal/);
    expect(goalError({ ...goal, reminders: ["1", "2", "3", "4", "5", "6"] })).toMatch(/At most 5/);
    expect(goalError({ ...goal, reminders: ["x".repeat(121)] })).toMatch(/120|121/);
    expect(() => plan(undefined, { ...goal, link: "http://example.com" })).toThrow(/https/);
    expect(() => plan(undefined, { ...goal, link: "not a link" })).toThrow(/https/);
  });
});

describe("goal card", () => {
  const card = (g?: Goal, strip = false) => renderToStaticMarkup(createElement(GoalCard, { goal: g, strip }));

  it("renders nothing without a goal", () => {
    expect(card()).toBe("");
    expect(card(undefined, true)).toBe("");
  });

  it("starts closed, showing the title and goal; the reminders and links are inside", () => {
    for (const html of [card(goal), card(goal, true)]) {
      expect(html).not.toMatch(/<details[^>]* open/);
      const [line, more] = html.split("</summary>") as [string, string];
      expect(line).toContain(goal.title);
      expect(line).toContain(goal.text);
      for (const s of [...goal.reminders!, "FULL PLAN ›", "EDIT ›"]) {
        expect(line).not.toContain(s);
        expect(more).toContain(s);
      }
      expect(more).toContain('href="https://example.com/plan" target="_blank" rel="noopener noreferrer"');
      expect(more).toContain('href="#/settings"');
    }
  });

  it("leaves out the list and the plan link when there are none", () => {
    expect(card(minimal)).not.toContain("<ol");
    expect(card(minimal)).not.toContain("FULL PLAN");
  });
});
