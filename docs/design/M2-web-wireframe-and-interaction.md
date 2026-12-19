# M2.3 桌面 Web 五城切片：线框与交互契约

M2 仅使用程序绘制的几何形状、地形纹样和文字占位；不加载远程字体、图片或服务。M3 正式视觉与美术方向仍由 UI/UX（黄小云）负责。

## 桌面线框

```text
1280 × 720                           1920 × 1080
┌────────────────────────────┐       ┌──────────────────────────────────────────────┐
│ HUD：状态、摘要、存档、新局    │       │ HUD：同一行；规则、日期、行动方、命令、阶段、摘要      │
├──────────────────┬─────────┤       ├────────────────────────────────┬─────────────┤
│ Canvas2D         │ 命令     │       │                                │ 命令／详情   │
│ 五城环线／战术地块  │ ／详情   │       │      同一地图按可用空间扩展       │ 参数、预检   │
│ 图例、原生按钮覆盖层 │ 可滚动     │       │                                │ 批量／战术   │
├──────────────────┴─────────┤       ├────────────────────────────────┴─────────────┤
│ 事件记录（独立纵向滚动）       │       │ 事件记录（独立纵向滚动）                       │
└────────────────────────────┘       └──────────────────────────────────────────────┘
```

| 视窗 | HUD | 地图 / 右栏 | 事件区 |
| --- | --- | --- | --- |
| 1280×720 | 12 px 页面外边距；单行状态与操作 | 地图约 836 px，右栏约 410 px；紧凑三列战略按钮 | 高约 115 px |
| 1920×1080 | 同一条 HUD，间距扩展 | 地图约 1426 px，右栏上限 460 px | 高约 173 px |

两种尺寸都不需要页面横向滚动；表单收缩，长理由换行。右栏的动态内容超出高度时独立纵向滚动，按钮仍可滚动到完整可见及通过键盘访问；事件区实时追到最新记录，也可向上复查。开局卡居中。存档抽屉靠右；单挑和终局在中央原生模态中阻断背景交互。

## 几何标记与交互

| 对象 | 颜色与非颜色编码 |
| --- | --- |
| 苍岚军 `faction-001` | 浅蓝 `#68ccff` 实心圆 + 势力文字 |
| 玄岳军 `faction-002` | 琥珀 `#ffbc68` 实心方形 + 势力文字 |
| 初始中立石桥驿 | 浅灰紫 `#e1d9ec` 实心菱形 + 中立文字；占领后使用新势力记号 |
| 平地 `plain` | 深绿 `#294638` 底 + 斜线 |
| 水域 `water` | 深蓝 `#203e59` 底 + 横向波纹 |
| 山地 `mountain` | 深紫 `#4d3858` 底 + 重复三角 |
| 可达／选中 | 淡黄虚线可达框；白实线行动部队框，淡黄实线目标框；键盘焦点轮廓独立 |
| 扰乱 `disrupted` / 振奋 `rallied` | 前者浅琥珀虚线徽标，后者浅青实线徽标；两者均有文字和剩余轮数 |

- 显示名固定为 **经典节奏**（`classic`）和 **现代改良**（`modernized`）。开局后无模式切换；有效存档以其中的状态恢复规则、摘要和事件，撤销记录按引擎存档契约封口。
- 战略图依据引擎的 5 城环线画线路；点击城名按钮检查城市与驻将。设好目标、将领、数量、装备或兵种后，平铺动作一次点击提交。出征数量留空时采用引擎默认兵力；取消只清除参数选择。现代改良可跨城排队；整队预检成功才一次提交。
- 战术图是 7×5 地块，攻城额外显示城门耐久。选部队、选目标，再攻击、施计或发起单挑；移动先开启选点，再点击引擎标注的可达格。取消清除选择，不提交随机行动。现代战术预览可切换攻击和计谋，经典不显示概率或伤害范围。
- 玄岳军行动时由电脑步进或完成当前回合；进入新阶段、交权、待单挑或终局即停，不自动替用户决定单挑。终局只允许返回开局；重新开局不清空浏览器手动槽。
- 读档可从浏览器槽或粘贴 JSON；成功导入不会覆盖槽。战斗中可打开抽屉，但保存和导出被拒绝，并标示最近恢复点（`month-start` 月初、`pre-dispatch` 出征前、`post-battle` 战后），已有存档保留。读档失败保留当前状态和旧槽。

## M2.4 Chromium 选择器契约

表中 ID 均为 `data-testid`；`${…}` 是动态部分。稳定机器属性用于断言，不需要依赖 Canvas 像素或文案。按钮不可用时检查原生 `disabled`（含禁用的上级 `fieldset`）及 `preview-reason`。

