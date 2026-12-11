// P&L booked on the day it was taken (Q67): trims count on their own day on the
// calendar and the week strip, and a day links to the trades that booked it.
import { describe, expect, it } from "vitest";
import { weekStrip } from "../src/core/dashboard/dashboard";
import { dailyTotals, monthGrid } from "../src/core/journal/calendar-view";
import { emptyFilter, parseView, tradeMatcher, viewToParams, activeFilterLabels, defaultView } from "../src/core/journal/filter";
import { buildJournal } from "../src/core/journal/journal";
import { summarizeRows, viewRows } from "../src/core/journal/rows";
import { bookedByDay } from "../src/core/trades/stats";
import type { Trade } from "../src/core/types";
import { closeLater, closed, ideasOf, open } from "./factory";
import { config } from "./helpers";

const MON = "2026-10-05T00:00:00-04:00";
const TUE = "2026-10-06T00:00:00-04:00";
const THU = "2026-10-08T00:00:00-04:00";

/** Buy 4 @ 25.21 Monday, trim 1 @ 29.67 Tuesday (+4.46), still holding 3. */
const swing = () =>
  open({
    symbol: "NVQU", openedAt: MON,
    events: [
      { kind: "open", at: MON, qty: 4, price: 25.21 },
      { kind: "trim", at: TUE, qty: 1, price: 29.67, realized: 4.46 },
    ],
  });

const ctx = { today: "2026-10-06", tagsOf: () => [], reviewed: () => false };

describe("bookedByDay", () => {
  it("books a trim on an open trade on the trim's day", () => {
    expect([...bookedByDay(swing(), "net")]).toEqual([["2026-10-06", 4.46]]);
    expect([...bookedByDay(swing(), "gross")]).toEqual([["2026-10-06", 4.46]]);
  });

  it("books the rest on the close, so a closed trade's days add up to its P&L", () => {
    const t = closeLater(swing(), THU, 27.21); // 3 × (27.21 − 25.21) = 6.00
    expect([...bookedByDay(t, "net")]).toEqual([["2026-10-06", 4.46], ["2026-10-08", 6]]);
    expect(t.netPnl).toBe(10.46);
  });

  it("charges buy fees to the first sale after them", () => {
    const base = swing();
    const t: Trade = {
      ...base,
      events: [{ ...base.events[0]!, fees: 0.5 }, { ...base.events[1]!, realized: 4.36 }], // trim paid 0.10
      realizedPnl: 3.86,
    };
    expect(bookedByDay(t, "net").get("2026-10-06")).toBe(3.86);
    expect(bookedByDay(t, "gross").get("2026-10-06")).toBe(4.46);
  });

  it("books nothing for an excluded or unmatched trade, or a buy with no sale", () => {
    expect(bookedByDay({ ...swing(), excluded: true }, "net").size).toBe(0);
    expect(bookedByDay({ ...swing(), status: "unmatched" }, "net").size).toBe(0);
    expect(bookedByDay(open({ openedAt: MON }), "net").size).toBe(0);
  });
});

describe("calendar and week strip", () => {
  const trades = () => [swing(), closed({ symbol: "ZZTA", closedAt: TUE, net: -1 })];

  it("counts the trim on its day, next to that day's closed trades", () => {
    expect(dailyTotals(trades(), "net").get("2026-10-06")).toEqual({ pnl: 3.46, trades: 2, ideas: 2 });
    expect(dailyTotals(trades(), "net").has("2026-10-05")).toBe(false);
    const { total } = monthGrid(trades(), "2026-10", { pnl: "net" });
    expect(total).toEqual({ pnl: 3.46, trades: 2, ideas: 2 });
  });

  it("shows the same day total on the dashboard week strip", () => {
    const tue = weekStrip(trades(), "2026-10-06").find((d) => d.date === "2026-10-06");
    expect(tue).toEqual({ date: "2026-10-06", net: 3.46, trades: 2 });
  });
});

