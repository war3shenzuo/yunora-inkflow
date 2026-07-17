import { createHash, randomUUID } from 'node:crypto';
import dns from 'node:dns/promises';
import * as cheerio from 'cheerio';
import type { AppSettings, SocialFollow, TrendItem, WechatRadarArticle, WechatRadarFeed } from '../../shared/types.js';

const platformIds: Record<string, string> = {
  微博: 'weibo', 抖音: 'douyin', 小红书: 'little-red-book', 今日头条: 'toutiao', 百度: 'baidu', 哔哩哔哩: 'bilibili', 知乎: 'zhihu', 快手: 'kuaishou',
};

const techFeeds: Record<string, string> = {
  '36氪': 'https://36kr.com/feed',
  少数派: 'https://sspai.com/feed',
  'IT之家': 'https://www.ithome.com/rss/',
  爱范儿: 'https://www.ifanr.com/feed',
  钛媒体: 'https://www.tmtpost.com/rss.xml',
};

const fallbackTitles: Record<string, string[]> = {
  微博: ['年轻人开始重新设计自己的工作日', '城市公共空间出现更多夜间活动', '旧物修复为何重新流行', '周末短途旅行的新变化', '普通人的数字生活整理'],
  抖音: ['一分钟讲清一个复杂概念', '县城里的新消费场景', '镜头记录手艺人的一天', '年轻人的轻量运动方式', '家庭收纳的真实经验'],
  小红书: ['低成本提升生活质感的细节', '不赶景点的城市散步路线', '真正能坚持下来的健康习惯', '小空间工作区改造', '一周内容创作复盘'],
  知乎: ['人工智能会如何改变内容行业', '什么能力会在未来五年更重要', '如何建立自己的知识系统', '为什么长期主义很难坚持', '普通人怎样提高判断力'],
  '36氪': ['AI 创业正在进入产品验证阶段', '硬科技团队如何跨过商业化门槛', '新消费品牌重新计算增长成本', '机器人产业链出现哪些新机会', '创投市场更看重哪些真实指标'],
  少数派: ['新一代效率工具如何改变个人工作流', '隐私友好的数字生活实践', '值得长期使用的软件设计细节', '跨设备工作流的真实体验', '个人知识管理正在回归简单'],
  'IT之家': ['AI 终端进入新一轮产品竞争', '国产操作系统生态持续完善', '智能汽车开始比拼软件体验', '消费电子供应链出现新变化', '开发者工具迎来一轮效率升级'],
  爱范儿: ['AI 硬件正在寻找真正的使用场景', '手机影像竞争转向体验细节', '智能家居需要更自然的交互', '设计如何影响科技产品价值', '新技术从概念走向日常生活'],
  钛媒体: ['大模型行业开始关注可持续收入', '企业数字化进入深水区', '具身智能商业化仍需哪些条件', '科技公司重新审视组织效率', '产业创新如何穿越技术周期'],
};

const socialCache = new Map<string, { expiresAt: number; items: TrendItem[] }>();

function angleSuggestions(title: string): string[] {
  return [`拆解“${title.slice(0, 18)}”背后的真实需求`, '核对原始信息与关键事实', '分析它对普通人或行业的实际影响'];
}

function fallbackTrends(platform: string): TrendItem[] {
  const titles = fallbackTitles[platform] || fallbackTitles.微博;
  return titles.map((title, index) => ({
    id: randomUUID(), rank: index + 1, title, platform, heat: `${(9.8 - index * 1.1).toFixed(1)}w`,
    velocity: 88 - index * 9, angles: angleSuggestions(title), source: 'fallback',
  }));
}

function resolveFeedUrl(raw: string, feedUrl: string): string | undefined {
  const value = raw.trim();
  if (!value) return undefined;
  try { return new URL(value, feedUrl).toString(); } catch { return undefined; }
}

function freshnessLabel(raw: string): { label: string; velocity: number } {
  const publishedAt = Date.parse(raw);
  if (!Number.isFinite(publishedAt)) return { label: '最新', velocity: 72 };
  const hours = Math.max(0, (Date.now() - publishedAt) / 3_600_000);
  if (hours < 1) return { label: '刚刚', velocity: 96 };
  if (hours < 24) return { label: `${Math.floor(hours)} 小时前`, velocity: Math.max(62, 94 - Math.floor(hours)) };
  const days = Math.floor(hours / 24);
  return { label: `${Math.max(1, days)} 天前`, velocity: Math.max(35, 68 - days * 4) };
}

