// Shared data types for the trade-history contract (docs/SPEC.md §3).
import type { CotBoard } from "./cot/board.ts";
import type { CotSnapshot } from "./cot/cot.ts";
import type { MoversFile } from "./movers/movers.ts";
import type { MoverNotesFile } from "./movers/notes.ts";
import type { RegimeSnapshot } from "./regime/regime.ts";

export type Broker = "schwab" | "webull";
export type Side = "buy" | "sell";
export type Style = "day" | "swing";

export interface Fill {
  id: string;
  broker: Broker;
  account: string;
  symbol: string;
  assetType: "equity";
  side: Side;
  qty: number;
  price: number;
  fees: number;
  executedAt: string; // ISO 8601 with ET offset
  timePrecision: "second" | "day";
  seq: number;
  source: string;
  importedAt: string;
}

export interface FillsFile {
  schemaVersion: 1;
  fills: Fill[];
}

export interface Config {
  timezone: string;
  weekStartsOn: "monday" | "sunday";
  accounts: string[];
  /** Schwab account id from the export file name (Trading_XXX<id>_Transactions_…) → account label. */
  schwabAccounts: Record<string, string>;
  webullAccount: string;
  styleByAccount: Record<string, Style>;
  /** Setup/Entry pill values shown before any trade uses them, keyed by style; values used on trades are added automatically. */
  setupPresets?: Record<Style, string[]>;
  entryPresets?: Record<Style, string[]>;
  gauge: {
    /** Days of closed trades in the gauge average; null = all time (Q74). */
    baselineDays: number | null;
    excludeCurrentWeekFromBaseline: boolean;
    minSample: { day: number; swing: number };
    /** Weeks of closed trades, this one included, that count as recent; missing = 3 each (Q96). */
    windowWeeks?: { day: number; swing: number };
    bands: { halfSizeBelowPts: number; quarterSizeBelowPts: number };
    swingIncludesOpenPositions: boolean;
  };
  /** Account label → its starting balance and the actual values entered since (Q68). */
  balances?: Record<string, AccountBalance>;
}

/** An account's money, for its value and each holding's share of it (Q68). */
export interface AccountBalance {
  /** Cash in the account on `date` (ET), before that day's trades. Trades opened earlier are left out. */
  start: { date: string; amount: number };
  /** Actual account values entered from the broker; the latest one corrects any drift. */
  checkpoints?: AccountCheckpoint[];
}

export interface AccountCheckpoint {
  /** ET date whose close the value is for. */
  date: string;
  /** Total account value (cash + positions) the broker showed. */
  value: number;
  /** Price of each symbol held at that close, as entered (a symbol left out counts at cost). */
  marks: Record<string, number>;
}

export interface TradeOverride {
  style?: Style;
  exclude?: boolean;
  tags?: string[];
  /** Daily setup: one per trade, picked from values used on past trades of the same style. */
  setup?: string;
  /** Intraday entry trigger: one per trade, same style-scoped value list as setup. */
  entry?: string;
  note?: string;
  ideaId?: string;
}

export interface OpeningPosition {
  account: string;
  symbol: string;
  qty: number;
  avgPrice: number;
  openedAt: string; // YYYY-MM-DD
}

export interface Overrides {
  trades: Record<string, TradeOverride>;
  openingPositions: OpeningPosition[];
}

export interface SymbolInfo {
  underlying: string;
  type: "leveraged_etf";
  leverage: number;
  direction: "long" | "inverse";
  issuer?: string;
}

export type SymbolsMap = Record<string, SymbolInfo>;

export interface TradeEvent {
  kind: "open" | "add" | "trim" | "close";
  at: string;
  qty: number;
  price: number;
  realized?: number;
  /** open and add only: the buy's fees, when non-zero (they count in realizedPnl). */
  fees?: number;
}

export type TradeStatus = "open" | "closed" | "unmatched";
export type TradeResult = "win" | "loss" | "breakeven";

export interface Trade {
  id: string;
  ideaId: string;
  account: string;
  broker: Broker;
  symbol: string;
  underlying: string;
  instrument: "stock" | "leveraged_etf";
  leverage: number;
  direction: "long" | "inverse";
  style: Style;
  sameDay: boolean;
  openedAt: string;
  closedAt: string | null;
  status: TradeStatus;
  maxPosition: number;
  openQty: number;
  /** Shares sold beyond the position (only when status = "unmatched"). */
  unmatchedQty: number;
  avgEntry: number;
  avgExit: number | null;
  grossPnl: number;
  fees: number;
  netPnl: number;
  result: TradeResult | null;
  holdMinutes: number | null;
  fillIds: string[];
  avgCost: number;
  realizedPnl: number;
  events: TradeEvent[];
  tags: string[];
  setup?: string;
  entry?: string;
  note?: string;
  excluded: boolean;
}

export interface Idea {
  id: string;
  underlying: string;
  accounts: string[];
  symbolsTraded: string[];
  usedEtf: boolean;
  style: Style;
  date: string;
  tradeIds: string[];
  netPnl: number;
  status: "open" | "closed";
}

export interface DerivedTrades {
  generated: true;
  generator: string;
  trades: Trade[];
  ideas: Idea[];
}

