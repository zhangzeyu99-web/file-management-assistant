import test from "node:test";
import assert from "node:assert/strict";
import {searchSnapshot} from "../lib/search.ts";

function source(id, extra = {}) {
  return {
    id, note_id: `note-${id}`, title: "热血合服", section: "热血合服",
    text: "热血合服名单按地区边界分组，已确认保留排除原因。",
    topic_names: ["热血合服"], heading_projects: ["热血合服"],
    thread_links: [], modified_at: "2026-10-01", scorehint: 15, ...extra,
  };
}

test("archive, entry navigation and saved answers do not affect active results or scores", () => {
  const active = source("current");
  const extra = [
    source("historical", {archived: true, text: "热血合服名单 XYZZ742 旧版已全部交付。"}),
    source("entry", {searchable: false, navigation: true, maintenance: true}),
    source("answer", {searchable: false, maintenance: true}),
  ];
  const baseline = {sources: [active], notes: []};
  const full = {sources: [active, ...extra], notes: []};
  for (const query of ["热血合服名单怎么分组？", "热血合服", "XYZZ742"]) {
    assert.deepEqual(searchSnapshot(full, query), searchSnapshot(baseline, query));
  }
  assert.equal(searchSnapshot(full, "XYZZ742").total, 0);
  assert.equal(full.sources.length, 4, "filtering must not delete historical snapshot evidence");
});

test("older snapshots without archive flags remain searchable", () => {
  const result = searchSnapshot({sources: [source("old-format")], notes: []}, "热血合服名单");
  assert.deepEqual(result.items.map(item => item.id), ["old-format"]);
});

test("rules and result descriptions stay readable while actual registration receipts stay out of recent notes", () => {
  const notes=[], sources=[];
  for (const [title,body] of [
    ["归档规则","| 分类 | 范围 |\n|---|---|\n| 仅登记来源 | 空文件、安装包 |"],
    ["归档结果","结果页分别展示已完成主题、仅登记来源、待补对象。"],
    ["文件登记","仅收录来源，尚未提取此格式正文。"],
    ["来源检查","仅记录来源，未读取或总结正文。\n\n- 原因：空文件"],
    ["来源登记","仅登记来源，未生成知识笔记：重复通知。"],
    ["原文登记","本条仅收录元数据，未读取或总结正文。"],
  ]) {
    notes.push({id:title,title,relative:"20 方法/知识库/"+title+".md",markdown:"# "+title+"\n\n"+body});
    for(const [index,text] of body.split("\n\n").entries()) {
      sources.push(source(title+index,{note_id:title,note_title:title,section:title,title,project:"知识库",text}));
    }
  }
  const recent=searchSnapshot({notes,sources},"最近更新了什么");
  assert.equal(recent.total,2);
  assert.deepEqual(new Set(recent.items.map(item=>item.id)),new Set(["归档规则","归档结果"]));
  assert.ok(recent.items.every(item=>item.kind==="note"&&item.content_complete));
});

