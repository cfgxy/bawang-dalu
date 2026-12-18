# M1 退出追踪与 M1→M2 决策契约

> 本文是 M1 退出门禁和 M2 原创切片的审计台账。`verified` 只表示脱敏公式卡有独立 CPU6502 实跑证据；`unverified` 表示尚未贯通的研究问题。下文所有 M2 规则均标注 **原创决定，非原作结论**，不得计入原作对拍成功，须由 Owner 与架构师在门禁会上确认。

## 1. 证据口径与冻结结论

- Batch-1b 提供静态结构不变量和匿名关系：5 城/2 方/12 将等 M2 切片规模是独立设计约束，不是运行时复刻目标。
- Batch-2a 提供 19 张战略公式卡、194 条真 `CPU6502` 实跑用例；Batch-2b 提供 14 张战术卡与 3 张 AI 卡、211 条真 `CPU6502` 实跑用例。合计 36 张公式卡、405 条真 `CPU6502` 实跑用例。
- 每张公式卡均有正常、阈值/边界、反例和适用时的双随机（成功/拒采或失败）覆盖；不适用的随机卡明确标记不取样。`illegal_command` 与 `legal_attempt_failed` 测试 ID 严格互不相交。
- 冻结分歧账：`conflicts == 0`。这不是“所有问题已解决”；未证实主题继续进入原创决定登记册。
- 原创决定登记册保留 Batch-1b 的 9 项与 Batch-2a/2b 的 34 项唯一主题，共 **43** 个 `(domain, topic)` 对；其中 R03 为 5 项、R08 为 3 项。
- 证据等级：`verified` = 公式卡所列入口、前置、输出和副作用全部与实跑对齐；`cross-checked` = 静态关系/跨表不变量由独立路径核对；`unverified` = 不能把局部入口外推到玩家端到端规则。

## 2. R01–R08 统一证据索引

| R | 研究域 | Batch-1b 不变量锚点 | 公式卡（全部 36 张中的对应子集） | 实跑用例 | 覆盖要点 | 结论 |
|---|---|---|---|---:|---|---|
| R01 | 命令额度、阶段与跨月 | 场景阶段、席位、年月字段为 `cross-checked` | `strategy-01..04`, `strategy-15`（5） | 以 Batch-2a 汇总为准 | 正常、席位/月份边界、最后一令/零令反例、确认取消；无随机卡 | `verified` 仅限卡片入口；玩家全链仍未证 |
| R02 | 产出、库存与内政写回 | 城池库存、人口、产出索引、拓扑为 `cross-checked` | `strategy-05..08`, `strategy-16`（5） | 以 Batch-2a 汇总为准 | 正常、库存/容量阈值、上下溢反例、超卖/越界；无随机卡 | 局部算式 `verified`，周期和收费链未证 |
| R03 | 经验、成长与宽字段 | 将记录、属性域、状态分离为 `cross-checked` | `strategy-09`, `strategy-10`, `strategy-17`, `tactical-13`（4） | Batch-2a 与 Batch-2b 均有覆盖 | 阈值 `< / = / >`、顶级/封顶、奇数与溢出、混合侧；无随机卡 | 局部成长写点 `verified`，经验来源和全字段未证 |
| R04 | 地形、邻接与战场占位 | 地形类别与匿名拓扑为 `cross-checked` | `tactical-01..04`（4） | 以 Batch-2b 汇总为准 | 象限/类别边界、四向/编码间隙/回绕反例、敌我与空槽 | 读取和局部判定 `verified`，移动全链未证 |
| R05 | 计谋、交锋与单挑 | 计谋资格目录为 `cross-checked`；兵种/战场动态未证 | `tactical-05..12`, `tactical-14`（9） | 以 Batch-2b 汇总为准 | 多类前置、相邻/占位、距离阈值、成功/失败双随机、HP 边界、拒绝分支 | 局部门和局部回写 `verified`，玩家端到端未证 |
| R06 | 招募、外交、灭亡与继任 | 势力槽和登场引用为 `cross-checked` | `strategy-11`, `strategy-12`, `strategy-18`（3） | 以 Batch-2a 汇总为准 | 计数高低半字节、时间/状态阈值、拒采/成功双随机、满槽、重复为空 | 局部槽写回 `verified`，处置与终局顺序未证 |
| R07 | 战略/战术 AI | 邻接拓扑为 `cross-checked` | `ai-01..03`（3） | 以 Batch-2b 汇总为准 | 同分首选、容量边界、后备重采、补给方向双随机、尝试/失败/不尝试 | 局部决策 `verified`，完整轮次与难度未证 |
| R08 | 极值、显示与重复写 | 库存上限、拓扑和字段边界为 `cross-checked` | `strategy-13`, `strategy-14`, `strategy-19`（3）；R08 重跑覆盖 `tactical-02`, `tactical-06`, `tactical-08..11`, `ai-02` 极值 | 两批合计 R08 覆盖 | 正常、钳制临界、显示截断、坐标/符号/下溢/回绕反例、重复写 | 危险回绕不可进入产品；合法重放仍未证 |

