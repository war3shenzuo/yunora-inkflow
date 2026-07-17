import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { BookOpen, Check, ChevronRight, FileSearch, Images, LoaderCircle, PenLine, Sparkles, WandSparkles } from 'lucide-react';
import type { Article, ExpertTrack, GenerateRequest, Source, Template } from '../../shared/types';
import { api } from '../api';
import MarkdownPreview from '../components/MarkdownPreview';
import { Badge, Button, Loading, PageIntro } from '../components/ui';
import { useToast } from '../toast';
import VisualStudio from './VisualStudio';

const channels = [
  { value: 'wechat', label: '微信公众号' }, { value: 'xiaohongshu', label: '小红书' }, { value: 'toutiao', label: '今日头条' },
  { value: 'baijiahao', label: '百家号' }, { value: 'weibo', label: '微博' },
] as const;

const initialForm: GenerateRequest = { topic: '', brief: '', channel: 'wechat', audience: '关注趋势与成长的城市读者', tone: '自然、准确、有个人判断', wordCount: 1200, sourceIds: [], humanize: true, save: true };

export default function StudioPage() {
  const [form, setForm] = useState<GenerateRequest>(initialForm);
  const [templates, setTemplates] = useState<Template[]>([]); const [tracks, setTracks] = useState<ExpertTrack[]>([]); const [sources, setSources] = useState<Source[]>([]);
  const [stage, setStage] = useState<'idle' | 'research' | 'writing' | 'editing' | 'done'>('idle'); const [result, setResult] = useState<Article | null>(null); const [error, setError] = useState('');
  const [searchParams] = useSearchParams(); const navigate = useNavigate(); const { show } = useToast();
  useEffect(() => { Promise.all([api<Template[]>('/api/templates'), api<ExpertTrack[]>('/api/tracks'), api<Source[]>('/api/sources')]).then(([templateData, trackData, sourceData]) => { setTemplates(templateData); setTracks(trackData); setSources(sourceData); }); }, []);
  useEffect(() => {
    const topic = searchParams.get('topic');
    const brief = searchParams.get('brief');
    if (topic || brief) setForm(current => ({ ...current, topic: topic || current.topic, brief: brief || current.brief }));
  }, [searchParams]);
  const currentTemplate = useMemo(() => templates.find(template => template.id === form.templateId), [templates, form.templateId]);
  const setField = <K extends keyof GenerateRequest>(key: K, value: GenerateRequest[K]) => setForm(current => ({ ...current, [key]: value }));
  const toggleSource = (id: string) => setField('sourceIds', form.sourceIds.includes(id) ? form.sourceIds.filter(value => value !== id) : [...form.sourceIds, id].slice(0, 6));
  const generate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setError(''); setResult(null); setStage('research');
    const timers = [window.setTimeout(() => setStage('writing'), 700), window.setTimeout(() => setStage('editing'), 1600)];
    try { const article = await api<Article>('/api/generate', { method: 'POST', body: JSON.stringify(form) }); setResult(article); setStage('done'); show('初稿已生成并保存到内容中心'); }
    catch (reason) { setError(reason instanceof Error ? reason.message : '生成失败'); setStage('idle'); }
    finally { timers.forEach(window.clearTimeout); }
  };
  const progress = stage === 'idle' ? 0 : stage === 'research' ? 24 : stage === 'writing' ? 58 : stage === 'editing' ? 82 : 100;
  const visualMode = searchParams.get('mode') === 'visual' || Boolean(searchParams.get('visual'));
  if (!visualMode && (!templates.length || !tracks.length)) return <Loading label="正在布置创作台" />;
  return <div className="page studio-page">
    <PageIntro eyebrow="CREATE / WORKFLOW" title={visualMode ? '把一个想法变成一组画面' : '从一个好问题开始'} description={visualMode ? '先规划整组视觉，再逐张生成、排字与保存。' : '让资料、赛道经验与平台语气进入同一条生成链路。'} />
    <div className="studio-kind-switch" role="group" aria-label="创作类型">
      <button type="button" className={!visualMode ? 'active' : ''} aria-pressed={!visualMode} onClick={() => navigate('/studio')}><PenLine size={16} aria-hidden="true" /><span>生成文章</span></button>
      <button type="button" className={visualMode ? 'active' : ''} aria-pressed={visualMode} onClick={() => navigate('/studio?mode=visual')}><Images size={16} aria-hidden="true" /><span>生成图片组</span></button>
    </div>
    {visualMode ? <VisualStudio projectId={searchParams.get('visual') || undefined} /> : <div className="studio-workspace">
      <form className="studio-controls paper-panel" onSubmit={generate}>
        <div className="control-section"><span className="step-no">01</span><div className="control-title"><h3>定义这篇文章</h3><p>主题越具体，判断越清晰。</p></div></div>
        <label className="field"><span>核心主题</span><input required minLength={2} value={form.topic} onChange={(event: ChangeEvent<HTMLInputElement>) => setField('topic', event.target.value)} placeholder="例如：AI 搜索正在改变内容分发" /></label>
        <label className="field"><span>补充要求 <em>可选</em></span><textarea value={form.brief} onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setField('brief', event.target.value)} placeholder="想强调的观点、不能触碰的边界、必须覆盖的信息……" rows={3} /></label>
        <div className="field-row"><label className="field"><span>发布渠道</span><select value={form.channel} onChange={(event: ChangeEvent<HTMLSelectElement>) => setField('channel', event.target.value as GenerateRequest['channel'])}>{channels.map(channel => <option value={channel.value} key={channel.value}>{channel.label}</option>)}</select></label><label className="field"><span>目标字数</span><select value={form.wordCount} onChange={(event: ChangeEvent<HTMLSelectElement>) => setField('wordCount', Number(event.target.value))}><option value={800}>约 800 字</option><option value={1200}>约 1,200 字</option><option value={1800}>约 1,800 字</option><option value={2500}>约 2,500 字</option></select></label></div>
        <label className="field"><span>目标读者</span><input value={form.audience} onChange={(event: ChangeEvent<HTMLInputElement>) => setField('audience', event.target.value)} /></label>
        <label className="field"><span>表达语气</span><input value={form.tone} onChange={(event: ChangeEvent<HTMLInputElement>) => setField('tone', event.target.value)} /></label>
        <div className="section-divider" />
        <div className="control-section compact"><span className="step-no">02</span><div className="control-title"><h3>选择专家赛道</h3><p>为整条写作路径注入专业边界。</p></div></div>
        <div className="track-grid">{tracks.map(track => <button type="button" className={form.trackId === track.id ? 'track-chip selected' : 'track-chip'} key={track.id} onClick={() => setField('trackId', form.trackId === track.id ? undefined : track.id)} style={{ '--track-accent': track.accent } as React.CSSProperties}><span />{track.name}{form.trackId === track.id && <Check size={13} />}</button>)}</div>
        <div className="field-row"><label className="field"><span>排版模板</span><select value={form.templateId || ''} onChange={(event: ChangeEvent<HTMLSelectElement>) => setField('templateId', event.target.value || undefined)}><option value="">自由结构</option>{templates.map(template => <option value={template.id} key={template.id}>{template.category} / {template.name}</option>)}</select></label><label className="toggle-field"><input type="checkbox" checked={form.humanize} onChange={(event: ChangeEvent<HTMLInputElement>) => setField('humanize', event.target.checked)} /><span><b>自然化编辑</b><small>打散机械表达</small></span></label></div>
        <div className="section-divider" />
        <div className="control-section compact"><span className="step-no">03</span><div className="control-title"><h3>引用素材</h3><p>最多选择 6 条本地资料。</p></div><Badge>{form.sourceIds.length}/6</Badge></div>
        {sources.length ? <div className="source-picker">{sources.slice(0, 8).map(source => <button type="button" key={source.id} className={form.sourceIds.includes(source.id) ? 'source-option selected' : 'source-option'} onClick={() => toggleSource(source.id)}><FileSearch size={15} /><span><b>{source.title}</b><small>{source.content.slice(0, 46)}…</small></span>{form.sourceIds.includes(source.id) && <Check size={14} />}</button>)}</div> : <div className="inline-empty"><BookOpen size={18} /><span>素材库还是空的。你也可以先自由创作。</span></div>}
        {error && <div className="form-error">{error}</div>}
        <Button type="submit" className="generate-button" disabled={!form.topic.trim() || !['idle', 'done'].includes(stage)}>{!['idle', 'done'].includes(stage) ? <><LoaderCircle className="spin" size={17} />主笔正在工作…</> : <><WandSparkles size={17} />生成并保存初稿</>}</Button>
      </form>
      <section className="studio-canvas">
        <div className="workflow-ribbon"><div className={progress >= 1 ? 'active' : ''}><FileSearch size={16} /><span>研究员</span></div><ChevronRight size={14} /><div className={progress >= 40 ? 'active' : ''}><PenLine size={16} /><span>主笔</span></div><ChevronRight size={14} /><div className={progress >= 75 ? 'active' : ''}><Sparkles size={16} /><span>编辑</span></div><div className="progress-track"><i style={{ width: `${progress}%` }} /></div></div>
        {result ? <div className="generated-paper"><header><div><Badge tone="green">初稿已保存</Badge><span>{result.wordCount.toLocaleString()} 字</span></div><h2>{result.title}</h2><p>{result.summary}</p></header><MarkdownPreview content={result.content} accent={currentTemplate?.accent} /><footer><Button variant="secondary" onClick={() => setResult(null)}>再写一版</Button><Button onClick={() => navigate(`/articles/${result.id}`)}>进入编辑器 <ChevronRight size={15} /></Button></footer></div> : <div className="blank-canvas"><div className="canvas-glyph"><span>墨</span><i /></div><h2>{stage === 'idle' ? '空白不是起点，问题才是。' : stage === 'research' ? '正在梳理主题与资料' : stage === 'writing' ? '主笔正在搭建文章结构' : '编辑正在检查节奏与表达'}</h2><p>{stage === 'idle' ? '在左侧定义主题。生成时，这里会展示完整初稿与排版预览。' : '请稍候，整条工作流会在同一份上下文中完成。'}</p>{stage !== 'idle' && <div className="thinking-lines"><span /><span /><span /><span /></div>}</div>}
      </section>
    </div>}
  </div>;
}
