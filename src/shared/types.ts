export type ArticleStatus = 'draft' | 'ready' | 'published' | 'partial' | 'failed';
export type Platform = 'wechat' | 'xiaohongshu' | 'toutiao' | 'baijiahao' | 'weibo' | 'webhook';
export type AccountConnectionStatus = 'unknown' | 'connected' | 'login_required' | 'error';
export type PublishOutcome = 'draft' | 'submitted' | 'published' | 'failed' | 'login_required';
export type CoverStyle = 'editorial' | 'technology' | 'warm' | 'minimal';
export type CoverAspect = 'landscape' | 'wechat' | 'portrait' | 'square';
export type SocialSourceType = 'bluesky' | 'mastodon' | 'rss' | 'x';
export type VisualPreset = 'photography' | 'illustration' | 'brand';
export type VisualTextMode = 'none' | 'cover-only' | 'ai-copy' | 'custom';
export type VisualTextPosition = 'top-left' | 'top-center' | 'center' | 'bottom-left' | 'bottom-center';
export type VisualTextBackdrop = 'none' | 'shadow' | 'panel';
export type VisualTypography = 'modern' | 'editorial' | 'bold';
export type VisualProjectStatus = 'draft' | 'planned' | 'generating' | 'ready' | 'partial' | 'failed';
export type VisualItemStatus = 'planned' | 'queued' | 'generating' | 'ready' | 'failed';
export type TextModelProvider = 'demo' | 'openai-compatible' | 'codex-cli';
export type ImageModelProvider = 'demo' | 'codex-cli';

export interface Article {
  id: string;
  title: string;
  topic: string;
  summary: string;
  content: string;
  status: ArticleStatus;
  channel: Platform;
  coverUrl: string;
  tags: string[];
  wordCount: number;
  sourceIds: string[];
  templateId?: string;
  trackId?: string;
  createdAt: string;
  updatedAt: string;
  publishedAt?: string;
  publishMessage?: string;
}

export interface Template {
  id: string;
  name: string;
  category: string;
  description: string;
  accent: string;
  content: string;
  createdAt: string;
  updatedAt: string;
}

