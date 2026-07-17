import type { Article, DistributionTask, PublishAccount } from '../shared/types.js';
import { JsonStore } from './store.js';
import type { PublishResult } from './services/publisher.js';

const now = () => new Date().toISOString();
const successful = new Set(['draft', 'submitted', 'published']);

export type AccountPublisher = (article: Article, account: PublishAccount) => Promise<PublishResult>;

export class DistributionRunner {
  private readonly running = new Set<string>();

  constructor(private readonly store: JsonStore, private readonly publisher: AccountPublisher) {}

  start(): void {
    for (const task of this.store.snapshot.distributions) {
      if (task.status === 'running') task.status = 'pending';
      if (task.status === 'pending') this.enqueue(task.id);
    }
  }

  enqueue(taskId: string): void {
    if (this.running.has(taskId)) return;
    setImmediate(() => { void this.run(taskId); });
  }

  private async run(taskId: string): Promise<void> {
    if (this.running.has(taskId)) return;
    const task = this.store.snapshot.distributions.find(item => item.id === taskId);
    if (!task || !['pending', 'running'].includes(task.status)) return;
    const article = this.store.snapshot.articles.find(item => item.id === task.articleId);
    if (!article) {
      await this.store.mutate(() => { task.status = 'failed'; task.updatedAt = now(); task.completedAt = now(); });
      return;
    }
    this.running.add(taskId);
    try {
      await this.store.mutate(() => { task.status = 'running'; task.updatedAt = now(); });
      for (const target of task.targets) {
        if (target.status !== 'pending') continue;
        const account = this.store.snapshot.settings.publishAccounts.find(item => item.id === target.accountId);
        if (!account) {
          await this.store.mutate(() => { target.status = 'failed'; target.message = '发布账号已被删除'; target.completedAt = now(); task.updatedAt = now(); });
          continue;
        }
        await this.store.mutate(() => { target.status = 'running'; target.startedAt = now(); target.message = '正在连接平台并提交内容'; task.updatedAt = now(); });
        try {
          const result = await this.publisher(article, account);
          await this.store.mutate(() => {
            target.status = result.status;
            target.message = result.message;
            target.externalId = result.externalId;
            target.completedAt = now();
            task.updatedAt = now();
          });
        } catch (error) {
          const typed = error as Error & { artifactUrl?: string };
          await this.store.mutate(() => {
            target.status = 'failed';
            target.message = typed instanceof Error ? typed.message : '发布失败';
            target.artifactUrl = typed.artifactUrl;
            target.completedAt = now();
            task.updatedAt = now();
          });
        }
      }

      const succeeded = task.targets.filter(target => successful.has(target.status));
      const failed = task.targets.length - succeeded.length;
      await this.store.mutate(() => {
        task.status = failed === 0 ? 'completed' : succeeded.length ? 'partial' : 'failed';
        task.updatedAt = now();
        task.completedAt = now();
        article.status = task.status === 'completed'
          ? succeeded.every(target => target.status === 'draft') ? 'ready' : 'published'
          : task.status === 'partial' ? 'partial' : 'failed';
        if (succeeded.some(target => target.status === 'published' || target.status === 'submitted')) article.publishedAt = now();
        article.updatedAt = now();
        article.publishMessage = task.targets.map(target => `${target.accountName}：${target.message}`).join('；');
      });
    } finally {
      this.running.delete(taskId);
    }
  }
}
