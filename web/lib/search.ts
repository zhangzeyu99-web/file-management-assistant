/** Same evidence ranking contract as engine/library.py; no generated claims. */
type SearchEntry = {
  id: string; title: string; relative?: string; archived?: boolean; searchable?: boolean;
  maintenance?: boolean; source_date?: string | null; modified_at?: string; thread_links?: unknown[];
};
export type SearchNote = SearchEntry & { markdown: string };
export type SearchPassage = SearchEntry & {
  note_id: string; note_title: string; text: string; section: string; project: string;
  project_origin: string; scope_projects?: string[]; topic_names?: string[]; heading_projects?: string[];
  scorehint?: number; navigation?: boolean; kind?: string;
};
export type SearchSnapshot = { notes: SearchNote[]; sources: SearchPassage[] };
type SearchHit = SearchPassage & {
  score: number; line_start?: number; line_end?: number; excerpt?: string; date_basis?: string;
  content_complete?: boolean; retrieval_reason?: string; supporting_source_ids?: string[];
  other_sources?: { id: string; note_id: string }[];
};

const aliases:Record<string,string[][]>={
  "热血合服":[["热血","合服"],["hotblood","merge"]],
  "欧美冒险合服":[["冒险","合服"]],
  "本地化":[["本地化"],["localization"],["lqa"],["术语"]],
  "简历与求职":[["简历"],["求职"],["resume"],["个人主页"]],
  "洛克计算器":[["洛克"],["rococalc"],["roco"],["rock-calculator"]],
  "视频知识库":[["视频","总结"],["播客"],["next token"]],
  "Obsidian 知识库":[["obsidian"],["知识行动助手"],["知识整理助手"],["个人知识工作台"]],
  "TopData":[["topdata"],["t后台"]],"Hell Asylum":[["hell asylum"]],
};
const normal=(s:string)=>String(s||"").toLowerCase().replace(/[^a-z0-9\u3400-\u9fff]/g,"");
const withoutComments=(s:string)=>String(s||"").replace(/<!--[\s\S]*?(?:-->|$)/g,m=>"\n".repeat((m.match(/\n/g)||[]).length));
const plain=(s:string)=>withoutComments(s)
  .replace(/\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g,"$1")
  .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g,(_match,target,label)=>label||target)
  .replace(/^\s*(?:#{1,6}|[-*+]|\d+[.)])\s+/gm,"")
  .replace(/[`*_]/g,"").trim();
const referenceOnly=(p:SearchPassage)=> {
  if(!/^(来源|相关链接|参考来源|参考资料|原文|出处|依据)$/.test(String(p.title||"")))return false;
  const body=withoutComments(p.text),remainder=body.replace(/\[\[[^\]]+\]\]|\[[^\]]+\]\([^\n]*?\)|(?:https?:\/\/|codex:\/\/)[^\s<>]+/g,"");
  return remainder!==body&&!remainder.replace(/[\s\d\-*+.)·、，,；;|/]/g,"");
};
const wordAliases:[RegExp,string][]=[
  [/服务器合并|合并服务器|并服/g,"合服"],
  [/名称冲突|名字冲突|中文撞名|撞名|同名/g,"重名"],
  [/每日自动报告|每日自动汇报|每日报告|自动报告|codex\s+daily\s+review/g,"日报"],
  [/自动运行/g,"自动任务"],
  [/先后步骤|先后顺序|顺序操作|操作顺序|流程|做法|方法/g,"步骤"],
  [/windows|桌面版|桌面(?=\s*\d|安装包|包)/g,"windows"],
  [/安装程序|安装文件/g,"安装包"],
  [/github\s+release|release/g,"发布"],
  [/三天/g,"3天"],
  [/活跃人数|活跃用户数|活跃玩家数/g,"登录用户数"],
  [/增量/g,"新增"],
];
const canonical=(s:string)=>wordAliases.reduce((value,[pattern,replacement])=>value.replace(pattern,replacement),String(s||"").toLowerCase());
const roundScore=(score:number)=>{
  const scaled=score*100,lower=Math.floor(scaled);
  if(Number.isInteger(score*8)&&scaled-lower===.5)return (lower+lower%2)/100;
  return Number(score.toFixed(2));
};
const filler=/我(?:们)?(?:上次|之前|以前|以前的|想|想要|需要)?|上次|之前|以前|请问|请|帮我|帮忙|找一下|找回|查一下|为什么|为何|怎么(?:做|处理|用|的)?|怎样|如何|什么|哪些|有没有|是否|做过|处理过|做了|做的|具体|曾经|当时|告诉我|现在|继续|总结一下|(?:做过|处理过|做了|做的|的吗|了吗|呢|吗|的)$/g;
const joiner=/需要|避免|哪一天|哪个|区分|处理|怎么查|从|到|与|和|的|要|是|时|按/g;
const recentQuery=/最近|近期|最新|近来/g;
const progressWords=/更新|进度|进展|改动|变化|新增|动态|记录|做了|改了/g;
const soft=new Set(["步骤","发布","交付","文件","检查","更新","统计","项目","成果","记录","完成","操作","查询","codex","id","没有","日期","总结","知识","使用","采用","分开","不能","直接","整理"]);
const words=new Set([...soft,"合服","重名","安装包","windows","字幕","转写","飞书","归档","新增","重复","旧文件","旧线程","线程","自动任务","日报","登录用户数","用户数","登录","活跃","除以","统计口径","战力","付费","分组","规则","边界","名单","技能名","技能","术语","中文","数据","校验","权限","错误","失败","重试","取消","来源","同步","备份","回滚","报告","维护","测试","结果","版本"]);
const wordPattern=new RegExp([...words].sort((a,b)=>b.length-a.length||(a<b?-1:a>b?1:0)).join("|"),"g");
// A receipt status line, not a table cell or an explanation of the status.
const sourcePlaceholder=/^[ \t]*(?:[-*+>][ \t]+)?(?:\*\*)?(?:(?:状态|收录状态)[：:][ \t]*)?(?:本条|本页|本文|本次|本文件|该文件|本笔记|已检查材料[，,])?(?:仅(?:收录|登记|记录)(?:来源|元数据|飞书入口)|未读取(?:或总结)?正文)(?=(?:\*\*)?[ \t]*(?:[，,。；;：:！!]|[\r\n]|$))/m;
const searchText=(value:string)=>{
  let text=canonical(plain(value));
  if(/先.{0,50}再/.test(text))text+=" 步骤";
  return normal(text);
};
// Snapshot identity changes on publication; normalized source strings are reused
// across queries without retaining previous snapshots.
const rowCache=new WeakMap<object,Map<string,[string,string]>>();
function exampleForAnotherSubject(p:SearchPassage,requested:string[],focus:string,terms:string[],relative:string) {
  if(!/例如|示例|试一次|试着问|这样问/.test(String(p.section)+"\n"+String(p.text)))return false;
  const declared=p.scope_projects||[],owned=["explicit","folder"].includes(p.project_origin);
  if(!declared.length&&!owned&&!/(?:^|\s)(?:user[_ -]?guide|readme)(?:$|[\s._-])|使用说明|使用指南|用户指南|操作指南|入门指南/i.test(p.note_title||""))return false;
  if(requested.some(project=>declared.includes(project)))return false;
  const guide=/(?:^|\s)(?:user[_ -]?guide|readme)(?:$|[\s._-])|使用说明|使用指南|用户指南|操作指南|入门指南/i.test(String(p.note_title||"")+" "+relative)
    ||/^20\s*方法\/知识库\//.test(relative);
  const foreign=(p.topic_names||[]).filter((project:string)=>!declared.includes(project));
  const foreignQuery=requested.some(project=>foreign.includes(project))
    ||foreign.some((project:string)=>terms.some(term=>!soft.has(term)&&searchText(project).includes(term)));
  if(!guide&&!foreignQuery)return false;
  const subject=searchText(String(p.note_title||"")+(owned?" "+String(p.project||""):""));
  return !(focus&&subject.includes(focus))&&!terms.some(term=>!soft.has(term)&&subject.includes(term));
}
function completeShortTopics(snapshot:SearchSnapshot,items:SearchHit[]) {
  const result:SearchHit[]=[],completed=new Set<string>(),notes=new Map((snapshot.notes||[]).map(note=>[note.id,note]));
  const sourcesByNote=new Map<string,SearchPassage[]>(),matched=new Map<string,string[]>();
  for(const source of snapshot.sources||[]) {const group=sourcesByNote.get(source.note_id)||[];group.push(source);sourcesByNote.set(source.note_id,group);}
  for(const source of items) {const group=matched.get(source.note_id)||[];group.push(source.id);matched.set(source.note_id,group);}
  for(const seed of items) {
    if(completed.has(seed.note_id))continue;
    const note=notes.get(seed.note_id),body=String(note?.markdown||"");
    const passages=sourcesByNote.get(seed.note_id)||[];
    if(!note||!/^20\s*方法\/|^10\s*项目\/|^30\s*资料\//.test(String(note.relative||""))||note.archived||note.searchable===false||note.maintenance
      ||body.length>12000||(withoutComments(body).match(/^#\s+/gm)||[]).length!==1
      ||new Set(passages.map((p:SearchPassage)=>p.project)).size!==1||sourcePlaceholder.test(body)) {result.push(seed);continue;}
    completed.add(note.id);
    const sourceDate=note.source_date||seed.source_date;
    const base={...seed};
    delete base.other_sources;
    result.push({...base,id:note.id,note_id:note.id,kind:"note",title:note.title,note_title:note.title,section:note.title,
      text:body,line_start:1,line_end:body.split("\n").length,thread_links:note.thread_links||[],content_complete:true,
      source_date:sourceDate,date_basis:sourceDate?"recorded":"file_modified",retrieval_reason:"complete_short_topic",
      supporting_source_ids:matched.get(note.id)});
  }
  return result;
}
function supplementResultTable(snapshot:SearchSnapshot,items:SearchHit[],requested:string[]) {
  // Keep the first lexical match. A complete note is a visible source with its
  // existing note ID, not hidden extra model context or a fabricated table.
  for(let index=0;index<Math.min(items.length,6);index++) {
    const seed=items[index];
    if(!/^(?:新增需求|需求|未完成|待处理|下一步)$/.test(seed.title))continue;
    const note=(snapshot.notes||[]).find((n:SearchNote)=>n.id===seed.note_id);
    if(!note||note.archived||note.searchable===false||note.maintenance||String(note.markdown).length>12000)continue;
    const title=normal(canonical(withoutComments(note.title)));
    const projects=Object.keys(aliases).filter(k=>aliases[k].some(parts=>parts.every(p=>title.includes(normal(p)))));
    if(projects.length!==1||!requested.includes(projects[0])||sourcePlaceholder.test(note.markdown))continue;
    const sources=(snapshot.sources||[]).filter((p:SearchPassage)=>p.note_id===note.id);
    if(sources.some((p:SearchPassage)=>p.project!==projects[0]))continue;
    const table=sources.filter((p:SearchPassage)=>/^(?:实际结果|交付结果|本轮结果|完成情况|已完成)$/.test(p.title)&&String(p.text).trim().startsWith("|"));
    if(table.length<3)continue;
    const excerpt=plain(table.map((p:SearchPassage)=>String(p.text).trim().replace(/^\||\|$/g,"").replace(/\s*\|\s*/g," · ")).join("\n")).replace(/\s+/g," ").trim();
    const base={...seed};
    delete base.other_sources;
    const supplement={...base,id:note.id,note_id:note.id,kind:"note",title:note.title,note_title:note.title,section:note.title,
      text:note.markdown,excerpt:excerpt.length<=320?excerpt:excerpt.slice(0,320).trimEnd()+"…",
      line_start:1,line_end:String(note.markdown).split("\n").length,thread_links:note.thread_links||[],content_complete:true,
      score:roundScore(Math.max(seed.score-.01,.1)),retrieval_reason:"same_note_result_table",
      supporting_source_ids:table.map((p:SearchPassage)=>p.id)};
    const position=Math.min(index+1,5);
    return [...items.slice(0,position),supplement,...items.slice(position)];
  }
  return items;
}
export function searchSnapshot(snapshot:SearchSnapshot,query:string,limit=50) {
  query=String(query||"").trim();
  const sources=(snapshot.sources||[]).filter((p:SearchPassage)=>!p.archived&&p.searchable!==false&&!referenceOnly(p));
  let intent=canonical(query).trim().replace(/\s+/g," ");
  const recent=intent.search(recentQuery)>=0;
  const receipts=new Set<string>();
  if(recent)for(const note of snapshot.notes||[]) {
    if(!note.archived&&note.searchable!==false&&sourcePlaceholder.test(note.markdown))receipts.add(note.id);
  }
  // Prefer declared projects to a loose alias such as "术语" or "播客".
  const names=new Set<string>();
  for(const p of sources) {
    if(["explicit","folder"].includes(p.project_origin)&&p.project&&!Object.hasOwn(aliases,p.project))names.add(p.project);
  }
  let named="";
  for(const name of [...names].sort((a,b)=>b.length-a.length||(a<b?-1:a>b?1:0))) {
    if(normal(name).length<2||name==="其他资料")continue;
    let label=canonical(name).trim().replace(/\s+/g," ");
    if(!intent.includes(label))label=label.replace(/ /g,"");
    if(intent.includes(label)) {
      named=searchText(name);
      intent=intent.split(label).join(" ");
      break;
    }
  }
  const queryValue=normal(canonical(withoutComments(query)));
  const requested=named?[]:Object.keys(aliases).filter(k=>queryValue.includes(normal(k))||
    aliases[k].some(parts=>parts.every(p=>queryValue.includes(normal(p)))));
  if(!named&&query.includes("翻译")&&!requested.includes("本地化"))requested.push("本地化");
  for(const project of requested) {
    intent=intent.split(canonical(project)).join(" ");
    for(const parts of aliases[project])for(const part of parts)intent=intent.split(canonical(part)).join(" ");
  }
  if(requested.includes("本地化"))intent=intent.replace(/翻译/g," ");
  if(recent) {
    intent=intent.replace(recentQuery," ").replace(progressWords," ");
    if(/^(?:知识库|笔记|资料|内容|有|了|的)*$/.test(normal(intent.replace(filler,""))))intent="";
  }
  const clean=canonical(intent).replace(filler," ").replace(joiner," ").trim(),focus=normal(clean);
  const separated=clean.replace(wordPattern,m=>" "+m+" ");
  let terms=[...new Set((separated.match(/[a-z0-9][a-z0-9_.+-]*|[\u3400-\u9fff]+/g)||[]).flatMap(t=>{
    t=normal(t);if(t.length<2)return[];
    return /^[\u3400-\u9fff]+$/.test(t)&&t.length>3&&!words.has(t)?Array.from({length:t.length-1},(_,i)=>t.slice(i,i+2)):[t];
  }))];
  let rows=rowCache.get(snapshot);
  if(!rows){
    rows=new Map(sources.map((p:SearchPassage)=>{
      let heading=String(p.section||"");
      if(p.note_title&&!heading.includes(p.note_title))heading=p.note_title+" "+heading;
      return [p.id,[searchText(p.text),searchText(heading)]];
    }));
    rowCache.set(snapshot,rows);
  }
  const counts=new Map(terms.map(term=>[term,[...rows!.values()].reduce((n,[text,heading])=>n+Number((text+heading).includes(term)),0)]));
  if([...counts.values()].some(Boolean)) {
    const boundaryText=intent.replace(filler," ").replace(joiner," ");
    const unknown=new Set<string>();
    for(const token of boundaryText.replace(wordPattern,m=>" "+m+" ").match(/[\u3400-\u9fff]+/g)||[]) {
      if(token.length>3&&!words.has(token)) {
        const pieces=Array.from({length:token.length-1},(_,i)=>token.slice(i,i+2));
        if(!pieces.some(piece=>counts.get(piece)))for(const piece of pieces)unknown.add(piece);
      }
    }
    terms=terms.filter(term=>counts.get(term)||unknown.has(term)||/[a-z0-9]/.test(term)||new RegExp("(?<![\\u3400-\\u9fff])"+term+"(?![\\u3400-\\u9fff])").test(boundaryText));
  }
  const weights=new Map(terms.map(term=>[term,(Math.log(1+rows!.size/(1+counts.get(term)!))+1)*(soft.has(term)?.3:1)]));
  const strong=terms.filter(term=>!soft.has(term));
  const maximum=Math.max(0,...strong.map(term=>weights.get(term)!));
  const anchors=strong.filter(term=>weights.get(term)!>=maximum*.85);
  const identifiers=strong.filter(term=>/[a-z]/.test(term));
  // Keep a sequel number if numbered titles exist for this subject.
  const numbered=focus.match(/^([\u3400-\u9fff]{2,})[0-9]+/);
  let subject:RegExp|null=null;
  if(numbered&&[...rows.values()].some(([,heading])=>heading.startsWith(numbered[1])&&/[0-9]/.test(heading.charAt(numbered[1].length)))) {
    subject=new RegExp(numbered[0]+"(?![0-9])");
  }else if(recent&&focus&&!named&&!requested.length&&Object.keys(aliases).some(name=>normal(name).endsWith(focus))) {
    subject=new RegExp(focus);
  }
  const weight=[...weights.values()].reduce((a,b)=>a+b,0);
  const noteRelative=new Map((snapshot.notes||[]).map(note=>[note.id,String(note.relative||"")]));
  const ranked=sources.map<SearchHit | null>((p:SearchPassage)=>{
    if(exampleForAnotherSubject(p,requested,focus,terms,p.relative||noteRelative.get(p.note_id)||""))return null;
    if(!query||(!requested.length&&!terms.length&&!named&&!recent))return null;
    if(recent&&(p.maintenance||p.navigation||receipts.has(p.note_id)||sourcePlaceholder.test(p.text)))return null;
    const [text,heading]=rows!.get(p.id)!,combined=heading+text;
    if(named&&named!==searchText(p.project)&&!heading.includes(named))return null;
    if(identifiers.some(term=>!combined.includes(term)))return null;
    if(subject&&!subject.test(heading+" "+searchText(p.project)))return null;
    if(requested.length) {
      const declared=p.scope_projects||[];
      if(recent&&["explicit","folder"].includes(p.project_origin)&&!requested.includes(p.project)
        &&!requested.some(k=>declared.includes(k)))return null;
      if(declared.length===1) {
        if(!requested.some(k=>declared.includes(k)))return null;
      } else {
        if((p.topic_names||[]).length>1&&!requested.some(k=>(p.heading_projects||[]).includes(k)))return null;
        if(!requested.some(k=>aliases[k].some(parts=>parts.every(t=>combined.includes(normal(canonical(t)))))))return null;
      }
    }
    const matches=terms.filter(t=>combined.includes(t));
    if(anchors.length&&!anchors.some(term=>combined.includes(term)))return null;
    const coverage=weight?matches.reduce((sum,t)=>sum+weights.get(t)!,0)/weight:1;
    if(terms.length&&(anchors.length||(!requested.length&&!named))&&(!matches.length||coverage<.42))return null;
    let score=coverage*85+(focus&&text.includes(focus)?30:0)+(focus&&heading.includes(focus)?15:0);
    if(focus&&anchors.length&&heading.includes(focus)&&searchText(p.note_title).includes(focus))score+=50;
    const bodyWeight=matches.filter(t=>text.includes(t)).reduce((sum,t)=>sum+weights.get(t)!,0);
    score+=bodyWeight*6/(1+Math.max(0,text.length-500)/1500);
    score+=Number(p.scorehint||0);
    if(terms.includes("发布")) {
      const body=canonical(p.text),release="发布(?!门禁|验收|检查|步骤|计划|准备|包体|预算)";
      if(!/(?:未|不|未重新)发布/.test(body)&&new RegExp(release+".{0,30}(?:已|完成|成功)|(?:已|完成|成功).{0,20}"+release).test(body))score+=25;
    }
    if(requested.length)score+=20+(requested.some(k=>(p.heading_projects||[]).includes(k))?20:0);
    if(p.thread_links?.length)score+=normal(plain(p.text)).length<18?-106:4;
    if(String(p.text).trimStart().startsWith("|"))score-=15;
    if(/首个需求|最近需求|新增问题/.test(p.text))score-=25;
    if(sourcePlaceholder.test(p.text))score-=90;
    if((p.topic_names||[]).length>1)score-=75;
    return {...p,score:roundScore(Math.max(score,.1))};
  }).filter((item): item is SearchHit => item !== null);
  const order=(a:SearchHit,b:SearchHit)=>{
    const aDate=String(a.source_date||a.modified_at||"").replaceAll("/","-");
    const bDate=String(b.source_date||b.modified_at||"").replaceAll("/","-");
    const date=aDate>bDate?-1:aDate<bDate?1:0;
    return recent?date||b.score-a.score:b.score-a.score||date;
  };
  ranked.sort(order);
  let ordered=ranked;
  if(!recent&&anchors.length>1&&ranked.length) {
    const remaining=ranked.slice(),diversified:SearchHit[]=[],covered=new Set<string>();
    while(remaining.length&&diversified.length<6) {
      const priority=(item:SearchHit)=>{
        const [text,heading]=rows!.get(item.id)!;
        const novel=terms.filter(t=>!covered.has(t)&&(text+heading).includes(t)).reduce((sum,t)=>sum+weights.get(t)!,0);
        return item.score+(diversified.length?novel*16:0);
      };
      let best=0;
      for(let i=1;i<remaining.length;i++)if(priority(remaining[i])>priority(remaining[best]))best=i;
      const item=remaining.splice(best,1)[0];diversified.push(item);
      const [text,heading]=rows!.get(item.id)!;
      for(const term of terms)if((text+heading).includes(term))covered.add(term);
    }
    ordered=[...diversified,...remaining];
  }
  // A common opening paragraph can belong to different notes. Compare the
  // returned text after expanding short notes and retain alternate sources.
  const seen=new Map<string,SearchHit>(),shownNotes=new Set<string>();
  ordered=completeShortTopics(snapshot,ordered);
  if(recent)ordered.sort(order);
  for(const p of ordered) {
    if(recent&&shownNotes.has(p.note_id))continue;
    shownNotes.add(p.note_id);
    let body=withoutComments(p.text).trim();
    if(p.kind==="note")body=body.replace(/^---\s*\n[\s\S]*?\n---\s*/,"");
    const key=JSON.stringify([p.project,p.note_title,body]);
    const item=seen.get(key);
    if(item) {
      item.other_sources||=[];item.other_sources.push({id:p.id,note_id:p.note_id});
    }else seen.set(key,p);
  }
  ordered=[...seen.values()];
  if(!recent)ordered=supplementResultTable(snapshot,ordered,requested);
  const items=limit<=0?ordered:ordered.slice(0,limit);
  return {query,items,total:ordered.length,returned:items.length,has_more:items.length<ordered.length,status:ordered.length?"found":"empty",answer_status:"evidence_only"};
}
