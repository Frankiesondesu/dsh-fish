# 文档入口

- **安装与使用**：[README](../README.md)
- **近期变更摘要**：[CHANGELOG](../CHANGELOG.md)
- **发布记录索引**：[docs/releases/README](releases/README.md)
- **完整历史变更**：[docs/releases/CHANGELOG](releases/CHANGELOG.md)
- **检索考卷（诊断工具，不是 CI 门槛）**：[tools/README](../tools/README.md)

下面这些是设计与契约说明，改代码前按主题查阅：

- [认人判据](认人判据.md)：哪条会话算她、桥来信怎么认。
- [素材契约](素材契约.md)：第三方工具返回的内容怎么进她的记忆。
- [troubleshooting](troubleshooting.md)：常见故障排查。
- 压力面板设计与回测：`session-pressure-design-v1.1.md`、`session-pressure-ui-v0.3.md`、`composite-pressure-v0.1.md`、`composite-pressure-v0.2.md`、`pressure-backtest-v0.1.md`、`session-capacity-advice-v0.1.md`、`tool-retention-diagnostics-v2.md`。

链接规则：仓库门面的 `README.md` 与 `CHANGELOG.md` 里指到 `docs/` 的链接写 GitHub 绝对地址（npm 页面上相对链接打不开）；`docs/` 内部互链、以及这里指向仓库根文件的链接写相对地址（仓库里和 npm 包里都能点开）。