describe("booked date filter", () => {
  it("lists the trades that booked P&L in the range, open ones included", () => {
    const [t, c] = [swing(), closed({ symbol: "ZZTA", closedAt: TUE, net: -1 })];
    const day = { ...emptyFilter(), from: "2026-10-06", to: "2026-10-06" };
    expect([t, c].filter(tradeMatcher(day, ctx))).toEqual([c]); // by trade date, the open swing belongs to Monday
    expect([t, c].filter(tradeMatcher({ ...day, booked: true }, ctx))).toEqual([t, c]);
  });

  it("also lists trades opened in the range, so a day shows what was entered", () => {
    const [t, c] = [swing(), closed({ symbol: "ZZTA", closedAt: TUE, net: -1 })];
    const mon = { ...emptyFilter(), from: "2026-10-05", to: "2026-10-05", booked: true };
    expect([t, c].filter(tradeMatcher(mon, ctx))).toEqual([t]); // bought Monday, nothing booked Monday
  });

  it("round-trips through the URL and labels the date chip", () => {
    const v = parseView(new URLSearchParams("date=2026-10-06&booked=1"));
    expect(v.filter).toMatchObject({ from: "2026-10-06", to: "2026-10-06", booked: true });
    expect(viewToParams(v).toString()).toBe("date=2026-10-06&booked=1");
    expect(activeFilterLabels(v.filter, "2026-10-06")).toEqual(["BOOKED 2026-10-06"]);
    // Without dates the switch means nothing and is left out.
    expect(viewToParams({ ...defaultView(), filter: { ...emptyFilter(), booked: true } }).toString()).toBe("");
  });
});

describe("Trades page with BOOKED", () => {
  const journal = () => {
    const trades = [swing(), closed({ symbol: "ZZTA", closedAt: TUE, net: -1 })];
    return buildJournal({ derived: { generated: true, generator: "test", trades, ideas: ideasOf(trades) }, symbols: {}, config, playbook: { reviews: [], images: [] } }, "2026-10-06");
  };

  it("values each row and the total at what was booked in the range, as the calendar does", () => {
    const v = parseView(new URLSearchParams("date=2026-10-06&booked=1"));
    const rows = viewRows(journal(), v);
    expect(rows.map((r) => [r.symbol, r.booked?.net])).toEqual([["ZZTA", -1], ["NVQU", 4.46]]);
    expect(summarizeRows(rows, "net")).toMatchObject({ pnl: 3.46, booked: true, open: 1 });
    // Sorting on P&L uses the booked amount, so the open trim sorts with the rest.
    const byPnl = viewRows(journal(), { ...v, sort: { key: "pnl", dir: "desc" } });
    expect(byPnl.map((r) => r.symbol)).toEqual(["NVQU", "ZZTA"]);
  });

  it("marks a row opened in the range with nothing booked there as entry-only, outside the result", () => {
    const later = closeLater(swing(), THU, 27.21); // bought Mon, trimmed Tue, closed Thu: a win
    const trades = [later, closed({ symbol: "ZZTA", openedAt: MON, closedAt: MON, net: -1 })];
    const j = buildJournal({ derived: { generated: true, generator: "test", trades, ideas: ideasOf(trades) }, symbols: {}, config, playbook: { reviews: [], images: [] } }, "2026-10-09");
    const rows = viewRows(j, parseView(new URLSearchParams("date=2026-10-05&booked=1")));
    expect(rows.map((r) => [r.symbol, r.openedOnly, r.booked?.net])).toEqual([["NVQU", true, 0], ["ZZTA", false, -1]]);
    // Monday's P&L and record are ZZTA's alone; NVQU's win lands on the days it booked.
    expect(summarizeRows(rows, "net")).toMatchObject({ pnl: -1, wins: 0, losses: 1, openedOnly: 1 });
    // On Tuesday NVQU booked its trim, so it's a booked row there.
    const tue = viewRows(j, parseView(new URLSearchParams("date=2026-10-06&booked=1")));
    expect(tue.map((r) => [r.symbol, r.openedOnly])).toEqual([["NVQU", false]]);
  });

  it("keeps whole-trade results without BOOKED", () => {
    const rows = viewRows(journal(), parseView(new URLSearchParams("date=2026-10-06")));
    expect(rows.map((r) => r.booked)).toEqual([null]);
    expect(summarizeRows(rows, "net")).toMatchObject({ pnl: -1, booked: false });
  });
});