### 2.1 36 张公式卡逐卡台账

下表给出每张卡的冻结证据级别和覆盖签名。`N`=正常，`T`=阈值/边界，`X`=反例或越界输入，`D`=双随机（成功与拒采/失败）。

| 卡键 | 域 | 等级 | 覆盖 |
|---|---|---|---|
| `strategy-01` | R01 | verified | N/T/X |
| `strategy-02` | R01 | verified | N/T/X |
| `strategy-03` | R01 | verified | N/T/X |
| `strategy-04` | R01 | verified | N/T/X |
| `strategy-05` | R02 | verified | N/T/X |
| `strategy-06` | R02 | verified | N/T/X |
| `strategy-07` | R02 | verified | N/T/X |
| `strategy-08` | R02 | verified | N/T/X |
| `strategy-09` | R03 | verified | N/T/X |
| `strategy-10` | R03 | verified | N/T/X |
| `strategy-11` | R06 | verified | N/T/X |
| `strategy-12` | R06 | verified | N/T/X/D |
| `strategy-13` | R08 | verified | N/T/X |
| `strategy-14` | R08 | verified | N/T/X |
| `strategy-15` | R01 | verified | N/T/X |
| `strategy-16` | R02 | verified | N/T/X |
| `strategy-17` | R03 | verified | N/T/X |
| `strategy-18` | R06 | verified | N/T/X |
| `strategy-19` | R08 | verified | N/T/X |
| `tactical-01` | R04 | verified | N/T/X |
| `tactical-02` | R04/R08 | verified | N/T/X |
| `tactical-03` | R04 | verified | N/T/X |
| `tactical-04` | R04 | verified | N/T/X |
| `tactical-05` | R05 | verified | N/T/X |
| `tactical-06` | R05/R08 | verified | N/T/X/D |
| `tactical-07` | R05 | verified | N/T/X/D |
| `tactical-08` | R05/R08 | verified | N/T/X |
| `tactical-09` | R05/R08 | verified | N/T/X/D |
| `tactical-10` | R05/R08 | verified | N/T/X/D |
| `tactical-11` | R05/R08 | verified | N/T/X/D |
| `tactical-12` | R05 | verified | N/T/X |
| `tactical-13` | R03/R08 | verified | N/T/X |
| `tactical-14` | R05 | verified | N/T/X |
| `ai-01` | R07 | verified | N/T/X/D |
| `ai-02` | R07/R08 | verified | N/T/X/D |
| `ai-03` | R07 | verified | N/T/X/D |

Batch-2b 的 R08 极值重跑只增加卡片的边界证据，不创建新公式卡；因此总数仍为 36。

## 3. 未证实与 M2 原创决定登记册

登记格式：`主题` → **原创决定，非原作结论**。决定只定义 M2 可实现的产品合同；它们不改变已冻结的实跑结果，也不得写入“对拍通过”统计。Owner 与架构师须逐项确认后才能进入 `core-sim`。

### 3.1 Batch-1b 动态集合

