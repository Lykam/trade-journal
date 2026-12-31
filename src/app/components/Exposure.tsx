// The Open Positions tiles and bar charts (SPEC §6.1, Q99).
import type { OpenTotals } from "../../core/dashboard/dashboard";
import type { ExposureSummary, PositionExposure } from "../../core/dashboard/exposure";
import { money, pct, pnlClass, signedPct } from "../format";

const SIDE_NOTE = "Actual dollars, not leverage. An inverse ETF counts as short.";

export function ExposureTiles({ e, totals }: { e: ExposureSummary; totals: OpenTotals }) {
  const dollars = `UNREALIZED ${money(totals.unrealized)} · REALIZED ${money(totals.realized)}`;
  const none = totals.priced === 0;
  return (
    <div className="totals exp-tiles">
      {e.net !== null && (
        <>
          <div title={`Long minus short, as a share of the account. ${SIDE_NOTE}`}>
            <div className="label small">Net exposure</div>
            <div className="v">{signedPct(e.net, 1)}</div>
            <div className="muted small"><i className="side-key long" />LONG {pct(e.long, 1)} <i className="side-key short" />SHORT {pct(e.short, 1)}</div>
          </div>
          <div title={`Long plus short, as a share of the account. ${SIDE_NOTE}`}>
            <div className="label small">Gross exposure</div>
            <div className="v">{pct(e.gross, 1)}</div>
            <div className="muted small">{totals.count} {totals.count === 1 ? "POSITION" : "POSITIONS"}{e.leftOut ? ` · ${e.leftOut} WITHOUT A BALANCE` : ""}</div>
          </div>
        </>
      )}
      <div title="Unrealized plus realized (trims, less buy fees) on the open positions.">
        <div className="label small">OPEN P&amp;L</div>
        <div className={`v ${none ? "" : pnlClass(totals.total)}`}>
          {none ? "—" : money(totals.total)}
          {e.pnlShare !== null && <span className="exp-share"> {signedPct(e.pnlShare)}</span>}
        </div>
        <div className="muted small">{dollars}</div>
      </div>
      <div>
        <div className="label small">IN PROFIT</div>
        <div className="v">{totals.green}/{totals.priced}</div>
        <div className="muted small">{e.best ? `BEST ${e.best.trade.symbol}` : "NONE UP"}{totals.unpriced ? ` · ${totals.unpriced} NOT PRICED` : ""}</div>
      </div>
    </div>
  );
}

interface Bar { id: string; symbol: string; value: number | null; text: string; cls: string; title: string }

/** Horizontal bars from one zero line, which sits where the largest negative and positive values need it. */
function Bars({ title, sub, bars }: { title: string; sub: string; bars: Bar[] }) {
  const max = Math.max(0, ...bars.map((b) => b.value ?? 0));
  const min = Math.min(0, ...bars.map((b) => b.value ?? 0));
  const span = max - min || 1;
  const zero = (-min / span) * 100;
  return (
    <div className="exp-chart" role="group" aria-label={title}>
      <div className="label small">{title}</div>
      <div className="dim small">{sub}</div>
      <div className="exp-bars">
        {bars.map((b) => {
          const w = (Math.abs(b.value ?? 0) / span) * 100;
          const neg = (b.value ?? 0) < 0;
          return (
            <div className="exp-row" key={b.id} title={b.title}>
              <span>{b.symbol}</span>
              <span className="exp-track" aria-hidden="true">
                <i className={`exp-bar ${neg ? "neg" : ""} ${b.cls}`} style={{ left: `${neg ? zero - w : zero}%`, width: `${w}%` }} />
                <i className="exp-zero" style={{ left: `${zero}%` }} />
              </span>
              <span className="num">{b.text}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const exposureBar = (p: PositionExposure): Bar => ({
  id: p.row.trade.id, symbol: p.row.trade.symbol, value: p.exposure, cls: p.side,
  text: p.exposure === null ? "—" : `${p.side.toUpperCase()} ${pct(Math.abs(p.exposure), 1)}`,
  title: `${p.row.trade.symbol} ${p.side}: ${pct(p.row.acctShare, 1)} of the account`,
});

const pnlBar = (p: PositionExposure): Bar => ({
  id: p.row.trade.id, symbol: p.row.trade.symbol, value: p.pnlShare, cls: (p.pnlShare ?? 0) < 0 ? "down" : "up",
  text: signedPct(p.pnlShare), title: `${p.row.trade.symbol}: ${money(p.row.total)} total P&L`,
});

/** Shown from two positions up: one bar has nothing to compare with. */
export function ExposureCharts({ e }: { e: ExposureSummary }) {
  if (e.positions.length < 2 || e.net === null) return null;
  return (
    <div className="exp-charts">
      <Bars title="EXPOSURE" sub="% of account, short left, long right" bars={e.positions.map(exposureBar)} />
      <Bars title="P&L CONTRIBUTION" sub="% of account, trims included" bars={e.positions.map(pnlBar)} />
    </div>
  );
}
