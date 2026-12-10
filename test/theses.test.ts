// Trade theses from the phone app (SPEC §6.7j, Q94): parsing, pairing, manual
// pairing candidates, review seeds and the pin / archive commits. Fake tickers only.
import { describe, expect, it } from "vitest";
import { GitHubClient } from "../src/core/github/client";
import { archivedMarkdown, commitThesisChange, pinnedMarkdown, setField, ThesisError } from "../src/core/theses/commit";
import {
  pairCandidates, pairTheses, parseThesis, readTheses, reviewSeed, thesesBetween, thesisState, tradingDaysBetween,
} from "../src/core/theses/theses";
import type { SymbolsMap } from "../src/core/types";
import { closed, ideasOf } from "./factory";
import { FakeGitHub, TOKEN } from "./fake-github";

function thesisMd(o: { ticker?: string; created?: string; type?: string; entry?: string; play?: string; tactic?: string; stop?: string; status?: string; ideaId?: string; body?: string } = {}) {
  return [
    `# Thesis — ${o.ticker ?? "ZZTA"} ${o.created ?? "2026-12-10 10:42"}`,
    "",
    `**Created:** ${o.created ?? "2026-12-10 10:42"} ET`,
    `**Ticker:** ${o.ticker ?? "ZZTA"}`,
    `**Trade Type:** ${o.type ?? "SWING"}`,
    `**Entry Date:** ${o.entry ?? "2026-12-10"}`,
    ...(o.play === undefined ? ["**Setup:** Episodic Pivot"] : o.play ? [`**Setup:** ${o.play}`] : []),
    ...(o.tactic === undefined ? ["**Entry Tactic:** Opening range high"] : o.tactic ? [`**Entry Tactic:** ${o.tactic}`] : []),
    ...(o.stop === undefined ? ["**Stop:** 12.50"] : o.stop ? [`**Stop:** ${o.stop}`] : []),
    `**Status:** ${o.status ?? "Watching"}`,
    ...(o.ideaId ? [`**Idea ID:** ${o.ideaId}`] : []),
    "",
    "## Thesis",
    "",
    o.body ?? "Gapped on earnings.\nHolding the 10.",
    "",
  ].join("\n");
}

const file = (path: string, md: string) => ({ path, markdown: md });

describe("parsing", () => {
  it("reads every field the phone writes", () => {
    const t = parseThesis(file("Theses/2026-12-10-ZZTA-1042.md", thesisMd()));
    expect(t).toMatchObject({
      id: "2026-12-10-ZZTA-1042", ticker: "ZZTA", underlying: "ZZTA", createdDate: "2026-12-10", createdTime: "10:42",
      tradeType: "swing", entryDate: "2026-12-10", play: "Episodic Pivot", tactic: "Opening range high", stop: 12.5,
      archived: false, ideaId: null, body: "Gapped on earnings.\nHolding the 10.",
    });
    expect(t.createdAt).toBe("2026-12-10T15:42:00.000Z");
  });

  it("Undefined entry date, blank optional fields, CRLF and an ETF ticker", () => {
    const symbols: SymbolsMap = { ZZTU: { underlying: "ZZTA", leverage: 2, inverse: false } } as unknown as SymbolsMap;
    const md = thesisMd({ ticker: "ZZTU", entry: "Undefined", play: "", tactic: "", stop: "", status: "Archived" }).replace(/\n/g, "\r\n");
    const t = parseThesis(file("Theses/2026-12-10-ZZTU-1042-2.md", md), symbols);
    expect(t).toMatchObject({ ticker: "ZZTU", underlying: "ZZTA", entryDate: null, play: null, tactic: null, stop: null, archived: true });
  });

  it("reads **Play:** from files written before it was called Setup", () => {
    expect(parseThesis(file("Theses/2026-12-10-ZZTA-0832.md", thesisMd().replace("**Setup:**", "**Play:**"))).play).toBe("Episodic Pivot");
  });

  it("falls back to the file name for ticker and time, and skips files outside Theses/", () => {
    const list = readTheses([file("Theses/2026-12-09-ZZTB-0931.md", "## Thesis\n\nJust text."), file("Reviews/2026-12-09-ZZTB.md", "# x")], {});
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ ticker: "ZZTB", createdDate: "2026-12-09", createdTime: "09:31", body: "Just text." });
  });
});