test("recent questions use project metadata and dates, comparing complete topics instead of their shared lead", () => {
  const notes=[],sources=[];
  function add(id, project, day, title, text, maintenance=false) {
    const date="2026-09-"+day;
    const markdown=["---","project: "+project,"date: "+date,"---","# "+title,"",text].join("\n");
    notes.push({id,title,relative:"10 项目/"+project+"/"+id+".md",markdown,source_date:date,maintenance});
    for(const [index,paragraph] of text.split("\n\n").entries()) {
      sources.push(source(id+index,{note_id:id,title,note_title:title,section:title,text:paragraph,
        topic_names:[],heading_projects:[],project,project_origin:"explicit",source_date:date,maintenance,
        scope_projects:["本地化","视频知识库"].includes(project)?[project]:[],scorehint:id==="a"?35:0}));
    }
  }
  add("a","星河笔记","02","图鉴校正","决定先分组再交付，确认完成名单校验。");
  add("b","星河笔记","08","战绩复核","修复了重复记录。\n\n复核后可重新导出。");
  add("c","星河笔记","09","战绩复核","修复了重复记录。\n\n复核后可重新导出。");
  add("d","星河笔记","10","阵容复核","修复了重复记录。\n\n阵容单独维护。");
  add("e","视频知识库","11","播客目录","最近更新了索引，星河笔记可参考。");
  add("f","本地化","12","审校范围","新增语种的校对记录。");
  add("g","其他项目","13","运行报告","最近更新了检查时间。",true);
  const snapshot={notes,sources};
  for (const query of ["星河笔记最近更新了什么？","最近的星河笔记","星河笔记最新进展"]) {
    const result=searchSnapshot(snapshot,query,2);
    assert.equal(result.total,3);
    assert.deepEqual(result.items.map(item=>item.id),["d","c"]);
    assert.deepEqual(result.items[1].other_sources.map(item=>item.id),["b"]);
  }
  assert.equal(searchSnapshot(snapshot,"星河笔记 图鉴").items[0].id,"a");
  assert.equal(searchSnapshot(snapshot,"最近更新了什么").items[0].id,"f");
  assert.equal(searchSnapshot(snapshot,"本地化最近有什么进展").items[0].id,"f");
  assert.equal(searchSnapshot(snapshot,"视频知识库").total,1);
  assert.equal(searchSnapshot(snapshot,"星河笔记最近 ZXQ739 更新").total,0);
  assert.equal(searchSnapshot(snapshot,"星河笔记最近播客").total,0);
});

test("a title outside the selected section and an explicit tool name both constrain search", () => {
  const sources=[
    source("a",{note_title:"晨报校对",section:"交付",text:"StarBird 日报保留原始顺序。"}),
    source("b",{note_title:"后台汇总",section:"后台",text:"日报按地区分组，保留原始顺序。"}),
  ];
  for(const query of ["晨报校对","StarBird日报"]) {
    assert.deepEqual(searchSnapshot({sources},query).items.map(item=>item.id),["a"]);
  }
});

test("a digit attached to a numbered subject stays part of the query", () => {
  const sources=["2","3","20"].map(edition=>source(edition,{
    note_title:"星海"+edition+"新版本",section:"星海"+edition+"新版本",text:"越语缓存只复用已验收的译文。",
  }));
  sources.push(source("other",{section:"另一项目",text:"越语缓存不要照搬星海2的设置。"}));
  assert.deepEqual(searchSnapshot({sources},"星海2越语缓存").items.map(item=>item.id),["2"]);
  assert.equal(searchSnapshot({sources},"星海9越语缓存").total,0);
});

test("recent project-family queries ignore incidental references", () => {
  const sources=[source("order"),source("other",{section:"外观返场",text:"另查合服记录，外观只按地区筛选。"})];
  assert.deepEqual(searchSnapshot({sources},"最近的合服记录").items.map(item=>item.id),["order"]);
});

test("link-only references do not occupy answer evidence in older snapshots", () => {
  const active = source("order", {title: "最终展示顺序", section: "TopData 日报 / 最终展示顺序",
    scope_projects: ["TopData"], text: "日报最终采用两张运营表、七列新服表，AI分析放最后。"});
  const reference = source("links", {title: "来源", section: "TopData 日报 / 来源", scope_projects: ["TopData"],
    text: "[[90 历史/TopData日报依据#最终顺序|最终结构决定]] · [计算口径](https://example.invalid/report)"});
  const factual = source("prose", {title: "参考来源", section: "TopData 日报 / 参考来源", scope_projects: ["TopData"],
    text: "日报最终数据来自10月20日取数，实际顺序沿用原版。"});
  const snapshot = {sources: [active, reference, factual], notes: []};
  const result = searchSnapshot(snapshot, "TopData日报最终采用什么顺序", 6);
  assert.ok(result.items.some(item => item.id === active.id));
  assert.equal(result.items.some(item => item.id === reference.id), false);
  assert.ok(result.items.some(item => item.id === factual.id));
  assert.equal(snapshot.sources.length, 3, "references remain available for reading");
});