| 区域 | 选择器 | 可观测契约 |
| --- | --- | --- |
| 开局 | `screen-new-game` | 首屏及返回开局后可见 |
| 模式 | `mode-classic`, `mode-modernized` | 当前选择 `aria-pressed=true` |
| 种子与入口 | `seed-input`, `btn-start-game`, `btn-open-load` | 种子为 0–4294967295 的整数，非法时禁止开始 |
| HUD | `hud-bar`, `hud-mode`, `hud-date`, `hud-active-faction`, `hud-commands`, `hud-phase`, `hud-digest` | `data-mode`、`data-faction`、`data-phase` 保留引擎值；摘要为实时 `stateDigest` |
| 顶部按钮 | `btn-save-load`, `btn-new-game` | 待单挑或终局时禁用 |
| 视图 | `game-canvas`, `inspector-panel` | 各阶段共用；右栏为命令及详情 |
| 战略五城 | `city-btn-city-001`, `city-btn-city-002`, `city-btn-city-003`, `city-btn-city-004`, `city-btn-city-005` | 分别为东望城、清河镇、石桥驿、西岭寨、北关城；`aria-pressed` 为当前选择，`data-faction` 为势力 ID 或 `neutral` |
| 城市详情 | `inspector-city`, `inspector-city-stats`, `inspector-city-roster` | 城名；粮、金、守军、城防、农田、商贸、人口；驻将 |
| 战略参数 | `input-target-city`, `input-officer`, `input-amount`, `input-equipment`, `input-troop-type` | 选择值使用引擎 ID，兵种为 `mobile` 或 `guard` |
| 战略内政 | `action-develop-farm`, `action-develop-commerce`, `action-levy-troops`, `action-transport-supply`, `action-recruit-officer`, `action-transfer-equipment`, `action-change-troop-type` | 以当前选择构造命令，预检通过才可提交 |
| 战略进退 | `action-dispatch-expedition`, `action-end-turn`, `action-cancel` | 出征、交权、清参数 |
| 电脑控制 | `action-ai-step`, `action-ai-turn` | 战略／战术共用；仅电脑行动、未锁定时出现 |
| 预检理由 | `preview-reason` | 战略／战术共用；为不可用指令分组显示中文理由 |
| 现代撤销 | `action-undo` | 经典不渲染；现代无可撤销命令时禁用并显示封口原因 |
| 现代批量 | `panel-batch-domestic`, `input-batch-kind`, `action-batch-add`, `batch-queue`, `action-batch-commit`, `action-batch-clear` | 经典不渲染；选类型并逐城加入，`batch-queue` 显示顺序；无效整队禁止提交 |
| 战术状态 | `battle-round`, `battle-gate-hp` | 当前轮数／轮数上限；仅攻城显示 `data-hp` |
| 地块与单位 | `tile-btn-${x}-${y}`, `unit-btn-${id}`, `status-${id}-${kind}` | `x=0..6`, `y=0..4`；地块有 `data-terrain` 与 `data-reachable=true/false`；单位用 `unit-attacker`、`unit-defender` 或 `unit-neutral`，`data-selected=actor/target/false`；徽标随状态出现 |
| 战术参数 | `battle-input-target`, `battle-input-tactic` | 目标部队与当前将领可施展的计谋 |
| 战术命令 | `battle-mode-move`, `battle-action-attack`, `battle-action-tactic`, `battle-action-duel`, `battle-action-retreat`, `battle-action-end-turn`, `battle-action-cancel` | 移动按钮 `aria-pressed` 表示选点模式；单挑待回应期间全部禁用 |
| 现代战术预览 | `battle-preview-box`, `battle-preview-attack`, `battle-preview-tactic`, `battle-preview-bounds`, `battle-preview-probability` | 经典不渲染；现代在预检合法时显示引擎数据，否则显示「暂无」 |
| 单挑 | `modal-pending-duel`, `duel-accept`, `duel-decline` | 不可用 Esc 关闭；回应后移除 |
| 存档抽屉 | `modal-save-load`, `btn-close-save-load`, `btn-save-local`, `btn-load-local`, `btn-export-json`, `input-import-json`, `btn-import-json` | 导出文件名 `five-city-save.json`；未开局禁用保存与导出；读取成功关闭抽屉 |
| 存档反馈 | `save-notice`, `save-error-banner`, `load-error-banner` | 提示成功或拒绝；战斗保存拒绝有 `data-restore-point` |
| 事件记录 | `event-log` | 每条事件依序显示中文，行保留 `[data-event-type="<SimEvent.type>"]`；查条目时限制在日志内，避免匹配到错误横幅 |
| 终局 | `modal-ending`, `ending-new-game` | `data-ending=unification` 或 `defeat`；单局只触发一次，锁定其他命令 |

本地安装并构建：直接运行 `pnpm install --frozen-lockfile && pnpm build`；工作区已批准 pnpm 12 执行 esbuild 构建脚本，无需额外环境变量。开发用 `pnpm --filter @bawang-dalu/web dev`，生产构建后预览用 `pnpm --filter @bawang-dalu/web preview`。

生产产物验收：`pnpm build && pnpm audit:dist`。真实浏览器验收：`pnpm test:e2e` 会重新构建产物并通过临时本地端口运行 Chromium；若尚未缓存匹配的浏览器，先运行 `pnpm --filter @bawang-dalu/web exec playwright-core install chromium`，也可以用 `PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH` 指定已有的 Chromium。
