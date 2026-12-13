import { ArrowLeft, ArrowRight, CalendarDays, ChevronDown, ChevronRight, Folder, FolderOpen, Search } from "lucide-react";
import { categories, filterTopics, type buildOverview, type CategoryFilter, type Topic } from "@/lib/overview";

type Index = ReturnType<typeof buildOverview>;
type Entry = Index["entries"][number];
type Project = { title: string; name?: string; id: string };
type FilterProps = { category: CategoryFilter; onCategory: (category: CategoryFilter) => void };
const groupHref = (name: string) => "#projects=" + encodeURIComponent(name);
const noteHref = (item: Topic) => "#note=" + encodeURIComponent(item.note_id || item.id);
const palette = ["#087D67", "#4573D6", "#8A55C7", "#BB622C", "#B54975", "#1E849C"];

export function TopicDot({ group }: { group: string }) {
  const index = Array.from(group).reduce((n, char) => (n + char.codePointAt(0)!) % palette.length, 0);
  return <span aria-hidden="true" className="project-dot" style={{ color: palette[index] }}>
    <Folder size={17} fill="currentColor" strokeWidth={1.5}/>
  </span>;
}

function recentProjects(index: Index) {
  return Array.from(index.groups).filter(([, items]) => items.some(item => item.category === "项目"));
}

function Filters({ entries, category, onCategory }: FilterProps & { entries: Entry[] }) {
  return <div className="category-tabs" role="group" aria-label="知识分类">
    {(["全部", ...categories] as const).map(item => {
      const count = filterTopics(entries, item).length;
      return <button key={item} aria-pressed={category === item} onClick={() => onCategory(item)}>
        {item}<span>{count}<span className="sr-only"> 篇笔记</span></span>
      </button>;
    })}
  </div>;
}

function NoteRows({ entries, scoped = false }: { entries: Entry[]; scoped?: boolean }) {
  return <ul className="overview-notes">{entries.map(item =>
    <li key={item.id}>
      <div className="note-byline">
        {!scoped && <a href={groupHref(item.group)}><TopicDot group={item.group} />{item.group}</a>}
        <span>{item.category}</span>
        {item.day && <time dateTime={item.day} title="笔记更新日期">{item.day.replaceAll("-", ".")}</time>}
      </div>
      <a className="catalog-note" href={noteHref(item)}>
        <strong>{item.title}</strong>
        {item.excerpt && item.title !== item.excerpt && <span>{item.excerpt}</span>}
      </a>
    </li>
  )}</ul>;
}

export function RecentNotes({ index, day, onDay, limit, onMore, ...filters }: FilterProps & {
  index: Index; day: string; onDay: (day: string) => void; limit: number; onMore: () => void;
}) {
  const projects = recentProjects(index);
  const selected = index.days.has(day) ? day : "";
  const dated = selected ? index.entries.filter(item => item.day === selected) : index.entries;
  const entries = filterTopics(dated, filters.category);
  return <section className="recent-feed">
    <div className="overview-heading">
      <h1>最近笔记</h1>
      {projects.length > 0 && <label className="project-picker">
        <select aria-label="按项目查看" value="" onChange={event => {
          if (event.target.value) window.location.hash = groupHref(event.target.value);
        }}>
          <option value="" disabled>按项目看</option>
          {projects.map(([group]) => <option key={group} value={group}>{group}</option>)}
        </select>
        <ChevronDown size={14} />
      </label>}
      <label className="day-picker">
        <CalendarDays size={16} />
        <select aria-label="笔记更新日期" value={selected} onChange={e => onDay(e.target.value)}>
          <option value="">全部日期</option>
          {Array.from(index.days.keys(), key => <option key={key} value={key}>{key.replaceAll("-", ".")}</option>)}
        </select>
        <ChevronDown size={14} />
      </label>
    </div>
    <Filters entries={dated} {...filters} />
    <NoteRows entries={entries.slice(0, limit)} />
    {!entries.length && <div className="empty-state">
      <p>当前分类下没有笔记。</p><button className="text-button" onClick={() => filters.onCategory("全部")}>查看全部分类</button>
    </div>}
    {entries.length > limit && <button className="show-more" onClick={onMore}>查看更多笔记<ChevronDown size={16} /></button>}
  </section>;
}

export function ProjectOverview({ index }: { index: Index }) {
  const groups = recentProjects(index);
  if (!groups.length) return null;
  return <section className="project-overview">
    <div className="overview-heading"><h2>近期项目</h2><a className="text-link" href="#projects">全部主题<ChevronRight size={15} /></a></div>
    <ul>{groups.slice(0, 6).map(([group, items]) =>
      <li key={group}><a href={groupHref(group)}>
        <strong><TopicDot group={group} />{group}<span>{items.length} 篇</span></strong>
        <span>{items[0].title}</span>
      </a></li>
    )}</ul>
  </section>;
}

export function TopicDirectory({ index, projects, group, category, onCategory, onAdd }: FilterProps & {
  index: Index; projects: Project[]; group?: string; onAdd: () => void;
}) {
  const entries = group ? index.groups.get(group) : index.entries;
  const linked = group && projects.find(project => project.title === group || project.name === group);
  const visible = entries && filterTopics(entries, category);
  const grouped = group ? [] : Array.from(index.groups, ([name, items]) => ({ name, items: filterTopics(items, category) }))
    .filter(row => row.items.length).sort((a, b) => b.items[0].stamp - a.items[0].stamp);
  return <section className="topic-directory">
    {group && <a href="#projects" className="back-link"><ArrowLeft size={16} />全部主题</a>}
    <div className="overview-heading">
      <h1>{group || "知识目录"}</h1>
      {group && entries ? <div className="subject-actions">
        <a href={"#search=" + encodeURIComponent(group)} className="text-link"><Search size={15} />查找相关资料</a>
        {linked && <a href={"#project=" + encodeURIComponent(linked.id)} className="secondary-button">项目进展<ArrowRight size={15} /></a>}
      </div> : !group && <span className="muted">{grouped.length} 个主题</span>}
    </div>
    {entries?.length ? <Filters entries={entries} category={category} onCategory={onCategory} /> : null}
    {!entries ? <p className="empty-state">未找到这个主题，请返回全部主题重新选择。</p>
      : !entries.length ? <div className="empty-state"><FolderOpen size={24} /><p>还没有知识笔记。</p>
        <button className="secondary-button" onClick={onAdd}>添加资料</button></div>
      : !visible?.length ? <div className="empty-state"><p>这个分类下还没有笔记。</p>
        <button className="text-button" onClick={() => onCategory("全部")}>查看全部分类</button></div>
      : group ? <NoteRows entries={visible} scoped />
      : <ul className="directory-list">{grouped.map(({ name, items }) =>
          <li key={name}><a href={groupHref(name)}>
            <strong><TopicDot group={name} />{name}</strong>
            <span className="subject-size">{items.length} 篇</span>
            <span className="subject-latest">{items[0].title}</span>
            <time dateTime={items[0].day}>{items[0].day.replaceAll("-", ".")}</time>
            <ChevronRight size={16} />
          </a></li>
        )}</ul>}
  </section>;
}
