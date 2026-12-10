// Trade theses as the app sees them (SPEC §6.7j, Q94): the deployed Theses/
// files plus any pinned or archived here since, which show at once until the
// redeploy brings them in.
import { useMemo, useSyncExternalStore } from "react";
import type { Journal } from "../core/journal/journal";
import { pairTheses, readTheses, type ThesisPairing } from "../core/theses/theses";
import type { DataBundle } from "../core/types";

let saved = new Map<string, string>();
const subs = new Set<() => void>();

export function setSavedThesis(path: string, markdown: string) {
  saved = new Map(saved).set(path, markdown);
  subs.forEach((f) => f());
}

const useSaved = () => useSyncExternalStore((f) => (subs.add(f), () => void subs.delete(f)), () => saved, () => saved);

export function useTheses(data: DataBundle, j: Journal): ThesisPairing {
  const s = useSaved();
  return useMemo(() => {
    const files = new Map((data.playbook?.theses ?? []).map((f) => [f.path, f.markdown]));
    for (const [p, md] of s) files.set(p, md);
    const theses = readTheses([...files].map(([path, markdown]) => ({ path, markdown })), data.symbols);
    return pairTheses(theses, { ideas: j.ideas, trades: j.trades });
  }, [s, data, j]);
}