test("topic project scope survives paragraph splitting while specific intent remains required", () => {
  const sources = [
    source("activity", {section: "活跃与付费口径 / 当前结论", topic_names: [], heading_projects: [],
      scope_projects: ["热血合服"], text: "活跃取近3天登录用户数，不除以3，保留原字段。"}),
    source("report", {section: "日报与月报口径 / 当前结论", topic_names: [], heading_projects: [],
      scope_projects: ["TopData"], text: "最终要求保留原结构和顺序，两张运营表先展示；AI分析放最后。"}),
    source("migration", {section: "备份与迁移", topic_names: [], heading_projects: [],
      scope_projects: ["Obsidian 知识库"], text: "换电脑时先导出迁移包，再在新电脑导入，保留笔记和增量记录。"}),
    source("other-project", {section: "其他主题", scope_projects: ["洛克计算器"],
      text: "热血合服三天活跃不除以3只是历史参考，本篇采用其他指标。"}),
    ...Array.from({length: 4}, (_, index) => source(`unrelated-${index}`, {
      section: "其他主题", topic_names: [], heading_projects: [], text: "日报最终顺序已确认，不能代替其他项目记录。",
    })),
  ];
  const snapshot = {sources, notes: []};
  for (const [query, expected] of [
    ["热血合服三天活跃为什么不能除以3", "activity"],
    ["热血合服的三天活跃人数为什么不能直接除以3？", "activity"],
    ["TopData日报排列顺序", "report"],
    ["TopData日报最终采用什么顺序？", "report"],
    ["Obsidian换电脑怎么迁移", "migration"],
    ["Obsidian怎么迁移到新电脑？", "migration"],
  ]) {
    const result = searchSnapshot(snapshot, query);
    assert.equal(result.items[0]?.id, expected, query);
    assert.equal(result.items.some(item => item.id === "other-project"), false, query);
  }
  assert.equal(searchSnapshot(snapshot, "TopData日报 ZXQ739 口径").total, 0);
});

function mergeSnapshot() {
  const notes = [], sources = [];
  function add(id, title, relative, project, rows, markdown) {
    notes.push({id, note_id: id, title, relative, markdown: markdown || `# ${title}\n\n${rows.map(row => row[1]).join("\n\n")}`,
      modified_at: "2026-10-21", source_date: "2026-08-21", archived: false, searchable: true});
    for (const [index, [heading, text]] of rows.entries()) sources.push(source(`${id}-p${index}`, {
      note_id: id, note_title: title, relative, title: heading, section: `${title} / ${heading}`, project,
      scope_projects: [project], project_origin: "explicit", topic_names: text.includes("热血合服") ? ["热血合服"] : [],
      heading_projects: title.includes("热血合服") ? ["热血合服"] : [], text,
    }));
  }
  add("guide-write", "知识笔记写作与去重", "20 方法/知识库/知识笔记写作与去重.md", "Obsidian 知识库", [
    ["写什么", "一句结论直接回答问题，例如“热血合服使用近三天登录人数，不除以三”；保留方法、口径和决定。"],
    ["提问示例", "例如问“热血合服的名单怎么分组”，再找来源继续做。"],
  ]);
  add("guide-use", "知识库使用入口", "20 方法/知识库/知识库使用入口.md", "Obsidian 知识库", [
    ["知识库使用入口", "**试一次：**搜索“热血合服的三天活跃人数为什么不能直接除以3？”，打开来源核对。"],
  ]);
  add("guide-ask", "知识库提问与接续", "20 方法/知识库/知识库提问与接续.md", "Obsidian 知识库", [
    ["这样问更容易找到", "- “热血合服的三天活跃人数为什么不能直接除以3？”"],
    ["找到以后继续做", "写本次目标，例如“沿用原统计口径，整理下一批合服名单”。"],
  ]);
  add("merge-plan", "热血合服排单规则", "10 项目/热血合服/热血合服排单规则.md", "热血合服", [
    ["排单步骤", "1. 排除已合服务器，按地区和允许区间分组，确定优先级。\n2. 对照当期规则检查候选服，保留合服方案与实际执行状态。"],
  ]);
  const calculation = `# 热血合服活跃与付费计算

热血合服三日活跃直接使用原始字段，单服与每组均值使用不同分母。

## 当前结论

活跃取近3天登录用户数，不除以3；付费取近3天有付费的玩家登录数。

## 关键做法

| 指标 | 计算方式 | 示例 |
|---|---|---|
| 单服平均活跃 | 三日活跃合计÷入单服数 | 120÷10＝12人 |
| 每组平均活跃 | 主从服活跃合计÷组数 | 120÷5＝24人 |
| 单服平均付费 | 付费登录人数合计÷入单服数 | 30÷10＝3人 |
| 每组平均付费 | 主从服付费登录人数合计÷组数 | 30÷5＝6人 |`;
  add("merge-metric", "热血合服活跃与付费计算", "10 项目/热血合服/热血合服活跃与付费计算.md", "热血合服", [
    ["热血合服活跃与付费计算", "热血合服三日活跃直接使用原始字段，单服与每组均值使用不同分母。"],
    ["当前结论", "活跃取近3天登录用户数，不除以3；付费取近3天有付费的玩家登录数。"],
    ...calculation.split("\n").filter(line => line.startsWith("|") && !line.startsWith("|---")).map(line => ["关键做法", line]),
  ], calculation);
  add("merge-eu", "欧美冒险合服批次", "10 项目/欧美冒险合服/欧美冒险合服批次.md", "欧美冒险合服", [
    ["欧美冒险合服批次", "第8批已形成共12服的名单，后台执行结果待核对。"],
    ["排下一批", "先取得合服候选表，再核对允许区间与历史安排，分别登记名单和执行结果。"],
  ]);
  return {notes, sources};
}

