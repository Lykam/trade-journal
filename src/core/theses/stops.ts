// The original stop from Playbook Theses/*.md (SPEC §6.1, Q99). Pure.
import { etDate } from "../normalize/util.ts";
import type { ThesisStop, Trade } from "../types.ts";

const header = (markdown: string, name: string) =>
  new RegExp(`^\\*\\*${name}:\\*\\*[ \\t]*(.*)$`, "im").exec(markdown)?.[1]?.trim() ?? "";

/** Entry date (else the file name's date), ticker and stop; null when the thesis lacks a usable one. */
export function parseThesisStop(path: string, markdown: string): ThesisStop | null {
  const symbol = header(markdown, "Ticker").replace(/^\$/, "").toUpperCase();
  const stop = /^\$?\s*(\d[\d,]*(?:\.\d+)?|\.\d+)(?![\d%])/.exec(header(markdown, "Stop"))?.[1];
  const date = /^\d{4}-\d{2}-\d{2}/.exec(header(markdown, "Entry Date"))?.[0] ?? /^\d{4}-\d{2}-\d{2}/.exec(path.split("/").pop()!)?.[0];
  const price = stop ? Number(stop.replace(/,/g, "")) : 0;
  return symbol && date && price > 0 ? { date, symbol, stop: price } : null;
}

/** The stop of the thesis for this symbol on the day the trade was opened; the day's last thesis wins. */
export function originalStop(t: Trade, stops: ThesisStop[]): number | null {
  const day = etDate(t.openedAt);
  return stops.filter((s) => s.symbol === t.symbol && s.date === day).at(-1)?.stop ?? null;
}