function plainText(raw: string): string {
  if (!raw) return '';
  return cheerio.load(`<body>${raw}</body>`).text().replace(/\s+/g, ' ').trim();
}

function postTitle(raw: string): string {
  const text = plainText(raw);
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

function isPrivateIp(address: string): boolean {
  return /^(127\.|10\.|192\.168\.|169\.254\.|0\.|::1$|fc|fd|fe80:)/i.test(address) || /^172\.(1[6-9]|2\d|3[01])\./.test(address);
}

async function assertPublicSourceUrl(raw: string, fetchImpl: typeof fetch): Promise<URL> {
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('关注源仅支持 HTTP/HTTPS 地址');
  if (url.username || url.password) throw new Error('关注源地址不能包含账号密码');
  if (url.hostname === 'localhost' || url.hostname.endsWith('.local') || isPrivateIp(url.hostname)) throw new Error('关注源不能指向本机或内网');
  if (fetchImpl === fetch) {
    const records = await dns.lookup(url.hostname, { all: true });
    if (!records.length || records.some(record => isPrivateIp(record.address))) throw new Error('关注源不能指向本机或内网');
  }
  return url;
}

async function fetchTechFeed(platform: string, feedUrl: string, fetchImpl: typeof fetch, follow?: SocialFollow): Promise<TrendItem[]> {
  const safeUrl = follow ? await assertPublicSourceUrl(feedUrl, fetchImpl) : new URL(feedUrl);
  const response = await fetchImpl(safeUrl, {
    headers: { 'User-Agent': 'Mozilla/5.0 YUNORA-InkFlow/1.0 (RSS Reader)' },
    signal: AbortSignal.timeout(12_000),
  });
  if (!response.ok) throw new Error(`RSS 返回 ${response.status}`);
  const xml = (await response.text()).slice(0, 2_000_000);
  const $ = cheerio.load(xml, { xmlMode: true });
  const seen = new Set<string>();
  const items: TrendItem[] = [];
  $('item, entry').each((_index, element) => {
    if (items.length >= (follow ? 8 : 20)) return false;
    const node = $(element);
    const title = node.find('title').first().text().replace(/\s+/g, ' ').trim();
    if (!title || seen.has(title)) return;
    seen.add(title);
    const linkNode = node.find('link').first();
    const url = resolveFeedUrl(linkNode.attr('href') || linkNode.text() || node.find('guid').first().text(), feedUrl);
    const publishedAt = node.find('pubDate, published, updated').first().text().trim();
    const freshness = freshnessLabel(publishedAt);
    const excerpt = plainText(node.find('description, summary, content\\:encoded, content').first().text()).slice(0, 600);
    items.push({
      id: randomUUID(), rank: items.length + 1, title, platform, heat: freshness.label,
      velocity: Math.max(24, freshness.velocity - items.length * 2), url,
      angles: angleSuggestions(title), source: 'live', author: follow?.name,
      handle: follow?.handle, excerpt, publishedAt: Number.isFinite(Date.parse(publishedAt)) ? new Date(publishedAt).toISOString() : undefined,
      socialType: follow ? 'rss' : undefined,
      official: follow?.official,
    });
  });
  if (!items.length) throw new Error('RSS 中没有找到文章');
  return items;
}

function manualWechatTrend(article: WechatRadarArticle): TrendItem {
  const freshness = freshnessLabel(article.publishedAt);
  return {
    id: `wechat-manual-${article.id}`,
    rank: 0,
    title: article.title,
    platform: '公众号热文',
    heat: freshness.label,
    velocity: freshness.velocity,
    url: article.url,
    angles: angleSuggestions(article.title),
    source: 'live',
    author: article.accountName,
    handle: '人工收录',
    excerpt: article.excerpt,
    publishedAt: article.publishedAt,
  };
}

async function fetchWechatFeed(feed: WechatRadarFeed, fetchImpl: typeof fetch): Promise<TrendItem[]> {
  const follow: SocialFollow = {
    id: feed.id,
    name: feed.name,
    type: 'rss',
    handle: 'RSS',
    url: feed.url,
    enabled: feed.enabled,
    official: feed.official,
  };
  return fetchTechFeed('公众号热文', feed.url, fetchImpl, follow);
}

export async function fetchWechatRadarTrends(articles: WechatRadarArticle[], feeds: WechatRadarFeed[], fetchImpl: typeof fetch = fetch): Promise<TrendItem[]> {
  const enabledFeeds = feeds.filter(feed => feed.enabled).slice(0, 20);
  const settled = await Promise.allSettled(enabledFeeds.map(feed => fetchWechatFeed(feed, fetchImpl)));
  return [
    ...articles.map(manualWechatTrend),
    ...settled.flatMap(result => result.status === 'fulfilled' ? result.value : []),
  ]
    .filter((item, index, all) => all.findIndex(other => other.url === item.url) === index)
    .sort((left, right) => (right.publishedAt || '').localeCompare(left.publishedAt || ''))
    .slice(0, 40)
    .map((item, index) => ({ ...item, rank: index + 1 }));
}

export async function checkWechatRadarFeed(feed: WechatRadarFeed, fetchImpl: typeof fetch = fetch): Promise<{ status: 'connected' | 'error'; message: string; itemCount: number }> {
  try {
    const items = await fetchWechatFeed(feed, fetchImpl);
    if (!items.length) return { status: 'error', message: '连接成功，但订阅中暂时没有文章', itemCount: 0 };
    return { status: 'connected', message: `连接正常，已读取 ${items.length} 篇文章`, itemCount: items.length };
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : 'RSS 连接失败', itemCount: 0 };
  }
}

