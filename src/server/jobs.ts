import type { Article, GenerateRequest, Job } from '../shared/types.js';
import { JsonStore } from './store.js';
import { generateArticle, transformContent } from './services/ai.js';

const now = () => new Date().toISOString();

export class JobRunner {
  private timer?: NodeJS.Timeout;
  private running = new Set<string>();
  constructor(private readonly store: JsonStore) {}

  start(): void {
    this.timer = setInterval(() => { void this.tick(); }, 10_000);
    void this.tick();
  }

  stop(): void { if (this.timer) clearInterval(this.timer); }

  private async tick(): Promise<void> {
    const due = this.store.snapshot.jobs.filter(job => job.status === 'pending' && (!job.runAt || new Date(job.runAt).getTime() <= Date.now()));
    for (const job of due) if (!this.running.has(job.id)) void this.run(job);
  }

  private async run(job: Job): Promise<void> {
    this.running.add(job.id);
    try {
      await this.store.mutate(() => { job.status = 'running'; job.updatedAt = now(); });
      for (let index = 0; index < job.topics.length; index += 1) {
        if (job.status === 'cancelled') break;
        const request: GenerateRequest = { topic: job.topics[index], channel: job.channel, audience: '目标平台的普通读者', tone: '自然、准确、有观点', wordCount: this.store.snapshot.settings.defaultWordCount, sourceIds: [], humanize: this.store.snapshot.settings.autoHumanize, save: true };
        let generated = await generateArticle(this.store.snapshot.settings, request, { sources: [] });
        if (request.humanize) generated = { ...generated, content: await transformContent(this.store.snapshot.settings, generated.content, 'humanize') };
        const createdAt = now();
        const article: Article = { id: this.store.id(), topic: request.topic, ...generated, status: 'draft', channel: request.channel, coverUrl: '', tags: generated.tags, wordCount: generated.content.replace(/\s|[#>*_`\-]/g, '').length, sourceIds: [], createdAt, updatedAt: createdAt };
        await this.store.mutate(db => { db.articles.push(article); job.articleIds.push(article.id); job.progress = Math.round(((index + 1) / job.topics.length) * 100); job.updatedAt = now(); });
      }
      await this.store.mutate(() => { if (job.status !== 'cancelled') job.status = 'completed'; job.updatedAt = now(); });
    } catch (error) {
      await this.store.mutate(() => { job.status = 'failed'; job.error = error instanceof Error ? error.message : '未知错误'; job.updatedAt = now(); });
    } finally { this.running.delete(job.id); }
  }
}
