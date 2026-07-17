import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Article, DatabaseShape, ExpertTrack, SocialFollow, Template, WechatRadarFeed } from '../shared/types.js';

const now = () => new Date().toISOString();

const seedTemplates = (): Template[] => [
  {
    id: 'tpl-editorial',
    name: '编辑部特写',
    category: '深度观点',
    description: '克制的杂志感结构，适合行业观察与人物故事。',
    accent: '#b94b32',
    content: '# {{title}}\n\n> {{summary}}\n\n## 事情从哪里开始\n\n{{content}}\n\n---\n\n**编辑手记**：{{insight}}',
    createdAt: now(),
    updatedAt: now(),
  },
  {
    id: 'tpl-notes',
    name: '种草手记',
    category: '生活方式',
    description: '短段落、强节奏和可收藏清单，适合小红书。',
    accent: '#df7f5b',
    content: '# {{title}}\n\n{{hook}}\n\n## 先说结论\n\n{{content}}\n\n## 可以直接照做的清单\n\n{{checklist}}',
    createdAt: now(),
    updatedAt: now(),
  },
  {
    id: 'tpl-tech',
    name: '技术拆解',
    category: '科技数码',
    description: '先给判断，再拆原理、影响和行动建议。',
    accent: '#33766c',
    content: '# {{title}}\n\n**一句话判断：** {{summary}}\n\n## 发生了什么\n\n{{content}}\n\n## 对普通人的影响\n\n{{impact}}\n\n## 下一步观察\n\n{{next}}',
    createdAt: now(),
    updatedAt: now(),
  },
  {
    id: 'tpl-news',
    name: '热点快评',
    category: '新闻时事',
    description: '适合高时效选题的事实—观点—影响结构。',
    accent: '#d09a2d',
    content: '# {{title}}\n\n{{lead}}\n\n## 核心事实\n\n{{content}}\n\n## 为什么值得关注\n\n{{analysis}}\n\n## 结语\n\n{{ending}}',
    createdAt: now(),
    updatedAt: now(),
  },
];

const seedTracks = (): ExpertTrack[] => [
  { id: 'track-tech', name: '科技数码', description: '解释技术，但不堆参数', audience: '关心趋势的普通读者', tone: '清醒、准确、有判断', prompt: '优先解释技术变化背后的因果关系，用生活化类比降低理解门槛；明确区分事实与推测。', accent: '#33766c' },
  { id: 'track-career', name: '职场成长', description: '具体、可执行的工作方法', audience: '一线职场人与管理者', tone: '坦诚、务实、有同理心', prompt: '避免空泛励志，使用真实工作场景、反例和分步骤建议。', accent: '#496fa8' },
  { id: 'track-health', name: '健康生活', description: '谨慎的生活方式科普', audience: '关注健康的家庭读者', tone: '温和、严谨、不制造焦虑', prompt: '不做诊断，不夸大效果；涉及健康风险时提醒咨询专业人士，并标注证据边界。', accent: '#5b8267' },
  { id: 'track-emotion', name: '情感心理', description: '有温度的关系与自我观察', audience: '城市青年读者', tone: '细腻、克制、有洞察', prompt: '从具体瞬间切入，尊重复杂性，避免简单归因和居高临下的说教。', accent: '#b35d75' },
  { id: 'track-culture', name: '文化历史', description: '把史料写出现场感', audience: '人文兴趣读者', tone: '从容、生动、有余味', prompt: '围绕人物选择与时代张力展开，避免编造史实；用细节制造现场感。', accent: '#9b7041' },
  { id: 'track-business', name: '商业观察', description: '从事件看结构性机会', audience: '创业者与商业从业者', tone: '锋利、简洁、重逻辑', prompt: '先给核心判断，再用数据、利益相关方与反方观点验证；结尾给出可观察指标。', accent: '#6a5d96' },
];

export const seedSocialFollows = (): SocialFollow[] => [
  { id: 'social-bsky-simon', name: 'Simon Willison', type: 'bluesky', handle: 'simonwillison.net', enabled: true },
  { id: 'social-bsky-mollick', name: 'Ethan Mollick', type: 'bluesky', handle: 'emollick.bsky.social', enabled: true },
  { id: 'social-rss-openai', name: 'OpenAI News', type: 'rss', handle: 'openai.com', url: 'https://openai.com/news/rss.xml', enabled: true, official: true },
  { id: 'social-rss-deepmind', name: 'Google DeepMind', type: 'rss', handle: 'deepmind.google', url: 'https://deepmind.google/blog/rss.xml', enabled: true, official: true },
  { id: 'social-rss-huggingface', name: 'Hugging Face', type: 'rss', handle: 'huggingface.co', url: 'https://huggingface.co/blog/feed.xml', enabled: true, official: true },
  { id: 'social-x-openai', name: 'OpenAI', type: 'x', handle: 'OpenAI', enabled: true, official: true },
  { id: 'social-x-anthropic', name: 'Anthropic', type: 'x', handle: 'AnthropicAI', enabled: true, official: true },
  { id: 'social-x-deepmind', name: 'Google DeepMind', type: 'x', handle: 'GoogleDeepMind', enabled: true, official: true },
];

