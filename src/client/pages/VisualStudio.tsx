import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, Brush, Camera, Check, ChevronRight, Copy, Download, Image, Layers3, LibraryBig, LoaderCircle, Palette, RefreshCw, Save, Shapes, Sparkles, Trash2, Type, WandSparkles } from 'lucide-react';
import type { VisualPreset, VisualProject, VisualProjectInput, VisualProjectItem, VisualReference } from '../../shared/types';
import { api, downloadUrl } from '../api';
import { Badge, Button, Loading } from '../components/ui';
import { useToast } from '../toast';

type VisualForm = Required<VisualProjectInput>;
type BusyState = 'loading' | 'planning' | 'saving' | 'starting' | 'item' | null;

const initialForm: VisualForm = {
  title: '', topic: '', contentPrompt: '', visualPrompt: '', visualReferenceIds: [], negativePrompt: '', preset: 'photography', imageCount: 6,
  width: 1080, height: 1440, textMode: 'cover-only', textPosition: 'bottom-left', textBackdrop: 'shadow', typography: 'modern', textColor: '#ffffff',
};

const presets = [
  { value: 'photography', label: '摄影', description: '真实场景、自然光与可信材质', icon: Camera },
  { value: 'illustration', label: '插画', description: '统一笔触、色板与叙事语言', icon: Brush },
  { value: 'brand', label: '品牌视觉', description: '克制层级、品牌色与留白', icon: Shapes },
] as const;

const statusLabel = { draft: '草稿', planned: '待确认', generating: '生成中', ready: '已完成', partial: '部分完成', failed: '生成失败' } as const;
const statusTone = { draft: 'neutral', planned: 'blue', generating: 'amber', ready: 'green', partial: 'amber', failed: 'red' } as const;

function formFromProject(project: VisualProject): VisualForm {
  return {
    title: project.title, topic: project.topic, contentPrompt: project.contentPrompt, visualPrompt: project.visualPrompt,
    visualReferenceIds: project.visualReferenceIds,
    negativePrompt: project.negativePrompt, preset: project.preset, imageCount: project.imageCount, width: project.width, height: project.height,
    textMode: project.textMode, textPosition: project.textPosition, textBackdrop: project.textBackdrop,
    typography: project.typography, textColor: project.textColor,
  };
}

