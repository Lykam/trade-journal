// Pinning a thesis to an idea (PAIR THESIS) or archiving it (SPEC §6.7j, Q94):
// one header edit, one commit to Playbook's main, read fresh at commit time and
// retried if main moves. A thesis changed in Playbook since the page loaded is
// never overwritten: the save is refused. Loaded only on click, never in the demo.
import { commitFiles, GitHubError, readBlob, readState, RefMovedError, repoName, type CommitResult, type GitHubClient, type RepoId } from "../github/client";
import { isThesisPath } from "./theses";

export class ThesisError extends Error {
  override name = "ThesisError";
}

const utf8 = new TextDecoder("utf-8");
const norm = (s: string) => s.replace(/\r\n?/g, "\n").trimEnd();

/**
 * Sets header field `key` to `value`: replaces the line if there is one,
 * otherwise adds it after **Status:** (or the last header field). Keeps the
 * file's line endings.
 */
export function setField(markdown: string, key: string, value: string): string {
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.replace(/\r\n?/g, "\n").split("\n");
  const firstSection = lines.findIndex((l) => /^## /.test(l));
  const headEnd = firstSection < 0 ? lines.length : firstSection;
  const re = new RegExp(`^\\*\\*${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\*\\*`, "i");
  const line = `**${key}:** ${value}`;
  const at = lines.slice(0, headEnd).findIndex((l) => re.test(l.trim()));
  if (at >= 0) lines[at] = line;
  else {
    const status = lines.slice(0, headEnd).findIndex((l) => /^\*\*Status:\*\*/i.test(l.trim()));
    let after = status;
    if (after < 0) for (let i = 0; i < headEnd; i++) if (/^\*\*[^*:]+:\*\*/.test(lines[i]!.trim())) after = i;
    lines.splice(after < 0 ? headEnd : after + 1, 0, line);
  }
  return lines.join(eol);
}

/** Pinned by hand: Idea ID added and Status set to Taken. */
export const pinnedMarkdown = (md: string, ideaId: string) => setField(setField(md, "Status", "Taken"), "Idea ID", ideaId);
export const archivedMarkdown = (md: string) => setField(md, "Status", "Archived");

export type ThesisChange = { kind: "pair"; ideaId: string; label: string } | { kind: "archive"; label: string };

export function changeMessage(path: string, c: ThesisChange): string {
  const name = path.split("/").pop() ?? path;
  return c.kind === "pair" ? `Pair thesis ${name} with ${c.label} (in the journal)` : `Archive thesis ${name} (in the journal)`;
}

/** `base` is the file as the page loaded it; if Playbook's copy differs, nothing is written. */
export async function commitThesisChange(
  gh: GitHubClient, repo: RepoId, path: string, base: string, change: ThesisChange, attempts = 3,
): Promise<CommitResult & { markdown: string }> {
  if (!isThesisPath(path)) throw new ThesisError(`Not a thesis path: ${path}`);
  for (let i = 1; ; i++) {
    try {
      const state = await readState(gh, repo);
      if (!state.files.has(path)) throw new ThesisError(`${path} is no longer in ${repoName(repo)}. Reload the page.`);
      const now = utf8.decode(await readBlob(gh, state, path));
      if (norm(now) !== norm(base)) throw new ThesisError(`${path} changed in ${repoName(repo)} since this page loaded. Reload, then try again.`);
      const markdown = change.kind === "pair" ? pinnedMarkdown(now, change.ideaId) : archivedMarkdown(now);
      const commit = await commitFiles(gh, state, [{ path, content: markdown }], changeMessage(path, change));
      if (!commit) throw new ThesisError("Nothing changed: Playbook already has this.");
      return { ...commit, markdown };
    } catch (e) {
      if (e instanceof RefMovedError && i < attempts) continue;
      if (e instanceof GitHubError && !(e instanceof RefMovedError)) {
        if (e.kind === "not-found") throw new ThesisError(`The token can't see ${repoName(repo)}. On GitHub, edit the token: under Repository access add ${repo.repo}, with Contents: read and write.`);
        if (e.kind === "permission") throw new ThesisError(`The token can read ${repoName(repo)} but not write to it. Set Contents to read and write for ${repo.repo}.`);
      }
      throw e;
    }
  }
}
