import { describe, expect, it } from "vitest";
import type { AccountValue } from "../src/core/account/value";
import { openPositions } from "../src/core/dashboard/dashboard";
import { exposureOf } from "../src/core/dashboard/exposure";
import { originalStop, parseThesisStop } from "../src/core/theses/stops";
import { applyBulkAction } from "../src/core/journal/overrides";
import type { Config, Overrides, Quote, Trade } from "../src/core/types";
import { open } from "./factory";

const AT = "2026-09-29T00:00:00-04:00";
const AS_OF = "2026-09-30T15:00:00-04:00";
const q = (price: number): Quote => ({ price, time: "2026-09-30T14:45:00-04:00" });
const stock = open({ symbol: "SWGA", openedAt: AT, qty: 10, price: 10 });
const inverse: Trade = { ...open({ symbol: "FAKD", underlying: "FAKE", openedAt: AT, qty: 5, price: 20 }), direction: "inverse" };

const account = (trades: Trade[], prices: Record<string, number>) =>
  new Map([["schwab-main", { value: 1000, holdings: trades.map((t) => ({ trade: t, marketValue: t.openQty * (prices[t.symbol] ?? t.avgCost) })) } as AccountValue]]);

describe("exposure (Q99)", () => {
  it("counts actual dollars, and an inverse ETF as short", () => {
    const accounts = account([stock, inverse], { SWGA: 12, FAKD: 18 });
    const e = exposureOf(openPositions([stock, inverse], { SWGA: q(12), FAKD: q(18) }, AS_OF, accounts), accounts);
    expect(e.long).toBeCloseTo(0.12);
    expect(e.short).toBeCloseTo(0.09); // 90 of 1000: a 2x fund still counts its dollars
    expect(e.net).toBeCloseTo(0.03);
    expect(e.gross).toBeCloseTo(0.21);
    expect(e.positions.map((p) => p.side)).toEqual(["long", "short"]);
    expect(e.pnlShare).toBeCloseTo(0.01); // +20 − 10
    expect(e.best?.trade.symbol).toBe("SWGA");
  });

  it("counts an unpriced position at cost for exposure, but not in P&L", () => {
    const accounts = account([stock], {});
    const e = exposureOf(openPositions([stock], {}, AS_OF, accounts), accounts);
    expect(e.net).toBeCloseTo(0.1);
    expect(e).toMatchObject({ pnlShare: null, best: null });
  });

  it("has no shares without a balance", () => {
    const e = exposureOf(openPositions([stock], { SWGA: q(12) }, AS_OF), new Map());
    expect(e).toMatchObject({ net: null, gross: null, pnlShare: null, leftOut: 1 });
  });
});

describe("updated stop (Q99)", () => {
  const config = { styleByAccount: { "schwab-main": "swing" } } as unknown as Config;
  const none: Overrides = { trades: {}, openingPositions: [] };
  it("is kept per trade beside its other overrides, and clearing it goes back to the thesis", () => {
    const noted = applyBulkAction(none, [stock], { kind: "setNote", note: "hold" }, config);
    const moved = applyBulkAction(noted, [stock], { kind: "setStop", stop: 10.5 }, config);
    expect(moved.trades[stock.id]).toEqual({ note: "hold", stop: 10.5 });
    expect(applyBulkAction(moved, [stock], { kind: "setStop", stop: null }, config).trades[stock.id]).toEqual({ note: "hold" });
  });
});

describe("thesis stops (Q99)", () => {
  const md = (stop: string, entry = "**Entry Date:** 2026-09-29\n") => `# Thesis\n\n**Ticker:** SWGA\n${entry}**Stop:** ${stop}\n\n## Thesis\n`;
  it("reads date, ticker and stop", () => {
    expect(parseThesisStop("Theses/2026-09-28-SWGA-0940.md", md("9.61"))).toEqual({ date: "2026-09-29", symbol: "SWGA", stop: 9.61 });
    expect(parseThesisStop("Theses/2026-09-28-SWGA-0940.md", md("$1,009.50", ""))).toEqual({ date: "2026-09-28", symbol: "SWGA", stop: 1009.5 });
  });
  it("skips a thesis without a price", () => {
    for (const s of ["", "low of day", "5%"]) expect(parseThesisStop("Theses/2026-09-29-SWGA.md", md(s))).toBeNull();
  });
  it("matches the held symbol on the opening day, the last thesis winning", () => {
    const s = (date: string, stop: number, symbol = "SWGA") => ({ date, symbol, stop });
    expect(originalStop(stock, [s("2026-09-29", 9), s("2026-09-29", 9.5), s("2026-09-30", 11), s("2026-09-29", 1, "FAKE")])).toBe(9.5);
    expect(originalStop(stock, [s("2026-09-28", 9)])).toBeNull();
  });
});
