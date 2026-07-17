# YUNORA昀光墨流

**简体中文** · [English](README_EN.md)

[![MIT License](https://img.shields.io/badge/license-MIT-2ea44f.svg)](LICENSE)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933.svg)](https://nodejs.org/)

YUNORA昀光墨流是一个可自托管的智能内容创作与运营工作台。它把热点发现、素材管理、AI 写作、编辑排版、批量任务和发布连接放在同一个网页中。

项目默认使用本地演示引擎，无需 API Key 即可走完所有流程。也可以通过项目内置的 Codex SDK 调用已登录的 Codex，或配置 OpenAI 兼容接口，让创作、润色、摘要和标题功能使用真实模型。

![YUNORA昀光墨流总览](tests/screenshots/dashboard.png)

## 已实现功能

- 编辑部总览：文章、发布、素材和字数统计，展示最近编辑与自动化任务。
- 创作工坊：设置主题、读者、语气、渠道、字数、专家赛道、模板和参考素材。
- 热点雷达：读取微博、抖音、小红书、头条、百度、B 站和知乎信号，通过 RSS 聚合科技媒体，并可追踪 Bluesky、Mastodon、X 大 V 与 AI 公司官方博客；接口不可用时自动切换离线数据。
- 可配置科技关注：内置 OpenAI、Google DeepMind、Hugging Face 官方 RSS 与科技作者关注，可新增、暂停、检测任意 Bluesky、Mastodon、RSS/Atom 或 X 账号；带入创作时会同时传递原文、作者和来源链接。
- 内容中心：文章检索、状态筛选、复制、删除和发布记录。
- Markdown 编辑器：实时预览、自动保存、AI 自然化、润色、摘要、标题建议，以及 MD、HTML、TXT 导出。
- 素材文库：保存笔记、上传 TXT/Markdown/HTML 文件、导入公开网页、组合素材生成选题。
- 模板管理：新建、编辑、复制和删除 Markdown 模板，支持实时预览与强调色。
- 批量与定时：每行一个选题，自动生成独立草稿；服务重启后会继续读取待执行任务。
- 模型适配：支持项目内置 Codex SDK（含独立运行时），以及 OpenAI、OpenRouter、DeepSeek、通义千问、硅基流动、Ollama 等 OpenAI 兼容接口。
- 一键多平台分发：一篇文章可同时选择微信公众号、头条号、小红书及 Webhook 账号，后台逐个提交并记录每个渠道的结果。
- 微信公众号直发：支持创建草稿，也可调用官方发布接口直接提交并轮询发布结果。
- 头条号 / 小红书自动发布：首次在独立浏览器窗口登录，之后复用本机持久会话，无需每次打开后台上传。
- 小红书长文适配：自动把全文排成 3:4 封面与正文卡片后批量上传，避免静默截断正文。
- 发布任务：显示等待、发布中、已提交、已发布、需登录和失败状态，支持只重试失败渠道；页面控件变化导致失败时自动保存现场截图。
- 本地持久化：业务数据写入 `data/yunora.json`，平台会话写入 `data/browser-profiles/`。API Key 和公众号 AppSecret 读取时只返回掩码。
- 响应式界面：支持桌面、平板和手机浏览器。

## 快速开始

### Windows 一键启动

双击 `start.bat`。脚本会安装依赖、构建项目并启动服务。

浏览器打开：<http://localhost:8787>

### 命令行启动

要求：Node.js 20.19 或更高版本。

```bash
npm install
npm run build
npm start
```

开发模式：

```bash
npm run dev
```

前端地址为 `http://localhost:5173`，API 地址为 `http://localhost:8787`。

## 配置真实模型

### 使用项目内置 Codex SDK

1. 在项目目录运行 `npx codex login`，通过浏览器完成 ChatGPT 登录。
2. 打开「系统设置」，把运行模式改为「本机 Codex CLI」。
3. 查看状态卡中的“当前已启用”“CLI 可调用”和登录状态；需要时点击「重新检测」。
4. 模型名称可以留空（使用 Codex 默认模型），然后保存设置。
5. 点击「测试模型连接」实际验证登录与账户额度。

昀光墨流通过官方 `@openai/codex-sdk` 调用随项目安装的独立 Codex 运行时，并使用只读沙箱和临时工作目录。它不会读取或保存 Codex 登录令牌。状态检测只检查版本与登录状态，不消耗模型额度；测试和生成内容仍需联网，并会使用 Codex 账户额度。

通常不需要安装全局 CLI，也不会调用 Windows 桌面应用受保护目录中的可执行文件。如需覆盖项目内置运行时，可在 `.env` 中设置 `YUNORA_CODEX_EXECUTABLE` 为自定义独立 CLI 的完整路径。

### 使用 OpenAI 兼容接口

1. 打开「系统设置」。
2. 把运行模式改为「OpenAI 兼容接口」。
3. 选择供应商预设，或填写 API Base URL。
4. 填写模型名称和 API Key。
5. 点击「测试模型连接」。
6. 保存设置。

昀光墨流调用 `${API_BASE}/chat/completions`。自定义供应商需要兼容 OpenAI Chat Completions 请求与响应格式。

## 配置科技社交关注

打开「系统设置 → 科技社交关注」即可新增关注源：

- Bluesky：填写公开 Handle，例如 `simonwillison.net`，无需密钥。
- Mastodon：填写 `user@instance.social` 格式的完整账号，无需密钥。
- RSS / Atom：填写 AI 公司博客、科技媒体或个人博客的订阅地址，无需密钥。
- X / Twitter：填写账号 Handle，并在同一区域保存 X API Bearer Token。X 官方 API 按量计费，昀光墨流仅在存在 Token 时请求，并缓存结果 10 分钟以减少重复读取。

热点雷达另提供「X 免费浏览」：它使用 X 官方嵌入时间线直接展示所有已启用的 X 账号，不需要 Bearer Token，也不会读取你的 X 登录信息。免费模式只用于浏览；由于官方组件不返回结构化推文数据，内容不会自动进入热点排序或 AI 创作上下文。

热点雷达的「社交关注」会把全部启用源按发布时间合并。点击「带原文创作」会把作者、原始内容和原始链接一并写入创作工坊的补充要求，便于后续核对事实与保留引用。

## 一键分发文章

1. 打开「系统设置 → 统一分发账号」，添加公众号、头条号或小红书账号。
2. 公众号填写 AppID/AppSecret 后点击「检测」。
3. 头条号或小红书点击「登录」，在自动打开的独立窗口里完成扫码或短信登录，再回到昀光墨流点击「检测」。
4. 打开文章编辑器，点击「一键分发」，勾选多个账号并提交。
5. 在弹窗里查看每个渠道的实时结果；验证码、风控或页面变化会显示为明确错误，不会重复提交。

### 微信公众号

在「系统设置 → 统一分发账号」中添加公众号 AppID、AppSecret 和作者名。文章可填写公网封面图 URL；留空时昀光墨流会自动生成 900×383 的品牌封面。随后系统会把 Markdown 转成 HTML、上传封面、创建草稿；开启「审核通过后直接公开」后，还会提交官方发布任务并查询结果。

公众号必须拥有素材、草稿箱与发布接口权限。这里的“发布”是公众号发布能力，不等同于向粉丝主动群发；具体权限和额度以账号后台为准。

### 头条号与小红书

两家平台的公开接口没有提供通用文章 / 笔记直发能力，因此昀光墨流使用本机 Edge/Chromium 操作创作者后台。系统不保存平台密码，只保存浏览器登录会话。登录过期或触发平台验证时，需要重新点击「登录」。

头条号会填写标题与正文并提交；小红书会把长文转换为最多 16 张图文卡片，同时填写摘要与标签。平台页面改版后若出现“未找到输入框/发布按钮”，请根据 `docs/PUBLISHING.md` 的诊断步骤更新选择器。

### Webhook

Webhook 账号会输出完整文章 JSON：

```json
{
  "event": "article.publish",
  "article": {
    "id": "...",
    "title": "文章标题",
    "content": "Markdown 正文",
    "channel": "xiaohongshu"
  }
}
```

可在 n8n、Make 或自建服务中接收数据，再连接各平台的官方接口或内部流程。

## Docker 部署

```bash
docker compose up -d --build
```

默认端口为 `8787`，数据保存在 Docker 卷 `yunora-data`。

默认 Docker 镜像适合内容管理、AI 写作、公众号 API 和 Webhook。头条号 / 小红书的首次交互式登录需要带桌面环境的宿主机浏览器；本机 Windows 直接运行 `start.bat` 是最省事的完整功能方案。服务器容器部署如需这两项能力，请额外提供可交互的 Chromium/VNC 环境并设置 `YUNORA_BROWSER_EXECUTABLE`。

对公网开放时，请在 `docker-compose.yml` 中设置 `YUNORA_PASSWORD`，或在反向代理层添加登录认证。内置认证的默认用户名是 `yunora`，可通过 `YUNORA_USER` 修改。

支持的环境变量：

| 变量 | 默认值 | 用途 |
| --- | --- | --- |
| `PORT` | `8787` | HTTP 端口 |
| `YUNORA_DATA_DIR` | `./data` | 数据目录 |
| `YUNORA_USER` | `yunora` | 可选登录用户名 |
| `YUNORA_PASSWORD` | 空 | 设置后启用 HTTP Basic 登录 |
| `YUNORA_BROWSER_EXECUTABLE` | Windows 自动使用 Edge | 自定义 Chromium/Chrome/Edge 可执行文件路径 |
| `YUNORA_CODEX_EXECUTABLE` | 项目内置 Codex SDK 运行时 | 可选：自定义独立 Codex CLI 可执行文件路径 |
| `YUNORA_CODEX_WORKDIR` | 系统临时目录 | `codex exec` 使用的隔离工作目录 |
| `YUNORA_PUBLISH_DRY_RUN` | 空 | 仅测试使用；设为 `1` 时模拟浏览器提交，不会触达平台 |

## 数据与备份

所有业务数据、模型密钥和 X Token 保存在 `data/yunora.json`，头条号和小红书登录会话保存在 `data/browser-profiles/`。备份时停止服务并复制整个 `data` 目录。恢复时，把备份目录放回原位置再启动服务。

不要把 `data` 目录提交到公开 Git 仓库。

## 测试

```bash
npm run typecheck
npm test
npm run test:connectors
npm run build
```

端到端测试使用 Python Playwright 和本机 Chromium/Edge：

```bash
python path/to/with_server.py --server "npm start" --port 8787 -- python tests/e2e.py
```

当前回归覆盖：健康检查、文章 CRUD、离线生成与编辑、模板、素材、密钥掩码、Bluesky/RSS/X 聚合、科技关注源配置与原文带入创作、批量任务、微信公众号官方直发调用链与自动封面、多账号分发任务，以及账号添加、多选分发和移动端菜单的浏览器操作。连接器仿真测试会启动真实 Edge/Chromium，验证头条标题/正文填写、小红书图文卡片上传、提交按钮点击和失败现场截图。

## 项目结构

```text
src/
  client/        React 网页与样式
  server/        Express API、任务调度与发布服务
  shared/        前后端共用类型
tests/           API 与端到端测试
data/            运行时数据（首次启动后创建）
dist/            生产构建
```

## 参与开源

欢迎提交问题、功能建议和代码贡献。开始之前请阅读 [贡献指南](CONTRIBUTING.md)；发现安全问题时，请按照 [安全策略](SECURITY.md) 私下披露，不要在公开 Issue 中粘贴密钥、登录会话或可直接利用的漏洞细节。

`package.json` 中的 `private: true` 仅用于防止误发布到 npm，不影响本项目采用 MIT 开源许可证。

## 许可证与开源边界

项目源码采用 [MIT License](LICENSE)。在保留版权和许可声明的前提下，你可以使用、复制、修改、合并、发布、分发、再许可或销售本项目源码。软件按“原样”提供，不附带任何明示或默示担保。

- 你的文章、素材、模型密钥、平台账号和运行时数据不属于项目源码，也不会因使用昀光墨流而改用 MIT 许可证。
- npm 依赖、字体、SDK 和其他第三方组件继续适用各自的许可证；MIT 许可证不替代这些第三方条款。
- 微信公众平台、今日头条、小红书、X、OpenAI 等名称和商标归各自权利人所有。本项目与这些平台不存在隶属或官方背书关系，使用连接器时仍需遵守相应平台规则。

Copyright (c) 2026 YUNORA InkFlow contributors.
