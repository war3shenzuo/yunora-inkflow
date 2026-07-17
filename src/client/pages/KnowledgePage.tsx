import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ExternalLink, FileUp, Image as ImageIcon, Images, Lightbulb, Link2, Pencil, Plus, Search, Sparkles, Trash2, WandSparkles } from 'lucide-react';
import type { Source, VisualPreset, VisualReference, VisualReferencePromptSuggestion } from '../../shared/types';
import { api } from '../api';
import { Badge, Button, EmptyState, Loading, Modal, PageIntro } from '../components/ui';
import { useToast } from '../toast';

interface TopicSuggestion { id: string; title: string; score: number; angle: string }
type LibraryTab = 'sources' | 'visuals';

const presetLabel: Record<VisualPreset, string> = { photography: '摄影', illustration: '插画', brand: '品牌视觉' };

export default function KnowledgePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: LibraryTab = searchParams.get('tab') === 'visuals' ? 'visuals' : 'sources';
  const [sources, setSources] = useState<Source[] | null>(null);
  const [visualReferences, setVisualReferences] = useState<VisualReference[] | null>(null);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [sourceModal, setSourceModal] = useState(false);
  const [visualModal, setVisualModal] = useState<VisualReference | 'new' | null>(null);
  const [suggestions, setSuggestions] = useState<TopicSuggestion[]>([]);
  const { show } = useToast();

  const loadSources = useCallback(() => api<Source[]>(`/api/sources?q=${encodeURIComponent(query)}`).then(setSources), [query]);
  const loadVisuals = useCallback(() => api<VisualReference[]>(`/api/visual-references?q=${encodeURIComponent(query)}`).then(setVisualReferences), [query]);
  useEffect(() => {
    const timer = window.setTimeout(() => { void (tab === 'sources' ? loadSources() : loadVisuals()); }, 160);
    return () => window.clearTimeout(timer);
  }, [loadSources, loadVisuals, tab]);

  const changeTab = (next: LibraryTab) => {
    setQuery('');
    setSearchParams(next === 'visuals' ? { tab: 'visuals' } : {});
  };
  const removeSource = async (source: Source) => {
    if (!window.confirm(`删除素材《${source.title}》？`)) return;
    await api<void>(`/api/sources/${source.id}`, { method: 'DELETE' });
    setSelected(current => current.filter(id => id !== source.id));
    show('素材已删除');
    void loadSources();
  };
  const removeVisual = async (reference: VisualReference) => {
    if (!window.confirm(`删除视觉示例《${reference.title}》？已引用项目会自动移除这条引用。`)) return;
    await api<void>(`/api/visual-references/${reference.id}`, { method: 'DELETE' });
    show('视觉示例已删除');
    void loadVisuals();
  };
  const suggest = async () => {
    const data = await api<TopicSuggestion[]>('/api/sources/suggest-topics', { method: 'POST', body: JSON.stringify({ sourceIds: selected }) });
    setSuggestions(data);
  };

  const openCreate = () => tab === 'visuals' ? setVisualModal('new') : setSourceModal(true);
  return <div className="page knowledge-page">
    <PageIntro
      eyebrow="KNOWLEDGE / ASSET LIBRARY"
      title="把资料和视觉经验都沉淀下来。"
      description="资料帮助内容更可信，视觉示例让每一次生图都能复用成熟的审美方向。"
      actions={<Button onClick={openCreate}><Plus size={16} />{tab === 'visuals' ? '新建视觉示例' : '添加素材'}</Button>}
    />
    <div className="segmented-control knowledge-library-tabs" role="tablist" aria-label="素材类型">
      <button type="button" role="tab" aria-selected={tab === 'sources'} className={tab === 'sources' ? 'active' : ''} onClick={() => changeTab('sources')}><FileUp size={15} />资料素材</button>
      <button type="button" role="tab" aria-selected={tab === 'visuals'} className={tab === 'visuals' ? 'active' : ''} onClick={() => changeTab('visuals')}><Images size={15} />视觉库</button>
    </div>

    {tab === 'sources' ? <div className="knowledge-layout"><section className="paper-panel source-library"><header className="library-toolbar"><label className="search-box"><Search size={16} /><input value={query} onChange={(event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)} placeholder="搜索标题、标签或正文" /></label><div><Badge tone="blue">已选 {selected.length}</Badge><Button variant="secondary" disabled={!sources?.length} onClick={() => void suggest()}><Sparkles size={15} />智能选题</Button></div></header>
      {!sources ? <Loading /> : sources.length === 0 ? <EmptyState title="建立你的第一条素材" description="粘贴笔记、上传文本文件，或从公开网页提取正文。" action={<Button onClick={() => setSourceModal(true)}>添加素材</Button>} /> : <div className="source-list">{sources.map(source => <article className={selected.includes(source.id) ? 'source-row selected' : 'source-row'} key={source.id}><label><input type="checkbox" checked={selected.includes(source.id)} onChange={() => setSelected(current => current.includes(source.id) ? current.filter(id => id !== source.id) : [...current, source.id])} /><span /></label><div className="source-type">{source.type === 'url' ? <Link2 size={18} /> : <FileUp size={18} />}</div><div className="source-info"><div><strong>{source.title}</strong><Badge>{source.type === 'url' ? '网页' : source.type === 'file' ? '文件' : '笔记'}</Badge></div><p>{source.content.slice(0, 130)}…</p><footer>{source.tags.map(tag => <span key={tag}>#{tag}</span>)}<time>{new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' }).format(new Date(source.updatedAt))}</time></footer></div><div className="source-actions">{source.url && <a href={source.url} target="_blank" rel="noreferrer" title="打开原文"><ExternalLink size={15} /></a>}<button type="button" onClick={() => void removeSource(source)} title="删除"><Trash2 size={15} /></button></div></article>)}</div>}
    </section><aside className="topic-insights"><div className="insight-head"><Lightbulb size={19} /><div><span className="eyebrow">BLUE OCEAN</span><h2>智能选题</h2></div></div><p>从所选素材的交集、空白和读者价值中寻找可写角度。</p>{suggestions.length ? <div className="suggestion-list">{suggestions.map((item, index) => <article key={item.id}><span>0{index + 1}</span><Badge tone="green">{item.score} 分</Badge><h3>{item.title}</h3><p>{item.angle}</p><a href={`/studio?topic=${encodeURIComponent(item.title)}`}>进入创作工坊</a></article>)}</div> : <div className="insight-empty"><i>“</i><p>选择一条或多条素材，再点击「智能选题」。</p></div>}</aside></div> : <section className="paper-panel visual-reference-library">
      <header className="library-toolbar"><label className="search-box"><Search size={16} /><input value={query} onChange={(event: ChangeEvent<HTMLInputElement>) => setQuery(event.target.value)} placeholder="搜索视觉名称、标签或提示词" /></label><div><Badge tone="blue">{visualReferences?.length || 0} 个视觉示例</Badge><Button variant="secondary" onClick={() => setVisualModal('new')}><Plus size={15} />添加示例</Button></div></header>
      {!visualReferences ? <Loading label="正在整理视觉库" /> : visualReferences.length === 0 ? <EmptyState title="建立你的第一套视觉语言" description="手工填写并上传样图，或用一句话让 AI 生成可复用的视觉提示词。" action={<Button onClick={() => setVisualModal('new')}><WandSparkles size={15} />创建视觉示例</Button>} /> : <div className="visual-reference-grid">{visualReferences.map(reference => <article className="visual-reference-card" key={reference.id}>
        <figure>{reference.imageUrl ? <img src={reference.imageUrl} alt={`${reference.title} 示例图`} /> : <div><ImageIcon size={28} /><span>尚未添加示例图</span></div>}<Badge>{presetLabel[reference.preset]}</Badge></figure>
        <div className="visual-reference-card-body"><header><div><strong>{reference.title}</strong><small>{reference.source === 'generated' ? 'AI 辅助创建' : '手工添加'}</small></div><button type="button" title="编辑视觉示例" onClick={() => setVisualModal(reference)}><Pencil size={14} /></button></header><p>{reference.prompt}</p><div>{reference.tags.map(tag => <span key={tag}>#{tag}</span>)}</div></div>
        <footer><time>{new Intl.DateTimeFormat('zh-CN', { dateStyle: 'medium' }).format(new Date(reference.updatedAt))}</time><div><button type="button" className="danger-link" onClick={() => void removeVisual(reference)}><Trash2 size={13} />删除</button><a href={`/studio?mode=visual&visualReference=${encodeURIComponent(reference.id)}`}><Sparkles size={13} />引用生成</a></div></footer>
      </article>)}</div>}
    </section>}

    {sourceModal && <AddSourceModal onClose={() => setSourceModal(false)} onCreated={() => { setSourceModal(false); void loadSources(); show('素材已加入文库'); }} />}
    {visualModal && <VisualReferenceModal reference={visualModal === 'new' ? undefined : visualModal} onClose={() => setVisualModal(null)} onSaved={() => { setVisualModal(null); void loadVisuals(); show('视觉示例已保存'); }} />}
  </div>;
}

function AddSourceModal({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [mode, setMode] = useState<'text' | 'url' | 'file'>('text'); const [title, setTitle] = useState(''); const [content, setContent] = useState(''); const [url, setUrl] = useState(''); const [tags, setTags] = useState(''); const [loading, setLoading] = useState(false); const [error, setError] = useState('');
  const fileChange = async (event: ChangeEvent<HTMLInputElement>) => { const file = event.target.files?.[0]; if (!file) return; if (file.size > 2_000_000) { setError('文件不能超过 2MB'); return; } setTitle(file.name.replace(/\.[^.]+$/, '')); setContent(await file.text()); };
  const submit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setLoading(true); setError(''); try { if (mode === 'url') await api<Source>('/api/sources/import-url', { method: 'POST', body: JSON.stringify({ url }) }); else await api<Source>('/api/sources', { method: 'POST', body: JSON.stringify({ title, content, type: mode, tags: tags.split(/[,，\s]+/).filter(Boolean) }) }); onCreated(); } catch (reason) { setError(reason instanceof Error ? reason.message : '导入失败'); } finally { setLoading(false); } };
  return <Modal title="添加素材" onClose={onClose}><form onSubmit={submit} className="stack-form"><div className="segmented-control"><button type="button" className={mode === 'text' ? 'active' : ''} onClick={() => setMode('text')}>粘贴笔记</button><button type="button" className={mode === 'url' ? 'active' : ''} onClick={() => setMode('url')}>导入网页</button><button type="button" className={mode === 'file' ? 'active' : ''} onClick={() => setMode('file')}>上传文件</button></div>{mode === 'url' ? <label className="field"><span>公开网页地址</span><input type="url" required value={url} onChange={event => setUrl(event.target.value)} placeholder="https://example.com/article" /><small>服务器会读取正文；本机和内网地址会被拦截。</small></label> : <><label className="field"><span>素材标题</span><input required value={title} onChange={event => setTitle(event.target.value)} placeholder="给这条素材一个好找的名字" /></label>{mode === 'file' && <label className="file-drop"><FileUp size={22} /><strong>选择 TXT / MD / HTML 文件</strong><span>最大 2MB，文件只会保存到本地数据目录</span><input type="file" accept=".txt,.md,.markdown,.html,.htm" onChange={fileChange} /></label>}<label className="field"><span>正文内容</span><textarea required rows={8} value={content} onChange={event => setContent(event.target.value)} placeholder="粘贴文章、采访笔记或研究资料……" /></label><label className="field"><span>标签 <em>用逗号分隔</em></span><input value={tags} onChange={event => setTags(event.target.value)} placeholder="行业研究, 案例, 数据" /></label></>}{error && <div className="form-error">{error}</div>}<div className="modal-actions"><Button type="button" variant="secondary" onClick={onClose}>取消</Button><Button disabled={loading} type="submit">{loading ? '正在导入…' : '保存素材'}</Button></div></form></Modal>;
}

function VisualReferenceModal({ reference, onClose, onSaved }: { reference?: VisualReference; onClose: () => void; onSaved: () => void }) {
  const [mode, setMode] = useState<'manual' | 'ai'>('manual');
  const [description, setDescription] = useState('');
  const [title, setTitle] = useState(reference?.title || '');
  const [prompt, setPrompt] = useState(reference?.prompt || '');
  const [preset, setPreset] = useState<VisualPreset>(reference?.preset || 'photography');
  const [tags, setTags] = useState(reference?.tags.join(', ') || '');
  const [imageData, setImageData] = useState('');
  const [imageName, setImageName] = useState('');
  const [promptGenerated, setPromptGenerated] = useState(reference?.source === 'generated');
  const [loading, setLoading] = useState<'prompt' | 'save' | 'image' | null>(null);
  const [error, setError] = useState('');

  const fileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!/^image\/(?:png|jpeg|webp)$/.test(file.type)) { setError('请上传 PNG、JPG 或 WebP 图片'); return; }
    if (file.size > 2_000_000) { setError('示例图不能超过 2MB'); return; }
    const reader = new FileReader();
    reader.onload = () => { setImageData(String(reader.result || '')); setImageName(file.name); setError(''); };
    reader.onerror = () => setError('示例图读取失败');
    reader.readAsDataURL(file);
  };
  const generatePrompt = async () => {
    if (description.trim().length < 2) { setError('先描述你想要的视觉感觉'); return; }
    setLoading('prompt'); setError('');
    try {
      const result = await api<VisualReferencePromptSuggestion>('/api/visual-references/generate-prompt', { method: 'POST', body: JSON.stringify({ description, preset }) });
      setTitle(result.title); setPrompt(result.prompt); setTags(result.tags.join(', ')); setPromptGenerated(true);
    } catch (reason) { setError(reason instanceof Error ? reason.message : '提示词生成失败'); }
    finally { setLoading(null); }
  };
  const save = async (generateImage: boolean) => {
    if (!title.trim() || prompt.trim().length < 2) { setError('请填写名称和视觉提示词'); return; }
    setLoading(generateImage ? 'image' : 'save'); setError('');
    try {
      const payload = { title, prompt, preset, tags: tags.split(/[,，\n]+/).map(tag => tag.trim()).filter(Boolean), imageData: imageData || undefined, source: promptGenerated ? 'generated' : reference?.source || 'manual' };
      const saved = reference
        ? await api<VisualReference>(`/api/visual-references/${reference.id}`, { method: 'PUT', body: JSON.stringify(payload) })
        : await api<VisualReference>('/api/visual-references', { method: 'POST', body: JSON.stringify(payload) });
      if (generateImage) await api<VisualReference>(`/api/visual-references/${saved.id}/generate-image`, { method: 'POST' });
      onSaved();
    } catch (reason) { setError(reason instanceof Error ? reason.message : generateImage ? '示例图生成失败' : '视觉示例保存失败'); }
    finally { setLoading(null); }
  };
  const preview = imageData || reference?.imageUrl;
  return <Modal title={reference ? '编辑视觉示例' : '新建视觉示例'} onClose={onClose} wide><form className="stack-form visual-reference-form" onSubmit={(event: FormEvent<HTMLFormElement>) => { event.preventDefault(); void save(false); }}>
    <div className="segmented-control visual-create-tabs"><button type="button" className={mode === 'manual' ? 'active' : ''} onClick={() => setMode('manual')}><Pencil size={14} />手工添加</button><button type="button" className={mode === 'ai' ? 'active' : ''} onClick={() => setMode('ai')}><WandSparkles size={14} />AI 生成提示词</button></div>
    {mode === 'ai' && <section className="visual-prompt-builder"><div><WandSparkles size={20} /><span><strong>描述你想要的视觉感觉</strong><small>AI 会整理成可跨主题复用的完整提示词，生成后仍可编辑。</small></span></div><label className="field"><textarea rows={3} value={description} onChange={event => setDescription(event.target.value)} placeholder="例如：安静的日系生活摄影，低饱和奶油色，自然窗光，有胶片颗粒但不要复古滤镜……" /></label><Button type="button" variant="secondary" disabled={loading !== null || description.trim().length < 2} onClick={() => void generatePrompt()}>{loading === 'prompt' ? <Sparkles className="spin" size={15} /> : <WandSparkles size={15} />}{loading === 'prompt' ? '正在组织视觉语言…' : '生成视觉提示词'}</Button></section>}
    <div className="visual-reference-form-grid"><div className="visual-reference-fields"><label className="field"><span>视觉名称</span><input required maxLength={120} value={title} onChange={event => setTitle(event.target.value)} placeholder="例如：奶油日光生活摄影" /></label><label className="field"><span>基础类型</span><select value={preset} onChange={event => setPreset(event.target.value as VisualPreset)}><option value="photography">摄影</option><option value="illustration">插画</option><option value="brand">品牌视觉</option></select></label><label className="field"><span>视觉提示词</span><textarea required minLength={2} maxLength={2400} rows={8} value={prompt} onChange={event => setPrompt(event.target.value)} placeholder="描述色板、光线、镜头、材质、构图和后期质感……" /><small>{prompt.length}/2400 · 这里保存可复用的视觉语言，不必写具体内容主题。</small></label><label className="field"><span>标签 <em>用逗号分隔</em></span><input value={tags} onChange={event => setTags(event.target.value)} placeholder="生活方式, 低饱和, 自然光" /></label></div><label className={`visual-reference-upload ${preview ? 'has-preview' : ''}`}>{preview ? <img src={preview} alt="视觉示例预览" /> : <div><ImageIcon size={28} /><strong>上传示例图</strong><span>PNG / JPG / WebP，最大 2MB</span></div>}<input type="file" accept="image/png,image/jpeg,image/webp" onChange={fileChange} /><footer><FileUp size={14} />{imageName || (reference?.imageUrl ? '点击替换示例图' : '选择本地图片')}</footer></label></div>
    {loading === 'image' && <div className="visual-example-generating"><Sparkles className="spin" size={18} /><div><strong>正在生成视觉样图</strong><small>样图会保存到本地，并在以后生图时作为风格参考。</small></div></div>}
    {error && <div className="form-error">{error}</div>}
    <div className="modal-actions"><Button type="button" variant="secondary" disabled={loading !== null} onClick={onClose}>取消</Button><Button type="submit" variant="secondary" disabled={loading !== null}>{loading === 'save' ? '正在保存…' : '仅保存'}</Button><Button type="button" disabled={loading !== null || !title.trim() || prompt.trim().length < 2} onClick={() => void save(true)}>{loading === 'image' ? <Sparkles className="spin" size={15} /> : <ImageIcon size={15} />}{loading === 'image' ? '正在生成…' : '保存并生成示例图'}</Button></div>
  </form></Modal>;
}
