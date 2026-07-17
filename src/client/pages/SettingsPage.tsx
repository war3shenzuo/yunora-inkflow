import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AtSign, BookMarked, Bot, CheckCircle2, Eye, EyeOff, Globe2, Image, KeyRound, Link2, Plus, Radio, RefreshCw, Rss, Save, Send, ShieldCheck, Trash2, Webhook } from 'lucide-react';
import type { AppSettings, CodexCliStatus, Platform, PublishAccount, SocialFollow, SocialSourceType } from '../../shared/types';
import { api } from '../api';
import WechatRadarManager from '../components/WechatRadarManager';
import { Badge, Button, Loading, Modal, PageIntro } from '../components/ui';
import { useToast } from '../toast';

type PublicSettings = AppSettings & { hasApiKey: boolean; hasXBearerToken: boolean };
type ConnectionResult = { status: 'connected' | 'login_required' | 'error'; message: string };
type SocialConnectionResult = { status: 'connected' | 'error'; message: string; itemCount: number };
const presets = [
  { name: 'OpenAI', base: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  { name: 'OpenRouter', base: 'https://openrouter.ai/api/v1', model: 'openai/gpt-4.1-mini' },
  { name: 'DeepSeek', base: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
  { name: '通义千问', base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', model: 'qwen-plus' },
  { name: '硅基流动', base: 'https://api.siliconflow.cn/v1', model: 'deepseek-ai/DeepSeek-V3' },
  { name: '本地 Ollama', base: 'http://localhost:11434/v1', model: 'qwen3:8b' },
];
const platformName: Record<string, string> = { wechat: '微信公众号', toutiao: '头条号', xiaohongshu: '小红书', webhook: 'Webhook', baijiahao: '百家号', weibo: '微博' };
const platformAvatar: Record<string, string> = { wechat: '微', toutiao: '头', xiaohongshu: '红', webhook: '钩' };
const socialTypeName: Record<SocialSourceType, string> = { bluesky: 'Bluesky', mastodon: 'Mastodon', rss: 'RSS / Atom', x: 'X / Twitter' };
const socialTypeAvatar: Record<SocialSourceType, string> = { bluesky: '蓝', mastodon: '象', rss: '源', x: 'X' };

export default function SettingsPage() {
  const [settings, setSettings] = useState<PublicSettings | null>(null);
  const [showKey, setShowKey] = useState(false);
  const [showXToken, setShowXToken] = useState(false);
  const [testing, setTesting] = useState(false);
  const [codexStatus, setCodexStatus] = useState<CodexCliStatus | null>(null);
  const [checkingCodex, setCheckingCodex] = useState(false);
  const [busyAccount, setBusyAccount] = useState('');
  const [accountModal, setAccountModal] = useState(false);
  const [socialModal, setSocialModal] = useState(false);
  const [wechatRadarModal, setWechatRadarModal] = useState(false);
  const [busySource, setBusySource] = useState('');
  const { show } = useToast();
  const load = useCallback(() => api<PublicSettings>('/api/settings').then(setSettings), []);
  const loadCodexStatus = useCallback(async () => {
    setCheckingCodex(true);
    try { setCodexStatus(await api<CodexCliStatus>('/api/codex-cli/status')); }
    finally { setCheckingCodex(false); }
  }, []);
  useEffect(() => { void load(); void loadCodexStatus(); }, [load, loadCodexStatus]);
  if (!settings) return <Loading label="正在读取本地设置" />;

  const update = <K extends keyof PublicSettings>(key: K, value: PublicSettings[K]) => setSettings(current => current ? { ...current, [key]: value } : current);
  const saveSettings = async (next: PublicSettings = settings) => {
    const saved = await api<PublicSettings>('/api/settings', { method: 'PUT', body: JSON.stringify(next) });
    setSettings(saved);
    await loadCodexStatus();
    return saved;
  };
  const save = async () => { await saveSettings(); show('设置已保存'); };
  const test = async () => { setTesting(true); try { const result = await api<{ message: string }>('/api/settings/test', { method: 'POST', body: JSON.stringify(settings) }); show(result.message); } catch (error) { show(error instanceof Error ? error.message : '连接失败', 'error'); } finally { setTesting(false); await loadCodexStatus(); } };
  const addAccount = async (account: PublishAccount) => {
    await saveSettings({ ...settings, publishAccounts: [...settings.publishAccounts, account] });
    setAccountModal(false); show('发布账号已保存');
  };
  const removeAccount = async (account: PublishAccount) => {
    if (!window.confirm(`确定移除“${account.name}”吗？`)) return;
    await saveSettings({ ...settings, publishAccounts: settings.publishAccounts.filter(item => item.id !== account.id) });
    show('账号已移除');
  };
  const accountAction = async (account: PublishAccount, action: 'connect' | 'check') => {
    setBusyAccount(`${account.id}:${action}`);
    try {
      const result = await api<ConnectionResult>(`/api/publish-accounts/${account.id}/${action}`, { method: 'POST' });
      show(result.message, result.status === 'error' ? 'error' : 'success');
      await load();
    } catch (error) { show(error instanceof Error ? error.message : '账号连接失败', 'error'); }
    finally { setBusyAccount(''); }
  };
  const addSocialFollow = async (follow: SocialFollow) => {
    await saveSettings({ ...settings, socialFollows: [...settings.socialFollows, follow] });
    setSocialModal(false); show('关注源已添加');
  };
  const removeSocialFollow = async (follow: SocialFollow) => {
    if (!window.confirm(`确定移除“${follow.name}”吗？`)) return;
    await saveSettings({ ...settings, socialFollows: settings.socialFollows.filter(item => item.id !== follow.id) });
    show('关注源已移除');
  };
  const toggleSocialFollow = (follow: SocialFollow) => update('socialFollows', settings.socialFollows.map(item => item.id === follow.id ? { ...item, enabled: !item.enabled } : item));
  const checkSocialSource = async (follow: SocialFollow) => {
    setBusySource(follow.id);
    try {
      await saveSettings();
      const result = await api<SocialConnectionResult>(`/api/social-follows/${follow.id}/check`, { method: 'POST' });
      show(result.message, result.status === 'connected' ? 'success' : 'error');
      await load();
    } catch (error) { show(error instanceof Error ? error.message : '关注源检测失败', 'error'); }
    finally { setBusySource(''); }
  };

  const codexSelected = settings.provider === 'codex-cli' || settings.imageProvider === 'codex-cli';
  const codexReady = Boolean(codexStatus?.available && codexStatus.authenticated);
  const modelPanel = <section className="settings-panel model-settings-panel" id="model">
    <header><div className="settings-icon"><Bot size={20} /></div><div><span className="eyebrow">MODEL ROUTING</span><h2>模型配置</h2><p>分别选择文本和图片引擎，其他参数需要时再展开。</p></div></header>
    <div className="settings-body model-settings-body">
      <div className="model-route-list">
        <article className="model-route-block">
          <div className="model-route-row"><div className="model-route-title"><Bot size={18} /><div><strong>文本模型</strong><span>文章、图片规划、提示词与文案</span></div></div><div className="model-route-control"><select aria-label="文本模型" value={settings.provider} onChange={event => update('provider', event.target.value as AppSettings['provider'])}><option value="demo">演示引擎</option><option value="codex-cli">本机 Codex</option><option value="openai-compatible">API 模型</option></select><Button variant="ghost" onClick={() => void test()} disabled={testing}>{testing ? '测试中' : '测试'}</Button></div></div>
          {settings.provider === 'openai-compatible' && <details className="model-advanced"><summary>API 连接参数 <span>{settings.model || '未设置模型'}</span></summary><div className="model-advanced-content"><div className="preset-row">{presets.map(preset => <button type="button" key={preset.name} onClick={() => setSettings({ ...settings, apiBase: preset.base, model: preset.model })}>{preset.name}</button>)}</div><label className="field"><span>API Base URL</span><input value={settings.apiBase} onChange={event => update('apiBase', event.target.value)} placeholder="https://api.deepseek.com/v1" /></label><div className="field-row"><label className="field"><span>模型名称</span><input value={settings.model} onChange={event => update('model', event.target.value)} /></label><label className="field secret-field"><span>API Key {settings.hasApiKey && <Badge tone="green">已保存</Badge>}</span><div><KeyRound size={15} /><input type={showKey ? 'text' : 'password'} value={settings.apiKey} onChange={event => update('apiKey', event.target.value)} placeholder="sk-..." /><button type="button" onClick={() => setShowKey(value => !value)}>{showKey ? <EyeOff size={15} /> : <Eye size={15} />}</button></div></label></div><div className="range-row"><label><span>创造性 <b>{settings.temperature.toFixed(1)}</b></span><input type="range" min="0" max="1.5" step="0.1" value={settings.temperature} onChange={event => update('temperature', Number(event.target.value))} /></label><label className="field"><span>最大输出 Tokens</span><input type="number" min="256" max="32000" value={settings.maxTokens} onChange={event => update('maxTokens', Number(event.target.value))} /></label></div></div></details>}
          {settings.provider === 'codex-cli' && <details className="model-advanced"><summary>Codex 文本参数 <span>{settings.codexModel || '使用默认模型'}</span></summary><div className="model-advanced-content"><label className="field"><span>Codex 模型（可选）</span><input value={settings.codexModel} onChange={event => update('codexModel', event.target.value)} placeholder="留空使用默认模型" /></label></div></details>}
        </article>
        <article className="model-route-block"><div className="model-route-row"><div className="model-route-title"><Image size={18} /><div><strong>图片模型</strong><span>封面、整组生图与单张重绘</span></div></div><div className="model-route-control"><select aria-label="图片模型" value={settings.imageProvider} onChange={event => update('imageProvider', event.target.value as AppSettings['imageProvider'])}><option value="demo">演示图片</option><option value="codex-cli">Codex ImageGen</option></select>{settings.imageProvider === 'codex-cli' && <Button variant="ghost" onClick={() => void loadCodexStatus()} disabled={checkingCodex}><RefreshCw className={checkingCodex ? 'spin' : ''} size={14} />检测</Button>}</div></div></article>
      </div>
      {codexSelected && <div className={`codex-runtime-line ${codexReady ? 'is-ready' : 'is-error'}`}><div><Bot size={17} /><span><strong>{checkingCodex ? '正在检测 Codex' : codexReady ? 'Codex 已连接' : 'Codex 未连接'}</strong><small>{codexReady ? `${codexStatus?.version || '运行时可用'} · ${settings.imageProvider === 'codex-cli' ? 'gpt-image-2 生图已启用' : '仅用于文本'}` : codexStatus?.message || '请检查本机登录状态'}</small></span></div><Badge tone={codexReady ? 'green' : 'red'}>{codexReady ? '可用' : '需检查'}</Badge></div>}
      <p className="model-routing-note"><CheckCircle2 size={15} />图片规划走文本模型，确认规划后才会调用图片模型。</p>
    </div>
  </section>;

  return <div className="page settings-page"><PageIntro eyebrow="SYSTEM / CONTROL ROOM" title="一次连接，持续分发。" description="模型密钥与平台登录会话只保存在本机；头条和小红书首次登录后可由后台自动发布。" actions={<Button onClick={() => void save()}><Save size={16} />保存全部设置</Button>} />
    <div className="settings-layout"><nav className="settings-index"><a href="#model"><Bot size={16} />模型配置</a><a href="#defaults"><Radio size={16} />创作默认值</a><a href="#wechat-radar"><BookMarked size={16} />公众号热文</a><a href="#social"><Rss size={16} />科技社交关注</a><a href="#publish"><Send size={16} />发布账号</a><div><ShieldCheck size={18} /><strong>本地安全说明</strong><p>API Key、Token、AppSecret 和平台登录会话均由本机服务保存。请勿共享 data 目录。</p></div></nav><div className="settings-panels">
      {modelPanel}
      <section className="settings-panel" id="defaults"><header><div className="settings-icon"><Radio size={20} /></div><div><span className="eyebrow">WRITING DEFAULTS</span><h2>创作默认值</h2><p>批量任务与新建流程会使用这些参数。</p></div></header><div className="settings-body"><div className="field-row"><label className="field"><span>默认发布渠道</span><select value={settings.defaultChannel} onChange={event => update('defaultChannel', event.target.value as Platform)}><option value="wechat">微信公众号</option><option value="xiaohongshu">小红书</option><option value="toutiao">今日头条</option></select></label><label className="field"><span>默认文章字数</span><input type="number" min="300" max="5000" step="100" value={settings.defaultWordCount} onChange={event => update('defaultWordCount', Number(event.target.value))} /></label></div><label className="toggle-field full"><input type="checkbox" checked={settings.autoHumanize} onChange={event => update('autoHumanize', event.target.checked)} /><span><b>批量任务自动自然化</b><small>生成后增加一轮编辑，减少机械句式和模板感。</small></span></label></div></section>
      <section className="settings-panel" id="wechat-radar"><header><div className="settings-icon"><BookMarked size={20} /></div><div><span className="eyebrow">WECHAT RADAR SOURCES</span><h2>公众号热文</h2><p>集中管理人工收录文章与公开 RSS 来源；热点雷达只负责浏览和创作。</p></div><Button variant="secondary" onClick={() => setWechatRadarModal(true)}><Plus size={15} />收录与来源</Button></header><div className="settings-body">
        <div className="social-source-summary"><div><ShieldCheck size={18} /><span><strong>零客户端抓取</strong><small>不读取微信客户端、Cookie、登录态或公众号页面</small></span></div><div><Rss size={18} /><span><strong>免费来源</strong><small>手动收录与公开 RSS 均无需 API Key</small></span></div></div>
        <div className="form-note">已内置 36氪、美团技术团队、InfoQ 中文、阮一峰网络日志和 Solidot 五个免费公开源，默认暂停。进入“收录与来源 → RSS 来源”检测并按需启用；热点雷达会在刷新时读取最新配置。</div>
      </div></section>
      <section className="settings-panel" id="social"><header><div className="settings-icon"><Rss size={20} /></div><div><span className="eyebrow">SOCIAL INTELLIGENCE</span><h2>科技社交关注</h2><p>集中追踪 AI 公司官号、科技大 V、Bluesky、Mastodon 与 RSS。</p></div><Button variant="secondary" onClick={() => setSocialModal(true)}><Plus size={15} />新增关注</Button></header><div className="settings-body">
        <div className="social-source-summary"><div><Globe2 size={18} /><span><strong>免费源优先</strong><small>Bluesky、Mastodon 和 RSS 无需密钥</small></span></div><div><AtSign size={18} /><span><strong>X 按量计费</strong><small>设置 Token 后才会请求 X API，结果缓存 10 分钟</small></span></div></div>
        <label className="field secret-field"><span>X API Bearer Token（可选） {settings.hasXBearerToken && <Badge tone="green">已保存</Badge>}</span><div><KeyRound size={15} /><input type={showXToken ? 'text' : 'password'} value={settings.xBearerToken} onChange={event => update('xBearerToken', event.target.value)} placeholder="AAAAAAAA..." /><button type="button" onClick={() => setShowXToken(value => !value)}>{showXToken ? <EyeOff size={15} /> : <Eye size={15} />}</button></div><small>只在本机保存。没有 Token 时会跳过 X，其他免费关注源照常更新。</small></label>
        {settings.socialFollows.length ? <div className="publish-account-list social-follow-list">{settings.socialFollows.map(follow => <article key={follow.id} className={!follow.enabled ? 'is-disabled' : ''}><div className={`account-avatar social-${follow.type}`}>{socialTypeAvatar[follow.type]}</div><div className="account-info"><strong>{follow.name} {follow.official && <em>官方</em>}</strong><span>{socialTypeName[follow.type]} · {follow.type === 'rss' ? follow.url : `@${follow.handle.replace(/^@/, '')}`}</span><small>{follow.connectionMessage || (follow.type === 'x' && !settings.hasXBearerToken ? '等待配置 X Token' : '尚未检测连接')}</small></div><Badge tone={follow.connectionStatus === 'connected' ? 'green' : follow.connectionStatus === 'error' ? 'red' : follow.enabled ? 'neutral' : 'amber'}>{follow.connectionStatus === 'connected' ? '正常' : follow.connectionStatus === 'error' ? '异常' : follow.enabled ? '已关注' : '已暂停'}</Badge><div className="account-row-actions"><label className="mini-switch" title={follow.enabled ? '暂停关注' : '启用关注'}><input type="checkbox" checked={follow.enabled} onChange={() => toggleSocialFollow(follow)} /><span /></label><Button variant="ghost" onClick={() => void checkSocialSource(follow)} disabled={Boolean(busySource)}><RefreshCw className={busySource === follow.id ? 'spin' : ''} size={14} />{busySource === follow.id ? '检测中' : '检测'}</Button><button className="remove-account" onClick={() => void removeSocialFollow(follow)} title="移除"><Trash2 size={15} /></button></div></article>)}</div> : <div className="settings-empty"><Rss size={24} /><div><strong>还没有科技关注源</strong><p>添加一个 Bluesky、Mastodon、RSS 或 X 账号即可开始追踪。</p></div></div>}
      </div></section>
      <section className="settings-panel" id="publish"><header><div className="settings-icon"><Webhook size={20} /></div><div><span className="eyebrow">PUBLISH CHANNELS</span><h2>统一分发账号</h2><p>公众号走官方 API；头条和小红书复用安全隔离的浏览器登录会话。</p></div><Button variant="secondary" onClick={() => setAccountModal(true)}><Plus size={15} />添加账号</Button></header><div className="settings-body">{settings.publishAccounts.length ? <div className="publish-account-list">{settings.publishAccounts.map(account => {
        const status = account.connectionStatus || 'unknown'; const browserAccount = ['toutiao', 'xiaohongshu'].includes(account.platform);
        return <article key={account.id}><div className={`account-avatar platform-${account.platform}`}>{platformAvatar[account.platform] || '发'}</div><div className="account-info"><strong>{account.name}</strong><span>{platformName[account.platform]} · {account.publishMode === 'draft' ? '保存草稿' : '直接发布'}</span><small>{account.connectionMessage || (browserAccount ? '尚未检测登录' : '尚未检测连接')}</small></div><Badge tone={status === 'connected' ? 'green' : status === 'error' ? 'red' : status === 'login_required' ? 'amber' : 'neutral'}>{status === 'connected' ? '已连接' : status === 'login_required' ? '需登录' : status === 'error' ? '异常' : '待检测'}</Badge><div className="account-row-actions">{browserAccount && <Button variant="ghost" onClick={() => void accountAction(account, 'connect')} disabled={Boolean(busyAccount)}><Link2 size={14} />{busyAccount === `${account.id}:connect` ? '正在打开' : '登录'}</Button>}<Button variant="ghost" onClick={() => void accountAction(account, 'check')} disabled={Boolean(busyAccount)}><RefreshCw size={14} />{busyAccount === `${account.id}:check` ? '检测中' : '检测'}</Button><button className="remove-account" onClick={() => void removeAccount(account)} title="移除"><Trash2 size={15} /></button></div></article>;
      })}</div> : <div className="settings-empty"><Webhook size={24} /><div><strong>还没有发布账号</strong><p>添加公众号、头条号或小红书账号，随后即可一键多平台分发。</p></div></div>}</div></section>
    </div></div>
    {accountModal && <AccountModal onClose={() => setAccountModal(false)} onSave={account => void addAccount(account)} />}
    {socialModal && <SocialFollowModal onClose={() => setSocialModal(false)} onSave={follow => void addSocialFollow(follow)} />}
    {wechatRadarModal && <WechatRadarManager onClose={() => setWechatRadarModal(false)} />}
  </div>;
}

function AccountModal({ onClose, onSave }: { onClose: () => void; onSave: (account: PublishAccount) => void }) {
  const [platform, setPlatform] = useState<'wechat' | 'toutiao' | 'xiaohongshu' | 'webhook'>('wechat');
  const [name, setName] = useState(''); const [appId, setAppId] = useState(''); const [appSecret, setAppSecret] = useState(''); const [author, setAuthor] = useState(''); const [webhookUrl, setWebhookUrl] = useState(''); const [publishMode, setPublishMode] = useState<'draft' | 'publish'>('publish');
  const submit = (event: FormEvent<HTMLFormElement>) => { event.preventDefault(); onSave({ id: crypto.randomUUID(), name, platform, enabled: true, appId, appSecret, author, webhookUrl, publishMode, connectionStatus: platform === 'webhook' ? 'connected' : 'unknown' }); };
  return <Modal title="添加发布账号" onClose={onClose}><form className="stack-form" onSubmit={submit}><div className="segmented-control platform-tabs"><button type="button" className={platform === 'wechat' ? 'active' : ''} onClick={() => setPlatform('wechat')}>公众号</button><button type="button" className={platform === 'toutiao' ? 'active' : ''} onClick={() => setPlatform('toutiao')}>头条号</button><button type="button" className={platform === 'xiaohongshu' ? 'active' : ''} onClick={() => setPlatform('xiaohongshu')}>小红书</button><button type="button" className={platform === 'webhook' ? 'active' : ''} onClick={() => setPlatform('webhook')}>Webhook</button></div><label className="field"><span>账号名称</span><input required value={name} onChange={event => setName(event.target.value)} placeholder="例如：品牌主账号" /></label>{platform === 'wechat' ? <><label className="field"><span>AppID</span><input required value={appId} onChange={event => setAppId(event.target.value)} /></label><label className="field"><span>AppSecret</span><input required type="password" value={appSecret} onChange={event => setAppSecret(event.target.value)} /></label><label className="field"><span>默认作者</span><input value={author} onChange={event => setAuthor(event.target.value)} /></label></> : platform === 'webhook' ? <label className="field"><span>Webhook URL</span><input required type="url" value={webhookUrl} onChange={event => setWebhookUrl(event.target.value)} placeholder="https://your-automation.example/webhook" /></label> : <div className="browser-connect-note"><Link2 size={20} /><div><strong>保存后完成一次登录</strong><p>系统会打开独立的 {platformName[platform]} 登录窗口。登录凭据只保存在本机浏览器会话中，昀光墨流不会记录账号密码。</p></div></div>}{platform !== 'webhook' && <label className="toggle-field full"><input type="checkbox" checked={publishMode === 'publish'} onChange={event => setPublishMode(event.target.checked ? 'publish' : 'draft')} /><span><b>审核通过后直接公开</b><small>关闭时只保存到平台草稿箱，不对外发布。</small></span></label>}<div className="form-note">{platform === 'wechat' ? '公众号直发需要素材、草稿箱和发布接口权限，并需提供公开可访问的文章封面。' : platform === 'webhook' ? '发布时 POST 完整文章 JSON，可连接 n8n、Make 或自建流程。' : '平台登录过期或触发验证码时，任务会停止并提示重新登录，不会重复提交。'}</div><div className="modal-actions"><Button type="button" variant="secondary" onClick={onClose}>取消</Button><Button type="submit">保存账号</Button></div></form></Modal>;
}

function SocialFollowModal({ onClose, onSave }: { onClose: () => void; onSave: (follow: SocialFollow) => void }) {
  const [type, setType] = useState<SocialSourceType>('bluesky');
  const [name, setName] = useState('');
  const [handle, setHandle] = useState('');
  const [url, setUrl] = useState('');
  const [official, setOfficial] = useState(false);
  const placeholders: Record<Exclude<SocialSourceType, 'rss'>, string> = {
    bluesky: '例如：simonwillison.net',
    mastodon: '例如：gargron@mastodon.social',
    x: '例如：OpenAI（无需输入 @）',
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const rssHandle = type === 'rss' ? new URL(url).hostname : handle.trim().replace(/^@/, '');
    onSave({ id: crypto.randomUUID(), name: name.trim(), type, handle: rssHandle, url: type === 'rss' ? url.trim() : undefined, enabled: true, official, connectionStatus: 'unknown' });
  };
  return <Modal title="新增科技关注源" onClose={onClose}><form className="stack-form" onSubmit={submit}>
    <div className="segmented-control platform-tabs social-type-tabs"><button type="button" className={type === 'bluesky' ? 'active' : ''} onClick={() => setType('bluesky')}>Bluesky</button><button type="button" className={type === 'mastodon' ? 'active' : ''} onClick={() => setType('mastodon')}>Mastodon</button><button type="button" className={type === 'rss' ? 'active' : ''} onClick={() => setType('rss')}>RSS</button><button type="button" className={type === 'x' ? 'active' : ''} onClick={() => setType('x')}>X / Twitter</button></div>
    <label className="field"><span>显示名称</span><input required maxLength={100} value={name} onChange={event => setName(event.target.value)} placeholder="例如：OpenAI 官方新闻" /></label>
    {type === 'rss' ? <label className="field"><span>RSS / Atom 地址</span><input required type="url" value={url} onChange={event => setUrl(event.target.value)} placeholder="https://example.com/feed.xml" /></label> : <label className="field"><span>{type === 'mastodon' ? '完整账号' : '账号 Handle'}</span><input required value={handle} onChange={event => setHandle(event.target.value)} placeholder={placeholders[type]} /></label>}
    <label className="toggle-field full"><input type="checkbox" checked={official} onChange={event => setOfficial(event.target.checked)} /><span><b>这是官方账号</b><small>在热点雷达中显示“官方”标记，方便区分消息来源。</small></span></label>
    <div className="form-note">{type === 'x' ? 'X API 目前按量计费；保存 Bearer Token 后才会读取此账号。' : type === 'rss' ? '支持标准 RSS 2.0 与 Atom，适合 AI 公司博客、科技媒体和个人博客。' : `${socialTypeName[type]} 的公开动态可直接读取，不需要账号密码。`}</div>
    <div className="modal-actions"><Button type="button" variant="secondary" onClick={onClose}>取消</Button><Button type="submit">保存关注源</Button></div>
  </form></Modal>;
}
