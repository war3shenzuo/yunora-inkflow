import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy, Download, FilePlus2, FileText, Images, MoreHorizontal, Search, Trash2 } from 'lucide-react';
import type { Article, VisualProject } from '../../shared/types';
import { api, downloadUrl } from '../api';
import { Badge, Button, EmptyState, Loading, PageIntro } from '../components/ui';
import { useToast } from '../toast';

const labels = { all: '全部状态', draft: '草稿', ready: '待发布', published: '已发布', partial: '部分成功', failed: '失败' } as const;
const statusLabel = { draft: '草稿', ready: '待发布', published: '已发布', partial: '部分成功', failed: '发布失败' } as const;
const statusTone = { draft: 'neutral', ready: 'amber', published: 'green', partial: 'amber', failed: 'red' } as const;
const visualStatusLabel = { draft: '草稿', planned: '待确认', generating: '生成中', ready: '已完成', partial: '部分完成', failed: '生成失败' } as const;
const visualStatusTone = { draft: 'neutral', planned: 'blue', generating: 'amber', ready: 'green', partial: 'amber', failed: 'red' } as const;

type ContentType = 'all' | 'articles' | 'visuals';
type ContentItem = { kind: 'article'; value: Article } | { kind: 'visual'; value: VisualProject };

export default function ArticlesPage() {
  const [articles, setArticles] = useState<Article[] | null>(null); const [visuals, setVisuals] = useState<VisualProject[] | null>(null);
  const [contentType, setContentType] = useState<ContentType>('all'); const [status, setStatus] = useState<keyof typeof labels>('all'); const [query, setQuery] = useState('');
  const navigate = useNavigate(); const { show } = useToast();
  const load = useCallback(() => {
    const articleStatus = contentType === 'visuals' ? 'all' : status;
    Promise.all([
      api<Article[]>(`/api/articles?status=${articleStatus}&q=${encodeURIComponent(query)}`),
      api<VisualProject[]>(`/api/visual-projects?q=${encodeURIComponent(query)}`),
    ]).then(([articleData, visualData]) => { setArticles(articleData); setVisuals(visualData); });
  }, [contentType, query, status]);
  useEffect(() => { const timer = window.setTimeout(load, 180); return () => window.clearTimeout(timer); }, [load]);

  const items = useMemo<ContentItem[]>(() => {
    if (!articles || !visuals) return [];
    return [
      ...(contentType !== 'visuals' ? articles.map(value => ({ kind: 'article' as const, value })) : []),
      ...(contentType !== 'articles' && status === 'all' ? visuals.map(value => ({ kind: 'visual' as const, value })) : []),
    ].sort((left, right) => right.value.updatedAt.localeCompare(left.value.updatedAt));
  }, [articles, contentType, status, visuals]);

  const createBlank = async () => { const article = await api<Article>('/api/articles', { method: 'POST', body: JSON.stringify({ title: '未命名文章', content: '', status: 'draft' }) }); navigate(`/articles/${article.id}`); };
  const duplicate = async (id: string) => { await api<Article>(`/api/articles/${id}/duplicate`, { method: 'POST' }); show('已创建文章副本'); load(); };
  const removeArticle = async (article: Article) => { if (!window.confirm(`确定删除《${article.title}》吗？此操作不可撤销。`)) return; await api<void>(`/api/articles/${article.id}`, { method: 'DELETE' }); show('文章已删除'); load(); };
  const removeVisual = async (project: VisualProject) => { if (!window.confirm(`确定删除图片组《${project.title}》吗？此操作不可撤销。`)) return; await api<void>(`/api/visual-projects/${project.id}`, { method: 'DELETE' }); show('图片组已删除'); load(); };
  const loading = articles === null || visuals === null;

  return <div className="page articles-page">
    <PageIntro eyebrow="CONTENT / LIBRARY" title="所有内容，都有来路。" description="统一管理文章与图片组，继续编辑、保存和下载创作成果。" actions={<><Link to="/studio?mode=visual"><Button variant="secondary"><Images size={16} />新建图片组</Button></Link><Link to="/studio"><Button variant="secondary"><FilePlus2 size={16} />AI 创作</Button></Link><Button onClick={() => void createBlank()}><FileText size={16} />空白文章</Button></>} />
    <div className="content-toolbar content-toolbar-stacked"><div className="content-type-tabs segmented-control"><button className={contentType === 'all' ? 'active' : ''} onClick={() => { setContentType('all'); setStatus('all'); }}>全部内容</button><button className={contentType === 'articles' ? 'active' : ''} onClick={() => setContentType('articles')}><FileText size={14} />文章</button><button className={contentType === 'visuals' ? 'active' : ''} onClick={() => { setContentType('visuals'); setStatus('all'); }}><Images size={14} />图片组</button></div><div className="content-toolbar-row">{contentType !== 'visuals' ? <div className="filter-tabs">{Object.entries(labels).map(([value, label]) => <button key={value} className={status === value ? 'active' : ''} onClick={() => setStatus(value as keyof typeof labels)}>{label}</button>)}</div> : <span className="visual-library-note">图片组会自动保存规划、文字与全部生成版本</span>}<label className="search-box"><Search size={16} /><input value={query} onChange={(event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)} placeholder="搜索标题、主题或提示词" /></label></div></div>
    {loading ? <Loading label="正在整理内容" /> : items.length === 0 ? <EmptyState title="这里还没有符合条件的内容" description="从创作工坊生成文章或图片组，作品会自动保存到这里。" action={<Link to="/studio"><Button>开始创作</Button></Link>} /> : <div className="article-card-grid content-card-grid">{items.map(item => item.kind === 'article' ? <ArticleCard key={`article-${item.value.id}`} article={item.value} duplicate={duplicate} remove={removeArticle} /> : <VisualCard key={`visual-${item.value.id}`} project={item.value} remove={removeVisual} />)}</div>}
  </div>;
}

