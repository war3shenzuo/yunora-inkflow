# 安全策略 / Security Policy

[简体中文](#简体中文) · [English](#english)

## 简体中文

### 支持范围

安全修复会优先进入 `main` 分支。仓库尚未发布受长期支持的版本线，因此旧提交和个人 Fork 不承诺单独维护。

### 报告漏洞

请优先使用 GitHub 仓库 **Security → Report a vulnerability** 创建私密安全报告。如果该入口暂不可用，请先通过仓库所有者的 GitHub 主页联系维护者，再私下发送细节。

报告中请包含：

- 受影响的版本、提交或部署方式；
- 可重复的最小步骤和影响说明；
- 已采取的临时缓解措施；
- 必要的日志或截图，但必须删除真实密钥、Cookie、Token、会话和个人数据。

在维护者确认并提供修复时间表之前，请不要公开漏洞细节。维护者会尽快确认报告、评估影响并协调修复与披露。

如果密钥或平台会话已经泄露，请先在相应服务中撤销或轮换凭据，再清理 `data/yunora.json`、`.env` 和 `data/browser-profiles/` 中的本地副本。仅删除 Git 历史中的文件并不能让已泄露的密钥失效。

## English

### Supported versions

Security fixes are applied to `main` first. The project does not yet maintain long-term-support release lines, so older commits and personal forks are not covered by a separate support commitment.

### Reporting a vulnerability

Prefer GitHub's private **Security → Report a vulnerability** flow for this repository. If private reporting is unavailable, contact the maintainer through the repository owner's GitHub profile before sharing technical details privately.

Include:

- the affected version, commit, or deployment method;
- minimal reproducible steps and a clear impact assessment;
- any temporary mitigation already applied;
- only the logs or screenshots needed to investigate, with real keys, cookies, tokens, sessions, and personal data removed.

Do not publish exploit details until a maintainer has acknowledged the report and provided a disclosure timeline. Maintainers will acknowledge the report, assess the impact, and coordinate a fix and disclosure as soon as practical.

If credentials or a platform session have already leaked, revoke or rotate them at the provider first, then remove local copies from `data/yunora.json`, `.env`, and `data/browser-profiles/`. Deleting a file from Git history does not invalidate an exposed credential.
