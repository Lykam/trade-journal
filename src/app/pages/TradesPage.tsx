// Trades (SPEC §6.3): filtered, sortable table, one row per trade or per idea,
// paginated at 50, with bulk-select actions previewed against overrides.json.
import { Fragment, useMemo, useState } from "react";
import { queryOf, tradeDate, viewToParams, type SortKey, type ViewState } from "../../core/journal/filter";
import { groupPnl, reviewsOf, type Journal } from "../../core/journal/journal";
import { bookedIn, bookedRange, booksIn, paginate, summarizeRows, viewRows, type Row } from "../../core/journal/rows";
import { holdLabel } from "../../core/dashboard/dashboard";
import type { DataBundle, Trade } from "../../core/types";
import { BulkBar } from "../components/BulkBar";
import { FilterBar, viewHref } from "../components/FilterBar";
import { BookedPnl, Pnl } from "../components/Pnl";
import { go } from "../data";
import { etfBadge, mmdd, money, pct, pnlClass, qty } from "../format";

export const tradeLink = (id: string, v: ViewState) => `#/trade/${id}${queryOf(viewToParams(v, { page: false }))}`;
export const reviewLink = (id: string) => `#/journal/${encodeURIComponent(id)}`;

/** `phone`: still shown below 640 px, where the other columns are hidden so P&L stays on screen (#17). */
const COLUMNS: Array<{ key: SortKey; label: string; num?: boolean; title?: string; phone?: boolean }> = [
  { key: "date", label: "DATE", phone: true },
  { key: "symbol", label: "SYMBOL", phone: true },
  { key: "style", label: "STYLE" },
  { key: "volume", label: "VOLUME", num: true, title: "Shares bought + sold" },
  { key: "executions", label: "FILLS", num: true },
  { key: "hold", label: "HOLD" },
  { key: "pnl", label: "P&L", num: true, phone: true },
  { key: "review", label: "REVIEW", phone: true },
  { key: "notes", label: "NOTES" },
  { key: "tags", label: "TAGS" },
];

function rowHold(r: Row): string {
  if (r.kind === "trade" || r.trades.length === 1) return r.open ? `open ${r.holdDays}d` : holdLabel(r.trades[0]!);
  if (r.open) return `open ${r.holdDays}d`;
  if (r.holdMinutes !== null && r.holdDays === 0) return holdLabel({ ...r.trades[0]!, holdMinutes: r.holdMinutes });
  return r.holdDays === 0 ? "same day" : `${r.holdDays}d`;
}

export function EtfBadge({ t }: { t: Pick<Trade, "instrument" | "underlying" | "leverage" | "direction"> }) {
  if (t.instrument !== "leveraged_etf") return null;
  return <span className="chip etf" title={`${t.leverage}x ${t.direction} single-stock ETF on ${t.underlying}`}>{etfBadge(t)}</span>;
}

function Tags({ r, j }: { r: Row; j: Journal }) {
  const auto = new Set(r.trades.flatMap((t) => j.tags.get(t.id)?.auto ?? []));
  const shown = r.tags.filter((x) => x !== "Day" && x !== "Swing" && x !== "Reviewed" && x !== "ETF");
  return (
    <span className="tags">
      {shown.slice(0, 3).map((t) => <span key={t} className={`chip ${auto.has(t) ? "auto" : ""}`}>{t}</span>)}
      {shown.length > 3 && <span className="dim">+{shown.length - 3}</span>}
    </span>
  );
}

