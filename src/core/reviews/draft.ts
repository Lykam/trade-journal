// Writing a Playbook review from the journal app itself, instead of through the
// playbook-review Claude Code skill (SKILL.md in Playbook/.claude/skills). This
// covers only the skill's text sections (Step 2-5 of SKILL.md minus Finviz, which
// stays a terminal-side backfill): the header fields are known from the idea, so
// they're never asked. Chart images are attached with the same ChartUpload
// component Trade detail already uses for Q78, not generated here.
import { commitFiles, GitHubError, readState, RefMovedError, repoName, type CommitResult, type GitHubClient, type RepoId } from "../github/client";
import type { FileWrite } from "../history/files";
import type { Idea } from "../types";
import { uploadPath, type UploadKind } from "./images";
import { checkUpload, type ChartUpload } from "./upload";

export interface ReviewAnswers {
  category: string;
  context: string;
  dailyChart: string;
  intradayChart: string;
  level2: string;
  howTraded: string;
  howResolved: string;
  error: string;
  howShouldHaveTraded: string;
  howToFindMore: string;
  lessons: string;
  /** Q90: the play from PLAYS it was, its grade (A/B/C), whether size matched the grade (YES/NO), and the see-it moment. */
  play: string;
  grade: string;
  sizeMatched: string;
  seeIt: string;
  /** Q93 (SMB Capital): the setup type (BREAK / CURL / TURN) and the price behavior that proves it wrong, written before entry. */
  setupType: string;
  invalidation: string;
}

/** QUICK (five fields, the day-trade default) or FULL (Template.md's sections), Q90. */
export type ReviewMode = "quick" | "full";
export const GRADES = ["A", "B", "C"] as const;
export const SETUP_TYPES = ["BREAK", "CURL", "TURN"] as const;

/** Where each setup type is wrong (Q93): the stop follows the type, not a fixed size. */
export const INVALIDATION_HINTS: Record<string, string> = {
  BREAK: "Break: back inside the range (halfway in, or VWAP), not the low of day.",
  CURL: "Curl: the bounce high gets taken out.",
  TURN: "Turn: the level it turned on breaks.",
};

export const blankAnswers: ReviewAnswers = {
  category: "", context: "", dailyChart: "", intradayChart: "", level2: "",
  howTraded: "", howResolved: "", error: "", howShouldHaveTraded: "", howToFindMore: "", lessons: "",
  play: "", grade: "", sizeMatched: "", seeIt: "", setupType: "", invalidation: "",
};

/** The `## Invalidation` section (Q93), only when a setup type or invalidation was given. */
function invalidationLines(a: ReviewAnswers): string[] {
  if (!a.setupType.trim() && !a.invalidation.trim()) return [];
  return ["", "## Invalidation", "", a.invalidation.trim() || "(not answered)"];
}

const money = (n: number) => `${n < 0 ? "-" : "+"}$${Math.abs(n).toFixed(2)}`;

/** "Reviews/<date>-<TICKER>.md", adding -2, -3, … when that name is already in `existing` (chart-image skill convention). */
export function reviewPath(existing: Iterable<string>, date: string, ticker: string): string {
  const taken = new Set([...existing].map((p) => p.toLowerCase()));
  const stem = `Reviews/${date}-${ticker.toUpperCase()}`;
  let path = `${stem}.md`;
  for (let n = 2; taken.has(path.toLowerCase()); n++) path = `${stem}-${n}.md`;
  return path;
}

/** A chart committed alongside the review, already at its final Playbook path. */
export interface ReviewChart {
  kind: UploadKind;
  path: string;
}

/**
 * Markdown image lines for the charts of one section ("daily" for Daily Chart,
 * "1m"/"5m" for Intraday Chart), in the same `![TICKER kind chart](../path)`
 * form the playbook-review skill writes, so the review page renders them the
 * same way whichever route wrote the review.
 */
function imageLines(idea: Idea, charts: ReviewChart[], kinds: UploadKind[], label: string): string[] {
  const lines = charts.filter((c) => kinds.includes(c.kind)).flatMap((c) => [`![${idea.underlying} ${label} chart](../${c.path})`, ""]);
  return lines;
}

/**
 * The review markdown, in Template.md's section order. Entry-phase only (Status
 * stays OPEN) for a swing idea still open; otherwise every section, with The
 * Error auto-answered "not applicable" for a non-losing trade (Q77).
 */
function headerLines(idea: Idea, a: ReviewAnswers, mode: ReviewMode): string[] {
  const closed = idea.status === "closed";
  const one = (v: string) => v.replace(/[\r\n]+/g, " ").trim();
  return [
    `# Playbook Review — ${idea.underlying} ${idea.date}`,
    "",
    `**Date:** ${idea.date}`,
    `**Ticker:** ${idea.underlying}`,
    `**P&L:** ${closed ? money(idea.netPnl) : "open"}`,
    `**Trade Type:** ${idea.style === "day" ? "DAY TRADE" : "SWING TRADE"}`,
    `**Status:** ${closed ? "CLOSED" : "OPEN"}`,
    `**Idea ID:** ${idea.id}`,
    ...(mode === "quick" ? ["**Review:** Quick"] : []),
    ...(one(a.play) ? [`**Play:** ${one(a.play)}`] : []),
    ...(one(a.grade) ? [`**Grade:** ${one(a.grade).toUpperCase()}`] : []),
    ...(one(a.sizeMatched) ? [`**Size Matched Grade:** ${one(a.sizeMatched).toUpperCase()}`] : []),
    ...(one(a.setupType) ? [`**Setup Type:** ${one(a.setupType).toUpperCase()}`] : []),
  ];
}

