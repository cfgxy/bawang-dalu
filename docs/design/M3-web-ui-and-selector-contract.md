# M3 · 汉末风云 Web 线框与选择器契约

## 六屏线框

```text
01 新游戏                     02 总览（弹窗）
┌ 剧本标题／离线战役 ───┐     ┌ 行军总览                关闭 ┐
│ 全国／五城切换         │     │ 城池／将领／外交与俘虏       │
│ 六势力徽记、城数将数   │     │ 缺粮／闲将／前线预警         │
│ 节奏、种子、现代难度   │     │ 归属／地区／名称筛选         │
└ 开始／读档／教学／帮助 ┘     │ 跨城勾选／预算预检／执行     │
                              └ 卡片网格／外交与俘虏行    ↕ ┘
03 战略整编                   04 战斗
┌ 剧本／日期／行动方／HUD ┐   ┌ 剧本／日期／行动方／HUD ┐
│ 地图／速度 │ 城况／驻将  │   │ 轮次／速度 │ 部队与状态  │
│ 可收起战报 │ 参数／命令  │   │ 城门耐久   │ 目标与计谋  │
│ 24城／环线 │ 批量／委任  │   │ 7 × 5 地格 │ 行动／预览  │
│ 势力图例   │ 审计／预检 ↕│   │ 地形图例   │ 行动说明  ↕ │
└ 独立事件记录           ↕┘   └ 独立事件记录           ↕┘
05 结算与终局                06 存档管理（右侧弹窗）
┌ 势力徽记／胜败标题 ────┐   ┌ 手动档／导出 JSON ───────┐
│ 耗月／执行命令数        │   │ JSON 粘贴／导入、结果提示  │
│ 控制城池／撤销审计      │   │ 月初档 1／2／3 与读取按钮  │
└ 返回新游戏 ────────────┘   └ 独立滚动、可关闭        ↕ ┘
```

- 新玩家默认全国剧本及推荐的「现代改良」；五城用于入门及已有档。经典与现代共用地图和战斗控制，现代额外提供即时概率、委任配置、批量、审计与预警。教学四步；规则帮助可从主菜单或 HUD 查看。
- 全国默认自动流转：结束战略回合或战术回合后，交还玩家行动权或停在涉及玩家的单挑、终局。他国战斗不切屏，即使在手动步进 AI 时也于同次操作结算。五城维持原手动流转。
- `1280×720`：HUD 单行、主地图与命令侧栏双列；关键的存读档、新游戏、首城、派兵、交权都在首屏且不被覆盖。日志、侧栏、弹窗分别允许内部滚动。地图节点和按钮共享相对坐标；全国用居中紧凑按钮，五城保留环线。
- `1920×1080`：地图扩展，命令侧栏最多 460px，日志高度封顶 154px；总览弹窗至多 980px，不拉伸可读行长。两个尺寸均以成品 Chromium 和 Firefox 测试 24 个按钮、276 对边界、点击命中及零横向溢出。
- 窄屏会折叠 HUD；不超过 670px 的视窗改为单列，信息卡减少列数。动画速度是纯展示属性（320／120／0 毫秒），不改事件、随机状态或战果。系统偏好减少动态效果时为零。
- 单挑、终局为强制模态：Escape 不退出、HUD 和背景命令实际失效；普通抽屉可用 Escape 关闭。战斗结算条非模态，可收起；城池定位从总览选中城且关闭弹窗，战斗期间不可定位。
- 批量预检以核心规则为准；失败不扣费、不提交、不清勾选；成功整体提交。月初自动保存不写入事件日志、不碰手动档；读档不恢复撤销栈。五城及全国导出分别使用 `five-city-save.json` 与 `national-campaign-save.json`。

## `data-testid` 契约

花括号代表完整的引擎 ID 或指定值，不是界面文案。战略和战术按阶段挂载，其各自的选项／动作直接放在侧栏，不藏在总览或标签页后。CSS、文本和 DOM 顺序不是自动化接口。

