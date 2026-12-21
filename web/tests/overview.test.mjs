import assert from "node:assert/strict";
import test from "node:test";
import { answerModelLabel, buildOverview, filterTopics, projectEvidence } from "../lib/overview.ts";

const notes = [
  { id: "a", group: "项目甲", category: "项目", title: "产品需求", modified_at: "2026-04-30T23:20:00+08:00" },
  { id: "b", group: "项目甲", category: "方法", title: "核对发布范围", modified_at: "2026-04-30T16:05:00Z", date: "2025-05-06" },
  { id: "c", group: "项目乙", category: "资料", title: "导出说明", modified_at: "unknown" },
];

test("overview combines a subject across folders by actual update time and Beijing date", () => {
  const index = buildOverview(notes);
  assert.deepEqual([...index.days], [["2026-05-01", 1], ["2026-04-30", 1]]);
  assert.deepEqual(index.entries.map(row => row.id), ["b", "a", "c"]);
  assert.deepEqual(index.groups.get("项目甲").map(row => row.id), ["b", "a"]);
  assert.deepEqual(filterTopics(index.entries, "项目").map(row => row.id), ["a"]);
  assert.equal(index.entries[2].day, "");
  assert.equal(notes[0].id, "a");
});

test("project summaries diversify notes, honor chosen passages and never expand a cross-project mention", () => {
  const passages = [
    ...Array.from({length: 9}, (_, i) => ({id: "a:" + i, note_id: "a", title: "需求片段"})),
    {id: "b:1", note_id: "b", title: "方法片段"},
    {id: "c:1", note_id: "c", title: "项目甲的相关段落"},
  ];
  const topics = buildOverview(notes).groups.get("项目甲");
  const view = projectEvidence(passages, topics, [notes[2]]);
  assert.deepEqual(view.evidence.map(item => item.id), ["a", "b", "c:1"]);
  const chosen = projectEvidence(passages, topics, [passages[5], notes[1], notes[2]]);
  assert.deepEqual(chosen.evidence.map(item => item.id), ["a:5", "b"]);
  assert.equal(chosen.rows.length, 3);
});

test("answer identity distinguishes requests, runtime reports and historical cache hits", () => {
  const model = { provider: "codex-cli", requested: "gpt-example" };
  assert.equal(answerModelLabel({}), "");
  assert.equal(answerModelLabel({ cache_hit: true, model_calls: 0 }), "复用已有回答");
  assert.match(answerModelLabel({ model }), /请求 gpt-example，实际型号未返回/);
  assert.equal(answerModelLabel({ model: { ...model, reported: "gpt-confirmed" }, cache_hit: true, model_calls: 1 }),
    "Codex CLI · gpt-confirmed");
  assert.equal(answerModelLabel({ model: { ...model, requested: null, reported: "C:/private.log" } }),
    "Codex CLI · 默认模型，实际型号未返回");
});

test("a checked seventh result replaces the automatic set, including after reopening its note", async () => {
  const { searchEvidence, answerScope } = await import("../lib/overview.ts");
  const rows = Array.from({length:9},(_,i)=>({id:"p"+i,note_id:"n"+i,title:"题目"+i}));
  const chosen=searchEvidence(rows,[rows[6],{id:"other",title:"其他"}]);
  assert.deepEqual(chosen.evidence,[rows[6]]);
  assert.equal(searchEvidence(rows,[{id:"n6",title:"整篇"}]).chosen.length,1);
  const auto=searchEvidence([rows[0],rows[0],...rows],[]).evidence;
  assert.deepEqual(auto,rows.slice(0,6));
  assert.notEqual(answerScope(chosen.evidence),answerScope(auto));
});