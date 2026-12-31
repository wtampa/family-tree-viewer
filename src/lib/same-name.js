import { namesLikelySame } from "./names.js";

export function pairKey(a, b) {
  return [String(a || ""), String(b || "")].sort().join("|");
}

function relatedParentChild(model, a, b) {
  const parents = (pid) => model.parents(pid);
  return parents(a).includes(b) || parents(b).includes(a);
}

/** Other records whose alias keys look like this person. Never invents a name. */
export function closeNameMatches(model, pid, distinctPairs = []) {
  const p = model.person(pid);
  if (!p?.first || !p?.surname) return [];
  const skip = new Set(distinctPairs);
  const ay = model.vitals(pid).birthLike?.date?.year;
  const out = [];
  for (const other of Object.values(model.people)) {
    if (other.id === pid) continue;
    if (!namesLikelySame(p, other)) continue;
    if (skip.has(pairKey(pid, other.id))) continue;
    if (relatedParentChild(model, pid, other.id)) continue;
    const by = model.vitals(other.id).birthLike?.date?.year;
    if (ay && by && Math.abs(ay - by) > 2) continue;
    out.push(other.id);
  }
  return out;
}
