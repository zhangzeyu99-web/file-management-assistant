export const categories = ["项目", "方法", "资料"] as const;
export type Category = typeof categories[number];
export type CategoryFilter = Category | "全部";
export type Topic = {
  id: string; note_id?: string; title: string; excerpt?: string;
  category: Category; group: string; modified_at?: string; date?: string;
};

const dayFormat = new Intl.DateTimeFormat("sv-SE", {
  timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit",
});

// Group by note changes, never by event date or the incoming catalogue order.
export function buildOverview(topics: Topic[]) {
  const entries = topics.map(topic => {
    const stamp = Date.parse(topic.modified_at || "");
    const valid = Number.isFinite(stamp);
    return { ...topic, stamp: valid ? stamp : -Infinity, day: valid ? dayFormat.format(stamp) : "" };
  }).sort((a, b) => b.stamp - a.stamp || a.title.localeCompare(b.title, "zh-CN"));
  const days = new Map<string, number>();
  const groups = new Map<string, typeof entries>();
  for (const entry of entries) {
    if (entry.day) days.set(entry.day, (days.get(entry.day) || 0) + 1);
    const group = groups.get(entry.group);
    if (group) group.push(entry);
    else groups.set(entry.group, [entry]);
  }
  return { entries, days, groups };
}

export function filterTopics<T extends Topic>(topics: T[], category: CategoryFilter) {
  return category === "全部" ? topics : topics.filter(topic => topic.category === category);
}

export function answerModelLabel(value: unknown) {
  if (!value || typeof value !== "object") return "";
  const { model, cache_hit, model_calls } = value as Record<string, unknown>;
  const cached = cache_hit === true && model_calls === 0;
  const prefix = cached ? "复用已有回答" : "";
  if (!model || typeof model !== "object") return prefix;
  const { provider, requested, reported } = model as Record<string, unknown>;
  if (provider !== "codex-cli") return prefix;
  const name = (v: unknown) => typeof v === "string" && /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(v) ? v : "";
  const actual = name(reported), target = name(requested);
  const identity = actual || (target ? `请求 ${target}，实际型号未返回` : "默认模型，实际型号未返回");
  return [prefix, "Codex CLI", identity].filter(Boolean).join(" · ");
}

type Passage = { id: string; note_id?: string; title: string };

// Selections belong to a search when the hit itself or its parent note matches.
export function searchEvidence<T extends Passage>(hits: T[], selected: T[]) {
  const ids = new Set(hits.map(item => item.id));
  const notes = new Set(hits.map(item => item.note_id || item.id));
  const chosen = selected.filter(item => ids.has(item.id) || notes.has(item.note_id || item.id));
  const seen = new Set<string>();
  const evidence = chosen.length ? chosen : hits.filter(item => {
    const key = item.note_id || item.id;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  }).slice(0, 6);
  return { chosen, evidence };
}

export function answerScope(items: Passage[]) {
  return JSON.stringify(items.map(item => item.id));
}

// A project can contain hundreds of passages but only a handful of notes.
// Only promote a passage to the whole note within the same curated subject.
export function projectEvidence<T extends Passage>(passages: T[], topics: Topic[], selected: T[]) {
  const notes = new Map(topics.map(note => [note.note_id || note.id, note]));
  const allowed = new Set<string>();
  const represented = new Set<string>();
  const rows: (T | Topic)[] = [];
  for (const passage of passages) {
    allowed.add(passage.id);
    const id = passage.note_id || passage.id;
    const note = notes.get(id);
    if (note) allowed.add(id);
    if (represented.has(id)) continue;
    represented.add(id);
    rows.push(note ? { ...note, id } : passage);
  }
  const chosen = selected.filter(item => allowed.has(item.id));
  return { rows, chosen, evidence: chosen.length ? chosen : rows.slice(0, 6) };
}
