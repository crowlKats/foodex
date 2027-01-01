// Choices: alternatives the cook picks between ("Cooking method: stovetop or
// oven"). Steps, sections and ingredient rows can belong to one option; under
// a given selection everything tagged with an unpicked option is hidden.
// This module is the pure half: the selection model and the projection that
// drops hidden nodes from index-linked lists.

export interface ChoiceOptionInfo {
  id: string;
  key: string;
  title: string;
}

export interface ChoiceInfo {
  id: string;
  key: string;
  title: string;
  /** What the cook is choosing between, shown with the picker. */
  description?: string | null;
  /** The outer option this fork sits inside, if any: its own options only
   *  apply while that one is picked. */
  parentOptionId?: string | null;
  /** In display order; the first option is the default. */
  options: ChoiceOptionInfo[];
}

/** Picked option id per choice id. */
export type ChoiceSelection = Record<string, string>;

/** The first option of every choice: what the page shows before any pick. */
export function defaultSelection(choices: ChoiceInfo[]): ChoiceSelection {
  const sel: ChoiceSelection = {};
  for (const c of choices) {
    if (c.options.length > 0) sel[c.id] = c.options[0].id;
  }
  return sel;
}

/**
 * Option ids that do not apply under `selection`: the unpicked ones, and every
 * option of a fork nested inside an unpicked one. Mirrors `fx_option_active`.
 */
export function hiddenOptionIds(
  choices: ChoiceInfo[],
  selection: ChoiceSelection,
): Set<string> {
  const hidden = new Set<string>();
  for (const c of choices) {
    const picked = selection[c.id] ?? c.options[0]?.id;
    for (const o of c.options) {
      if (o.id !== picked) hidden.add(o.id);
    }
  }
  // Each pass reaches one nesting level further down.
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of choices) {
      if (!c.parentOptionId || !hidden.has(c.parentOptionId)) continue;
      for (const o of c.options) {
        if (hidden.has(o.id)) continue;
        hidden.add(o.id);
        grew = true;
      }
    }
  }
  return hidden;
}

/** Query-string form of a selection (`choice.<key>=<option key>`), for links. */
export function selectionToParams(
  choices: ChoiceInfo[],
  selection: ChoiceSelection,
  params: URLSearchParams,
): void {
  for (const c of choices) {
    const name = `choice.${c.key}`;
    const picked = c.options.find((o) => o.id === selection[c.id]);
    // The default needs no mention; a link stays short unless it says
    // something.
    if (!picked || picked.id === c.options[0]?.id) params.delete(name);
    else params.set(name, picked.key);
  }
}

/** Read `choice.<key>=<option key>` params back into a selection. */
export function selectionFromParams(
  choices: ChoiceInfo[],
  params: URLSearchParams,
): ChoiceSelection {
  const sel = defaultSelection(choices);
  for (const c of choices) {
    const wanted = params.get(`choice.${c.key}`);
    if (!wanted) continue;
    const opt = c.options.find((o) => o.key === wanted);
    if (opt) sel[c.id] = opt.id;
  }
  return sel;
}

export interface Projection<T> {
  /** The visible nodes, in original order, with `after` re-pointed. */
  nodes: T[];
  /** Original index → new index, or null when the node was hidden. */
  indexMap: (number | null)[];
}

/**
 * Drop hidden nodes from an index-linked list. A visible node that depended
 * on a hidden one inherits that node's own dependencies, so "1 → 2a → 2b → 3"
 * with 2b hidden reads "1 → 2a → 3" and with 2a hidden reads "1 → 2b → 3".
 * Without this a hidden dependency would either block forever or be treated
 * as done, unlocking a step whose real prerequisites are not.
 */
