// Trade theses (SPEC §6.7j, Q94): written on the phone with the Trade Thesis
// app (Lykam/trade-thesis) before or right after an entry, committed to
// Playbook as Theses/<date>-<TICKER>-<HHMM>.md. Pure: parsing and pairing only;
// the commits that pin or archive one are in ./commit.ts.
//
//   # Thesis — NVDA 2026-12-10 10:42
//
//   **Created:** 2026-12-10 10:42 ET
//   **Ticker:** NVDA
//   **Trade Type:** SWING | DAY
//   **Entry Date:** 2026-12-10 | Undefined
//   **Setup:** Earnings Gapper             (optional; early files said **Play:**)
//   **Entry Tactic:** 5 min ORB            (optional)
//   **Stop:** 123.45                       (optional)
//   **Status:** Watching | Taken | Archived
//   **Idea ID:** sc-…                      (added when paired by hand)
//
//   ## Thesis
//
//   Free text.
//
// Pairing:
//  1. An **Idea ID:** naming an existing idea wins (paired by hand).
//  2. Otherwise a thesis with an Entry Date pairs with the idea on that
//     underlying (or one of its single-stock ETFs) that opened that day, or with
//     a swing idea that re-entered that day. Two candidates: the Trade Type
//     picks, then the one opened nearest the thesis time.
//  3. An Undefined entry date, or a missed day, pairs only by hand (PAIR
//     THESIS on Trade detail), from theses whose entry date is within
//     PAIR_WINDOW trading days of the idea, or Undefined. Archived theses never pair.
// TAKEN is worked out here, not written by the phone, so the file can say
// Watching while the journal shows TAKEN.
import { etDate, etOffset } from "../normalize/util";
import type { Idea, ReviewFile, Style, SymbolsMap, Trade } from "../types";

export const THESES_DIR = "Theses/";
/** Manual pairing looks this many trading days (weekdays) either side of the idea's open date. */
export const PAIR_WINDOW = 5;

export interface Thesis {
  /** File stem, "2026-12-10-NVDA-1042". */
  id: string;
  path: string;
  markdown: string;
  ticker: string | null;
  /** The ticker resolved through symbols.json. */
  underlying: string | null;
  /** ET date and "HH:MM" it was written. */
  createdDate: string | null;
  createdTime: string | null;
  /** ISO instant of Created, for ordering against trade opens. */
  createdAt: string | null;
  tradeType: Style | null;
  /** The ET day the trade was expected to open; null when Undefined. */
  entryDate: string | null;
  /** The setup, from **Setup:** (or **Play:** in early files). */
  play: string | null;
  tactic: string | null;
  stop: number | null;
  /** As written; Archived drops it from pairing. */
  archived: boolean;
  ideaId: string | null;
  /** The ## Thesis section. */
  body: string;
}

export type ThesisState = "taken" | "watching" | "archived";
export type ThesisMethod = "idea-id" | "entry-date" | "re-entry";

export interface ThesisPairing {
  /** Newest first. */
  theses: Thesis[];
  byId: Map<string, Thesis>;
  /** thesis id → idea id */
  ideaOf: Map<string, string>;
  method: Map<string, ThesisMethod>;
  /** idea id → its theses, oldest first */
  byIdea: Map<string, Thesis[]>;
}

const FIELD_RE = /^\*\*([^*:]+):\*\*[ \t]*(.*)$/;
const DATE_RE = /^(\d{4}-\d{2}-\d{2})/;

export const thesisIdOf = (path: string) => (path.split(/[\\/]/).pop() ?? path).replace(/\.md$/i, "");
export const isThesisPath = (path: string) => /^Theses\/[^/]+\.md$/i.test(path);

