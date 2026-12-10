# 文件管理平台与 Portal 生产快照

本分支按 2026 年 12 月 9 日（洛杉矶时间）采集。文件平台沿用上一版独立源码分支的目录结构。Portal 位于 `portal/`，其自有持久数据位于 `portal/production-data/avatars/`。

| 内容 | 仓库位置 |
|---|---|
| 文件平台服务、模板和前端 | 根目录的 `server.js`、`templates/`、`public/` 等 |
| Portal 服务、前端和应用目录配置 | `portal/server/`、`portal/public/`、`portal/config/` |
| 文件平台正式业务数据 | `production-data/` 中的分卷快照、分卷校验及恢复说明 |

Portal 的账号认证和跨系统待办、通知依赖外部业务服务。Portal 随附测试配置包含样例数据。生产运行密钥、会话及密码校验值均不作为公开快照发布；恢复到新环境时，需从独立的凭据管理渠道配置运行凭据并为账号设置密码。

公开的文件平台源码已移除内置初始口令和旧账号口令表。首次安装通过环境变量 INITIAL_ADMIN_PASSWORD 和 INITIAL_DEPARTMENT_PASSWORD 配置新口令。生产服务继续使用原部署与原数据目录。本次操作仅备份，不会将公开副本回写生产。

Portal 共享字体与文件服务的字体资源一并保存。从该快照搭建独立环境时，还需要配置外部认证、业务服务、静态资源映射及头像存储路径。
