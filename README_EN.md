# YUNORA InkFlow

[简体中文](README.md) · **English**

[![MIT License](https://img.shields.io/badge/license-MIT-2ea44f.svg)](LICENSE)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933.svg)](https://nodejs.org/)

YUNORA InkFlow (昀光墨流) is a self-hosted workspace for AI-assisted content creation and publishing. It brings trend discovery, source management, writing, editing, batch jobs, and publishing connectors into one web application.

The built-in local demo engine works without an API key, so you can evaluate the complete workflow immediately. For real model output, YUNORA InkFlow can use its bundled Codex SDK with an authenticated Codex account or any OpenAI-compatible API.

![YUNORA InkFlow dashboard](tests/screenshots/dashboard.png)

## Features

- Editorial dashboard with article, publishing, source, and word-count metrics.
- Creation studio for topics, audiences, tone, channels, length, expert tracks, templates, and reference materials.
- Visual-set creation that plans 1–9 images before generation, with editable prompts, composition, and text overlays. Generate the full set, rerun one image, retain versions, and download a ZIP archive.
- A reusable visual library for photography, illustration, and brand directions. Upload reference images, let AI structure a visual prompt, and reuse references in image sets or article covers.
- Trend radar for Weibo, Douyin, Xiaohongshu, Toutiao, Baidu, Bilibili, and Zhihu signals, plus technology RSS feeds, Bluesky, Mastodon, X accounts, and official AI company blogs. Offline fallback data keeps the interface usable when a source is unavailable.
- WeChat article radar for manually curated Official Account articles and user-configured public RSS feeds. It does not access the WeChat client, cookies, login sessions, or article pages.
- Configurable technology follows with built-in OpenAI, Google DeepMind, and Hugging Face feeds. Add, pause, or test Bluesky, Mastodon, RSS/Atom, and X sources. Sending a source to the studio preserves its author, original text, and URL.
- Content center with article search, status filters, duplication, deletion, and publishing history.
- Markdown editor with live preview, autosave, AI humanization, rewriting, summaries, title suggestions, and MD/HTML/TXT export.
- Source library for notes, TXT/Markdown/HTML uploads, public webpage imports, and topic generation from combined materials.
- Template management with create, edit, duplicate, delete, preview, and accent-color controls.
- Batch and scheduled generation. Each line becomes an independent draft, and queued jobs survive a service restart.
- Model adapters for the bundled Codex SDK and OpenAI-compatible providers such as OpenAI, OpenRouter, DeepSeek, Qwen, SiliconFlow, and Ollama.
- Multi-platform distribution to WeChat Official Accounts, Toutiao, Xiaohongshu, and webhooks, with a result recorded for every destination.
- WeChat publishing through the official draft and publishing APIs, including publishing-result polling.
- Browser-assisted Toutiao and Xiaohongshu publishing with reusable local sessions, so you do not need to upload the same article manually on every site.
- Long-form Xiaohongshu adaptation that renders an article as 3:4 cover and content cards instead of silently truncating it.
- Publishing jobs with queued, publishing, submitted, published, login-required, and failed states. Failed destinations can be retried independently, and connector failures save diagnostic screenshots.
- Local persistence in `data/yunora.json` and browser sessions in `data/browser-profiles/`. API keys and WeChat AppSecrets are masked when returned by the API.
- Responsive desktop, tablet, and mobile layouts.

## Quick Start

### Windows launcher

Double-click `start.bat`. The script installs dependencies, builds the project, and starts the service.

Open <http://localhost:8787>.

### Command line

Requirements: Node.js 20.19 or newer.

```bash
npm install
npm run build
npm start
```

For development:

```bash
npm run dev
```

The Vite frontend runs at `http://localhost:5173`; the API runs at `http://localhost:8787`.

## Configure a Real Model

### Bundled Codex SDK

1. Run `npx codex login` in the project directory and finish the ChatGPT sign-in flow in your browser.
2. Open **Settings** and select **Local Codex CLI** as the runtime mode.
3. Check the status card for the enabled runtime, CLI availability, and authentication state. Use **Detect again** when needed.
4. Leave the model field empty to use the Codex default, or enter a supported model name.
5. Save the settings and run **Test model connection** to verify authentication and account availability.

YUNORA InkFlow uses the official `@openai/codex-sdk` package and its project-local Codex runtime. Calls run in a temporary working directory with a read-only sandbox. YUNORA InkFlow does not read or store Codex authentication tokens. Runtime and login checks do not consume model quota; connection tests and content generation require internet access and use the authenticated account's allowance.

A global Codex CLI installation is normally unnecessary. To override the bundled runtime, set `YUNORA_CODEX_EXECUTABLE` in `.env` to the full path of a standalone Codex CLI executable.

### OpenAI-compatible API

1. Open **Settings**.
2. Select **OpenAI-compatible API** as the runtime mode.
3. Choose a provider preset or enter an API base URL.
4. Enter the model name and API key.
5. Test the connection, then save the settings.

YUNORA InkFlow calls `${API_BASE}/chat/completions`. A custom provider must accept and return the OpenAI Chat Completions format.

## Generate an Image Set

1. Under **Settings → Model connection**, choose an image model independently from the text model. **Demo images** exercise the complete workflow offline; **Codex ImageGen** uses your authenticated Codex session for production images.
2. Open **Creation Studio**, switch to **Generate image set**, and enter a topic, content prompt, and optional visual direction.
3. Choose a photography, illustration, or brand preset; then set 1–9 images, canvas dimensions, and text layout. Xiaohongshu 3:4 and square 1:1 presets are included, with custom dimensions from 512 to 2048 pixels.
4. Generate the image plan first. Review and edit each image's purpose, prompt, composition, and overlay text before starting image generation.
5. When generation finishes, rerun an individual image, re-render its text, download a JPG, or download the complete set as a ZIP archive.

Use **Source Library → Visual library** to save reusable visual prompts and PNG, JPG, or WebP examples up to 2 MB. An image set or article cover can reference up to three visual examples. Planning uses the configured text model; the image model is called only after you approve the plan and start generation.

## Technology and Social Sources

Open **Settings → Technology social follows** to add a source:

- **Bluesky:** enter a public handle such as `simonwillison.net`; no key is required.
- **Mastodon:** enter a complete account such as `user@instance.social`; no key is required.
- **RSS / Atom:** enter a public feed URL for an AI company, technology publication, or author; no key is required.
- **X / Twitter:** enter an account handle and save an X API bearer token in the same section. The official X API is usage-based. YUNORA InkFlow only calls it when a token exists and caches results for ten minutes.

The Trend Radar also has a free **Browse X** mode. It displays official embedded X timelines for all enabled X accounts without a bearer token and without reading your X login information. Embedded timelines are for browsing only: the widget does not expose structured posts, so their content cannot enter trend ranking or the AI writing context automatically.

The **Social follows** feed merges enabled sources by publication time. **Create with source** sends the author, original content, and source URL to the studio, making fact-checking and attribution easier.

## WeChat Article Radar

Configure sources under **Settings → WeChat articles → Curate and sources**. **Trend Radar → WeChat articles** is reserved for browsing, refresh, and creation:

- **Manual curation:** enter the title, Official Account name, `https://mp.weixin.qq.com/` source URL, publication time, and an optional editor-written summary. The application stores these fields without requesting or parsing the article page.
- **RSS sources:** add a standard RSS/Atom URL intentionally published by its owner or otherwise authorized for your use. Sources can be tested, paused, or removed.
- **Built-in free feeds:** 36Kr Articles, Meituan Tech, InfoQ China, Ruan Yifeng's Weblog, and Solidot. They start paused and can be enabled individually.
- Curated and RSS items are merged by publication time and can be sent to the creation studio with their source context intact.

This feature requires no API key. It does not provide a platform-wide WeChat ranking or precise read/like metrics; those require a separate compliant commercial data provider.

![WeChat article radar](tests/screenshots/wechat-radar.png)

## Multi-platform Publishing

1. Open **Settings → Distribution accounts** and add a WeChat, Toutiao, Xiaohongshu, or webhook account.
2. For WeChat, enter the AppID and AppSecret, then run the connection check.
3. For Toutiao or Xiaohongshu, click **Sign in**, complete the QR-code or SMS flow in the separate browser window, then return to YUNORA InkFlow and run the connection check.
4. Open an article, click **Distribute**, select one or more accounts, and submit the job.
5. Follow the result for every destination. CAPTCHA, risk-control checks, expired sessions, and changed page controls are reported explicitly and are not silently resubmitted.

### WeChat Official Accounts

Add the account AppID, AppSecret, and author name under **Settings → Distribution accounts**. You may provide a public cover-image URL; otherwise YUNORA InkFlow generates a 900×383 branded cover. YUNORA InkFlow converts Markdown to HTML, uploads the cover, and creates a draft. When direct publishing is enabled, it also submits the official publishing job and polls its status.

The account must have access to the material, draft, and publishing APIs. Publishing through this API is not the same as proactively broadcasting a message to every follower. Availability and quotas depend on the account and platform policy.

### Toutiao and Xiaohongshu

These platforms do not provide a general-purpose public API for posting arbitrary articles or notes. YUNORA InkFlow therefore controls a local Edge/Chromium browser session. It never stores platform passwords; it only preserves the local browser profile. You must sign in again when a session expires or the platform requests verification.

The Toutiao connector fills the title and body before submission. The Xiaohongshu connector renders long-form content as up to 16 image cards and also fills the summary and tags. If a platform redesign causes a missing-input or missing-submit-button error, follow the diagnostic steps in [Publishing Guide](docs/PUBLISHING.md) and update the relevant selector.

### Webhook

A webhook destination receives the complete article as JSON:

```json
{
  "event": "article.publish",
  "article": {
    "id": "...",
    "title": "Article title",
    "content": "Markdown body",
    "channel": "xiaohongshu"
  }
}
```

Use this payload with n8n, Make, or your own service to connect official APIs and internal workflows.

## Docker

```bash
docker compose up -d --build
```

The default port is `8787`, and runtime data is stored in the `yunora-data` Docker volume.

The standard image supports content management, AI writing, the WeChat API, and webhooks. The first interactive Toutiao or Xiaohongshu sign-in requires a host browser with a desktop environment. Running `start.bat` on Windows is the simplest way to use every connector. A server container needs an interactive Chromium/VNC environment and `YUNORA_BROWSER_EXECUTABLE` for browser-assisted publishing.

Before exposing YUNORA InkFlow to the public internet, set `YUNORA_PASSWORD` in `docker-compose.yml` or add authentication at the reverse proxy. The built-in username defaults to `yunora` and can be changed with `YUNORA_USER`.

Supported environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `8787` | HTTP port |
| `YUNORA_DATA_DIR` | `./data` | Runtime data directory |
| `YUNORA_USER` | `yunora` | Optional Basic Auth username |
| `YUNORA_PASSWORD` | empty | Enables HTTP Basic Auth when set |
| `YUNORA_BROWSER_EXECUTABLE` | Edge on Windows | Custom Chromium/Chrome/Edge executable |
| `YUNORA_CODEX_EXECUTABLE` | bundled Codex runtime | Optional standalone Codex CLI executable |
| `YUNORA_CODEX_WORKDIR` | system temporary directory | Isolated working directory used by `codex exec` |
| `YUNORA_PUBLISH_DRY_RUN` | empty | Test-only mode; `1` simulates browser submission without reaching a platform |

## Data, Backup, and Secrets

Business data, model keys, and the X token are stored in `data/yunora.json`. Toutiao and Xiaohongshu sessions are stored in `data/browser-profiles/`. Stop the service and copy the complete `data` directory to create a consistent backup. Restore it to the same location before restarting the service.

Never commit the `data` directory, `.env` files, API keys, browser profiles, or platform sessions to a public repository.

## Testing

```bash
npm run typecheck
npm test
npm run test:connectors
npm run build
```

The end-to-end suite uses Python Playwright and a local Chromium/Edge browser:

```bash
python path/to/with_server.py --server "npm start" --port 8787 -- python tests/e2e.py
```

The regression suite covers health checks, article CRUD, offline generation and editing, image-set planning/generation/layout/download, reusable visual references, templates, source materials, secret masking, Bluesky/RSS/X aggregation, configurable social follows, WeChat article sources, source-to-studio transfer, batch jobs, the WeChat publishing chain and automatic covers, multi-account publishing jobs, account setup, distribution selection, and mobile navigation. Connector simulations launch a real Edge/Chromium instance to verify Toutiao title/body entry, Xiaohongshu card upload, submit-button interaction, and failure screenshots.

## Project Structure

```text
src/
  client/        React web app and styles
  server/        Express API, scheduling, and publishing services
  shared/        Types shared by the client and server
tests/           API and end-to-end tests
data/            Runtime data, created on first launch
dist/            Production build
```

## Contributing

Issues, feature proposals, documentation improvements, and code contributions are welcome. Read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Report vulnerabilities through the process in [SECURITY.md](SECURITY.md); never include secrets, browser sessions, or directly exploitable details in a public issue.

The `private: true` field in `package.json` only prevents accidental publication to npm. It does not make the source proprietary or change the MIT license.

## License and Open-source Boundaries

The source code is available under the [MIT License](LICENSE). You may use, copy, modify, merge, publish, distribute, sublicense, or sell copies of the source as long as the copyright and permission notices remain included. The software is provided “as is,” without warranty.

- Your articles, source materials, model credentials, platform accounts, and runtime data are not project source code and do not become MIT-licensed by using YUNORA InkFlow.
- npm packages, fonts, SDKs, and other third-party components remain subject to their own licenses. YUNORA InkFlow's MIT license does not replace those terms.
- WeChat, Toutiao, Xiaohongshu, X, OpenAI, and other names and trademarks belong to their respective owners. YUNORA InkFlow is not affiliated with or endorsed by these platforms, and connector use remains subject to their rules.

Copyright (c) 2026 YUNORA InkFlow contributors.