export default function VisualStudio({ projectId }: { projectId?: string }) {
  const [form, setForm] = useState<VisualForm>(initialForm);
  const [project, setProject] = useState<VisualProject | null>(null);
  const [visualReferences, setVisualReferences] = useState<VisualReference[]>([]);
  const [busy, setBusy] = useState<BusyState>(projectId ? 'loading' : null);
  const [error, setError] = useState('');
  const [searchParams] = useSearchParams();
  const navigate = useNavigate(); const { show } = useToast();

  useEffect(() => { api<VisualReference[]>('/api/visual-references').then(setVisualReferences).catch(() => setVisualReferences([])); }, []);

  useEffect(() => {
    if (projectId) return;
    const title = searchParams.get('title');
    const topic = searchParams.get('topic');
    const contentPrompt = searchParams.get('contentPrompt');
    const visualReferenceId = searchParams.get('visualReference');
    if (!title && !topic && !contentPrompt && !visualReferenceId) return;
    setForm(current => ({
      ...current,
      title: title || current.title,
      topic: topic || current.topic,
      contentPrompt: contentPrompt || current.contentPrompt,
      visualReferenceIds: visualReferenceId && !current.visualReferenceIds.includes(visualReferenceId)
        ? [...current.visualReferenceIds, visualReferenceId].slice(0, 3)
        : current.visualReferenceIds,
    }));
  }, [projectId, searchParams]);

  useEffect(() => {
    if (!projectId) { setProject(null); setBusy(null); return; }
    setBusy('loading'); setError('');
    api<VisualProject>(`/api/visual-projects/${projectId}`).then(value => {
      setProject(value); setForm(formFromProject(value)); setBusy(null);
    }).catch(reason => { setError(reason instanceof Error ? reason.message : '图片组读取失败'); setBusy(null); });
  }, [projectId]);

  useEffect(() => {
    if (!project || project.status !== 'generating') return;
    let stopped = false;
    const poll = async () => {
      try {
        const next = await api<VisualProject>(`/api/visual-projects/${project.id}`);
        if (stopped) return;
        setProject(next);
        if (next.status !== 'generating') show(next.status === 'ready' ? '图片组已全部生成并保存' : '生成任务已结束，请检查失败图片');
      } catch { /* Keep the last visible state and retry. */ }
    };
    const timer = window.setInterval(() => void poll(), 1800);
    return () => { stopped = true; window.clearInterval(timer); };
  }, [project?.id, project?.status, show]);

  const setField = <K extends keyof VisualForm>(key: K, value: VisualForm[K]) => setForm(current => ({ ...current, [key]: value }));
  const toggleVisualReference = (id: string) => setForm(current => {
    if (current.visualReferenceIds.includes(id)) return { ...current, visualReferenceIds: current.visualReferenceIds.filter(referenceId => referenceId !== id) };
    if (current.visualReferenceIds.length >= 3) { show('最多引用 3 个视觉示例'); return current; }
    return { ...current, visualReferenceIds: [...current.visualReferenceIds, id] };
  });
  const sizeValue = form.width === 1080 && form.height === 1440 ? '1080x1440' : form.width === 1080 && form.height === 1080 ? '1080x1080' : 'custom';
  const completed = project?.items.filter(item => item.status === 'ready').length || 0;
  const progress = project?.items.length ? Math.round((project.items.reduce((sum, item) => sum + (item.status === 'ready' || item.status === 'failed' ? 1 : item.status === 'generating' ? 0.55 : item.status === 'queued' ? 0.15 : 0), 0) / project.items.length) * 100) : 0;
  const canEdit = project?.status !== 'generating' && busy === null;

  const saveProject = async (notify = false): Promise<VisualProject> => {
    if (!project) throw new Error('请先生成图片规划');
    setBusy('saving'); setError('');
    try {
      const saved = await api<VisualProject>(`/api/visual-projects/${project.id}`, { method: 'PUT', body: JSON.stringify({ ...form, items: project.items }) });
      setProject(saved); setForm(formFromProject(saved));
      if (notify) show('图片组规划已保存');
      return saved;
    } finally { setBusy(null); }
  };

  const generatePlan = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy('planning'); setError('');
    try {
      let active = project;
      if (active) active = await api<VisualProject>(`/api/visual-projects/${active.id}`, { method: 'PUT', body: JSON.stringify(form) });
      else active = await api<VisualProject>('/api/visual-projects', { method: 'POST', body: JSON.stringify(form) });
      const planned = await api<VisualProject>(`/api/visual-projects/${active.id}/plan`, {
        method: 'POST',
        signal: AbortSignal.timeout(20_000),
      });
      setProject(planned); setForm(formFromProject(planned));
      navigate(`/studio?mode=visual&visual=${planned.id}`, { replace: true });
      show('图片规划已生成，请确认每一张画面');
    } catch (reason) {
      const timedOut = reason instanceof DOMException && (reason.name === 'TimeoutError' || reason.name === 'AbortError');
      setError(timedOut ? '图片规划请求超时，请重试' : reason instanceof Error ? reason.message : '图片规划生成失败');
    }
    finally { setBusy(null); }
  };

  const updateItem = (id: string, fields: Partial<VisualProjectItem>) => setProject(current => current ? { ...current, items: current.items.map(item => item.id === id ? { ...item, ...fields } : item) } : current);
  const moveItem = (id: string, direction: -1 | 1) => setProject(current => {
    if (!current) return current;
    const items = [...current.items]; const index = items.findIndex(item => item.id === id); const target = index + direction;
    if (index < 0 || target < 0 || target >= items.length) return current;
    [items[index], items[target]] = [items[target], items[index]];
    return { ...current, items: items.map((item, order) => ({ ...item, order, role: order === 0 ? 'cover' : 'content' })) };
  });
  const duplicateItem = (id: string) => setProject(current => {
    if (!current || current.items.length >= 9) return current;
    const index = current.items.findIndex(item => item.id === id); if (index < 0) return current;
    const source = current.items[index];
    const copy: VisualProjectItem = { ...source, id: crypto.randomUUID(), status: 'planned', sourceImageUrl: undefined, finalImageUrl: undefined, error: undefined, versions: [] };
    const items = [...current.items.slice(0, index + 1), copy, ...current.items.slice(index + 1)].map((item, order) => ({ ...item, order, role: order === 0 ? 'cover' as const : 'content' as const }));
    setForm(value => ({ ...value, imageCount: items.length }));
    return { ...current, imageCount: items.length, items };
  });
  const removeItem = (id: string) => setProject(current => {
    if (!current || current.items.length <= 1) return current;
    const items = current.items.filter(item => item.id !== id).map((item, order) => ({ ...item, order, role: order === 0 ? 'cover' as const : 'content' as const }));
    setForm(value => ({ ...value, imageCount: items.length }));
    return { ...current, imageCount: items.length, items };
  });

  const startGeneration = async () => {
    if (!project) return;
    setBusy('starting'); setError('');
    try {
      const saved = await saveProject(false);
      const started = await api<VisualProject>(`/api/visual-projects/${saved.id}/generate`, { method: 'POST' });
      setProject(started); show('已开始逐张生成，完成结果会自动保存');
    } catch (reason) { setError(reason instanceof Error ? reason.message : '正式生图启动失败'); }
    finally { setBusy(null); }
  };

  const runItemAction = async (item: VisualProjectItem, action: 'regenerate' | 'render-text') => {
    if (!project) return;
    setBusy('item'); setError('');
    try {
      const saved = await saveProject(false);
      const next = await api<VisualProject>(`/api/visual-projects/${saved.id}/items/${item.id}/${action}`, { method: 'POST' });
      setProject(next);
      show(action === 'regenerate' ? '已开始重新生成这张图片' : '文字排版已更新');
    } catch (reason) { setError(reason instanceof Error ? reason.message : '图片操作失败'); }
    finally { setBusy(null); }
  };

  const selectedPreset = useMemo(() => presets.find(option => option.value === form.preset), [form.preset]);
  if (busy === 'loading') return <div className="studio-workspace"><div className="studio-controls paper-panel"><Loading label="正在读取图片组" /></div><section className="studio-canvas"><Loading label="正在恢复规划与图片" /></section></div>;

  return <div className="studio-workspace visual-studio-workspace">
    <form className="studio-controls paper-panel visual-controls" onSubmit={generatePlan}>
      <div className="control-section"><span className="step-no">01</span><div className="control-title"><h3>定义这组图片</h3><p>内容、画面与数量都可以单独控制。</p></div></div>
      <label className="field"><span>作品名称 <em>可选</em></span><input value={form.title} onChange={(event: ChangeEvent<HTMLInputElement>) => setField('title', event.target.value)} placeholder="例如：夏日居家灵感" /></label>
      <label className="field"><span>核心主题</span><input required minLength={2} value={form.topic} onChange={(event: ChangeEvent<HTMLInputElement>) => setField('topic', event.target.value)} placeholder="例如：低成本提升出租屋质感" /></label>
      <label className="field"><span>内容提示词</span><textarea required minLength={2} rows={4} value={form.contentPrompt} onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setField('contentPrompt', event.target.value)} placeholder="描述这组图要表达什么、出现哪些场景，以及希望观众感受到什么……" /></label>
      <label className="field"><span>视觉提示词 <em>可选</em></span><textarea rows={3} value={form.visualPrompt} onChange={(event: ChangeEvent<HTMLTextAreaElement>) => setField('visualPrompt', event.target.value)} placeholder="色彩、光线、镜头、材质、构图……" /></label>
      <div className="visual-reference-picker"><div className="visual-reference-picker-head"><span><LibraryBig size={15} />引用视觉库 <em>最多 3 个</em></span><a href="/knowledge?tab=visuals">管理视觉库</a></div>{visualReferences.length ? <div className="visual-reference-options">{visualReferences.map(reference => { const selected = form.visualReferenceIds.includes(reference.id); return <button type="button" key={reference.id} className={selected ? 'selected' : ''} aria-pressed={selected} onClick={() => toggleVisualReference(reference.id)}>{reference.imageUrl ? <img src={reference.imageUrl} alt="" /> : <span><Image size={16} /></span>}<div><strong>{reference.title}</strong><small>{reference.prompt}</small></div>{selected && <Check size={14} />}</button>; })}</div> : <div className="visual-reference-empty"><span>还没有视觉示例，可先使用临时提示词。</span><a href="/knowledge?tab=visuals">去创建</a></div>}</div>
      <label className="field"><span>排除内容 <em>可选</em></span><input value={form.negativePrompt} onChange={(event: ChangeEvent<HTMLInputElement>) => setField('negativePrompt', event.target.value)} placeholder="例如：不要人物、Logo、二维码" /></label>
      <div className="section-divider" />
      <div className="control-section compact"><span className="step-no">02</span><div className="control-title"><h3>选择生成方案</h3><p>产品内置 Skill，只控制视觉方向。</p></div></div>
      <div className="visual-preset-grid">{presets.map(option => <button type="button" key={option.value} className={form.preset === option.value ? 'visual-preset selected' : 'visual-preset'} onClick={() => setField('preset', option.value as VisualPreset)}><option.icon size={18} /><span><b>{option.label}</b><small>{option.description}</small></span>{form.preset === option.value && <Check size={14} />}</button>)}</div>
      <div className="visual-count-field"><span>图片数量 <b>{form.imageCount} 张</b></span><input aria-label="图片数量" type="range" min={1} max={9} step={1} value={form.imageCount} onChange={(event: ChangeEvent<HTMLInputElement>) => setField('imageCount', Number(event.target.value))} /><div><span>1</span><span>默认 6</span><span>9</span></div></div>
      <div className="field-row"><label className="field"><span>尺寸预设</span><select value={sizeValue} onChange={(event: ChangeEvent<HTMLSelectElement>) => { if (event.target.value === '1080x1440') setForm(current => ({ ...current, width: 1080, height: 1440 })); if (event.target.value === '1080x1080') setForm(current => ({ ...current, width: 1080, height: 1080 })); }}><option value="1080x1440">小红书 3:4</option><option value="1080x1080">方形 1:1</option><option value="custom">自定义</option></select></label><div className="visual-size-inputs"><label><span>宽</span><input type="number" min={512} max={2048} value={form.width} onChange={(event: ChangeEvent<HTMLInputElement>) => setField('width', Number(event.target.value))} /></label><i>×</i><label><span>高</span><input type="number" min={512} max={2048} value={form.height} onChange={(event: ChangeEvent<HTMLInputElement>) => setField('height', Number(event.target.value))} /></label></div></div>
      <div className="section-divider" />
      <div className="control-section compact"><span className="step-no">03</span><div className="control-title"><h3>配置图片文字</h3><p>底图无字，中文由系统准确排版。</p></div></div>
      <label className="field"><span>文字模式</span><select value={form.textMode} onChange={(event: ChangeEvent<HTMLSelectElement>) => setField('textMode', event.target.value as VisualForm['textMode'])}><option value="none">无文字</option><option value="cover-only">仅首图标题</option><option value="ai-copy">每张 AI 短文案</option><option value="custom">逐张自定义</option></select></label>
      {form.textMode !== 'none' && <><div className="field-row"><label className="field"><span>字体风格</span><select value={form.typography} onChange={(event: ChangeEvent<HTMLSelectElement>) => setField('typography', event.target.value as VisualForm['typography'])}><option value="modern">现代黑体</option><option value="editorial">编辑宋体</option><option value="bold">醒目粗体</option></select></label><label className="field"><span>文字位置</span><select value={form.textPosition} onChange={(event: ChangeEvent<HTMLSelectElement>) => setField('textPosition', event.target.value as VisualForm['textPosition'])}><option value="top-left">左上</option><option value="top-center">顶部居中</option><option value="center">画面中央</option><option value="bottom-left">左下</option><option value="bottom-center">底部居中</option></select></label></div><div className="field-row"><label className="field"><span>文字衬底</span><select value={form.textBackdrop} onChange={(event: ChangeEvent<HTMLSelectElement>) => setField('textBackdrop', event.target.value as VisualForm['textBackdrop'])}><option value="none">无衬底</option><option value="shadow">阴影</option><option value="panel">半透明色块</option></select></label><label className="field visual-color-field"><span>文字颜色</span><div><input type="color" value={form.textColor} onChange={(event: ChangeEvent<HTMLInputElement>) => setField('textColor', event.target.value)} /><code>{form.textColor}</code></div></label></div></>}
      {error && <div className="form-error">{error}</div>}
      <Button type="submit" className="generate-button" disabled={!form.topic.trim() || !form.contentPrompt.trim() || !canEdit}>{busy === 'planning' ? <><LoaderCircle className="spin" size={17} />正在设计整组画面…</> : <><WandSparkles size={17} />{project?.items.length ? '重新生成图片规划' : '生成图片规划'}</>}</Button>
      {project && <div className="visual-save-row"><Button type="button" variant="secondary" disabled={!canEdit} onClick={() => void saveProject(true)}><Save size={15} />保存规划</Button>{completed > 0 && <Button type="button" variant="ghost" onClick={() => downloadUrl(`/api/visual-projects/${project.id}/download`)}><Download size={15} />下载全部</Button>}</div>}
    </form>

    <section className="studio-canvas visual-canvas">
      <div className="workflow-ribbon"><div className="active"><Palette size={16} /><span>定义</span></div><ChevronRight size={14} /><div className={project?.items.length ? 'active' : ''}><Layers3 size={16} /><span>规划</span></div><ChevronRight size={14} /><div className={project?.status && ['generating', 'ready', 'partial'].includes(project.status) ? 'active' : ''}><Sparkles size={16} /><span>生图</span></div><div className="progress-track"><i style={{ width: `${project?.status === 'planned' ? 34 : project?.status === 'ready' ? 100 : project?.status === 'generating' || project?.status === 'partial' ? Math.max(40, progress) : 8}%` }} /></div></div>
      {!project?.items.length ? <div className="blank-canvas visual-blank"><div className="visual-stack-glyph"><span /><span /><Image size={30} /></div><h2>先让每张图片都有任务</h2><p>填写左侧提示词、生成方案、图片数量与文字配置。系统会先给出完整画面规划，不会直接开始生图。</p><div className="visual-blank-meta"><span><Camera size={14} />{selectedPreset?.label}</span><span><Layers3 size={14} />{form.imageCount} 张</span><span><Type size={14} />{form.textMode === 'none' ? '无文字' : '可编辑文字'}</span></div></div> : <div className="visual-board">
        <header className="visual-board-head"><div><span className="eyebrow">VISUAL STORYBOARD</span><h2>{project.title}</h2><p>{project.items.length} 张 · {project.width}×{project.height} · {selectedPreset?.label}</p></div><div><Badge tone={statusTone[project.status]}>{statusLabel[project.status]}</Badge>{project.status === 'generating' && <span>{completed}/{project.items.length} 已完成</span>}</div></header>
        {project.status === 'generating' && <div className="visual-generation-progress"><i style={{ width: `${progress}%` }} /><span>{progress}%</span></div>}
        <div className="visual-plan-grid">{project.items.map((item, index) => <article className={`visual-plan-card status-${item.status}`} key={item.id}>
          <div className="visual-card-preview">{item.finalImageUrl ? <img src={item.finalImageUrl} alt={`第 ${index + 1} 张成品`} /> : <div><span>{String(index + 1).padStart(2, '0')}</span>{item.status === 'generating' ? <LoaderCircle className="spin" size={24} /> : <Image size={25} />}</div>}<Badge tone={item.status === 'ready' ? 'green' : item.status === 'failed' ? 'red' : item.status === 'generating' || item.status === 'queued' ? 'amber' : 'neutral'}>{item.role === 'cover' ? '首图' : `内容 ${index}`}</Badge></div>
          <div className="visual-card-body"><div className="visual-card-title"><span>{String(index + 1).padStart(2, '0')}</span><div><strong>{item.purpose}</strong><small>{item.composition}</small></div></div><label><span>画面提示词</span><textarea rows={4} value={item.imagePrompt} disabled={project.status === 'generating'} onChange={(event: ChangeEvent<HTMLTextAreaElement>) => updateItem(item.id, { imagePrompt: event.target.value, status: item.status === 'ready' ? item.status : 'planned' })} /></label>{form.textMode !== 'none' && <label><span>图片文字 <em>{item.overlayText.length}/80</em></span><input maxLength={80} value={item.overlayText} disabled={project.status === 'generating'} onChange={(event: ChangeEvent<HTMLInputElement>) => updateItem(item.id, { overlayText: event.target.value })} placeholder="留空表示这张图不放文字" /></label>}{item.error && <p className="visual-item-error">{item.error}</p>}</div>
          <footer><div><button type="button" title="上移" disabled={!canEdit || index === 0} onClick={() => moveItem(item.id, -1)}><ArrowUp size={14} /></button><button type="button" title="下移" disabled={!canEdit || index === project.items.length - 1} onClick={() => moveItem(item.id, 1)}><ArrowDown size={14} /></button><button type="button" title="复制" disabled={!canEdit || project.items.length >= 9} onClick={() => duplicateItem(item.id)}><Copy size={14} /></button><button type="button" title="删除" disabled={!canEdit || project.items.length <= 1} onClick={() => removeItem(item.id)}><Trash2 size={14} /></button></div><div>{item.finalImageUrl && <><button type="button" title="下载单张" onClick={() => downloadUrl(`/api/visual-projects/${project.id}/items/${item.id}/download`)}><Download size={14} /></button>{form.textMode !== 'none' && <button type="button" title="更新文字排版" disabled={!canEdit} onClick={() => void runItemAction(item, 'render-text')}><Type size={14} /></button>}</>}<button type="button" title={item.finalImageUrl ? '重新生成' : '生成这张'} disabled={!canEdit} onClick={() => void runItemAction(item, 'regenerate')}><RefreshCw size={14} /></button></div></footer>
        </article>)}</div>
        <div className="visual-board-actions"><div><strong>{completed}/{project.items.length}</strong><span>张成品已保存</span></div>{completed > 0 && <Button variant="secondary" onClick={() => downloadUrl(`/api/visual-projects/${project.id}/download`)}><Download size={16} />下载成品 ZIP</Button>}<Button disabled={!canEdit || !project.items.length} onClick={() => void startGeneration()}>{project.status === 'generating' || busy === 'starting' ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}{completed ? '按当前规划重新生成整组' : '确认规划，正式生图'}</Button></div>
      </div>}
    </section>
  </div>;
}