export function projectVisible<T extends { after?: number[] }>(
  nodes: T[],
  hidden: (node: T, index: number) => boolean,
): Projection<T> {
  const isHidden = nodes.map((n, i) => hidden(n, i));
  const indexMap: (number | null)[] = [];
  let next = 0;
  for (let i = 0; i < nodes.length; i++) {
    indexMap.push(isHidden[i] ? null : next++);
  }

  /** Visible dependencies of node `i`: its own, and those reached through
   *  hidden nodes, kept apart so only the inherited ones can be trimmed. */
  function visibleDeps(i: number): { direct: number[]; inherited: number[] } {
    const direct = new Set<number>();
    const inherited = new Set<number>();
    const seen = new Set<number>();
    const stack = (nodes[i].after ?? []).map((d) => ({ d, viaHidden: false }));
    while (stack.length > 0) {
      const { d, viaHidden } = stack.pop()!;
      if (seen.has(d) || d === i) continue;
      seen.add(d);
      if (isHidden[d]) {
        for (const dd of nodes[d].after ?? []) {
          stack.push({ d: dd, viaHidden: true });
        }
      } else if (viaHidden) inherited.add(d);
      else direct.add(d);
    }
    return { direct: [...direct], inherited: [...inherited] };
  }

  const projected: T[] = [];
  const inheritedOf: number[][] = [];
  for (let i = 0; i < nodes.length; i++) {
    if (isHidden[i]) continue;
    const deps = visibleDeps(i);
    const toNew = (list: number[]) =>
      list.map((d) => indexMap[d]).filter((d): d is number => d != null);
    const direct = toNew(deps.direct);
    const inherited = toNew(deps.inherited).filter((d) => !direct.includes(d));
    projected.push({
      ...nodes[i],
      after: [...direct, ...inherited].sort((a, b) => a - b),
    });
    inheritedOf.push(inherited);
  }

  // Passing through a hidden fork member hands its dependencies to the
  // node after the fork, which usually already reaches them through the
  // visible member ("after step 1 and step 2" where step 2 follows step 1).
  // Drop an inherited dependency that another dependency already implies.
  const ancestors = new Map<number, Set<number>>();
  const ancestorsOf = (i: number): Set<number> => {
    const cached = ancestors.get(i);
    if (cached) return cached;
    const out = new Set<number>();
    ancestors.set(i, out);
    for (const d of projected[i].after ?? []) {
      out.add(d);
      for (const a of ancestorsOf(d)) out.add(a);
    }
    return out;
  };
  projected.forEach((node, i) => {
    if (inheritedOf[i].length === 0) return;
    const after = node.after ?? [];
    node.after = after.filter((d) =>
      !inheritedOf[i].includes(d) ||
      !after.some((other) => other !== d && ancestorsOf(other).has(d))
    );
  });
  return { nodes: projected, indexMap };
}

// ── Alternatives → choices ────────────────────────────────────────────
//
// Authors never define a choice directly. In the editor a step (or section)
// forks into either/or siblings that share an `alt` group key; the choice
// rows in the database are derived from those groups at save time, one
// option per member, the first member in order being the default.

export interface AltMember {
  kind: "step" | "section";
  /** Position in its own list (steps or sections), in save order. */
  index: number;
  title: string;
  /** Group key shared by the alternatives of one fork. */
  group: string;
  /** Steps fork only within one section; the section they are in. */
  scope?: string | number | null;
}

export interface DerivedOption {
  key: string;
  title: string;
  member: AltMember;
}

export interface DerivedChoice {
  /** Unique within the recipe; the group key unless two forks share one. */
  key: string;
  /** The group key as authored. */
  group: string;
  title: string;
  options: DerivedOption[];
}

/** Fallback label for an untitled alternative, by its position in the fork. */
export function altFallbackTitle(position: number): string {
  return `Option ${String.fromCharCode(65 + (position % 26))}`;
}

function slugKey(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

/**
 * Group members by their `alt` key, steps and sections apart and steps per
 * section, the same forks the editor draws. A group with a single member is not
 * a fork and is dropped, so a lone tagged step behaves like an untagged one.
 * Option keys come from the member titles (deduplicated within the fork).
 */
export function deriveChoices(members: AltMember[]): DerivedChoice[] {
  const groups = new Map<string, AltMember[]>();
  for (const m of members) {
    const group = m.group.trim();
    if (!group) continue;
    const key = JSON.stringify([m.kind, m.scope ?? null, group]);
    const list = groups.get(key) ?? [];
    list.push(m);
    groups.set(key, list);
  }
  const out: DerivedChoice[] = [];
  const usedKeys = new Set<string>();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const group = list[0].group.trim();
    let key = group;
    for (let n = 2; usedKeys.has(key); n++) key = `${group}-${n}`;
    usedKeys.add(key);
    const used = new Set<string>();
    const options = list.map((m, i) => {
      const title = m.title.trim() || altFallbackTitle(i);
      let optKey = slugKey(title) || `option-${i + 1}`;
      while (used.has(optKey)) optKey = `${optKey}-${i + 1}`;
      used.add(optKey);
      return { key: optKey, title, member: m };
    });
    out.push({ key, group, title: key, options });
  }
  return out;
}

