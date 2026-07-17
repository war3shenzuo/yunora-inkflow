import type { AppSettings, GenerateRequest, Source, Template, ExpertTrack } from '../../shared/types.js';
import { runCodexCli } from './codexCli.js';

export interface GeneratedArticle {
  title: string;
  summary: string;
  content: string;
  tags: string[];
}

interface ChatMessage { role: 'system' | 'user'; content: string }

function cleanBaseUrl(base: string): string {
  return base.replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
}

async function chat(settings: AppSettings, messages: ChatMessage[]): Promise<string> {
  if (settings.provider === 'demo') return '';
  if (settings.provider === 'codex-cli') {
    const prompt = [
      '你正在作为 YUNORA昀光墨流的文本生成引擎工作。只完成用户要求的写作任务。',
      '不要检查本机文件，不要运行命令，不要修改任何文件；直接返回最终文本，不要解释过程。',
      ...messages.map(message => `${message.role === 'system' ? '系统要求' : '用户内容'}：\n${message.content}`),
    ].join('\n\n');
    return runCodexCli(prompt, settings.codexModel);
  }
  if (!settings.apiKey) throw new Error('尚未配置模型 API Key');
  const response = await fetch(`${cleanBaseUrl(settings.apiBase)}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${settings.apiKey}` },
    body: JSON.stringify({ model: settings.model, messages, temperature: settings.temperature, max_tokens: settings.maxTokens }),
    signal: AbortSignal.timeout(120_000),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    throw new Error(`模型调用失败 (${response.status})：${detail}`);
  }
  const payload = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const content = payload.choices?.[0]?.message?.content;
  if (!content) throw new Error('模型没有返回可用内容');
  return content;
}