| 范围 | 选择器及属性 | 出现条件或语义 |
| --- | --- | --- |
| 01 新游戏 | `screen-new-game`、`scenario-national-campaign`、`scenario-five-city`、`mode-classic`、`mode-modernized`、`seed-input`、`btn-start-game`、`btn-open-load`、`btn-open-tutorial`、`btn-open-help` | 剧本和节奏切换以 `aria-pressed` 指示当前值；种子为无符号 32 位整数。 |
| 01 全国势力／难度 | `faction-choice-{factionId}`（`faction-001` 至 `faction-006`）、`ai-diff-standard`、`ai-diff-advanced` | 势力卡仅全国；难度仅现代，可用于两个剧本；均有 `aria-pressed`。 |
| 通用 HUD | `hud-bar`、`hud-mode`（`data-mode`）、`hud-date`、`hud-active-faction`（`data-faction`）、`hud-commands`、`hud-phase`（`data-phase`）、`hud-digest` | 战报校验角标保留完整 16 位摘要；兵符为装饰，`hud-commands` 仍含当前行动方余量的纯数字文本。 |
| HUD 动作 | `btn-dashboard`、`btn-audio-mute`（`aria-pressed`、`data-muted`）、`btn-tutorial`、`btn-help`、`btn-save-load`、`btn-new-game` | 单挑或终局时六个按钮均禁用。 |
| 02 总览与筛选 | `modal-dashboard`、`dashboard-tab-cities`、`dashboard-tab-officers`、`dashboard-tab-diplomacy`、`btn-close-dashboard`、`dashboard-filter-owner`、`dashboard-filter-region`、`dashboard-filter-query` | 城池和将领支持归属／地区／查询；归属值 `all`、`own`、`enemy`、`neutral`。标签以 `aria-pressed` 表示选中。 |
| 02 总览预警 | `dashboard-alerts`、`alert-low-food`、`alert-idle-officers`、`alert-frontline` | 仅现代；显示受影响的己方城数与名称，零城也显示。 |
| 02 城池 | `dashboard-jump-city-{cityId}`、`dashboard-select-city-{cityId}`、`dashboard-delegation-{cityId}`、`dashboard-clear-delegation-{cityId}` | 复选框、委任只在现代的己方城卡出现；委任值 `balanced`、`farm`、`commerce`、`defense`。 |
| 02 跨城批量 | `dashboard-batch-bar`、`dashboard-select-batch-fit`、`dashboard-select-own-cities`、`dashboard-select-clear`、`dashboard-batch-kind`、`dashboard-batch-amount`、`dashboard-batch-summary`、`dashboard-batch-error`、`dashboard-batch-commit` | 仅现代；任务值 `developFarm`、`developCommerce`、`buildDefense`、`levyTroops`；征募才显示数量，无效才显示错误。 |
| 02 将领 | `dashboard-jump-officer-{officerId}` | 仅驻城者可定位；肖像使用 `data-portrait-sig`，不是测试 ID。 |
| 02 外交 | `diplomacy-truce-duration-{factionId}`、`action-propose-truce-{factionId}`、`action-demand-surrender-{factionId}` | 存续非玩家势力；停战月数 1–12。 |
| 02 俘虏 | `prisoner-city-{officerId}`、`action-persuade-prisoner-{officerId}`、`action-release-prisoner-{officerId}`、`action-dismiss-prisoner-{officerId}` | 玩家俘虏；列表为空时不渲染动作。 |
| 03 战略地图、侧栏 | `game-canvas`、`inspector-panel`、`city-btn-{cityId}`（`data-faction`、`aria-pressed`）、`inspector-city`、`inspector-city-stats`、`inspector-city-roster` | 城池 ID 为当前剧本的完整编号；中立 `data-faction="neutral"`。Canvas、侧栏也是战术共用 ID。 |
| 03 战略浮卡与驻将 | `city-hover-card`、`roster-officer-{officerId}`、`officer-detail-card`、`officer-detail-close` | 浮卡由城池悬停或键盘聚焦触发，不能截获点击，无法避让时显示于侧栏。驻将按钮同步 `input-officer`；收起或 Escape 归还焦点；强制模态优先。 |
| 03 战略参数 | `input-target-city`、`input-officer`、`input-amount`、`input-equipment`、`input-troop-type` | 目标依直连、同州域、远方分组；将领依本城、在野、其他分组，值仍为原 ID。兵种值 `mobile`、`guard`、`naval`；出征数量可留空。 |
| 03 战略动作 | `action-develop-farm`、`action-develop-commerce`、`action-build-defense`、`action-levy-troops`、`action-transport-supply`、`action-recruit-officer`、`action-transfer-equipment`、`action-change-troop-type`、`action-dispatch-expedition`、`action-end-turn`、`action-cancel` | 预检失败的动作禁用；仍直接挂载。 |
| 03 全国军情与交权 | `monthly-briefing`、`btn-briefing-jump`、`toggle-manual-ai` | 简报在命令分组下，默认折起；地图工具区按条数跳到简报。侧栏底部的手动步进开关默认不勾选，浏览器保留选择。 |
| 03 现代动作 | `action-undo`、`undo-audit-count`、`panel-batch-domestic`、`input-batch-kind`、`batch-queue`、`action-batch-add`、`action-batch-commit`、`action-batch-clear`、`panel-delegation`、`input-delegation-policy`、`action-set-delegation`、`action-clear-delegation` | 经典不挂载；委任作用范围仅内政、城防。 |
| 03／04 速度、电脑及预检 | `speed-controls`、`speed-1x`、`speed-2x`、`speed-skip`、`action-ai-step`、`action-ai-turn`、`action-ai-skip-all`、`preview-reason` | 速度用 `aria-pressed`；电脑动作只在电脑回合，连跳仅现代，停止于下一玩家行动、待单挑或终局。 |
| 04 战术地图 | `battle-round`、`battle-gate-hp`（`data-hp`）、`tile-btn-{x}-{y}`（`data-reachable`、`data-terrain`）、`battle-feedback` | 仅攻城有城门条；坐标零起点：列 0–6、行 0–4。可直接点可达空格，`battle-mode-move` 仍保留 `aria-pressed`；攻击与施计由规则结算驱动反馈。 |
| 04 战术部队 | `unit-btn-{unitId}`（`data-selected="actor\|target\|false"`）、`status-{unitId}-{kind}` | 状态值 `disrupted`、`rallied`、`burning`、`slowed`、`fortified`；只有现存效果有徽标。 |
| 04 战术控制 | `battle-input-target`、`battle-input-tactic`、`battle-tactic-description`、`battle-troop-trait`、`battle-mode-move`、`battle-action-attack`、`battle-action-tactic`、`battle-action-duel`、`battle-action-retreat`、`battle-action-end-turn`、`battle-action-cancel` | 全国六计可选，未习得时不可施放。对守城撤退使用核心预检。 |
| 04 现代预览／单挑 | `battle-preview-box`、`battle-preview-attack`、`battle-preview-tactic`、`battle-preview-bounds`、`battle-preview-probability`；`modal-pending-duel`、`duel-matchup`、`duel-martial-0`、`duel-martial-1`、`duel-accept`、`duel-decline` | 预览仅现代，百分数两位小数；待单挑弹窗在两模式均显示双方立绘与武力条。 |
| 05 结算和终局 | `battle-settlement-banner`、`btn-dismiss-settlement`、`modal-ending`（`data-ending="unification\|defeat"`）、`ending-new-game` | 战斗转回战略可显示结算；全国仅显示玩家相关战斗，包含目标、胜负、双方损兵与剩余城防。终局为阻断模态。 |
| 06 手动／JSON | `modal-save-load`、`btn-close-save-load`、`btn-save-local`、`btn-load-local`、`btn-export-json`、`input-import-json`、`btn-import-json`、`save-notice`、`save-error-banner`、`load-error-banner` | 尚未开局禁保存及导出；战斗存档预检拒绝。错误带 `data-event-type`；保存错误在可用时带 `data-restore-point`。 |
| 06 月初轮存 | `autosave-list`、`autosave-slot-{index}`、`btn-load-autosave-{index}`、`autosave-warning` | 索引 0–2，空或无效档禁用读取；写入失败才有警告。 |
| 教学／速查 | `modal-tutorial`、`tutorial-prev`、`tutorial-next`、`btn-close-tutorial`、`modal-help`、`btn-close-help` | 四步教学首末页禁用无效翻页；打开入口见 01 与 HUD。 |
| 通用日志 | `event-log`（亦为 `id="event-log"`）、`#event-log li[data-event-type]` | 与引擎顺序一致；手动存读日志是界面已知增补，自动存档不加条目。 |

## M3.4 回归入口

`pnpm test` 跑单元；`pnpm test:e2e:all`（同 `pnpm test:e2e`）在生产构建后依次跑 Chromium 和 Firefox，覆盖对话框、Blob 下载和两种视口的地图间距。无音频或无存储权限时不能影响引擎行动。