async function fetchBluesky(follow: SocialFollow, fetchImpl: typeof fetch): Promise<TrendItem[]> {
  const endpoint = new URL('https://public.api.bsky.app/xrpc/app.bsky.feed.getAuthorFeed');
  endpoint.searchParams.set('actor', follow.handle.replace(/^@/, ''));
  endpoint.searchParams.set('limit', '8');
  endpoint.searchParams.set('filter', 'posts_no_replies');
  const response = await fetchImpl(endpoint, { signal: AbortSignal.timeout(12_000) });
  if (!response.ok) throw new Error(`Bluesky 返回 ${response.status}`);
  const payload = await response.json() as {
    feed?: Array<{ reason?: unknown; post?: { uri?: string; author?: { displayName?: string; handle?: string }; record?: { text?: string; createdAt?: string }; likeCount?: number; repostCount?: number; replyCount?: number } }>;
  };
  return (payload.feed || []).filter(entry => !entry.reason && entry.post?.record?.text).map((entry, index) => {
    const post = entry.post!;
    const text = plainText(post.record?.text || '');
    const createdAt = post.record?.createdAt || '';
    const freshness = freshnessLabel(createdAt);
    const handle = post.author?.handle || follow.handle;
    const postId = post.uri?.split('/').pop();
    const engagement = (post.likeCount || 0) + (post.repostCount || 0) * 2 + (post.replyCount || 0);
    return {
      id: post.uri || randomUUID(), rank: index + 1, title: postTitle(text), platform: 'Bluesky', heat: freshness.label,
      velocity: Math.min(99, freshness.velocity + Math.round(Math.log10(engagement + 1) * 5)),
      url: postId ? `https://bsky.app/profile/${encodeURIComponent(handle)}/post/${encodeURIComponent(postId)}` : undefined,
      angles: angleSuggestions(text), source: 'live' as const, author: post.author?.displayName || follow.name,
      handle: `@${handle}`, excerpt: text.slice(0, 700), publishedAt: Number.isFinite(Date.parse(createdAt)) ? new Date(createdAt).toISOString() : undefined,
      socialType: 'bluesky' as const,
      official: follow.official,
    };
  });
}

function parseMastodonHandle(raw: string): { user: string; instance: string } {
  const parts = raw.replace(/^@/, '').split('@').filter(Boolean);
  if (parts.length !== 2) throw new Error('Mastodon 账号格式应为 user@instance.social');
  return { user: parts[0], instance: parts[1] };
}

