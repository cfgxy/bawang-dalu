# 原创三国策略游戏（Codename: bawang-dalu）

本项目是一款基于严格净室（Clean-Room）工程架构打造的**独立原创三国策略游戏**（**方案 A** · Owner 已批准）：提供“经典节奏”与“现代改良”双规则模式，以 Web 桌面浏览器为主交付端，所有剧情、角色设定、数值配置、美术及音频均坚持完全独立创作。

## 净室与知识产权声明（Clean-Room & IP Notice）

本公开仓库**不包含且永久拒绝**任何受版权保护的商业游戏 ROM 镜像、反汇编转储、原版图块/立绘、原版音频或受保护台词文本；开发期与交付产物仅使用程序化占位或完全原创的合规资产，涉及三国人物与郡县地理部分仅依据公版历史题材重新编写。详见 [净室隔离规范](docs/clean-room-policy.md)。

## 选定技术路线（方案 A · Owner 已批准）

- **核心仿真引擎（`packages/core-sim/`，M1 脚手架）**：基于 TypeScript 的无头确定性状态机（`Command -> State -> EventLog` + 可注入 PRNG），零 UI 依赖，支持“经典节奏 / 现代改良”双规则配置层、单步悔棋、战报回放以及 Headless AI 批量仿真。
- **前端表现层（`apps/web/`，规划中）**：Web 优先（TypeScript + PixiJS / Canvas2D + React + Vite），支持浏览器零安装即点即玩，后续可按需通过 Tauri 封装桌面客户端。
- **逆向与验证工具链（`tools/rom-extractor/`，M1 脚手架）**：面向本地研究区的自动化脚本提取器与 Mesen2/CDL 辅助验证工具（仅产出脱敏规范与抽象数据结构）。

## 目录结构规划

```text
bawang-dalu/
├── .gitignore
├── README.md
├── docs/
│   ├── adr/
│   │   └── ADR-001-tech-stack-and-clean-room.md   # 技术栈、净室边界与渐进改良决策
│   ├── clean-room-policy.md                       # 三级净室隔离规范与 CI 门禁
│   ├── roadmap.md                                 # M0-M3 里程碑、验收门禁与团队路由
│   └── product/                                   # 产品范围、改良矩阵与验收口径（M0/M1）
├── packages/                                      # [M2+] core-sim 无头核心引擎等共享包
├── apps/                                          # [M2+] web 客户端等应用入口
├── tools/                                         # [M1+] rom-extractor 等研发脚手架
└── research/
    └── rom-analysis/                              # [本地严格 gitignore] Tier 0 原版研究物，严禁入库或打包
```

## M1 工程脚手架（仅合成样例）

要求 Python 3.10+、Node.js 22 与 pnpm 12。`core-sim` 当前只有显式种子 PRNG、不可变命令转换和逐步摘要；两种模式均不包含玩法。提取器仅提供本地结构核验、分 Bank 与脱敏契约校验，见 [工具说明](tools/rom-extractor/README.md)。

```sh
pnpm install --frozen-lockfile
python3 -m unittest discover -s tools/clean-room-check -v
python3 -m unittest discover -s tools/rom-extractor -v
pnpm check:clean-room
pnpm typecheck
pnpm build
pnpm test
```

`check:clean-room` 扫描 Git 索引，以及 `packages/`、`apps/` 下已跟踪和未忽略的本地源码。它是路径与扩展名门禁，不替代历史、构建包或资产溯源审查。

## 核心治理文档

- [ADR-001: 技术栈选型、基准 ROM 规则与净室隔离边界](docs/adr/ADR-001-tech-stack-and-clean-room.md)
- [净室隔离规范（Clean-Room Policy）](docs/clean-room-policy.md)
- [项目里程碑与落地方案路线图（Roadmap）](docs/roadmap.md)
- [M0/M1 产品范围、改良矩阵与验收标准](docs/product/M0-M1-scope-and-acceptance.md)
