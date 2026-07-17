import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CalendarClock, FileCheck2, Files, LibraryBig, PenLine, Sparkles } from 'lucide-react';
import type { Article, Job } from '../../shared/types';
import { api } from '../api';
import { Badge, Button, Loading, PageIntro } from '../components/ui';

interface DashboardData {
  metrics: { articles: number; published: number; sources: number; totalWords: number };
  recentArticles: Article[];
  activeJobs: Job[];
}

const statusLabel = { draft: '草稿', ready: '待发布', published: '已发布', partial: '部分成功', failed: '发布失败' } as const;
const statusTone = { draft: 'neutral', ready: 'amber', published: 'green', partial: 'amber', failed: 'red' } as const;

export default function DashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);
  useEffect(() => { api<DashboardData>('/api/dashboard').then(setData).catch(() => setData(null)); }, []);
  if (!data) return <Loading label="正在打开编辑部" />;
  const metrics = [
    { label: '内容资产', value: data.metrics.articles, unit: '篇', icon: Files, note: '全部文章' },
    { label: '已完成发布', value: data.metrics.published, unit: '篇', icon: FileCheck2, note: '跨平台记录' },
    { label: '素材沉淀', value: data.metrics.sources, unit: '条', icon: LibraryBig, note: '本地知识库' },
    { label: '累计创作', value: data.metrics.totalWords.toLocaleString('zh-CN'), unit: '字', icon: PenLine, note: '可持续复用' },
  ];
  return <div className="page dashboard-page">
    <PageIntro eyebrow="NEWSROOM / OVERVIEW" title="今天，写点真正值得留下的。" description="从热点到成稿，让每一次创作都沉淀成下一次的起点。" actions={<Link to="/studio"><Button><Sparkles size={16} />进入创作工坊</Button></Link>} />
    <section className="metric-grid">{metrics.map((metric, index) => <article className="metric-card" key={metric.label} style={{ '--delay': `${index * 70}ms` } as React.CSSProperties}><div className="metric-card-top"><span>{metric.label}</span><metric.icon size={18} /></div><strong>{metric.value}<small>{metric.unit}</small></strong><p>{metric.note}</p></article>)}</section>
    <section className="dashboard-grid">
      <article className="paper-panel recent-panel"><header className="section-heading"><div><span className="eyebrow">RECENT DESK</span><h2>最近编辑</h2></div><Link to="/articles">查看全部 <ArrowRight size={14} /></Link></header>
        <div className="recent-list">{data.recentArticles.map(article => <Link to={`/articles/${article.id}`} className="recent-row" key={article.id}><div className="article-index">{String(data.recentArticles.indexOf(article) + 1).padStart(2, '0')}</div><div className="recent-main"><strong>{article.title}</strong><span>{article.topic || '自由创作'} · {article.wordCount.toLocaleString()} 字</span></div><Badge tone={statusTone[article.status]}>{statusLabel[article.status]}</Badge><time>{new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit' }).format(new Date(article.updatedAt))}</time></Link>)}</div>
      </article>
      <aside className="dashboard-side">
        <article className="ink-card"><span className="eyebrow">QUICK START</span><h2>把一个想法变成初稿</h2><p>确定主题、读者和渠道，研究员、主笔与编辑会沿着同一条上下文协作。</p><Link to="/studio">开始创作 <ArrowRight size={15} /></Link><div className="ink-orbit"><span /><span /><span /></div></article>
        <article className="paper-panel job-mini"><header className="section-heading"><div><span className="eyebrow">AUTOMATION</span><h2>进行中的任务</h2></div><CalendarClock size={19} /></header>{data.activeJobs.length ? data.activeJobs.map(job => <div className="mini-job" key={job.id}><div><strong>{job.name}</strong><span>{job.topics.length} 个选题 · {job.status === 'running' ? '执行中' : '等待中'}</span></div><b>{job.progress}%</b></div>) : <div className="quiet-state">暂无待执行任务。<Link to="/jobs">创建批量任务</Link></div>}</article>
      </aside>
    </section>
  </div>;
}
