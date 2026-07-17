import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, FilePlus2, FileText, MoreHorizontal, Search, Trash2 } from 'lucide-react';
import type { Article } from '../../shared/types';
import { api } from '../api';
import { Badge, Button, EmptyState, Loading, PageIntro } from '../components/ui';
import { useToast } from '../toast';

const labels = { all: '全部', draft: '草稿', ready: '待发布', published: '已发布', partial: '部分成功', failed: '失败' } as const;
const statusLabel = { draft: '草稿', ready: '待发布', published: '已发布', partial: '部分成功', failed: '发布失败' } as const;
const statusTone = { draft: 'neutral', ready: 'amber', published: 'green', partial: 'amber', failed: 'red' } as const;

export default function ArticlesPage() {
  const [articles, setArticles] = useState<Article[] | null>(null); const [status, setStatus] = useState<keyof typeof labels>('all'); const [query, setQuery] = useState(''); const navigate = useNavigate(); const { show } = useToast();
  const load = useCallback(() => { api<Article[]>(`/api/articles?status=${status}&q=${encodeURIComponent(query)}`).then(setArticles); }, [query, status]);
  useEffect(() => { const timer = window.setTimeout(load, 180); return () => window.clearTimeout(timer); }, [load]);
  const createBlank = async () => { const article = await api<Article>('/api/articles', { method: 'POST', body: JSON.stringify({ title: '未命名文章', content: '', status: 'draft' }) }); navigate(`/articles/${article.id}`); };
  const duplicate = async (id: string) => { await api<Article>(`/api/articles/${id}/duplicate`, { method: 'POST' }); show('已创建文章副本'); load(); };
  const remove = async (article: Article) => { if (!window.confirm(`确定删除《${article.title}》吗？此操作不可撤销。`)) return; await api<void>(`/api/articles/${article.id}`, { method: 'DELETE' }); show('文章已删除'); load(); };
  return <div className="page articles-page">
    <PageIntro eyebrow="CONTENT / LIBRARY" title="所有内容，都有来路。" description="管理初稿、待发布内容与跨平台发布记录。" actions={<><Link to="/studio"><Button variant="secondary"><FilePlus2 size={16} />AI 创作</Button></Link><Button onClick={() => void createBlank()}><FileText size={16} />新建空白文章</Button></>} />
    <div className="content-toolbar"><div className="filter-tabs">{Object.entries(labels).map(([value, label]) => <button key={value} className={status === value ? 'active' : ''} onClick={() => setStatus(value as keyof typeof labels)}>{label}</button>)}</div><label className="search-box"><Search size={16} /><input value={query} onChange={(event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)} placeholder="搜索标题、选题或标签" /></label></div>
    {!articles ? <Loading label="正在整理内容" /> : articles.length === 0 ? <EmptyState title="这里还没有文章" description="从创作工坊生成初稿，或新建一篇空白文章。" action={<Link to="/studio"><Button>开始第一篇</Button></Link>} /> : <div className="article-card-grid">{articles.map(article => <article className="article-card" key={article.id}>
      <Link to={`/articles/${article.id}`} className="article-card-main"><div className="article-card-top"><Badge tone={statusTone[article.status]}>{statusLabel[article.status]}</Badge><span>{article.channel}</span></div><h2>{article.title}</h2><p>{article.summary || article.content.replace(/[#*_>`]/g, '').slice(0, 90) || '空白文章，等待你的第一句话。'}</p><div className="tag-row">{article.tags.slice(0, 3).map(tag => <span key={tag}>#{tag}</span>)}</div></Link>
      <footer><div><strong>{article.wordCount.toLocaleString()}</strong><span>字</span><time>{new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(article.updatedAt))}</time></div><div className="card-actions"><button title="创建副本" onClick={() => void duplicate(article.id)}><Copy size={15} /></button><button title="删除" onClick={() => void remove(article)}><Trash2 size={15} /></button><Link to={`/articles/${article.id}`} title="编辑"><MoreHorizontal size={17} /></Link></div></footer>
    </article>)}</div>}
  </div>;
}