describe("pairing", () => {
  const swing = closed({ style: "swing", symbol: "ZZTA", openedAt: "2026-12-10T15:00:00Z", closedAt: "2026-12-12T20:00:00Z", net: 50 });
  const day = closed({ style: "day", symbol: "ZZTA", openedAt: "2026-12-10T19:00:00Z", closedAt: "2026-12-10T19:30:00Z", net: -5 });
  const later = closed({ style: "swing", symbol: "ZZTA", openedAt: "2026-12-15T15:00:00Z", closedAt: "2026-12-16T20:00:00Z", net: 10 });
  const trades = [swing, day, later];
  const ideas = ideasOf(trades);
  const pair = (files: Array<{ path: string; markdown: string }>) => pairTheses(readTheses(files, {}), { ideas, trades });

  it("pairs on the entry date, picking by trade type", () => {
    const p = pair([file("Theses/2026-12-10-ZZTA-1042.md", thesisMd()), file("Theses/2026-12-10-ZZTA-1350.md", thesisMd({ type: "DAY", created: "2026-12-10 13:50" }))]);
    expect(p.ideaOf.get("2026-12-10-ZZTA-1042")).toBe(swing.ideaId);
    expect(p.ideaOf.get("2026-12-10-ZZTA-1350")).toBe(day.ideaId);
    expect(p.method.get("2026-12-10-ZZTA-1042")).toBe("entry-date");
    expect(thesisState(p, p.byId.get("2026-12-10-ZZTA-1042")!)).toBe("taken");
  });

  it("never pairs across days on its own, nor an Undefined or archived thesis", () => {
    const p = pair([
      file("Theses/2026-12-11-ZZTA-0900.md", thesisMd({ created: "2026-12-11 09:00", entry: "2026-12-11" })),
      file("Theses/2026-12-10-ZZTA-0800.md", thesisMd({ created: "2026-12-10 08:00", entry: "Undefined" })),
      file("Theses/2026-12-10-ZZTA-0805.md", thesisMd({ created: "2026-12-10 08:05", status: "Archived" })),
    ]);
    expect(p.ideaOf.size).toBe(0);
    expect(p.theses.map((t) => thesisState(p, t))).toEqual(["watching", "archived", "watching"]);
  });

  it("an Idea ID wins over the entry date", () => {
    const p = pair([file("Theses/2026-12-10-ZZTA-1042.md", thesisMd({ ideaId: later.ideaId, status: "Taken" }))]);
    expect(p.ideaOf.get("2026-12-10-ZZTA-1042")).toBe(later.ideaId);
    expect(p.method.get("2026-12-10-ZZTA-1042")).toBe("idea-id");
  });

  it("offers unpaired theses within five trading days, or Undefined, for PAIR THESIS", () => {
    const p = pair([
      file("Theses/2026-12-11-ZZTA-0900.md", thesisMd({ created: "2026-12-11 09:00", entry: "2026-12-11" })), // 2 trading days before the 15th
      file("Theses/2026-12-01-ZZTA-0900.md", thesisMd({ created: "2026-12-01 09:00", entry: "2026-12-01" })), // 10 trading days before
      file("Theses/2026-11-20-ZZTA-0900.md", thesisMd({ created: "2026-11-20 09:00", entry: "Undefined" })),
      file("Theses/2026-12-12-ZZTA-0900.md", thesisMd({ created: "2026-12-12 09:00", entry: "2026-12-12", status: "Archived" })),
      file("Theses/2026-12-11-ZZTB-0900.md", thesisMd({ ticker: "ZZTB", created: "2026-12-11 09:00", entry: "2026-12-11" })),
    ]);
    const idea = ideas.find((i) => i.id === later.ideaId)!;
    expect(pairCandidates(p, idea).map((t) => t.id)).toEqual(["2026-12-11-ZZTA-0900", "2026-11-20-ZZTA-0900"]);
  });

  it("counts trading days over weekends", () => {
    expect(tradingDaysBetween("2026-12-11", "2026-12-14")).toBe(1); // Fri → Mon
    expect(tradingDaysBetween("2026-12-14", "2026-12-11")).toBe(-1);
    expect(tradingDaysBetween("2026-12-08", "2026-12-15")).toBe(5);
    expect(tradingDaysBetween("2026-12-10", "2026-12-10")).toBe(0);
  });

  it("lists a week's theses by the day they were written", () => {
    const p = pair([file("Theses/2026-12-10-ZZTA-1042.md", thesisMd()), file("Theses/2026-12-15-ZZTA-0900.md", thesisMd({ created: "2026-12-15 09:00" }))]);
    expect(thesesBetween(p, "2026-12-07", "2026-12-13").map((t) => t.id)).toEqual(["2026-12-10-ZZTA-1042"]);
  });
});

describe("review seed", () => {
  it("fills Play, Category, Context and the plan from the thesis", () => {
    const t = parseThesis(file("Theses/2026-12-10-ZZTA-1042.md", thesisMd()));
    expect(reviewSeed([t])).toEqual({
      play: "Episodic Pivot", category: "Episodic Pivot", context: "Gapped on earnings.\nHolding the 10.",
      howTraded: "Entry tactic: Opening range high. Original stop: $12.5.",
    });
    expect(reviewSeed([])).toBeNull();
  });
});

