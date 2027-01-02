import type { SymbolInfo } from "../types";

// Names of leveraged/inverse ETFs (SPEC §3.4). "1X"/"2X"/"3X" (alone or glued to
// a direction word, as in "BULL2X" or "2XLONG") or "ULTRAPRO" (always 3x) is
// required, so names like "BULLDOG TEST" don't match.
const LEVERAGED = /(?:^|[\s-])([123])X(?=\s|$|LONG|SHORT|BULL|BEAR|INVERSE)|(?:LONG|SHORT|BULL|BEAR|INVERSE)([123])X\b/i;
const ULTRAPRO = /\bULTRAPRO(?=\s|$|SHORT)/i;

// Brokers drop spaces, so the direction can be glued to either neighbor. It counts
// at the start of a word ("SHORTABC"), or right beside the leverage ("2XSHORT ABC",
// "ABCBEAR 2X"). Any other word ending in BEAR or SHORT is just a name: "2X LONG
// FOBEAR" is long.
const INVERSE = /\bBEAR|\bSHORT|\bINVERSE\b|(?:[123]X|ULTRAPRO)\s*(?:BEAR|SHORT|INVERSE)|(?:BEAR|SHORT|INVERSE)\s*[123]X\b/i;

const ISSUERS: Array<[RegExp, string]> = [
  [/DIREXION/i, "Direxion"],
  [/GRANITESHARES/i, "GraniteShares"],
  [/T-REX/i, "T-REX"],
  [/TRADR/i, "Tradr"],
  [/LEVERAGE SHARES/i, "Leverage Shares"],
  [/DEFIANCE/i, "Defiance"],
  [/PROSHARES/i, "ProShares"],
];

// Words that can sit where the ticker is but aren't one.
const NOT_TICKERS = new Set(["DAILY", "LONG", "SHORT", "BULL", "BEAR", "ETF", "SHARES", "FORWARD", "TARGET", "THE"]);

export interface EtfGuess extends Omit<SymbolInfo, "underlying"> {
  underlying: string | null; // null when the name doesn't say
}

/** Guess whether an export name is a leveraged ETF, and its underlying. */
export function guessLeveragedEtf(name: string): EtfGuess | null {
  const m = LEVERAGED.exec(name);
  if (!m && !ULTRAPRO.test(name)) return null;
  const leverage = m ? Number(m[1] ?? m[2]) : 3;
  const inverse = INVERSE.test(name);

  const candidates = [
    /DAILY\s+([A-Z.]{1,6})\s+(?:BULL|BEAR)/i, // DIREXION DAILY ABC BULL2X SHARES / DAILY AMZN BEAR1X SHARES
    /[23]X\s+(?:LONG|SHORT|INVERSE)\s*([A-Z.]{1,6})\s+DAILY/i, // GRANITESHARES 2X LONG ABC DAILY ETF / 2X SHORTSPCX DAILY ETF
    /[23]X\s*(?:LONG|SHORT)\s*([A-Z.]{1,6})\s+ETF\b/i, // DEFIANCE DAILY TARGET 2XLONG ABC ETF
    /\bULTRAPRO\s*(?:SHORT)?\s*([A-Z.]{1,5})(?:\s+ETF)?\s*$/i, // PROSHARES ULTRAPRO FNDQ / ULTRAPRO SHORTFNDQ
  ];
  let underlying: string | null = null;
  for (const re of candidates) {
    const t = re.exec(name)?.[1]?.toUpperCase();
    if (t && !NOT_TICKERS.has(t)) {
      underlying = t;
      break;
    }
  }

  return {
    underlying,
    type: "leveraged_etf",
    leverage,
    direction: inverse ? "inverse" : "long",
    issuer: ISSUERS.find(([re]) => re.test(name))?.[1],
  };
}
