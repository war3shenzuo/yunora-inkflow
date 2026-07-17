import path from 'node:path';
import { createApp } from './app.js';
import { DistributionRunner } from './distributionRunner.js';
import { JobRunner } from './jobs.js';
import { BrowserPublisher } from './services/browserPublisher.js';
import { publishArticle } from './services/publisher.js';
import { JsonStore } from './store.js';

const port = Number(process.env.PORT || 8787);
const store = new JsonStore();
await store.init();
const dataDirectory = path.dirname(store.filePath);
const generatedImageRoot = path.join(dataDirectory, 'generated-images');
const browserPublisher = new BrowserPublisher(path.join(dataDirectory, 'browser-profiles'), { generatedImageRoot });
const publisher = (article: Parameters<typeof publishArticle>[0], account: Parameters<typeof publishArticle>[1]) => publishArticle(article, account, { browserPublisher, generatedImageRoot });
const distributionRunner = new DistributionRunner(store, publisher);
const app = createApp(store, { browserPublisher, distributionRunner, publisher });
const jobRunner = new JobRunner(store);
jobRunner.start();
distributionRunner.start();

const server = app.listen(port, '0.0.0.0', () => {
  console.log(`YUNORA InkFlow API ready at http://localhost:${port}`);
});

const shutdown = () => {
  jobRunner.stop();
  void browserPublisher.closeAll().finally(() => server.close(() => process.exit(0)));
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