| 主题 | **原创决定，非原作结论** |
|---|---|
| `equipment` 目录 | M2 仅提供一个原创唯一装备，持有者显式绑定，修正类型限定为一个可解释类别；卸装和转移均为事务命令。 |
| `troop_types` 目录 | M2 提供两种原创兵种；每种兵种对 `plain`/`water`/`mountain` 使用独立代价函数，代价不得小于一步；越界直接非法拦截。 |
| `units` 集合 | 战场单位与将领采用单一归属源；驻城和出征互斥，空槽为显式状态，不用坐标哨兵推断存活。 |
| `duels` 集合 | 单挑必须拥有资格预检、接受/拒绝、逐轮结算、军团回写和封口事件；拒绝不是失败扣费。 |
| `ai_decisions` 集合 | AI 只从公开状态和合法候选中选择；无合法候选结束本阶段并写原因，不追加隐藏资源或行动。 |
| `interactions_events` 集合 | 任务键、事件键和日志结构按 Batch-3 交互蓝图冻结；非法、合法失败、取消使用不同事件键。 |
| `field_specs` 集合 | 每个可写字段标记单位、合法域、缺失语义、可见性和持久化；未知不填默认数值。 |
| `formula_cards` 集合 | 卡片只作为 M2 适配与回归索引；原创公式必须另列来源为 `m2-original`，不能冒充研究卡。 |
| `test_cases` 集合 | 每个 R 项至少有正常、边界、反例；随机项增加成功/拒采；端到端命令需单独断言非法、合法失败、取消和重放。 |

### 3.2 Batch-2a / Batch-2b 未证实主题