function extractJson(raw: string): GeneratedArticle {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] ?? raw;
  const start = fenced.indexOf('{');
  const end = fenced.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try {
      const parsed = JSON.parse(fenced.slice(start, end + 1)) as Partial<GeneratedArticle>;
      if (parsed.content) return {
        title: parsed.title || '未命名文章', summary: parsed.summary || '', content: parsed.content,
        tags: Array.isArray(parsed.tags) ? parsed.tags.slice(0, 6).map(String) : [],
      };
    } catch { /* Fall through to markdown output. */ }
  }
  const title = raw.match(/^#\s+(.+)$/m)?.[1]?.trim() || '未命名文章';
  return { title, summary: raw.replace(/[#*_>`]/g, '').slice(0, 120), content: raw, tags: [] };
}

function demoArticle(request: GenerateRequest, track?: ExpertTrack): GeneratedArticle {
  const topic = request.topic.trim();
  const audience = request.audience || track?.audience || '对这个话题感兴趣的读者';
  const title = `${topic}，真正值得关注的不是表面热闹`;
  const sections = [
    `最近，${topic}重新进入人们的视野。信息很多，判断却不一定随之增加。对于${audience}来说，最有价值的问题不是“大家都在讨论什么”，而是“这件事究竟改变了什么”。`,
    `把镜头拉近，会发现它并不是一个孤立事件。每一次明显变化背后，都有技术、成本、习惯和利益关系的共同推动。只盯着结果，很容易把偶然当成趋势；沿着因果链往回看，才知道哪些变化会留下来。`,
    `第一层变化发生在选择上。过去需要投入大量时间才能完成的事情，如今有了更低的尝试成本。门槛下降会带来更多参与者，也会让真正稀缺的能力从“会不会做”转向“能不能判断”。`,
    `第二层变化发生在协作上。工具可以加快整理、生成和分发，但它无法替代对现场的理解。没有一手经验，效率越高，偏差也可能被放大得越快。`,
    `一个更稳妥的做法，是把流程拆成三个小动作：先确认事实与来源，再写下自己的核心判断，最后才让工具扩展结构和表达。顺序看似简单，却能避免文章被材料牵着走。`,
    `还要警惕一种常见误区：为了显得完整，把所有观点都塞进同一篇文章。真正有传播力的内容通常只解决一个清楚的问题，并愿意舍弃那些虽然正确、却与主线无关的信息。`,
    `回到${topic}本身，我们不妨保留一点耐心。热度告诉我们人们正在看哪里，长期价值则取决于它能否改变具体行为。观察接下来三个月里谁在持续投入、用户是否愿意重复使用、成本是否真正下降，比追逐口号更有意义。`,
    `变化不会因为一篇文章而停止。我们能做的，是在喧闹中建立自己的判断坐标：尊重事实，理解利益，保留人的经验。这样，下一次热点到来时，我们看到的就不只是一阵风。`,
  ];
  let content = `## 热点背后，先问一个问题\n\n${sections[0]}\n\n## 从结果往回看\n\n${sections[1]}\n\n${sections[2]}\n\n${sections[3]}\n\n## 把判断放回创作流程\n\n${sections[4]}\n\n${sections[5]}\n\n## 接下来该看什么\n\n${sections[6]}\n\n> 真正稀缺的从来不是信息，而是在信息之上形成判断的能力。\n\n${sections[7]}`;
  while (content.replace(/\s|[#>*-]/g, '').length < Math.min(request.wordCount, 1800)) {
    content += `\n\n再进一步说，任何成熟的方法都需要经过自己的实践校准。记录一次选择、一次结果和一次复盘，比收藏十套未经验证的模板更可靠。时间会筛掉短暂的噪声，也会奖励那些持续更新判断的人。`;
  }
  return { title, summary: `围绕“${topic}”拆解表象背后的变化，并给出一套更可靠的观察与行动方法。`, content, tags: [topic.slice(0, 12), request.channel, '趋势观察'] };
}

export async function generateArticle(
  settings: AppSettings,
  request: GenerateRequest,
  context: { sources: Source[]; template?: Template; track?: ExpertTrack },
): Promise<GeneratedArticle> {
  if (settings.provider === 'demo') return demoArticle(request, context.track);
  const references = context.sources.map((source, index) => `【资料${index + 1}：${source.title}】\n${source.content.slice(0, 4500)}`).join('\n\n');
  const system = `你是一位经验丰富的中文内容主编。你的任务是完成研究、写作和自检，输出可直接编辑的原创文章。\n要求：\n1. 事实与观点分开；不得编造数据、采访或来源。\n2. 面向指定读者，适配发布平台；使用自然、有节奏的中文。\n3. 避免“首先、其次、最后”式机械结构，避免空话和重复结论。\n4. 只输出 JSON，字段为 title、summary、content（Markdown）、tags（字符串数组）。`;
  const user = `主题：${request.topic}\n补充要求：${request.brief || '无'}\n发布平台：${request.channel}\n目标读者：${request.audience}\n语气：${request.tone}\n目标字数：约 ${request.wordCount} 字\n专家赛道要求：${context.track?.prompt || '无'}\n参考模板：${context.template?.content || '自由结构'}\n参考资料：\n${references || '未提供。不要虚构外部事实，以分析和通用经验为主。'}`;
  return extractJson(await chat(settings, [{ role: 'system', content: system }, { role: 'user', content: user }]));
}

export async function transformContent(settings: AppSettings, content: string, action: string, instruction = ''): Promise<string> {
  if (settings.provider === 'demo') {
    if (action === 'humanize') return content.replace(/首先[，,]?/g, '').replace(/其次[，,]?/g, '').replace(/综上所述[，,]?/g, '说到底，').replace(/值得注意的是/g, '更有意思的是');
    if (action === 'summary') return content.replace(/[#*_>`]/g, '').replace(/\s+/g, ' ').slice(0, 160);
    if (action === 'titles') return `1. ${instruction || '这件事'}，真正的变化刚刚开始\n2. 别只看热闹：拆开${instruction || '这个话题'}背后的三层逻辑\n3. 当所有人都在谈${instruction || '趋势'}，我们更该问什么？`;
    return `${content}\n\n${instruction || '换个角度看，这件事还留下了一个值得继续追问的问题。'}`;
  }
  const prompts: Record<string, string> = {
    humanize: '在不改变事实和核心观点的前提下，重写为自然、有个人判断的中文。打散过于工整的结构，删除套话，不要解释过程，只返回 Markdown 正文。',
    polish: '润色这篇中文文章，使表达准确、紧凑、节奏自然。不要新增未经证实的事实，只返回 Markdown 正文。',
    summary: '为文章写一段不超过120字的摘要，只返回摘要。',
    titles: '给文章提供5个真实、克制但有吸引力的标题，不要标题党，只返回编号列表。',
    continue: `自然续写文章，要求：${instruction || '延续现有语气，增加一个有价值的新段落'}。只返回续写内容。`,
  };
  return chat(settings, [{ role: 'system', content: prompts[action] || prompts.polish }, { role: 'user', content }]);
}

export async function testModel(settings: AppSettings): Promise<string> {
  if (settings.provider === 'demo') return '演示引擎运行正常';
  const reply = await chat(settings, [{ role: 'system', content: '只用一句简短中文回答。' }, { role: 'user', content: '回复“连接成功”，并附上你的模型名称（如已知）。' }]);
  return reply.slice(0, 200);
}
