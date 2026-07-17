import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, AtSign, ExternalLink, Flame, RefreshCw, Rss, Sparkles, TrendingUp } from 'lucide-react';
import type { TrendItem, XEmbedProfile } from '../../shared/types';
import { api } from '../api';
import XTimelineEmbed from '../components/XTimelineEmbed';
import { Badge, Button, Loading, PageIntro } from '../components/ui';

const platformGroups = [
  { label: '大众热点', items: ['微博', '抖音', '小红书', '今日头条', '百度', '哔哩哔哩', '知乎'] },
  { label: '科技媒体', items: ['36氪', '少数派', 'IT之家', '爱范儿', '钛媒体'] },
  { label: '科技社交', items: ['社交关注', 'X 免费浏览'] },
] as const;
type TrendPlatform = typeof platformGroups[number]['items'][number];
const techPlatforms = new Set<TrendPlatform>(platformGroups[1].items);

export default function TrendsPage() {
  const [platform, setPlatform] = useState<TrendPlatform>('微博');
  const [trends, setTrends] = useState<TrendItem[]>([]);
  const [xProfiles, setXProfiles] = useState<XEmbedProfile[]>([]);
  const [selectedXId, setSelectedXId] = useState('');
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (platform === 'X 免费浏览') {
        const profiles = await api<XEmbedProfile[]>('/api/social/x-embeds');
        setXProfiles(profiles);
        setSelectedXId(current => profiles.some(profile => profile.id === current) ? current : profiles[0]?.id || '');
        setTrends([]);
      } else setTrends(await api<TrendItem[]>(`/api/trends?platform=${encodeURIComponent(platform)}`));
    } finally { setLoading(false); }
  }, [platform]);
  useEffect(() => { void load(); }, [load]);
  const bringToStudio = (trend: TrendItem) => {
    const context = [
      trend.author ? `消息来源：${trend.author}${trend.handle ? `（${trend.handle}）` : ''} / ${trend.platform}` : `来源平台：${trend.platform}`,
      trend.excerpt ? `原始内容：${trend.excerpt}` : undefined,
      trend.url ? `原始链接：${trend.url}` : undefined,
      '写作时请区分原始事实、外部信息与分析判断，并保留来源链接。',
    ].filter(Boolean).join('\n\n');
    const query = new URLSearchParams({ topic: trend.title, brief: context });
    navigate(`/studio?${query.toString()}`);
  };
  const isSocial = platform === '社交关注';
  const isXEmbed = platform === 'X 免费浏览';
  const selectedXProfile = xProfiles.find(profile => profile.id === selectedXId) || xProfiles[0];
  return <div className="page trends-page">
    <PageIntro eyebrow="RADAR / LIVE SIGNAL" title="别追热点，提前看见它。" description="聚合平台信号，给每一个热词配上一组可写、可判断的内容角度。" actions={<Button variant="secondary" onClick={() => void load()} disabled={loading}><RefreshCw size={16} className={loading ? 'spin' : ''} />刷新雷达</Button>} />
    <div className="trend-platform-groups">{platformGroups.map(group => <div className="trend-platform-row" key={group.label}><span>{group.label}</span><div className="platform-tabs" role="tablist" aria-label={group.label}>{group.items.map(item => <button role="tab" aria-selected={platform === item} className={platform === item ? 'active' : ''} key={item} onClick={() => setPlatform(item)}>{item}</button>)}</div></div>)}</div>
    {loading ? <Loading label={`正在扫描${platform}信号`} /> : isXEmbed ? <section className="trend-board x-embed-board">
      <header className="trend-board-head"><div><AtSign size={18} /><strong>X 免费浏览 · 官方嵌入时间线</strong></div><span>OFFICIAL EMBED · {xProfiles.length} 个账号</span></header>
      {selectedXProfile ? <div className="x-embed-layout">
        <aside className="x-profile-list"><div><strong>已关注的 X 账号</strong><small>来自系统设置，无需 Bearer Token</small></div><div className="x-profile-buttons">{xProfiles.map(profile => <button className={profile.id === selectedXProfile.id ? 'active' : ''} key={profile.id} onClick={() => setSelectedXId(profile.id)}><span>{profile.name.slice(0, 1).toUpperCase()}</span><div><strong>{profile.name}</strong><small>@{profile.handle}</small></div>{profile.official && <Badge tone="green">官方</Badge>}</button>)}</div><Button variant="secondary" onClick={() => navigate('/settings#social')}>管理关注账号</Button></aside>
        <div className="x-embed-panel"><header><div><span>OFFICIAL X TIMELINE</span><h2>{selectedXProfile.name}</h2><p>@{selectedXProfile.handle} · 由 X 官方组件直接展示，昀光墨流不读取你的登录信息。</p></div><a href={selectedXProfile.url} target="_blank" rel="noreferrer">打开主页 <ExternalLink size={14} /></a></header><div className="x-privacy-note"><AtSign size={15} /><span>免费浏览模式只负责展示，不会把推文自动交给 AI。需要分析时可复制推文链接或使用付费 API 聚合。</span></div><XTimelineEmbed key={selectedXProfile.id} handle={selectedXProfile.handle} name={selectedXProfile.name} /></div>
      </div> : <div className="trend-empty"><AtSign size={25} /><strong>还没有启用 X 关注账号</strong><p>前往系统设置新增 X / Twitter 账号。免费浏览不要求 Bearer Token。</p><Button variant="secondary" onClick={() => navigate('/settings#social')}>添加 X 账号</Button></div>}
    </section> : <section className="trend-board">
      <header className="trend-board-head"><div><Flame size={18} /><strong>{platform} · {isSocial ? '大 V 与 AI 官号动态' : techPlatforms.has(platform) ? '最新科技资讯' : '实时信号'}</strong></div><span>{isSocial ? 'LIVE SOCIAL' : trends[0]?.source === 'live' ? (techPlatforms.has(platform) ? 'LIVE RSS' : 'LIVE DATA') : 'OFFLINE FALLBACK'} · {trends.length} 条</span></header>
      {trends.length ? <div className="trend-grid">{trends.map((trend, index) => <article className={`trend-card${trend.socialType ? ' social-trend-card' : ''}`} key={trend.id}>
        <div className="trend-rank"><b>{String(trend.rank).padStart(2, '0')}</b><span>{index < 3 ? 'RISING' : 'SIGNAL'}</span></div>
        <div className="trend-body"><div className="trend-meta"><Badge tone={index < 3 ? 'red' : 'neutral'}>{trend.heat}</Badge><span><TrendingUp size={13} /> 增长势能 {trend.velocity}</span></div>{trend.author && <div className="trend-author"><span>{trend.author}</span>{trend.official && <Badge tone="green">官方</Badge>}<small>{trend.handle} · {trend.platform}</small></div>}<h2>{trend.title}</h2>{trend.excerpt && trend.excerpt !== trend.title && <p className="trend-excerpt">{trend.excerpt}</p>}<div className="angle-list">{trend.angles.map(angle => <p key={angle}><Sparkles size={13} />{angle}</p>)}</div><footer><button onClick={() => bringToStudio(trend)}>带原文创作 <ArrowUpRight size={14} /></button>{trend.url && <a href={trend.url} target="_blank" rel="noreferrer">查看原文</a>}</footer></div>
      </article>)}</div> : <div className="trend-empty"><Rss size={25} /><strong>还没有读到社交动态</strong><p>前往系统设置添加或启用 Bluesky、Mastodon、RSS；如需 X，请同时配置 Bearer Token。</p><Button variant="secondary" onClick={() => navigate('/settings#social')}>配置关注源</Button></div>}
    </section>}
  </div>;
}