function ArticleCard({ article, duplicate, remove }: { article: Article; duplicate: (id: string) => Promise<void>; remove: (article: Article) => Promise<void> }) {
  return <article className="article-card"><Link to={`/articles/${article.id}`} className="article-card-main"><div className="article-card-top"><Badge tone={statusTone[article.status]}>{statusLabel[article.status]}</Badge><span>文章 · {article.channel}</span></div><h2>{article.title}</h2><p>{article.summary || article.content.replace(/[#*_>`]/g, '').slice(0, 90) || '空白文章，等待你的第一句话。'}</p><div className="tag-row">{article.tags.slice(0, 3).map(tag => <span key={tag}>#{tag}</span>)}</div></Link><footer><div><strong>{article.wordCount.toLocaleString()}</strong><span>字</span><time>{formatDate(article.updatedAt)}</time></div><div className="card-actions"><button title="创建副本" onClick={() => void duplicate(article.id)}><Copy size={15} /></button><button title="删除" onClick={() => void remove(article)}><Trash2 size={15} /></button><Link to={`/articles/${article.id}`} title="编辑"><MoreHorizontal size={17} /></Link></div></footer></article>;
}

function VisualCard({ project, remove }: { project: VisualProject; remove: (project: VisualProject) => Promise<void> }) {
  const images = project.items.filter(item => item.finalImageUrl).slice(0, 3);
  const ready = project.items.filter(item => item.status === 'ready').length;
  return <article className="article-card visual-library-card"><Link to={`/studio?mode=visual&visual=${project.id}`} className="article-card-main"><div className={`visual-library-preview count-${images.length}`}>{images.length ? images.map(item => <img key={item.id} src={item.finalImageUrl} alt="图片组成品缩略图" />) : <div><Images size={28} /><span>{project.items.length ? '规划待生图' : '图片组草稿'}</span></div>}</div><div className="article-card-top"><Badge tone={visualStatusTone[project.status]}>{visualStatusLabel[project.status]}</Badge><span>图片组 · {project.width}:{project.height}</span></div><h2>{project.title}</h2><p>{project.contentPrompt}</p></Link><footer><div><strong>{ready}/{project.imageCount}</strong><span>张</span><time>{formatDate(project.updatedAt)}</time></div><div className="card-actions">{ready > 0 && <button title="下载全部" onClick={() => downloadUrl(`/api/visual-projects/${project.id}/download`)}><Download size={15} /></button>}<button title="删除" onClick={() => void remove(project)}><Trash2 size={15} /></button><Link to={`/studio?mode=visual&visual=${project.id}`} title="继续编辑"><MoreHorizontal size={17} /></Link></div></footer></article>;
}

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}