test("generic merge answers prefer business topics over cross-project tutorial examples", () => {
  const snapshot = mergeSnapshot(), result = searchSnapshot(snapshot, "合服", 6);
  assert.equal(result.items.some(item => item.project === "Obsidian 知识库"), false);
  assert.deepEqual(new Set(result.items.map(item => item.project)), new Set(["热血合服", "欧美冒险合服"]));
  assert.equal(new Set(result.items.map(item => item.note_id)).size, result.items.length);
  assert.ok(searchSnapshot(snapshot, "Obsidian怎么提问", 6).items.some(item => item.text.includes("热血合服")));
});

test("selected short topic evidence contains the whole formula table instead of its introductory sentence", () => {
  const snapshot = mergeSnapshot(), result = searchSnapshot(snapshot, "合服", 6);
  const selected = result.items.find(item => item.note_id === "merge-metric");
  for (const text of ["| 指标 | 计算方式 | 示例 |", "120÷10＝12人", "120÷5＝24人", "30÷10＝3人", "30÷5＝6人", "不除以3"]) {
    assert.ok(selected?.text.includes(text), text);
  }
  assert.equal(selected.id, "merge-metric");
  assert.equal(selected.kind, "note");
  const precise = searchSnapshot(snapshot, "热血合服活跃计算", 6).items;
  assert.ok(precise.length);
  assert.ok(precise.every(item => item.project === "热血合服"));
});

test("long and mixed documents retain their selected passage scope", () => {
  for (const markdown of ["# 热血合服长资料\n\n" + "旧背景。".repeat(3500), "# 第一主题\n\n另一内容。\n\n# 第二主题\n\n更多内容。\n"]) {
    const note = {id: "long-note", title: "热血合服资料", relative: "10 项目/热血合服/资料.md", markdown};
    const selected = source("focused", {note_id: note.id, note_title: note.title, project: "热血合服",
      scope_projects: ["热血合服"], text: "SCOPEPKG739：按候选名单核对区间。"});
    const result = searchSnapshot({notes: [note], sources: [selected]}, "热血合服 SCOPEPKG739", 6);
    assert.equal(result.items[0].id, selected.id);
    assert.equal(result.items[0].text, selected.text);
  }
});

test("business examples remain evidence for their actual rule", () => {
  const rule = source("rule", {note_title: "TopData 报表口径", title: "当前口径", section: "TopData 报表口径 / 当前口径",
    project: "TopData", project_origin: "explicit", scope_projects: ["TopData"], topic_names: ["TopData"], heading_projects: ["TopData"],
    relative: "10 项目/TopData/报表口径.md", text: "人数采用去重统计，例如同一用户跨服只算一次，保留统计范围和计算步骤。"});
  const result = searchSnapshot({notes: [], sources: [rule]}, "人数去重", 6);
  assert.ok(result.items.length);
  assert.ok(result.items[0].text.includes("同一用户跨服只算一次"));
});