export function TradesPage({ data, journal: j, view }: { data: DataBundle; journal: Journal; view: ViewState }) {
  const rows = useMemo(() => viewRows(j, view), [j, view]);
  const summary = summarizeRows(rows, view.pnl);
  const range = bookedRange(j, view);
  const { items, page, pages } = paginate(rows, view.page);
  // Notes were empty on every row in review: the column shows only when this page has one (#21).
  const showNotes = items.some((r) => r.note);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const href = (v: Partial<ViewState>) => viewHref("#/trades", { ...view, ...v });

  const pageIds = items.flatMap((r) => r.trades.map((t) => t.id));
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.has(id));
  const toggle = (ids: string[], on: boolean) => {
    const next = new Set(selected);
    ids.forEach((id) => (on ? next.add(id) : next.delete(id)));
    setSelected(next);
  };
  const sortBy = (key: SortKey) =>
    go(href({ sort: { key, dir: view.sort.key === key ? (view.sort.dir === "asc" ? "desc" : "asc") : key === "symbol" || key === "style" ? "asc" : "desc" }, page: 1 }));

  const unit = view.count === "idea" ? "IDEAS" : "TRADES";
  return (
    <main className="page">
      <header className="page-head">
        <h1>TRADES <span className="sub">/ {summary.rows} {unit}{view.count === "idea" ? ` · ${summary.trades} TRADES` : ""}</span></h1>
      </header>
      <FilterBar view={view} journal={j} base="#/trades" />

      <section className="panel statrow" aria-label="Summary">
        <div><div className="label small">{view.pnl.toUpperCase()} P&amp;L · {summary.booked ? "BOOKED THESE DAYS" : `CLOSED ${unit}`}</div><div className={`v ${pnlClass(summary.pnl)}`}>{money(summary.pnl)}</div></div>
        <div>
          <div className="label small">WIN % ({unit})</div><div className="v">{pct(summary.winRate, 1)}</div>
          <div className="muted small">{summary.wins}W {summary.losses}L{summary.breakevens ? ` ${summary.breakevens}BE` : ""}{view.pnl === "gross" ? " · ON NET" : ""}</div>
        </div>
        {/* Open rows are listed but have no result: say how many, so the count matches Reports (closed only) (#16). */}
        <div><div className="label small">{unit}</div><div className="v">{summary.rows}</div><div className="muted small">{summary.open} OPEN · {summary.rows - summary.open} CLOSED{summary.openedOnly ? ` · ${summary.openedOnly} ENTERED ONLY` : ""}</div></div>
        <div><div className="label small">SHARES TRADED</div><div className="v">{qty(summary.volume)}</div></div>

      </section>

      <section className="panel">
        {rows.length === 0 ? (
          <div className="empty">No trades match these filters.</div>
        ) : (
          <div className="scroll-x">
            <table className="grid trades">
              <thead>
                <tr>
                  <th className="select-cell ph-hide">
                    <input type="checkbox" aria-label="Select all on this page" checked={allOnPage} onChange={(e) => toggle(pageIds, e.target.checked)} />
                  </th>
                  {COLUMNS.filter((c) => c.key !== "notes" || showNotes).map((c) => {
                    const on = view.sort.key === c.key;
                    return (
                      <th key={c.key} className={`${c.num ? "num" : ""} ${c.phone ? "" : "ph-hide"}`} aria-sort={on ? (view.sort.dir === "asc" ? "ascending" : "descending") : "none"} title={c.title}>
                        <button type="button" className={`sort ${on ? "on" : ""}`} onClick={() => sortBy(c.key)}>
                          {c.key === "pnl" ? `${view.pnl.toUpperCase()} P&L` : c.key === "review" ? <><span className="ph-hide">REVIEW</span><span className="ph-only-inline" aria-hidden="true">📄</span></> : c.label}

                          <span aria-hidden="true">{on ? (view.sort.dir === "asc" ? " ▲" : " ▼") : ""}</span>
                        </button>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {items.map((r) => {
                  const ids = r.trades.map((t) => t.id);
                  const isIdea = r.kind === "idea";
                  const isOpen = expanded.has(r.id);
                  const first = r.trades[0]!;
                  const review = reviewsOf(j, first)[0];
                  const onRow = () => {
                    if (isIdea && r.trades.length > 1) setExpanded((s) => { const n = new Set(s); if (n.has(r.id)) n.delete(r.id); else n.add(r.id); return n; });
                    else go(tradeLink(first.id, view));
                  };
                  return (
                    <Fragment key={r.id}>
                      <tr className={`clickable ${first.excluded && !isIdea ? "excluded" : ""}`} onClick={onRow}>
                        <td className="ph-hide" onClick={(e) => e.stopPropagation()}>
                          <input type="checkbox" aria-label={`Select ${r.symbol} ${r.date}`} checked={ids.every((id) => selected.has(id))} onChange={(e) => toggle(ids, e.target.checked)} />
                        </td>
                        <td className="muted">
                          {/* The year goes on a phone, where P&L needs the width (#17). */}
                          {/* Always the close (or latest) date, so the column scans as one; the range moves to HOLD (#21). */}
                          <span className="ph-hide">{r.date.slice(0, 5)}</span>{mmdd(r.date)}
                        </td>
                        <td>
                          {isIdea && r.trades.length > 1 && <span className="caret" aria-hidden="true">{isOpen ? "▾" : "▸"} </span>}
                          <a className="sym" href={tradeLink(first.id, view)} onClick={(e) => e.stopPropagation()}>{r.symbol}</a>{" "}
                          {isIdea ? (
                            <span className="tag">{r.trades.length > 1 ? `${r.trades.length} TRADES` : ""}{r.symbols.some((s) => s !== r.symbol) ? ` ${r.symbols.join("/")}` : ""}</span>
                          ) : (
                            <EtfBadge t={first} />
                          )}
                          {r.open && <span className="chip accent ph-hide">OPEN</span>}

                          {first.status === "unmatched" && <span className="chip loss">UNMATCHED</span>}
                          {first.excluded && !isIdea && <span className="chip">EXCL</span>}
                        </td>
                        <td className="muted ph-hide">{r.style.toUpperCase()}</td>
                        <td className="num ph-hide">{qty(r.volume)}</td>
                        <td className="num ph-hide">{r.executions}</td>
                        <td className="muted ph-hide">{rowHold(r)}{r.firstDate !== r.date ? ` · from ${mmdd(r.firstDate)}` : ""}</td>
                        <td className="num">
                          {r.booked ? <BookedPnl value={r.booked[view.pnl]} open={r.open} whole={groupPnl(j, r.trades, view.pnl)} openedOnly={r.openedOnly} b /> : <Pnl p={groupPnl(j, r.trades, view.pnl)} b />}
                        </td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {review ? <a href={reviewLink(review.id)} title="Open review" aria-label="Open review">📄</a> : null}
                        </td>
                        {showNotes && <td className="note ph-hide" title={r.note}>{r.note}</td>}
                        <td className="ph-hide"><Tags r={r} j={j} /></td>
                      </tr>
                      {isIdea && isOpen && r.trades.map((t) => (
                        <tr key={t.id} className="clickable sub" onClick={() => go(tradeLink(t.id, view))}>
                          <td className="ph-hide" onClick={(e) => e.stopPropagation()}>
                            <input type="checkbox" aria-label={`Select ${t.symbol} trade`} checked={selected.has(t.id)} onChange={(e) => toggle([t.id], e.target.checked)} />
                          </td>
                          <td className="muted">↳ {mmdd(tradeDate(t))}</td>
                          <td><a className="sym" href={tradeLink(t.id, view)}>{t.symbol}</a> <EtfBadge t={t} /></td>
                          <td className="muted ph-hide">{t.style.toUpperCase()}</td>
                          <td className="num ph-hide">{qty(t.events.reduce((s, e) => s + e.qty, 0))}</td>
                          <td className="num ph-hide">{t.fillIds.length}</td>
                          <td className="muted ph-hide">{t.status === "open" ? "open" : holdLabel(t)}</td>
                          <td className="num">
                            {range ? <BookedPnl value={bookedIn(t, range, view.pnl)} open={t.status === "open"} whole={groupPnl(j, [t], view.pnl)} openedOnly={!booksIn(t, range)} /> : <Pnl p={groupPnl(j, [t], view.pnl)} />}
                          </td>
                          <td />
                          {showNotes && <td className="note ph-hide" title={t.note}>{t.note}</td>}

                          <td className="ph-hide" />

                        </tr>
                      ))}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Under the table and sticky to the bottom of the screen: ticking a box no longer pushes the rows down (#21). */}
      {selected.size > 0 && (
        <div className="bulk-dock">
          <BulkBar data={data} journal={j} selected={selected} onClear={() => setSelected(new Set())} />
        </div>
      )}

      {pages > 1 && (
        <nav className="pager" aria-label="Pages">
          <a className={`btn ${page === 1 ? "disabled" : ""}`} href={href({ page: page - 1 })} aria-disabled={page === 1}>‹ PREV</a>
          <span className="muted">PAGE {page} / {pages} · {(page - 1) * 50 + 1}–{Math.min(page * 50, rows.length)} OF {rows.length}</span>
          <a className={`btn ${page === pages ? "disabled" : ""}`} href={href({ page: page + 1 })} aria-disabled={page === pages}>NEXT ›</a>
        </nav>
      )}
    </main>
  );
}