describe("pin and archive commits", () => {
  const REPO = { owner: "tester", repo: "history-sandbox" };
  const path = "Theses/2026-12-10-ZZTA-1042.md";

  it("edits header fields in place, keeping CRLF", () => {
    const md = thesisMd().replace(/\n/g, "\r\n");
    const pinned = pinnedMarkdown(md, "sc-abc");
    expect(pinned).toContain("**Status:** Taken\r\n**Idea ID:** sc-abc\r\n");
    expect(pinnedMarkdown(pinned, "sc-def")).toContain("**Idea ID:** sc-def\r\n");
    expect(pinnedMarkdown(pinned, "sc-def")).not.toContain("sc-abc");
    expect(archivedMarkdown(thesisMd())).toContain("**Status:** Archived\n");
    expect(setField("# T\n\n## Thesis\n\nx", "Status", "Archived")).toBe("# T\n\n**Status:** Archived\n## Thesis\n\nx");
  });

  it("commits the change and refuses a copy changed elsewhere", async () => {
    const fake = new FakeGitHub({ [path]: thesisMd() });
    const gh = new GitHubClient(TOKEN, fake.fetch);
    const out = await commitThesisChange(gh, REPO, path, thesisMd(), { kind: "pair", ideaId: "sc-abc", label: "ZZTA 2026-12-10" });
    expect(fake.text(path)).toBe(out.markdown);
    expect(fake.text(path)).toContain("**Idea ID:** sc-abc");
    expect(fake.commits.get(fake.head)!.message).toBe("Pair thesis 2026-12-10-ZZTA-1042.md with ZZTA 2026-12-10 (in the journal)");
    await expect(commitThesisChange(gh, REPO, path, thesisMd(), { kind: "archive", label: "" })).rejects.toThrow(ThesisError);
    await expect(commitThesisChange(gh, REPO, "Reviews/x.md", "", { kind: "archive", label: "" })).rejects.toThrow(/Not a thesis path/);
  });
});

describe("pages (server-rendered on the demo data)", () => {
  it("shows the thesis at entry, PAIR THESIS candidates, the day's theses and the week's passes", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { generateDemo } = await import("../src/demo/generate");
    const { buildJournal } = await import("../src/core/journal/journal");
    const { ThesisPanel, DayTheses, WeekTheses } = await import("../src/app/components/Theses");
    const { addDays } = await import("../src/core/calendar");
    const { mondayOf } = await import("../src/core/cadence/entries");

    const { bundle } = generateDemo("2026-11-21T15:00:00-05:00");
    const [a, b] = bundle.derived.ideas.filter((i) => i.style === "swing");
    const md = (ticker: string, date: string, entry: string, body: string) =>
      thesisMd({ ticker, created: `${date} 09:40`, entry }).replace("Gapped on earnings.\nHolding the 10.", body);
    bundle.playbook = {
      ...(bundle.playbook ?? { reviews: [], images: [] }),
      theses: [
        file(`Theses/${a!.date}-${a!.underlying}-0940.md`, md(a!.underlying, a!.date, a!.date, "Paired by its entry date.")),
        file(`Theses/${addDays(b!.date, -1)}-${b!.underlying}-0940.md`, md(b!.underlying, addDays(b!.date, -1), addDays(b!.date, -1), "A day early.")),
        file(`Theses/${a!.date}-ZZQW-0941.md`, md("ZZQW", a!.date, "Undefined", "Never taken.")),
      ],
    };
    const j = buildJournal(bundle, "2026-11-21");
    const view = (await import("../src/core/journal/filter")).defaultView();
    const tradeOf = (id: string) => j.tradeById.get(j.ideaById.get(id)!.tradeIds[0]!)!;

    const atEntry = renderToStaticMarkup(createElement(ThesisPanel, { data: bundle, journal: j, t: tradeOf(a!.id) }));
    expect(atEntry).toContain("At entry");
    expect(atEntry).toContain("Paired by its entry date.");
    expect(atEntry).toContain("PAIRED BY ENTRY DATE");

    const unpaired = renderToStaticMarkup(createElement(ThesisPanel, { data: bundle, journal: j, t: tradeOf(b!.id) }));
    expect(unpaired).toContain("Thesis · not paired");
    expect(unpaired).toContain("A day early.");
    expect(unpaired).toContain(">PAIR<");
    expect(unpaired).toContain(">ARCHIVE<");

    const day = renderToStaticMarkup(createElement(DayTheses, { data: bundle, journal: j, date: a!.date, view }));
    expect(day).toMatch(/THESES · [23]</);
    expect(day).toContain(">TAKEN<");
    expect(day).toContain(">WATCHING<");

    const week = renderToStaticMarkup(createElement(WeekTheses, { data: bundle, journal: j, monday: mondayOf(a!.date), view }));
    expect(week).toContain("WATCHED, NOT TAKEN");
    expect(week).toContain("Never taken.");
    expect(week).not.toContain("Paired by its entry date.");

  });
});