export const seedWechatRadarFeeds = (): WechatRadarFeed[] => {
  const createdAt = now();
  return [
    { id: 'wechat-rss-36kr-articles', name: '36氪 · 文章资讯', url: 'https://36kr.com/feed-article', enabled: false, official: true, connectionStatus: 'unknown', createdAt, updatedAt: createdAt },
    { id: 'wechat-rss-meituan-tech', name: '美团技术团队', url: 'https://tech.meituan.com/feed/', enabled: false, official: true, connectionStatus: 'unknown', createdAt, updatedAt: createdAt },
    { id: 'wechat-rss-infoq-cn', name: 'InfoQ 中文', url: 'https://www.infoq.cn/feed', enabled: false, official: true, connectionStatus: 'unknown', createdAt, updatedAt: createdAt },
    { id: 'wechat-rss-ruanyifeng', name: '阮一峰的网络日志', url: 'https://www.ruanyifeng.com/blog/atom.xml', enabled: false, official: true, connectionStatus: 'unknown', createdAt, updatedAt: createdAt },
    { id: 'wechat-rss-solidot', name: 'Solidot 奇客', url: 'https://www.solidot.org/index.rss', enabled: false, official: true, connectionStatus: 'unknown', createdAt, updatedAt: createdAt },
  ];
};

function seedArticle(): Article {
  const content = `## 内容不是越多越好\n\n真正拖慢创作的，往往不是写得慢，而是每次都从空白页开始。选题散落在聊天记录里，资料躺在十几个标签页，写完后还要重新排版。\n\n一个可靠的内容工作流，应该让每一步都留下可以复用的资产：热点变成选题，选题绑定素材，素材进入初稿，初稿经过编辑后沉淀为模板。\n\n## 把一次创作变成一条流水线\n\n先定义读者和发布渠道，再决定文章结构。研究、撰写、润色和排版不是四个孤立动作，而是一条有上下文的链路。昀光墨流会把这些上下文保存在同一个项目里，让下一篇文章不必重新解释一切。\n\n> AI 最适合承担重复劳动，判断和经验仍然应该留在编辑手里。\n\n## 从今天开始\n\n选一个你最熟悉的主题，放入三篇可靠资料，建立一套自己的写作模板。先让流程稳定，再追求速度。`;
  return {
    id: 'welcome-article', title: '告别空白页：把内容创作变成可复用的系统', topic: '内容创作工作流', summary: '从选题、素材到发布，把一次性的写作动作沉淀为可复用的内容资产。', content,
    status: 'ready', channel: 'wechat', coverUrl: '', tags: ['内容创作', '工作流', 'AI'], wordCount: content.replace(/\s|[#>*-]/g, '').length,
    sourceIds: [], templateId: 'tpl-editorial', trackId: 'track-career', createdAt: now(), updatedAt: now(),
  };
}

export function createDefaultDatabase(): DatabaseShape {
  return {
    articles: [seedArticle()],
    visualProjects: [],
    visualReferences: [],
    wechatRadarArticles: [],
    wechatRadarFeeds: seedWechatRadarFeeds(),
    wechatRadarStarterFeedsSeeded: true,
    templates: seedTemplates(),
    sources: [],
    tracks: seedTracks(),
    jobs: [],
    distributions: [],
    settings: {
      provider: 'demo', imageProvider: 'demo', apiBase: 'https://api.openai.com/v1', apiKey: '', model: 'gpt-4.1-mini', codexModel: '', temperature: 0.7,
      maxTokens: 5000, defaultChannel: 'wechat', defaultWordCount: 1200, autoHumanize: true, publishAccounts: [],
      socialFollows: seedSocialFollows(), xBearerToken: '',
    },
  };
}

export class JsonStore {
  private data: DatabaseShape | null = null;
  private writeQueue: Promise<void> = Promise.resolve();
  readonly filePath: string;

  constructor(dataDirectory = process.env.YUNORA_DATA_DIR || path.join(process.cwd(), 'data')) {
    this.filePath = path.join(dataDirectory, 'yunora.json');
  }

  async init(): Promise<void> {
    await mkdir(path.dirname(this.filePath), { recursive: true });
    try {
      this.data = JSON.parse(await readFile(this.filePath, 'utf8')) as DatabaseShape;
      this.data.visualProjects ||= [];
      this.data.visualReferences ||= [];
      this.data.wechatRadarArticles ||= [];
      this.data.wechatRadarFeeds ||= [];
      if (!this.data.wechatRadarStarterFeedsSeeded) {
        const existingUrls = new Set(this.data.wechatRadarFeeds.map(feed => feed.url));
        this.data.wechatRadarFeeds.push(...seedWechatRadarFeeds().filter(feed => !existingUrls.has(feed.url)));
        this.data.wechatRadarStarterFeedsSeeded = true;
      }
      for (const project of this.data.visualProjects) project.visualReferenceIds ||= [];
      this.data.distributions ||= [];
      this.data.settings.publishAccounts ||= [];
      this.data.settings.socialFollows ||= seedSocialFollows();
      this.data.settings.xBearerToken ||= '';
      this.data.settings.codexModel ||= '';
      this.data.settings.imageProvider ||= this.data.settings.provider === 'codex-cli' ? 'codex-cli' : 'demo';
      for (const account of this.data.settings.publishAccounts) {
        account.publishMode ||= account.platform === 'wechat' ? 'draft' : 'publish';
        account.connectionStatus ||= account.platform === 'webhook' ? 'connected' : 'unknown';
      }
    } catch {
      this.data = createDefaultDatabase();
      await this.persist();
    }
  }

  get snapshot(): DatabaseShape {
    if (!this.data) throw new Error('Store is not initialized');
    return this.data;
  }

  async mutate(mutator: (database: DatabaseShape) => void): Promise<DatabaseShape> {
    mutator(this.snapshot);
    await this.persist();
    return this.snapshot;
  }

  id(): string {
    return randomUUID();
  }

  private async persist(): Promise<void> {
    const payload = JSON.stringify(this.snapshot, null, 2);
    this.writeQueue = this.writeQueue.then(() => writeFile(this.filePath, payload, { encoding: 'utf8', mode: 0o600 }));
    await this.writeQueue;
  }
}
