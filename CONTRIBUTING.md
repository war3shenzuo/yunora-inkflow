# 贡献指南 / Contributing Guide

[简体中文](#简体中文) · [English](#english)

## 简体中文

感谢你参与 YUNORA昀光墨流。欢迎提交错误修复、新功能、测试、文档和翻译。

### 提交 Issue 前

- 搜索已有 Issue，避免重复报告。
- 错误报告请包含复现步骤、预期结果、实际结果、操作系统、Node.js 版本和相关日志。
- 删除日志中的 API Key、Cookie、AppSecret、Bearer Token、浏览器会话和个人内容。
- 安全漏洞不要提交公开 Issue，请按照 [安全策略](SECURITY.md) 披露。
- 功能建议请说明使用场景、期望行为和它解决的问题。

### 本地开发

要求 Node.js 20.19 或更高版本。

```bash
git clone https://github.com/war3shenzuo/yunora-inkflow.git
cd yunora-inkflow
npm install
npm run dev
```

提交前运行：

```bash
npm run typecheck
npm test
npm run build
```

如果修改了头条号或小红书连接器，还应运行 `npm run test:connectors`。不要使用真实账号执行自动化测试，也不要提交 `data/`、`.env`、浏览器配置或测试生成的截图。

### Pull Request

1. 从 `main` 创建范围明确的分支。
2. 保持改动聚焦；不要顺手格式化或重写无关文件。
3. 为新行为补充测试，并同步更新中英文文档。
4. 在 PR 中说明改动原因、实现方式、验证命令和仍存在的限制。界面改动请附前后截图。
5. 确认没有包含密钥、个人数据、第三方受限代码或无权分发的素材。

提交贡献即表示你有权提交相关内容，并同意该贡献按照本仓库的 [MIT License](LICENSE) 分发。不需要签署单独的 CLA。

请保持交流友善、具体并围绕问题本身。骚扰、歧视、泄露他人隐私或破坏性行为不会被接受。

## English

Thank you for contributing to YUNORA InkFlow. Bug fixes, features, tests, documentation, and translations are welcome.

### Before opening an issue

- Search existing issues to avoid duplicates.
- A bug report should include reproduction steps, expected and actual behavior, operating system, Node.js version, and relevant logs.
- Remove API keys, cookies, AppSecrets, bearer tokens, browser sessions, and personal content from logs.
- Do not report vulnerabilities in a public issue; follow the [Security Policy](SECURITY.md).
- A feature proposal should explain the use case, desired behavior, and problem it solves.

### Local development

Node.js 20.19 or newer is required.

```bash
git clone https://github.com/war3shenzuo/yunora-inkflow.git
cd yunora-inkflow
npm install
npm run dev
```

Before submitting a change, run:

```bash
npm run typecheck
npm test
npm run build
```

Changes to the Toutiao or Xiaohongshu connectors should also pass `npm run test:connectors`. Do not run automated tests against real platform accounts or commit `data/`, `.env` files, browser profiles, or generated diagnostic screenshots.

### Pull requests

1. Create a focused branch from `main`.
2. Keep the change scoped; do not reformat or rewrite unrelated files.
3. Add tests for new behavior and update both Chinese and English documentation.
4. Explain why the change is needed, how it works, which checks you ran, and any remaining limitations. Include before-and-after screenshots for UI changes.
5. Confirm the change contains no secrets, personal data, restricted third-party code, or assets you cannot redistribute.

By submitting a contribution, you confirm that you have the right to provide it and agree that it may be distributed under this repository's [MIT License](LICENSE). No separate contributor license agreement is required.

Keep discussions respectful, specific, and focused on the work. Harassment, discrimination, privacy violations, and deliberately disruptive behavior are not accepted.
