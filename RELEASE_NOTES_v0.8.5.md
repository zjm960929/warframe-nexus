# Highlights

- Worldstate now includes Void Trader, Sentient Anomaly, Cephalon Simaris daily targets, and global boosts.
- Simaris targets show artwork, every known location, and localized names.
- The default layout puts World Time, Events, and Alerts first; custom layouts support widths, hiding, completion, and compact or aligned arrangements.
- Mission-type, faction, and Void Fissure era badges now use a consistent color system.

# Changes

- Added official currency and Steel Essence icons.
- Added the Simaris target artwork, location data, and responsive list layout.
- Reworked the default module order and the custom-layout controls.
- Improved mobile layout actions, module rows, copy, and static-snapshot status.
- Updated official localization handling, including the Nightwave Glyph challenge.
- Modernized the server request timeout and worldstate cloning paths.
- Bumped the service-worker shell and data caches to v2.

# Upgrade

For a local checkout:

```bash
npm ci
npm test
npm run build:pages
npm start
```

GitHub Pages users do not need an install step; reload the site or reopen the installed PWA. Restart the local Node server after pulling this release. To create a standalone preview locally, run `npm run build:standalone`; the generated artifact is no longer committed.

# Compatibility

- Node.js 22.18 or newer for the server, tests, and builds.
- Modern browsers with ES modules, localStorage, and native dialog support.
- No new runtime dependencies; the existing `warframe-worldstate-parser` and `warframe-worldstate-data` versions remain.

# Breaking changes

- `test.html` is no longer committed. Generate it locally with `npm run build:standalone` when needed.
- The default module order changes, so older known default layouts reset on first load. User-created custom layouts are preserved.

# Verification

- `npm test`: 79 passing.
- `node --check` on the affected server, build, and client modules: passed.
- Automated route checks at 1440 px and 390 px: no console errors or horizontal overflow.
- Lighthouse accessibility and best-practices categories: 1.0 on the main pages.
- `modern-web-guidance` legacy scan: 0 findings.

---

# 亮点

- 世界状态新增虚空商人、Sentient 异常、中枢 Simaris 每日目标和全服加成。
- Simaris 目标支持头像、完整地点列表和本地化名称。
- 默认布局将世界时间、活动、警报放在最前；自定义布局支持宽度、隐藏、完成标记以及紧凑/对齐排列。
- 任务类型、派系和虚空裂缝纪元胶囊使用统一的颜色语义。

# 变更

- 新增官方货币与钢铁精华图标。
- 新增 Simaris 目标头像、地点数据和响应式列表。
- 重新设计默认模块顺序和自定义布局控件。
- 优化移动端布局操作、模块行、文案和静态快照状态。
- 更新官方本地化处理，包括午夜电波浮印挑战。
- 使用现代浏览器/Node API 改进服务器超时和世界状态克隆逻辑。
- Service Worker 的 shell 与数据缓存升级到 v2。

# 升级

本地检出后运行：

```bash
npm ci
npm test
npm run build:pages
npm start
```

GitHub Pages 用户无需安装步骤，刷新页面或重新打开已安装的 PWA 即可。拉取本版本后需要重启本地 Node 服务。如需本地独立预览，运行 `npm run build:standalone`；生成文件不再提交到仓库。

# 兼容性

- 本地服务器、测试和构建需要 Node.js 22.18 或更高版本。
- 需要支持 ES modules、localStorage 和原生 dialog 的现代浏览器。
- 没有新增运行时依赖；现有 `warframe-worldstate-parser` 与 `warframe-worldstate-data` 版本保持不变。

# 破坏性变更

- 不再提交 `test.html`。需要时使用 `npm run build:standalone` 本地生成。
- 默认模块顺序已变化，旧的已知默认布局会在首次加载时重置；用户自行创建的自定义布局会保留。

# 验证

- `npm test`：79 项通过。
- 对受影响的服务端、构建和客户端模块执行 `node --check`：通过。
- 1440px 与 390px 自动路由检查：无控制台异常、无横向溢出。
- 主要页面 Lighthouse 无障碍与最佳实践评分：1.0。
- `modern-web-guidance` legacy scan：0 findings。