/** One quote kept on the QUOTES page (SPEC §3.6, §6.7b, Q81). */
export interface Saying {
  /** "q-" + 12 random hex chars, made when the quote is added. */
  id: string;
  text: string;
  /** Who said or wrote it ("Nick Drendel"), or where it came from. */
  source?: string;
  /** http(s) link to the video, post or page. */
  link?: string;
  /** Lowercase, hyphenated categories ("relative-strength"). */
  tags?: string[];
  /** When it was added, ISO 8601. */
  addedAt: string;
}

/** sayings.json in trade-history. Named so to keep apart from quotes.json (prices). */
export interface SayingsFile {
  schemaVersion: 1;
  sayings: Saying[];
}

/** One single-stock inverse ETF on the LOOKUPS page (SPEC §3.7, Q80, Q82). */
export interface InverseEtfInfo {
  underlying: string;
  leverage: number;
  issuer: string;
}

/** lookups.json in trade-history: the LOOKUPS page's table, edited in the app. */
export interface LookupsFile {
  schemaVersion: 1;
  /** ETF symbol → what it tracks. */
  inverseEtfs: Record<string, InverseEtfInfo>;
}

/** One price for a held symbol (SPEC §5.4). */
export interface Quote {
  price: number;
  /** When the price was set (Yahoo regularMarketTime), ISO 8601. */
  time: string;
  marketState?: string;
  /** The last fetch for this symbol failed and this is a carried-over price. */
  stale?: true;
}

/** quotes.json: written by build/fetch-quotes.ts, never committed. */
export interface QuotesFile {
  /** Time of the last successful fetch. */
  asOf: string;
  /** Time of the last attempt, successful or not. */
  attemptedAt?: string;
  quotes: Record<string, Quote>;
}

/** regime.json: written by build/fetch-regime.ts (SPEC §5.6), never committed. */
export interface RegimeFile {
  /** Time of the last successful computation. */
  asOf: string;
  /** Time of the last attempt, successful or not. */
  attemptedAt?: string;
  /** The last fetch failed; this snapshot was carried over from a previous run. */
  stale?: true;
  snapshot: RegimeSnapshot;
}

/** cot.json: written by build/fetch-cot.ts (SPEC §5.7), never committed. */
export interface CotFile {
  /** Time of the last successful computation. */
  asOf: string;
  /** Time of the last attempt, successful or not. */
  attemptedAt?: string;
  /** The last fetch failed; this snapshot was carried over from a previous run. */
  stale?: true;
  snapshot: CotSnapshot;
  /** The COT page's futures board (SPEC §5.8), with its own asOf; absent in files written before it existed. */
  board?: CotBoard;
}

/** One Playbook review as read from disk (SPEC §6.7, §6.11). */
export interface ReviewFile {
  /** Path relative to the Playbook root, e.g. "Reviews/2026-07-27-ABC.md". */
  path: string;
  markdown: string;
}

/** Playbook content the app reads: review markdown plus the list of chart images. */
export interface PlaybookData {
  reviews: ReviewFile[];
  /** Image paths relative to the Playbook root, e.g. "Images/2026-07-27/ABC-daily.png". */
  images: string[];
  /** Plays/*.md, the PLAYS page (Q84); absent in bundles built before it existed. */
  plays?: ReviewFile[];
  /** Library/*.md, other traders' plays on the LIBRARY page (Q87); same file shape as plays. */
  library?: ReviewFile[];
  /** Routines/*.md, the owner's routines under PLAYS (Q88); same file shape as plays. */
  routines?: ReviewFile[];
  /** Library/Routines/*.md, other traders' routines under LIBRARY (Q87, Q88). */
  libraryRoutines?: ReviewFile[];
  /** Journal/{Daily,Weekly,Monthly}/*.md, the review cadence entries (§6.7i, Q89). */
  journal?: ReviewFile[];
}

/** Everything the app reads: served by the dev plugin in dev, decrypted from data.enc in production. */
export interface DataBundle {
  config: Config;
  symbols: SymbolsMap;
  derived: DerivedTrades;
  /** Broker fills (without source file names), for Trade detail executions and override previews. */
  fills: Fill[];
  overrides: Overrides;
  quotes: QuotesFile | null;
  regime: RegimeFile | null;
  /** COT positioning (SPEC §5.7); absent in bundles built before it existed. */
  cot?: CotFile | null;
  /** null when no Playbook checkout is available. */
  playbook: PlaybookData | null;
  /** The QUOTES page (sayings.json); absent in bundles built before it existed. */
  sayings?: SayingsFile;
  /** The LOOKUPS page (lookups.json); null/absent until first committed, when the page starts from the built-in list. */
  lookups?: LookupsFile | null;
  /** The MOVERS page (movers.json, Q85): written weekly by `npm run movers`; null/absent until first published. */
  movers?: MoversFile | null;
  /** Notes on MOVERS rows (mover-notes.json, Q86), edited on the page; null/absent until the first note. */
  moverNotes?: MoverNotesFile | null;
  /** Production only: Playbook image path → its encrypted file name in img/ (an HMAC, Q34). Absent in dev. */
  imageFiles?: Record<string, string>;
  loadedAt: string;
  /** The trade-history commit the bundle was built from (absent when the checkout isn't a git repo). */
  history?: { sha: string; date: string } | null;
  /** Latest `importedAt` per broker (fills themselves carry none in the bundle), for the top bar's import dates. */
  imports?: Partial<Record<Broker, string>>;
}
