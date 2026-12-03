# Warframe Nexus 工作约定

## 测试页面

- 开发新功能或修改行为时，运行 `npm run build:standalone` 生成根目录 `test.html`，用于浏览器本地验收。
- `test.html` 是生成产物，不提交到 Git；它已加入 `.gitignore`。
- 发布前清理测试文件时，删除根目录 `test.html`、`artifacts/`、`.cache/`、审计临时文件等本地产物。
- 保留 `test/` 下的自动化测试套件；不要把它当作临时测试文件删除。

## Release 文案

- Release 文案只作为 GitHub Release 正文，不提交到仓库文件。
- 草稿放在 `.cache/release-notes/` 或仓库外，使用 `gh release create --notes-file <file>` 创建 Release。
- 发布后删除本地草稿；不要用 `git add` 把 `RELEASE_NOTES*.md` 加入发布提交。
- 已发布的历史 tag 不因清理文案而重写；保留 tag 的历史内容，只在后续提交中移除仓库文件。

## 发布前检查

1. 运行 `npm test`。
2. 运行 `npm run build:pages`。
3. 用 `test.html` 或 `docs/` 验证主要页面和本次改动。
4. 清理 `test.html` 和临时文件。
5. 确认 `git status` 后，再按发布规范提交、打标签和推送。