| R | 主题（逐条保留） | **原创决定，非原作结论** |
|---|---|---|
| R01 | `illegal-command-end-to-end` | 非法命令在 UI 预检层拦截，余额、资源、随机游标和日志提交均不变化；失败尝试另走结算分支。 |
| R01 | `legal-attempt-failure-charging` | 合法失败只扣命令说明的成本，成本在确认前预览；同一命令失败重试使用新的事务键，不重复结算。 |
| R01 | `other-cancellations-and-quota-special-overrides` | 取消、忙、委任和自动事件不获得额外命令；所有特殊额度由规则版本显式配置。 |
| R01 | `all-command-dispatch-and-monthly-event-order` | 阶段顺序固定为月初→玩家命令→战斗/AI→战后→月结；同月冲突按终局封口优先。 |
| R02 | `garrison-consumption-and-starvation` | 驻军与远征分别按单位计粮；缺粮进入明确惩罚状态，不产生负库存，不跳过月结。 |
| R02 | `capture-month-income-order` | 城池易主先结算战果，再决定本月可领取的收入；每城每月最多结算一次。 |
| R02 | `in-transit-loss` | 运输在路径每个结点只生成一次确定性损耗，缺路即失败并原子回滚；现代模式预览上限。 |
| R02 | `all-development-trade-eligibility-and-settlement` | 开发、贸易、征兵、招募先预检全部条件，批量命令任一项非法则不部分提交。 |
| R03 | `experience-award-and-level-thresholds` | 经验来源分为参与、击破、结算三类，每类每事件至多发放一次；等级逐级推进并封顶。 |
| R03 | `experience-source-coverage-and-growth-other-fields` | **原创决定，非原作结论**：M2 将经验来源分为参与、击破、结算三类，逐事件最多发放一次；未列来源不自动发放。 |
| R03 | `growth-and-ability-caps` | 属性成长使用版本化阈值，基础属性和临时修正分离；任何增长均受字段合法域约束。 |
| R03 | `wide-field-semantic-identity-equipment-and-modifiers` | 宽字段不默认解释为装备或经验；M2 由显式字段映射装备修正，禁止隐式转换。 |
| R03 | `officer-specific-tactic-exceptions` | 计谋资格由公开技能条件表达；例外条件在规则数据中列出，未知条件不得隐藏放行。 |
| R06 | `recruit-identity-exceptions-other-entrypoints-and-full-roster-edge` | 招募只从公开候选池选取；满编、错误归属、已出征和重复提交均无副作用。 |
| R06 | `prisoner-disposition` | 俘虏默认进入待处理队列，释放、招募、交换各自需要确认；委任不得自动处置。 |
| R06 | `alliance-encoding-expiry-effects` | 同盟记录使用显式对端、到期月和状态；到期在月结一次性转换，不借用位计数推断语义。 |
| R06 | `last-city-and-succession-order` | 末城易主先处理归属，再处理君主退出与继任；无合法继任则触发灭亡。 |
| R06 | `victory-defeat-tie-break` | 同一结算同时满足胜负时，已达成的玩家胜利谓词优先；裁决只发生一次并立即封口。 |
| R08 | `other-extremes-and-ui-paths` | 所有写回使用宽算术、显式上下限和错误提示；呈现层不得反向改变核心状态。 |
| R08 | `duplicate-reward-reachability-and-replay-idempotency` | 结算事务使用稳定键去重；重复提交返回原结果，不再次发奖励或推进随机游标。 |
| R04 | `complete-movement-cost-matrix` | 两兵种×三地形成本表由 M2 原创数据定义；不可达是合法性结果而非负成本。 |
| R04 | `pathfinding-and-live-slot-collision` | 路径搜索只使用已校验格和占用；碰撞在提交前预检，失败不改变单位位置。 |
| R04 | `siege-elimination-retreat-and-city-settlement` | 攻城、击破、撤退和城池归属是同一有序事务；无撤退点时按战斗规则进入战果结算。 |
| R05 | `end-to-end-validation-and-failure-charging` | 计谋命令经过资格→资源→随机尝试→持续状态四步；失败按显式成本结算。 |
| R05 | `tactic-traversal-and-composite-resolution` | 复合计谋按稳定顺序逐目标处理；任一步失败记录原因，禁止部分隐藏写回。 |
| R05 | `status-tick-and-expiry` | 状态在月结/战斗结束的指定阶段衰减；到期事件只清理一次并可复盘。 |
| R05 | `challenge-eligibility-and-player-confirmation` | 单挑挑战必须停在玩家确认；拒绝保留军团状态并写明后果，不取胜负随机数。 |
| R05 | `response-reachability-and-full-duel-flow` | 接受后按逐轮状态机推进，胜负、撤出、平局和忙保护均有终止条件。 |
| R05 | `simultaneous-zero-global-tie-retreat-and-post-duel-settlement` | 双方同时归零采用显式平局裁决；战场撤退与战后归属分开处理，终局优先级固定。 |
| R07 | `full-tactical-ai-round-and-action-execution` | AI 每次行动重新计算合法候选，执行与玩家共享同一预检和成本，不得凭空增加资源。 |
| R07 | `strategic-ai-multi-city-coordination` | 多城 AI 先按防线、粮、威胁排序，再逐城提交；同分按稳定匿名 ID。 |
| R07 | `ai-dispatch-side-effects-beyond-tested-branches` | AI 的运输、招募、撤退和外交均写普通事件日志，失败不重试无上限。 |
| R07 | `prng-distribution-and-replay` | M2 使用显式 PRNG 游标；预览不取样，固定种子重放逐事件一致。 |
| R08 | `other-tactical-extremes-and-duplicate-settlement-reachability` | 战术写回和战后结算共用范围检查与幂等事务，异常输入拒绝而非回绕。 |

以上 43 项主题全部进入登记册；`original_decisions_count` 以工具生成的主题对计数为准，`remaining_unmapped_unverified == []` 且 `extra_unmatched_decisions == []` 才能进入退出审计。所有条目都必须在门禁会议留下 Owner/架构师决定记录；在确认前只能称“草案”。

## 4. M2 原创垂直切片边界样例

### 4.1 数据与连通拓扑

