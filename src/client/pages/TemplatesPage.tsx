import { useEffect, useState, type FormEvent } from 'react';
import { Copy, Edit3, LayoutTemplate, Plus, Trash2 } from 'lucide-react';
import type { Template } from '../../shared/types';
import { api } from '../api';
import MarkdownPreview from '../components/MarkdownPreview';
import { Badge, Button, EmptyState, Loading, Modal, PageIntro } from '../components/ui';
import { useToast } from '../toast';

const emptyTemplate: Omit<Template, 'id' | 'createdAt' | 'updatedAt'> = { name: '', category: '自定义', description: '', accent: '#b94b32', content: '# {{title}}\n\n> {{summary}}\n\n{{content}}' };

export default function TemplatesPage() {
  const [templates, setTemplates] = useState<Template[] | null>(null); const [editing, setEditing] = useState<Template | 'new' | null>(null); const { show } = useToast();
  const load = () => api<Template[]>('/api/templates').then(setTemplates); useEffect(() => { void load(); }, []);
  const duplicate = async (template: Template) => { await api<Template>('/api/templates', { method: 'POST', body: JSON.stringify({ ...template, name: `${template.name} 副本` }) }); show('模板副本已创建'); load(); };
  const remove = async (template: Template) => { if (!window.confirm(`删除模板“${template.name}”？`)) return; await api<void>(`/api/templates/${template.id}`, { method: 'DELETE' }); show('模板已删除'); load(); };
  return <div className="page templates-page"><PageIntro eyebrow="DESIGN / TEMPLATE SYSTEM" title="让排版成为品牌的一部分。" description="建立自己的内容结构与视觉节奏，在不同平台保持一致表达。" actions={<Button onClick={() => setEditing('new')}><Plus size={16} />新建模板</Button>} />
    {!templates ? <Loading /> : templates.length === 0 ? <EmptyState title="还没有模板" description="创建一个包含标题、摘要和正文占位符的模板。" /> : <div className="template-grid">{templates.map((template, index) => <article className="template-card" key={template.id} style={{ '--template-accent': template.accent, '--delay': `${index * 50}ms` } as React.CSSProperties}><div className="template-swatch"><span>墨</span><div><i /><i /><i /></div><b>{template.category}</b></div><div className="template-info"><div><Badge>{template.category}</Badge><span>{template.content.length} 字符</span></div><h2>{template.name}</h2><p>{template.description || '自定义内容排版模板'}</p><footer><button onClick={() => setEditing(template)}><Edit3 size={14} />编辑</button><button onClick={() => void duplicate(template)}><Copy size={14} />复制</button><button onClick={() => void remove(template)}><Trash2 size={14} /></button></footer></div></article>)}</div>}
    {editing && <TemplateModal template={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); show('模板已保存'); load(); }} />}
  </div>;
}

function TemplateModal({ template, onClose, onSaved }: { template: Template | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState(template ? { name: template.name, category: template.category, description: template.description, accent: template.accent, content: template.content } : emptyTemplate); const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); setSaving(true); try { await api<Template>(template ? `/api/templates/${template.id}` : '/api/templates', { method: template ? 'PUT' : 'POST', body: JSON.stringify(form) }); onSaved(); } finally { setSaving(false); } };
  return <Modal title={template ? '编辑模板' : '新建模板'} onClose={onClose} wide><form onSubmit={submit} className="template-editor"><section><div className="field-row"><label className="field"><span>模板名称</span><input required value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label><label className="field"><span>分类</span><input required value={form.category} onChange={event => setForm({ ...form, category: event.target.value })} /></label></div><label className="field"><span>说明</span><input value={form.description} onChange={event => setForm({ ...form, description: event.target.value })} /></label><label className="field color-field"><span>强调色</span><div><input type="color" value={form.accent} onChange={event => setForm({ ...form, accent: event.target.value })} /><code>{form.accent}</code></div></label><label className="field"><span>模板内容 <em>支持 Markdown 与占位符</em></span><textarea className="template-code" rows={14} value={form.content} onChange={event => setForm({ ...form, content: event.target.value })} /></label><div className="token-hints"><span>{'{{title}}'}</span><span>{'{{summary}}'}</span><span>{'{{content}}'}</span><span>{'{{insight}}'}</span></div></section><section className="template-live-preview"><header><LayoutTemplate size={17} />实时预览</header><MarkdownPreview title="一篇好文章的标题" content={form.content.replace(/{{title}}/g, '一篇好文章的标题').replace(/{{summary}}/g, '这里是一段帮助读者快速理解文章价值的摘要。').replace(/{{content}}/g, '真正有价值的内容，不只是提供信息，还要帮助读者建立新的判断。\n\n## 一个清楚的小标题\n\n从具体问题出发，写出事实、经验和自己的观察。').replace(/{{\w+}}/g, '补充内容')} accent={form.accent} /></section><footer className="modal-actions"><Button type="button" variant="secondary" onClick={onClose}>取消</Button><Button type="submit" disabled={saving}>{saving ? '保存中…' : '保存模板'}</Button></footer></form></Modal>;
}