export interface Source {
  id: string;
  title: string;
  type: 'text' | 'url' | 'file';
  url?: string;
  content: string;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface ExpertTrack {
  id: string;
  name: string;
  description: string;
  audience: string;
  tone: string;
  prompt: string;
  accent: string;
}

export interface PublishAccount {
  id: string;
  name: string;
  platform: Platform;
  enabled: boolean;
  webhookUrl?: string;
  appId?: string;
  appSecret?: string;
  author?: string;
  publishMode?: 'draft' | 'publish';
  connectionStatus?: AccountConnectionStatus;
  connectionMessage?: string;
  connectionCheckedAt?: string;
}

export interface SocialFollow {
  id: string;
  name: string;
  type: SocialSourceType;
  handle: string;
  url?: string;
  enabled: boolean;
  official?: boolean;
  connectionStatus?: 'unknown' | 'connected' | 'error';
  connectionMessage?: string;
  connectionCheckedAt?: string;
}

export interface XEmbedProfile {
  id: string;
  name: string;
  handle: string;
  official: boolean;
  url: string;
}

export interface WechatRadarArticle {
  id: string;
  title: string;
  accountName: string;
  url: string;
  excerpt?: string;
  publishedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface WechatRadarFeed {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  official?: boolean;
  connectionStatus?: 'unknown' | 'connected' | 'error';
  connectionMessage?: string;
  connectionCheckedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface WechatRadarConfig {
  articles: WechatRadarArticle[];
  feeds: WechatRadarFeed[];
}

export interface DistributionTarget {
  accountId: string;
  accountName: string;
  platform: Platform;
  status: 'pending' | 'running' | PublishOutcome;
  message: string;
  externalId?: string;
  artifactUrl?: string;
  startedAt?: string;
  completedAt?: string;
}

export interface DistributionTask {
  id: string;
  articleId: string;
  articleTitle: string;
  status: 'pending' | 'running' | 'completed' | 'partial' | 'failed';
  targets: DistributionTarget[];
  createdAt: string;
  updatedAt: string;
  completedAt?: string;
}

export interface AppSettings {
  provider: TextModelProvider;
  imageProvider: ImageModelProvider;
  apiBase: string;
  apiKey: string;
  model: string;
  codexModel: string;
  temperature: number;
  maxTokens: number;
  defaultChannel: Platform;
  defaultWordCount: number;
  autoHumanize: boolean;
  publishAccounts: PublishAccount[];
  socialFollows: SocialFollow[];
  xBearerToken: string;
}

export interface CodexCliStatus {
  enabled: boolean;
  available: boolean;
  authenticated: boolean;
  transport: 'sdk' | 'cli';
  executable: string;
  version?: string;
  checkedAt: string;
  message: string;
  authMessage?: string;
  lastRunAt?: string;
  lastRunOk?: boolean;
  lastRunMessage?: string;
  imageGeneration: {
    enabled: boolean;
    available: boolean;
    model: 'gpt-image-2';
    message: string;
    lastRunAt?: string;
    lastRunOk?: boolean;
    lastRunMessage?: string;
  };
}

export interface GeneratedCover {
  url: string;
  filename: string;
  model: 'gpt-image-2';
  prompt: string;
  style: CoverStyle;
  aspect: CoverAspect;
  width: number;
  height: number;
  generatedAt: string;
}

export interface GeneratedVisualImage {
  sourceUrl: string;
  finalUrl: string;
  model: 'gpt-image-2' | 'demo';
  prompt: string;
  width: number;
  height: number;
  generatedAt: string;
}

export interface VisualProjectItem {
  id: string;
  order: number;
  role: 'cover' | 'content';
  purpose: string;
  imagePrompt: string;
  composition: string;
  overlayText: string;
  continuity: string;
  status: VisualItemStatus;
  sourceImageUrl?: string;
  finalImageUrl?: string;
  error?: string;
  versions: Array<{ url: string; createdAt: string }>;
}

export interface VisualProject {
  id: string;
  title: string;
  topic: string;
  contentPrompt: string;
  visualPrompt: string;
  visualReferenceIds: string[];
  negativePrompt: string;
  preset: VisualPreset;
  imageCount: number;
  width: number;
  height: number;
  textMode: VisualTextMode;
  textPosition: VisualTextPosition;
  textBackdrop: VisualTextBackdrop;
  typography: VisualTypography;
  textColor: string;
  status: VisualProjectStatus;
  items: VisualProjectItem[];
  createdAt: string;
  updatedAt: string;
}

export interface VisualReference {
  id: string;
  title: string;
  prompt: string;
  imageUrl: string;
  tags: string[];
  preset: VisualPreset;
  source: 'manual' | 'generated';
  createdAt: string;
  updatedAt: string;
}

export interface VisualReferencePromptSuggestion {
  title: string;
  prompt: string;
  tags: string[];
}

export interface VisualProjectInput {
  title?: string;
  topic: string;
  contentPrompt: string;
  visualPrompt?: string;
  visualReferenceIds?: string[];
  negativePrompt?: string;
  preset: VisualPreset;
  imageCount: number;
  width: number;
  height: number;
  textMode: VisualTextMode;
  textPosition: VisualTextPosition;
  textBackdrop: VisualTextBackdrop;
  typography: VisualTypography;
  textColor: string;
}

export interface Job {
  id: string;
  name: string;
  type: 'batch' | 'scheduled';
  topics: string[];
  channel: Platform;
  status: 'pending' | 'running' | 'completed' | 'failed' | 'cancelled';
  runAt?: string;
  progress: number;
  articleIds: string[];
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DatabaseShape {
  articles: Article[];
  visualProjects: VisualProject[];
  visualReferences: VisualReference[];
  wechatRadarArticles: WechatRadarArticle[];
  wechatRadarFeeds: WechatRadarFeed[];
  wechatRadarStarterFeedsSeeded: boolean;
  templates: Template[];
  sources: Source[];
  tracks: ExpertTrack[];
  jobs: Job[];
  distributions: DistributionTask[];
  settings: AppSettings;
}

export interface GenerateRequest {
  topic: string;
  brief?: string;
  channel: Platform;
  audience: string;
  tone: string;
  wordCount: number;
  templateId?: string;
  trackId?: string;
  sourceIds: string[];
  humanize: boolean;
  save?: boolean;
}

export interface TrendItem {
  id: string;
  rank: number;
  title: string;
  platform: string;
  heat: string;
  velocity: number;
  url?: string;
  angles: string[];
  source: 'live' | 'fallback';
  author?: string;
  handle?: string;
  excerpt?: string;
  publishedAt?: string;
  socialType?: SocialSourceType;
  official?: boolean;
}
