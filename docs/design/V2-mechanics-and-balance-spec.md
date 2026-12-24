# 汉末风云 v2.0-A 机制与平衡规格

## 版本合同与隔离层

全国剧本使用 `economyModel: 'seasonal-v2'`，导出 `saveVersion: 2` 与 `contentRevision: 'v2.0-a'`；`five-city` 教学切片继续使用 `saveVersion: 1`。`loadSave` 接受 v1/v2：读取旧的全国 v1 档时显式补齐新字段、保留实体，并追加 `event-save-migrated`（含 `warnings`），不得静默丢失城池、将领、装备。规则分为三层：`classic-probe` 只承载教学切片探针，`v2-balance` 只承载全国经济与兵制平衡，`history` 只承载 96 名将史料数据。

## 全国单位与初始基准

`population` 为 0..9,999,999 的整数（人）；`order`、`farm`、`commerce`、`defense` 为 0..100；`garrison` 为 0..10,000；`gold`、`food` 为 0..999,999。城倍率为 capital 1.15、commandery 1.00、pass/neutral 0.90。资本城约 60,000 人、70 忠、65 农、60 商、35 防、1,200 预备兵、650 金、1,700 粮；郡治约 40,000/60/55/45/25/800/420/1,300；有主关隘约 28,000/55/45/30/45/650/280/1,050；无主城约 30,000/50/48/40/15/600/250/1,000。初始在任将领领兵 250..400（不超过统率携行上限），体力 100、士气 80。

## 季收与月结算

民忠倍率：`orderMultiplier(order) = order < 40 ? 0.70 : order < 60 ? 0.85 : order < 80 ? 1.00 : order < 95 ? 1.15 : 1.25`。

四月（进入月的 `nextMonth === 3`）收金：`floor((pop / 1000) * (8 + 14 * commerce / 100) * orderMultiplier(order) * cityMultiplier)`；十月（进入月的 `nextMonth === 9`）收粮：`floor((pop / 1000) * (8 + 18 * farm / 100) * orderMultiplier(order) * cityMultiplier)`。收成每年各一次、库存封顶 999,999，并写 `event-seasonal-harvest`。

月粮耗为 `ceil((city.garrison + sum(stationedOfficer.troops)) / 40)`；战中/行军月额外 `ceil(troops / 50)`。`rollOverMonth` 顺序固定为：先扣粮并进行非毁灭性缺粮惩罚；再人口自然增长 `pop += floor(pop * (0.001 + 0.0015 * order / 100))`；驻将有粮恢复 22、无粮恢复 10（均封顶 100）；之后处理单次季收；最后对忠诚低于 25 的将领以确定性 PRNG 5% 写入 `event-loyalty-unrest`，不静默叛变。缺粮不产生负库存，不清空将领兵力。

## 命令额度与米市

月初额度按持城数一次性计算：`count <= 3 ? 3 : count === 4 ? 4 : count === 5 ? 5 : count <= 8 ? 7 : 8`；月内新占城不立即增加额度。米市基准价为 `[9,10,11,12,13,11,9,8,7,6,7,8][month0]`，`cityPrice = clamp(4,20,basePrice + floor((50-order)/20) - floor(commerce/50))`，买价 `cityPrice+1` 金/十粮，卖价 `max(2,cityPrice-2)` 金/十粮。交易量必须为 10 的正整数倍，总量不超过 `floor(population/100)`，卖粮后至少保留两个月粮耗；同月原地买卖必亏至少 3 金，零套利。

## 武将内政与兵制

发展农田耗 20 金/10 粮，商贸耗 25 金/5 粮；`workerBonus = clamp(0,6,floor(politics/30)+floor(charisma/50))`，`amount = clamp(8,22,8+workerBonus+floor(staminaBefore/50))`。安民耗 10 金/20 粮，忠增 `clamp(8,22,10+floor(charisma/12)+floor(politics/25))`，人口增 `floor(200+charisma*4)`。修防耗 30 金/5 粮，增防 `clamp(8,22,8+floor(command/30)+floor(politics/50))`。所有委任内政要求本城驻将体力至少 15，执行后扣 15 体力与 1 命令；委任策略为 balanced/farm/commerce/defense/pacify，批量内政先原子预检。

征兵量必须为 10 的正整数倍，忠诚至少 20；容量为 `min(10,000,floor(pop/30)+farm*5)`；耗金 `ceil(amount*0.20)`、耗粮 `ceil(amount*0.05)`，忠减 `clamp(0,5,ceil(amount/200))`。统率携行上限 `officerCarryCap = floor(200+6*command+80*level)`；编入/解编耗粮 `max(1,ceil(abs(delta)/100))` 与 1 命令。调将沿己方连通图 BFS；携兵粮耗 `max(1,ceil((troops+50)/40)*d)`，轻装调动退兵回源城、粮耗 d；目标驻将不超过 6。

运输支持粮/金，沿己方拓扑距离 d，损耗 `max(1,ceil(amount*min(0.25,0.05+0.02*(d-1))))`。寻访耗 20 金/10 粮/15 体力/1 命令，先确定性发现符合地望与年份的在野将，再发现入城装备，否则发放 30..70 资材或空手事件。登庸耗 30 金/10 粮/1 命令，成功率为 `clamp(5,90,45+floor((recruiter.charisma+ruler.charisma)/4)+floor(city.order/10)+10-floor(target.loyalty/2)-abs(recruiter.compatibility-target.compatibility)*2)`；失败仍记合法失败事件。赏金为 `20+ceil(amount/10)` 金并按魅力提升忠诚，赏粮 30 粮提升 5 忠诚，忠诚封顶 100 且清除动摇月数。

## 装备与计谋

18 件唯一装备为：青龙偃月刀、丈八蛇矛、青釭剑、倚天剑、方天画戟、古锭刀、雌雄双股剑、绝影、的卢、赤兔、孙子兵法、太平要术、遁甲天书、孟德新书、蚩尤甲、明光铠、连环甲、医药箱。归属类型为 officer/cityVault/factionVault/lost，附带 ownerCityId、ownerFactionId、discoveryCityId 与 weapon/armor/mount/book/aid 类别；调配不得跨势力瞬移。九种计谋目录为火计、水计、伏兵、落石、扰乱、伪报、鼓舞、急救、固守，名将使用显式 tacticIds。

## 60 月校准记录

1. 米市买卖价差修复为至少 3 金，验证同月买 10 再卖 10 始终亏损，移除套利路径。
2. 含驻将兵力粮耗分母由 25 校为 40；季收系数校为金 `8+14*commerce/100`、粮 `8+18*farm/100`，和平 60 月库存不出现饥荒。
3. 记录 v2.0-B 普攻基准：约 600 兵造成 142 伤，约 1 兵 4 伤，TTK 约 4..6 回合。
4. 锁定 officer-001..officer-096 的编号与姓名，并将 061..096 的寻访年份设为 200..201，保证开局前两年可发现。
5. 全国城池驻将容量由 4 升为 6，以支持多将守城与招贤。