- **实体**：5 座匿名城 `city-001..005`，其中 `city-003` 为中立；2 方 `faction-001/002`；12 名匿名将 `officer-001..012`；3 类地形 `plain`、`water`、`mountain`；2 种兵种 `mobile`、`guard`；2 类计谋 `control`、`support`；1 件唯一装备 `equipment-001`。
- **人员分配**：`city-001` 驻 `officer-001/002`，`city-002` 驻 `officer-003/004`，`city-003` 无驻将，`city-004` 驻 `officer-009/010`，`city-005` 驻 `officer-011/012`；`officer-005` 与 `unit-001`、`officer-007` 与 `unit-002` 分别处于出征状态；`officer-006/008` 为无归属 inactive。城池驻将、将领城市/状态、单位将领/出征状态三方必须互相引用。
- **连接**：`city-001—city-002—city-003—city-004—city-005` 构成主链，并增加 `city-001—city-005` 回环。所有边双向；运输必须沿已登记边，跨越中立城不自动改变归属。
- **初态**：两方各控制两城，中立城无驻将；每方两城各驻两将，其余将处于可招募/不可行动状态；一件装备持有者唯一。具体资源用合成夹具初始化，不引用研究数值。
- **战区**：主链分别提供三类地形的可达样例；`mobile` 对水域成本较低、`guard` 对山地成本较低，另一地形组合形成合法但更昂贵的边界，越界或无路均为非法。

### 4.2 R01–R08 / M2-01..M2-07 场景矩阵

| 场景 | 断言与操作 | 预期证据 |
|---|---|---|
| `slice-r01` / M2-01 | 将余令设为 `0` 和 `1`；分别取消、非法目标、合法但失败的运输 | `0` 令不能提交；取消不改状态；非法与合法失败事件分离，后一项只扣声明成本 |
| `slice-r02` / M2-05 | 建立“缺粮”和“刚够”两份初态，执行驻军/月结与跨城运输 | 缺粮进入原创惩罚；刚够恰好通过；运输损耗只发生一次，库存不负不重复 |
| `slice-r03` / M2-04 | 将领达到升级边界前后参与交锋，随后查看技能/计谋资格 | 经验只结算一次，升级解锁可见，临时修正与永久成长分离 |
| `slice-r04` / M2-03 | 以两兵种在三地形移动，尝试满编与越界，设置 live-slot 碰撞 | 合法范围和成本与提交一致；满编可提交，越界/碰撞非法且无写回 |
| `slice-r05` / M2-04 | 计谋成功、合法失败、非法拦截各跑一次；相邻双方执行单挑胜与拒绝 | 成功/失败各有成本与战报；非法不取样；单挑胜负和拒绝都回写可复盘结果 |
| `slice-r06` / M2-06 | 月初、出征前、战后保存并刷新；读取兼容档、坏档和不兼容档 | 合法档继续 20 条命令一致；坏档/不兼容明确拒绝，不覆盖最近好档 |
| `slice-r07` / M2-02 | classic 与 modernized 使用相同固定输入；现代执行批量预检及最近命令撤销 | 两模式核心合法性一致；现代批量为原子一步、预览不取样；撤销恢复确定性命令前状态 |
| `slice-r08` / M2-07 | 达成统一与败亡的两份终局初态；测试同月末城、君主退出和交权冲突 | 终局只触发一次，之后战斗命令被封口；冲突按原创顺序裁决并记录 |

### 4.3 经典与现代差异的可验收样例

1. **批量内政**：经典对两个己方城逐项确认两步；现代先批量预检并一次原子确认。两者资源净变化相同，现代日志只生成一个可撤销确定性命令。
2. **风险预览**：经典显示合法范围、成本和禁用原因；现代追加伤害上下界与成功概率区间。预览前后核心状态和随机游标摘要必须相同。
3. **委任边界**：现代委任仅执行明确授权的内政候选；出征、出售装备、处置俘虏永远需要玩家命令。撤销未生效委任不越过月结封口。
4. **最近命令撤销**：现代在敌方响应前撤销一次确定性运输，恢复库存、额度、归属和日志差异；随机揭示、交权、跨月、终局之后均拒绝。经典所有撤销按钮均不可见。

## 5. 门禁签字与证据要求

退出包必须同时给出：36 张卡、405 条实跑用例、Batch-1b 静态摘要、R01–R08 矩阵、原创决定登记数 **43**、`contract_digest`、`conflicts: 0`、`remaining_unmapped_unverified: []` 和 `extra_unmatched_decisions: []`。每条 M2 证据包含用例键、规则版本、模式、种子、前置、操作、预期/实际、首个分歧、脱敏证据位置、复核角色与结论。任何原创决定未签字，只能保持 `pending_owner`，不得以 M1 对拍绿色替代确认。