async function fetchMastodon(follow: SocialFollow, fetchImpl: typeof fetch): Promise<TrendItem[]> {
  const { user, instance } = parseMastodonHandle(follow.handle);
  const lookup = await assertPublicSourceUrl(`https://${instance}/api/v1/accounts/lookup?acct=${encodeURIComponent(user)}`, fetchImpl);
  const accountResponse = await fetchImpl(lookup, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) });
  if (!accountResponse.ok) throw new Error(`Mastodon 账号查询返回 ${accountResponse.status}`);
  const account = await accountResponse.json() as { id?: string; display_name?: string; acct?: string };
  if (!account.id) throw new Error('没有找到该 Mastodon 账号');
  const statusesUrl = await assertPublicSourceUrl(`https://${instance}/api/v1/accounts/${encodeURIComponent(account.id)}/statuses?limit=8&exclude_replies=true&exclude_reblogs=true`, fetchImpl);
  const statusesResponse = await fetchImpl(statusesUrl, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(12_000) });
  if (!statusesResponse.ok) throw new Error(`Mastodon 动态返回 ${statusesResponse.status}`);
  const statuses = await statusesResponse.json() as Array<{ id?: string; content?: string; created_at?: string; url?: string; favourites_count?: number; reblogs_count?: number; replies_count?: number }>;
  return statuses.filter(status => plainText(status.content || '')).map((status, index) => {
    const text = plainText(status.content || '');
    const freshness = freshnessLabel(status.created_at || '');
    const engagement = (status.favourites_count || 0) + (status.reblogs_count || 0) * 2 + (status.replies_count || 0);
    return {
      id: status.id || randomUUID(), rank: index + 1, title: postTitle(text), platform: 'Mastodon', heat: freshness.label,
      velocity: Math.min(99, freshness.velocity + Math.round(Math.log10(engagement + 1) * 5)), url: status.url,
      angles: angleSuggestions(text), source: 'live' as const, author: account.display_name || follow.name,
      handle: `@${account.acct || follow.handle}`, excerpt: text.slice(0, 700),
      publishedAt: status.created_at && Number.isFinite(Date.parse(status.created_at)) ? new Date(status.created_at).toISOString() : undefined,
      socialType: 'mastodon' as const,
      official: follow.official,
    };
  });
}

