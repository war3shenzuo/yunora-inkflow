import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { BookMarked, ExternalLink, Link2, Plus, RefreshCw, Rss, ShieldCheck, Trash2 } from 'lucide-react';
import type { WechatRadarArticle, WechatRadarConfig, WechatRadarFeed } from '../../shared/types';
import { api } from '../api';
import { useToast } from '../toast';
import { Badge, Button, Loading, Modal } from './ui';

function localDateTimeValue(date = new Date()): string {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

function displayDate(value: string): string {
  return new Intl.DateTimeFormat('zh-CN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(new Date(value));
}

export default function WechatRadarManager({ onClose, onChanged }: { onClose: () => void; onChanged?: () => void }) {
  const [mode, setMode] = useState<'article' | 'rss'>('article');
  const [config, setConfig] = useState<WechatRadarConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [title, setTitle] = useState('');
  const [accountName, setAccountName] = useState('');
  const [articleUrl, setArticleUrl] = useState('');
  const [excerpt, setExcerpt] = useState('');
  const [publishedAt, setPublishedAt] = useState(localDateTimeValue());
  const [feedName, setFeedName] = useState('');
  const [feedUrl, setFeedUrl] = useState('');
  const [official, setOfficial] = useState(false);
  const { show } = useToast();

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try { setConfig(await api<WechatRadarConfig>('/api/wechat-radar/config')); }
    catch (error) { show(error instanceof Error ? error.message : '公众号雷达配置读取失败', 'error'); }
    finally { setLoading(false); }
  }, [show]);
  useEffect(() => { void loadConfig(); }, [loadConfig]);

  const changed = async () => {
    await loadConfig();
    onChanged?.();
  };
  const addArticle = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusyId('add-article');
    try {
      await api<WechatRadarArticle>('/api/wechat-radar/articles', {
        method: 'POST',
        body: JSON.stringify({ title, accountName, url: articleUrl, excerpt, publishedAt: new Date(publishedAt).toISOString() }),
      });
      setTitle(''); setArticleUrl(''); setExcerpt(''); setPublishedAt(localDateTimeValue());
      show('公众号文章已收录');
      await changed();
    } catch (error) { show(error instanceof Error ? error.message : '文章收录失败', 'error'); }
    finally { setBusyId(''); }
  };
  const addFeed = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusyId('add-feed');
    try {
      await api<WechatRadarFeed>('/api/wechat-radar/feeds', {
        method: 'POST', body: JSON.stringify({ name: feedName, url: feedUrl, enabled: true, official }),
      });
      setFeedName(''); setFeedUrl(''); setOfficial(false);
      show('RSS 来源已添加，可先检测连接');
      await changed();
    } catch (error) { show(error instanceof Error ? error.message : 'RSS 来源添加失败', 'error'); }
    finally { setBusyId(''); }
  };
  const removeArticle = async (article: WechatRadarArticle) => {
    if (!window.confirm(`移除《${article.title}》？`)) return;
    setBusyId(article.id);
    try {
      await api<void>(`/api/wechat-radar/articles/${article.id}`, { method: 'DELETE' });
      show('文章已移除'); await changed();
    } catch (error) { show(error instanceof Error ? error.message : '移除失败', 'error'); }
    finally { setBusyId(''); }
  };
  const removeFeed = async (feed: WechatRadarFeed) => {
    if (!window.confirm(`移除 RSS 来源“${feed.name}”？`)) return;
    setBusyId(feed.id);
    try {
      await api<void>(`/api/wechat-radar/feeds/${feed.id}`, { method: 'DELETE' });
      show('RSS 来源已移除'); await changed();
    } catch (error) { show(error instanceof Error ? error.message : '移除失败', 'error'); }
    finally { setBusyId(''); }
  };
  const toggleFeed = async (feed: WechatRadarFeed) => {
    setBusyId(feed.id);
    try {
      await api<WechatRadarFeed>(`/api/wechat-radar/feeds/${feed.id}`, { method: 'PUT', body: JSON.stringify({ enabled: !feed.enabled }) });
      await changed();
    } catch (error) { show(error instanceof Error ? error.message : '状态更新失败', 'error'); }
    finally { setBusyId(''); }
  };
  const checkFeed = async (feed: WechatRadarFeed) => {
    setBusyId(feed.id);
    try {
      const result = await api<{ status: 'connected' | 'error'; message: string; itemCount: number }>(`/api/wechat-radar/feeds/${feed.id}/check`, { method: 'POST' });
      show(result.message, result.status === 'connected' ? 'success' : 'error');
      await changed();
    } catch (error) { show(error instanceof Error ? error.message : 'RSS 检测失败', 'error'); }
    finally { setBusyId(''); }
  };

  return <Modal title="公众号热文 · 收录与来源" wide className="wechat-radar-modal" onClose={onClose}>
    <div className="wechat-radar-manager">
      <div className="segmented-control wechat-manager-tabs"><button type="button" className={mode === 'article' ? 'active' : ''} onClick={() => setMode('article')}>手动收录</button><button type="button" className={mode === 'rss' ? 'active' : ''} onClick={() => setMode('rss')}>RSS 来源</button></div>
      <div className="wechat-manager-note"><ShieldCheck size={17} /><div><strong>这里不会访问微信客户端或公众号页面</strong><span>手动收录只保存你填写的信息；RSS 只请求你主动添加的公开 XML 地址。</span></div></div>
      {loading && !config ? <Loading label="正在读取公众号雷达配置" /> : mode === 'article' ? <div className="wechat-manager-grid">
        <form className="stack-form wechat-entry-form" onSubmit={addArticle}>
          <div className="wechat-section-heading"><BookMarked size={18} /><div><strong>收录一篇文章</strong><span>标题与公众号由你确认，系统不解析原文页面。</span></div></div>
          <label className="field"><span>文章标题</span><input required minLength={2} maxLength={200} value={title} onChange={event => setTitle(event.target.value)} placeholder="输入文章标题" /></label>
          <label className="field"><span>公众号名称</span><input required maxLength={100} value={accountName} onChange={event => setAccountName(event.target.value)} placeholder="例如：品牌研究所" /></label>
          <label className="field"><span>公众号原文链接</span><input required type="url" value={articleUrl} onChange={event => setArticleUrl(event.target.value)} placeholder="https://mp.weixin.qq.com/s/..." /></label>
          <label className="field"><span>发布时间</span><input required type="datetime-local" value={publishedAt} onChange={event => setPublishedAt(event.target.value)} /></label>
          <label className="field"><span>摘要（可选）</span><textarea rows={4} maxLength={1200} value={excerpt} onChange={event => setExcerpt(event.target.value)} placeholder="写下关键事实，带入创作工坊时会作为原始内容。" /></label>
          <Button type="submit" disabled={Boolean(busyId)}><Plus size={15} />{busyId === 'add-article' ? '正在收录' : '收录文章'}</Button>
        </form>
        <section className="wechat-saved-list"><header><div><strong>已收录文章</strong><span>{config?.articles.length || 0} 篇</span></div></header>{config?.articles.length ? <div>{config.articles.map(article => <article key={article.id}><span className="wechat-source-icon">文</span><div><strong>{article.title}</strong><span>{article.accountName} · {displayDate(article.publishedAt)}</span><a href={article.url} target="_blank" rel="noreferrer">查看原文 <ExternalLink size={12} /></a></div><button type="button" className="radar-row-action" aria-label={`移除${article.title}`} disabled={busyId === article.id} onClick={() => void removeArticle(article)}><Trash2 size={15} /></button></article>)}</div> : <div className="wechat-list-empty">收录后的文章会出现在这里。</div>}</section>
      </div> : <div className="wechat-manager-grid">
        <form className="stack-form wechat-entry-form" onSubmit={addFeed}>
          <div className="wechat-section-heading"><Rss size={18} /><div><strong>添加公开 RSS</strong><span>仅支持发布方主动提供或你有权使用的标准 RSS/Atom。</span></div></div>
          <label className="field"><span>来源名称</span><input required maxLength={100} value={feedName} onChange={event => setFeedName(event.target.value)} placeholder="例如：机构官方文章" /></label>
          <label className="field"><span>RSS / Atom 地址</span><input required type="url" value={feedUrl} onChange={event => setFeedUrl(event.target.value)} placeholder="https://example.com/feed.xml" /></label>
          <label className="toggle-field full"><input type="checkbox" checked={official} onChange={event => setOfficial(event.target.checked)} /><span><b>这是官方来源</b><small>热点卡片会显示“官方”标记。</small></span></label>
          <div className="form-note">添加后可先检测连接。服务端会拒绝本机、内网及携带账号密码的地址。</div>
          <Button type="submit" disabled={Boolean(busyId)}><Link2 size={15} />{busyId === 'add-feed' ? '正在添加' : '添加 RSS 来源'}</Button>
        </form>
        <section className="wechat-saved-list"><header><div><strong>RSS 来源</strong><span>{config?.feeds.length || 0} 个 · 内置源默认暂停</span></div></header>{config?.feeds.length ? <div>{config.feeds.map(feed => <article className={!feed.enabled ? 'is-disabled' : ''} key={feed.id}><span className="wechat-source-icon"><Rss size={15} /></span><div><strong>{feed.name} {feed.official && <Badge tone="green">官方</Badge>}</strong><span>{feed.url}</span><small>{feed.connectionMessage || '尚未检测连接'}</small></div><div className="radar-row-actions"><Badge tone={feed.connectionStatus === 'connected' ? 'green' : feed.connectionStatus === 'error' ? 'red' : 'neutral'}>{feed.connectionStatus === 'connected' ? '正常' : feed.connectionStatus === 'error' ? '异常' : feed.enabled ? '待检测' : '已暂停'}</Badge><label className="mini-switch" title={feed.enabled ? '暂停来源' : '启用来源'}><input type="checkbox" checked={feed.enabled} disabled={busyId === feed.id} onChange={() => void toggleFeed(feed)} /><span /></label><button type="button" className="radar-row-action" aria-label={`检测${feed.name}`} disabled={Boolean(busyId)} onClick={() => void checkFeed(feed)}><RefreshCw className={busyId === feed.id ? 'spin' : ''} size={15} /></button><button type="button" className="radar-row-action" aria-label={`移除${feed.name}`} disabled={busyId === feed.id} onClick={() => void removeFeed(feed)}><Trash2 size={15} /></button></div></article>)}</div> : <div className="wechat-list-empty">没有 RSS 也没关系，手动收录可独立使用。</div>}</section>
      </div>}
    </div>
  </Modal>;
}
