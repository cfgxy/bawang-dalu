# 霸王的大陆现代化重制项目（Codename: bawang-dalu）

本项目以 1992 年 Namco 出品的 FC 经典策略游戏《三国志Ⅱ：霸王的大陆》为研究起点，通过严格净室（Clean-Room）机制提取一手玩法逻辑、数值结构与信息架构，在此基础上采用现代化技术栈打造**完全原创资产与独立品牌的策略精神续作**。

## 选定技术路线（方案 A · Owner 已批准）

- **核心仿真引擎（`packages/core-sim/`，M1 脚手架）**：基于 TypeScript 的无头确定性状态机（`Command -> State -> EventLog` + 可注入 PRNG），零 UI 依赖，支持经典/现代双规则配置层、单步悔棋、战报回放以及 Headless AI 批量仿真对拍。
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