async function fetchX(follows: SocialFollow[], bearerToken: string, fetchImpl: typeof fetch): Promise<TrendItem[]> {
  if (!bearerToken.trim() || !follows.length) return [];
  const handles = follows.map(follow => follow.handle.replace(/^@/, '')).filter(Boolean).slice(0, 15);
  const query = `(${handles.map(handle => `from:${handle}`).join(' OR ')}) -is:retweet`;
  const endpoint = new URL('https://api.x.com/2/tweets/search/recent');
  endpoint.searchParams.set('query', query);
  endpoint.searchParams.set('max_results', '25');
  endpoint.searchParams.set('tweet.fields', 'created_at,public_metrics,author_id');
  endpoint.searchParams.set('expansions', 'author_id');
  endpoint.searchParams.set('user.fields', 'name,username');
  const response = await fetchImpl(endpoint, {
    headers: { Authorization: `Bearer ${bearerToken.trim()}`, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`X API 返回 ${response.status}`);
  const payload = await response.json() as {
    data?: Array<{ id?: string; text?: string; author_id?: string; created_at?: string; public_metrics?: { like_count?: number; retweet_count?: number; reply_count?: number } }>;
    includes?: { users?: Array<{ id?: string; name?: string; username?: string }> };
  };
  const users = new Map((payload.includes?.users || []).map(user => [user.id, user]));
  const officialHandles = new Set(follows.filter(follow => follow.official).map(follow => follow.handle.replace(/^@/, '').toLowerCase()));
  return (payload.data || []).filter(tweet => tweet.text).map((tweet, index) => {
    const user = users.get(tweet.author_id);
    const text = plainText(tweet.text || '');
    const freshness = freshnessLabel(tweet.created_at || '');
    const metrics = tweet.public_metrics;
    const engagement = (metrics?.like_count || 0) + (metrics?.retweet_count || 0) * 2 + (metrics?.reply_count || 0);
    return {
      id: tweet.id || randomUUID(), rank: index + 1, title: postTitle(text), platform: 'X / Twitter', heat: freshness.label,
      velocity: Math.min(99, freshness.velocity + Math.round(Math.log10(engagement + 1) * 5)),
      url: user?.username && tweet.id ? `https://x.com/${user.username}/status/${tweet.id}` : undefined,
      angles: angleSuggestions(text), source: 'live' as const, author: user?.name || user?.username || 'X',
      handle: user?.username ? `@${user.username}` : undefined, excerpt: text.slice(0, 700),
      publishedAt: tweet.created_at && Number.isFinite(Date.parse(tweet.created_at)) ? new Date(tweet.created_at).toISOString() : undefined,
      socialType: 'x' as const,
      official: Boolean(user?.username && officialHandles.has(user.username.toLowerCase())),
    };
  });
}

async function fetchSingleFollow(follow: SocialFollow, bearerToken: string, fetchImpl: typeof fetch): Promise<TrendItem[]> {
  if (follow.type === 'bluesky') return fetchBluesky(follow, fetchImpl);
  if (follow.type === 'mastodon') return fetchMastodon(follow, fetchImpl);
  if (follow.type === 'rss') {
    if (!follow.url) throw new Error('RSS 关注源缺少订阅地址');
    return fetchTechFeed(follow.name, follow.url, fetchImpl, follow);
  }
  return fetchX([follow], bearerToken, fetchImpl);
}

function socialCacheKey(settings: Pick<AppSettings, 'socialFollows' | 'xBearerToken'>): string {
  return createHash('sha256').update(JSON.stringify(settings.socialFollows.map(({ id, type, handle, url, enabled }) => ({ id, type, handle, url, enabled }))) + settings.xBearerToken).digest('hex');
}

export async function fetchSocialTrends(settings: Pick<AppSettings, 'socialFollows' | 'xBearerToken'>, fetchImpl: typeof fetch = fetch, useCache = true): Promise<TrendItem[]> {
  const cacheKey = socialCacheKey(settings);
  const cached = socialCache.get(cacheKey);
  if (useCache && cached && cached.expiresAt > Date.now()) return cached.items;
  const enabled = settings.socialFollows.filter(follow => follow.enabled);
  const xFollows = enabled.filter(follow => follow.type === 'x');
  const freeFollows = enabled.filter(follow => follow.type !== 'x');
  const tasks: Array<Promise<TrendItem[]>> = freeFollows.map(follow => fetchSingleFollow(follow, settings.xBearerToken, fetchImpl));
  if (xFollows.length && settings.xBearerToken.trim()) tasks.push(fetchX(xFollows, settings.xBearerToken, fetchImpl));
  const settled = await Promise.allSettled(tasks);
  const items = settled.flatMap(result => result.status === 'fulfilled' ? result.value : [])
    .filter((item, index, all) => all.findIndex(other => (item.url && other.url === item.url) || (!item.url && other.title === item.title)) === index)
    .sort((a, b) => (b.publishedAt || '').localeCompare(a.publishedAt || ''))
    .slice(0, 40)
    .map((item, index) => ({ ...item, rank: index + 1 }));
  if (useCache) socialCache.set(cacheKey, { expiresAt: Date.now() + 10 * 60_000, items });
  return items;
}

export async function checkSocialFollow(follow: SocialFollow, bearerToken: string, fetchImpl: typeof fetch = fetch): Promise<{ status: 'connected' | 'error'; message: string; itemCount: number }> {
  try {
    if (follow.type === 'x' && !bearerToken.trim()) return { status: 'error', message: '请先保存 X API Bearer Token', itemCount: 0 };
    const items = await fetchSingleFollow(follow, bearerToken, fetchImpl);
    if (!items.length) return { status: 'error', message: '连接成功，但暂时没有读取到公开内容', itemCount: 0 };
    return { status: 'connected', message: `连接正常，已读取 ${items.length} 条内容`, itemCount: items.length };
  } catch (error) {
    return { status: 'error', message: error instanceof Error ? error.message : '关注源连接失败', itemCount: 0 };
  }
}

export async function fetchTrends(platform = '微博', fetchImpl: typeof fetch = fetch, settings?: Pick<AppSettings, 'socialFollows' | 'xBearerToken'>): Promise<TrendItem[]> {
  if (platform === '社交关注') return settings ? fetchSocialTrends(settings, fetchImpl) : [];
  const feedUrl = techFeeds[platform];
  if (feedUrl) {
    try { return await fetchTechFeed(platform, feedUrl, fetchImpl); }
    catch { return fallbackTrends(platform); }
  }
  const id = platformIds[platform] || 'weibo';
  try {
    const response = await fetchImpl(`https://trends.zhiweidata.com/hotSearchTrend/search/longTimeInListSearch?type=${id}&sortType=realTime`, {
      headers: { 'User-Agent': 'Mozilla/5.0 YUNORA-InkFlow/1.0', Referer: 'https://trends.zhiweidata.com/' },
      signal: AbortSignal.timeout(7000),
    });
    if (!response.ok) throw new Error(String(response.status));
    const payload = await response.json() as { state?: boolean; data?: Array<{ name?: string; rank?: number; lastCount?: number | string; url?: string }> };
    if (!payload.state || !payload.data?.length) throw new Error('empty');
    return payload.data.slice(0, 20).filter(item => item.name).map((item, index) => ({
      id: randomUUID(), rank: item.rank || index + 1, title: item.name || '', platform,
      heat: String(item.lastCount || '热榜'), velocity: Math.max(18, 96 - index * 4), url: item.url,
      angles: angleSuggestions(item.name || ''), source: 'live',
    }));
  } catch {
    return fallbackTrends(platform);
  }
}
