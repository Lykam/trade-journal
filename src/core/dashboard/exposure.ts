// Exposure and P&L of the open positions as a share of the account (SPEC §6.1, Q99). Pure.
import type { AccountValue } from "../account/value";
import type { OpenRow } from "./dashboard";

export type Side = "long" | "short";

/** An inverse ETF is a short on its underlying. */
export const sideOf = (r: OpenRow): Side => (r.trade.direction === "inverse" ? "short" : "long");

export interface PositionExposure {
  row: OpenRow;
  side: Side;
  /** Signed (short negative), in actual dollars whatever the ETF's leverage; null when its account has no balance. */
  exposure: number | null;
  /** Total P&L (trims included) over the account's value; null when unpriced or without a balance. */
  pnlShare: number | null;
}

export interface ExposureSummary {
  positions: PositionExposure[];
  /** Null when no open position sits in an account with a balance. */
  net: number | null;
  gross: number | null;
  long: number;
  short: number;
  pnlShare: number | null;
  /** Positions left out of the shares, because their account has no balance. */
  leftOut: number;
  /** The priced position with the largest gain; null when none is up. */
  best: OpenRow | null;
}

/** Shares are of the combined value of the accounts that have a balance, so rows add up to the tiles. */
export function exposureOf(rows: OpenRow[], accounts: Map<string, AccountValue>): ExposureSummary {
  const base = [...accounts.values()].reduce((s, a) => s + a.value, 0);
  const positions = rows.map((row): PositionExposure => {
    const side = sideOf(row);
    if (row.acctShare === null || !(base > 0)) return { row, side, exposure: null, pnlShare: null };
    const dollars = row.acctShare * accounts.get(row.trade.account)!.value;
    return {
      row, side,
      exposure: ((side === "short" ? -1 : 1) * dollars) / base,
      pnlShare: row.total === null ? null : row.total / base,
    };
  });
  const known = positions.filter((p) => p.exposure !== null);
  const sum = (side: Side) => known.filter((p) => p.side === side).reduce((s, p) => s + Math.abs(p.exposure!), 0);
  const long = sum("long");
  const short = sum("short");
  const pnl = known.filter((p) => p.pnlShare !== null);
  const best = rows.reduce<OpenRow | null>((b, r) => (r.total !== null && r.total > 0 && (!b || r.total > b.total!) ? r : b), null);
  return {
    positions, long, short,
    net: known.length ? long - short : null,
    gross: known.length ? long + short : null,
    pnlShare: pnl.length ? pnl.reduce((s, p) => s + p.pnlShare!, 0) : null,
    leftOut: positions.length - known.length,
    best,
  };
}