export function parseThesis(file: ReviewFile, symbols: SymbolsMap = {}): Thesis {
  const lines = file.markdown.replace(/\r\n?/g, "\n").split("\n");
  const fields = new Map<string, string>();
  let i = 0;
  for (; i < lines.length && !/^## /.test(lines[i]!); i++) {
    const f = FIELD_RE.exec(lines[i]!.trim());
    if (f) fields.set(f[1]!.trim().toLowerCase(), f[2]!.trim());
  }
  // The ## Thesis section, or everything after the header when it's named otherwise.
  const start = lines.findIndex((l) => /^##\s+thesis\s*$/i.test(l));
  const rest = start >= 0 ? lines.slice(start + 1) : lines.slice(i);
  const end = rest.findIndex((l) => /^## /.test(l));
  const body = (end >= 0 && start >= 0 ? rest.slice(0, end) : rest).join("\n").trim();

  const get = (k: string) => {
    const v = fields.get(k)?.trim();
    return v ? v : null;
  };
  const name = /^(\d{4}-\d{2}-\d{2})-([A-Za-z0-9.-]+?)-(\d{2})(\d{2})(?:-\d+)?\.md$/i.exec(file.path.split("/").pop() ?? "");
  const ticker = (get("ticker") ?? name?.[2] ?? null)?.toUpperCase() ?? null;
  const created = /^(\d{4}-\d{2}-\d{2})\s+(\d{1,2}):(\d{2})/.exec(get("created") ?? "");
  const createdDate = created?.[1] ?? name?.[1] ?? null;
  const createdTime = created ? `${created[2]!.padStart(2, "0")}:${created[3]}` : name ? `${name[3]}:${name[4]}` : null;
  const entry = get("entry date");
  const type = get("trade type")?.toLowerCase() ?? "";
  const stop = Number((get("stop") ?? "").replace(/[$,\s]/g, ""));
  return {
    id: thesisIdOf(file.path),
    path: file.path,
    markdown: file.markdown,
    ticker,
    underlying: ticker ? (symbols[ticker]?.underlying ?? ticker) : null,
    createdDate,
    createdTime,
    createdAt: createdDate && createdTime ? new Date(`${createdDate}T${createdTime}:00${etOffset(createdDate, `${createdTime}:00`)}`).toISOString() : null,
    tradeType: type.startsWith("day") ? "day" : type.startsWith("swing") ? "swing" : null,
    entryDate: entry && DATE_RE.test(entry) ? DATE_RE.exec(entry)![1]! : null,
    play: get("setup") ?? get("play"),
    tactic: get("entry tactic"),
    stop: Number.isFinite(stop) && stop > 0 ? stop : null,
    archived: /^archived/i.test(get("status") ?? ""),
    ideaId: get("idea id"),
    body,
  };
}

const newestFirst = (a: Thesis, b: Thesis) => (b.createdAt ?? "").localeCompare(a.createdAt ?? "") || b.id.localeCompare(a.id);

export function readTheses(files: ReviewFile[] | undefined, symbols: SymbolsMap): Thesis[] {
  return (files ?? []).filter((f) => isThesisPath(f.path)).map((f) => parseThesis(f, symbols)).sort(newestFirst);
}

/** The underlying, or an ETF actually traded in the idea but missing from symbols.json. */
const sameTicker = (i: Idea, t: Thesis) => i.underlying === t.underlying || (t.ticker !== null && i.symbolsTraded.includes(t.ticker));

export function pairTheses(theses: Thesis[], data: { ideas: Idea[]; trades: Trade[] }): ThesisPairing {
  const ideasById = new Map(data.ideas.map((i) => [i.id, i]));
  const tradesById = new Map(data.trades.map((t) => [t.id, t]));
  const ideaOf = new Map<string, string>();
  const method = new Map<string, ThesisMethod>();
  const firstOpen = (i: Idea) => i.tradeIds.map((id) => tradesById.get(id)?.openedAt).filter((x): x is string => !!x).sort()[0] ?? null;

  const pick = (candidates: Idea[], th: Thesis): Idea | undefined => {
    if (candidates.length <= 1) return candidates[0];
    const typed = candidates.filter((i) => i.style === th.tradeType);
    const pool = typed.length ? typed : candidates;
    if (!th.createdAt) return pool[0];
    const at = Date.parse(th.createdAt);
    const gap = (i: Idea) => { const o = firstOpen(i); return o ? Math.abs(Date.parse(o) - at) : Infinity; };
    return [...pool].sort((a, b) => gap(a) - gap(b))[0];
  };

  for (const th of theses) {
    const pinned = th.ideaId ? ideasById.get(th.ideaId) : undefined;
    if (pinned) {
      ideaOf.set(th.id, pinned.id);
      method.set(th.id, "idea-id");
      continue;
    }
    if (th.archived || !th.entryDate || !th.underlying) continue;
    const byDate = pick(data.ideas.filter((i) => i.date === th.entryDate && sameTicker(i, th)), th);
    if (byDate) {
      ideaOf.set(th.id, byDate.id);
      method.set(th.id, "entry-date");
      continue;
    }
    const reentry = pick(
      data.ideas.filter((i) => i.style === "swing" && sameTicker(i, th) &&
        i.tradeIds.some((id) => { const t = tradesById.get(id); return t !== undefined && etDate(t.openedAt) === th.entryDate; })),
      th,
    );
    if (reentry) {
      ideaOf.set(th.id, reentry.id);
      method.set(th.id, "re-entry");
    }
  }

  const byIdea = new Map<string, Thesis[]>();
  for (const th of [...theses].reverse()) {
    const id = ideaOf.get(th.id);
    if (id) byIdea.set(id, [...(byIdea.get(id) ?? []), th]);
  }
  return { theses, byId: new Map(theses.map((t) => [t.id, t])), ideaOf, method, byIdea };
}

export function thesisState(p: ThesisPairing, th: Thesis): ThesisState {
  if (p.ideaOf.has(th.id)) return "taken";
  return th.archived ? "archived" : "watching";
}

/** Weekdays from `a` to `b`, not counting `a` (holidays aren't modeled, as in calendar.ts). Negative when b is before a. */
export function tradingDaysBetween(a: string, b: string): number {
  if (a === b) return 0;
  const [from, to, sign] = a < b ? [a, b, 1] : [b, a, -1];
  let n = 0;
  const d = new Date(`${from}T12:00:00Z`);
  const end = Date.parse(`${to}T12:00:00Z`);
  while (d.getTime() < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    const wd = d.getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n * sign;
}

/**
 * Theses PAIR THESIS offers for an idea: unpaired, not archived, same stock,
 * and an entry date within PAIR_WINDOW trading days of the idea's open date
 * (either side), or Undefined. Newest first.
 */
export function pairCandidates(p: ThesisPairing, idea: Idea): Thesis[] {
  return p.theses.filter((th) =>
    !p.ideaOf.has(th.id) && !th.archived && sameTicker(idea, th) &&
    (th.entryDate === null || Math.abs(tradingDaysBetween(th.entryDate, idea.date)) <= PAIR_WINDOW));
}

/** Theses written on `date` (ET). */
export const thesesOn = (p: ThesisPairing, date: string) => p.theses.filter((t) => t.createdDate === date);
/** Theses written from `from` to `to` (ET dates, inclusive). */
export const thesesBetween = (p: ThesisPairing, from: string, to: string) =>
  p.theses.filter((t) => t.createdDate !== null && t.createdDate >= from && t.createdDate <= to);

/**
 * Seeds for the trade review form from the idea's theses (Q94): the play, the
 * thesis as Context, and the entry tactic and stop under How I Traded It.
 */
export function reviewSeed(theses: Thesis[]): { play: string; category: string; context: string; howTraded: string } | null {
  if (!theses.length) return null;
  const play = theses.find((t) => t.play)?.play ?? "";
  const context = theses.map((t) => t.body).filter(Boolean).join("\n\n");
  const plan = theses.flatMap((t) => [
    ...(t.tactic ? [`Entry tactic: ${t.tactic}.`] : []),
    ...(t.stop !== null ? [`Original stop: $${t.stop}.`] : []),
  ]);
  return { play, category: play, context, howTraded: [...new Set(plan)].join(" ") };
}
