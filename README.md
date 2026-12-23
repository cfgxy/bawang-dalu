# 汉末风云

《汉末风云》（工程代号 `bawang-dalu`）是一款按严格净室架构开发的独立原创三国策略游戏（方案 A）。全国剧本「汉末群雄 · 200年官渡风云」从公元 200 年（建安五年）正月开局，含 24 城、36 条陆路与水路、6 势力、96 位历史人物、3 兵种、6 计谋和 3 类装备；「中原初战」五城教学剧本使用相同开局年份。武将简传依据《三国志》《后汉书》等史籍原创撰写；版图、驻地与在野身份为游戏编排，并非正月同日实录，例如孙权在建安五年稍后才接掌江东。两种剧本均支持「经典节奏」与「现代改良」。SVG 美术与五声音阶 Web Audio 音效均由原创程序合成。

**在线游玩：** <https://cfgxy.github.io/bawang-dalu/>。发布流程由 GitHub Actions 验证 `main`，再将通过验证的 `apps/web/dist` 部署到 GitHub Pages；拉取请求只验证，不部署。

## 本地运行

需要 Node.js 22、pnpm 12（版本见 `package.json`）和 Python 3.12（与 CI 一致）。

```sh
pnpm install --frozen-lockfile && pnpm --filter @bawang-dalu/web dev
```

## 验证

```sh
pnpm check:clean-room
pnpm typecheck
pnpm build
pnpm test
pnpm audit:dist
python3 -m unittest discover -s tools/clean-room-check -v
python3 -m unittest discover -s tools/rom-extractor -v
pnpm --filter @bawang-dalu/web exec playwright-core install --with-deps chromium firefox
pnpm test:e2e
pnpm soak:m3
pnpm verify:deployed -- --url https://cfgxy.github.io/bawang-dalu/ --expect-dist apps/web/dist
```

`verify:deployed` 默认用 Chromium 和 Firefox 验证开局、存档、刷新读档及继续推进，并输出 JSON。请使用最终部署地址（项目站点路径含末尾 `/`）；验证会拒绝重定向和跨源请求。`--expect-dist` 将线上 HTML、脚本和样式表与同一版本的本地构建逐字节核对。可用 `DEPLOYED_URL` 替代 `--url`，或用 `--browsers` 指定浏览器。

## 净室与知识产权声明

本公开仓库及其分发产物不包含受版权保护的商业游戏 ROM 镜像、反汇编转储、原版图块或立绘、原版音频及受保护台词。公版历史人物、地名及典故可用于原创剧本；游戏文案、数值和视听资产独立创作。本地研究材料与实现隔离，禁止提交到 Git 或纳入发布包。

- [技术栈与净室隔离决策](docs/adr/ADR-001-tech-stack-and-clean-room.md)
- [净室隔离规范](docs/clean-room-policy.md)
- [项目路线图](docs/roadmap.md)
- [M0/M1 产品范围与验收标准](docs/product/M0-M1-scope-and-acceptance.md)
- [原创资产清单](docs/assets/ASSET-MANIFEST.md)
- [M3 Web 界面与选择器约定](docs/design/M3-web-ui-and-selector-contract.md)