// ── Branches ──────────────────────────────────────────────────────────
//
// A fork's members are single nodes, but each alternative may go on for a
// while before the paths rejoin: A, A2, A3 on one side and B, B2 on the
// other, both into C. The graph already says which is which: a node
// reachable from A but from no other member of A's fork belongs to A's
// branch. Reachability follows every path, so a node the branches share
// (C) is never claimed.

export interface BranchNode {
  after?: number[];
  alt?: string | null;
  /** Nodes fork only within one scope (a step's section). */
  scope?: string | number | null;
}

export interface Branches {
  /** Node index → the fork member it follows; members map to themselves.
   *  With nested forks, the innermost one. */
  memberOf: Map<number, number>;
  /** Fork member → the outer fork's member its whole fork sits behind. */
  parentOf: Map<number, number>;
  /** Fork member → every node on its side, nested forks included. */
  sideOf: Map<number, Set<number>>;
}

/**
 * Work out which side of which fork every node is on. Nodes shared by several
 * sides, and forks with a single member, are absent.
 */
export function deriveBranches(nodes: BranchNode[]): Branches {
  // Forks: members grouped by scope and alt key.
  const forks = new Map<string, number[]>();
  nodes.forEach((n, i) => {
    if (!n.alt) return;
    const key = JSON.stringify([n.scope ?? null, n.alt]);
    const list = forks.get(key) ?? [];
    list.push(i);
    forks.set(key, list);
  });

  // Dependents (forward edges), for walking downstream from a member.
  const dependents: number[][] = nodes.map(() => []);
  nodes.forEach((n, i) => {
    for (const d of n.after ?? []) {
      if (d >= 0 && d < nodes.length) dependents[d].push(i);
    }
  });
  const downstream = (start: number): Set<number> => {
    const seen = new Set<number>();
    const stack = [...dependents[start]];
    while (stack.length > 0) {
      const x = stack.pop()!;
      if (seen.has(x)) continue;
      seen.add(x);
      stack.push(...dependents[x]);
    }
    return seen;
  };

  // Every side a node is on, across all forks: one entry per nesting level.
  const sideOf = new Map<number, Set<number>>();
  const sidesOfNode: number[][] = nodes.map(() => []);
  const realForks = [...forks.values()].filter((m) => m.length >= 2);
  for (const members of realForks) {
    const reach = members.map(downstream);
    members.forEach((m, mi) => {
      const side = new Set([m]);
      for (const x of reach[mi]) {
        if (members.includes(x)) continue;
        if (reach.some((r, ri) => ri !== mi && r.has(x))) continue;
        side.add(x);
        sidesOfNode[x].push(m);
      }
      sideOf.set(m, side);
    });
  }

  // The innermost side is the one whose own member is on the most sides.
  const innermost = (sides: number[]): number | undefined =>
    sides.reduce<number | undefined>(
      (best, m) =>
        best == null || sidesOfNode[m].length > sidesOfNode[best].length
          ? m
          : best,
      undefined,
    );

  const memberOf = new Map<number, number>();
  nodes.forEach((_, i) => {
    const m = sideOf.has(i) ? i : innermost(sidesOfNode[i]);
    if (m != null) memberOf.set(i, m);
  });

  // A fork is nested when all its members are on the same outer side.
  const parentOf = new Map<number, number>();
  for (const members of realForks) {
    const shared = sidesOfNode[members[0]].filter((side) =>
      members.every((m) => sidesOfNode[m].includes(side))
    );
    const parent = innermost(shared);
    if (parent != null) { for (const m of members) parentOf.set(m, parent); }
  }
  return { memberOf, parentOf, sideOf };
}