/**
 * The QUICK review (Q90): the usual header plus Play / Grade / Size Matched
 * Grade, then Category (the play's name, so Q30's tag works), any intraday
 * chart, See-It Moment and The Error. A win with no error written says "No
 * error."; a loss with none stays "(not answered)", so ERRORS lists it.
 */
export function buildQuickReviewMarkdown(idea: Idea, a: ReviewAnswers, charts: ReviewChart[] = []): string {
  const closed = idea.status === "closed";
  const lines = [
    ...headerLines(idea, a, "quick"),
    "",
    "## Category",
    "",
    a.play.trim() || a.category.trim() || "(not answered)",
    ...invalidationLines(a),
  ];
  const images = imageLines(idea, charts, ["1m", "5m"], "intraday");
  if (images.length) lines.push("", "## Intraday Chart", "", ...images.slice(0, -1));
  lines.push("", "## See-It Moment", "", a.seeIt.trim() || "(not answered)");
  if (closed) lines.push("", "## The Error", "", a.error.trim() || (idea.netPnl >= 0 ? "No error." : "(not answered)"));
  return `${lines.join("\n")}\n`;
}

export function buildReviewMarkdown(idea: Idea, a: ReviewAnswers, charts: ReviewChart[] = []): string {
  const closed = idea.status === "closed";
  const day = idea.style === "day";
  const lines = [
    ...headerLines(idea, a, "full"),
    "",
    "## Category",
    "",
    a.category.trim() || "(not answered)",
    ...invalidationLines(a),
    "",
    "## Context",
    "",
    a.context.trim() || "(not answered)",
    "",
    "## Daily Chart",
    "",
    ...(day ? [] : imageLines(idea, charts, ["daily"], "daily")),
    day ? "Not applicable to this trade — day trades don't use the daily chart." : a.dailyChart.trim() || "(not answered)",
    "",
    "## Intraday Chart",
    "",
    ...imageLines(idea, charts, ["1m", "5m"], "intraday"),
    a.intradayChart.trim() || "(not answered)",
    "",
    "## Level 2 (if relevant)",
    "",
    day ? a.level2.trim() || "(not answered)" : "Not applicable to this trade — not a consideration for swing trades.",
    "",
    "## How I Traded It",
    "",
    a.howTraded.trim() || "(not answered)",
    ...(a.seeIt.trim() ? ["", "## See-It Moment", "", a.seeIt.trim()] : []),
  ];
  if (closed) {
    lines.push(
      "",
      "## How It Resolved",
      "",
      a.howResolved.trim() || "(not answered)",
      "",
      "## The Error",
      "",
      idea.netPnl >= 0 ? "Not applicable — the trade made money." : a.error.trim() || "(not answered)",
      "",
      "## How I Should Have Traded It",
      "",
      a.howShouldHaveTraded.trim() || "(not answered)",
      "",
      "## How to Find More of These Opportunities",
      "",
      a.howToFindMore.trim() || "(not answered)",
      "",
      "## Solutions & Lessons Learned",
      "",
      a.lessons.trim() || "(not answered)",
    );
  }
  return `${lines.join("\n")}\n`;
}

export const reviewMessage = (idea: Idea, phase: "entry phase, open" | "closed", mode: ReviewMode = "full") =>
  `Add ${idea.underlying} ${idea.date} ${idea.style} ${mode === "quick" ? "quick " : ""}review (${phase})`;

/**
 * Commit the review to `repo`'s main, along with any chart images picked in the
 * journal form's upload boxes, in one commit: a review saved with charts attached
 * either lands whole or not at all, instead of the text landing while an unclicked
 * per-chart COMMIT button silently leaves the images behind. File names are picked
 * fresh at commit time so a concurrent write doesn't collide.
 */
export async function commitReview(
  gh: GitHubClient,
  repo: RepoId,
  idea: Idea,
  answers: ReviewAnswers,
  charts: ChartUpload[] = [],
  attempts = 3,
  mode: ReviewMode = "full",
): Promise<CommitResult & { path: string; chartPaths: string[] }> {
  const exts = charts.map(checkUpload);
  const base = reviewMessage(idea, idea.status === "closed" ? "closed" : "entry phase, open", mode);
  const message = charts.length ? `${base} with ${charts.length} chart${charts.length === 1 ? "" : "s"}` : base;
  for (let i = 1; ; i++) {
    try {
      const state = await readState(gh, repo);
      const taken = new Set(state.files.keys());
      const path = reviewPath(taken, idea.date, idea.underlying);
      taken.add(path);
      const chartPaths: string[] = [];
      const reviewCharts: ReviewChart[] = charts.map((c, ci) => {
        const p = uploadPath(taken, c.date, c.symbol, c.kind, exts[ci]!);
        taken.add(p);
        chartPaths.push(p);
        return { kind: c.kind, path: p };
      });
      const markdown = (mode === "quick" ? buildQuickReviewMarkdown : buildReviewMarkdown)(idea, answers, reviewCharts);
      const files: FileWrite[] = [{ path, content: markdown }, ...charts.map((c, ci) => ({ path: chartPaths[ci]!, content: c.bytes }))];
      const commit = await commitFiles(gh, state, files, message);
      // A new review path always changes the tree, so a commit is always made.
      return { ...commit!, path, chartPaths };
    } catch (e) {
      if (e instanceof RefMovedError && i < attempts) continue;
      throw explain(e, repo);
    }
  }
}

function explain(e: unknown, repo: RepoId): unknown {
  if (!(e instanceof GitHubError)) return e;
  if (e.kind === "not-found") {
    return new Error(`The token can't see ${repoName(repo)}. On GitHub, edit the token: under Repository access add ${repo.repo}, with Contents: read and write.`);
  }
  if (e.kind === "permission") return new Error(`The token can read ${repoName(repo)} but not write to it. Set Contents to read and write for ${repo.repo}.`);
  return e;
}
