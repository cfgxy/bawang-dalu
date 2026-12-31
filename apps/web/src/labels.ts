import type { Command, SimEvent, State } from '@bawang-dalu/core-sim';

export const modeLabel = { classic: '经典节奏', modernized: '现代改良' } as const;
export const phaseLabel = { strategic: '战略', prebattle: '战前', battle: '战术', ended: '终局' } as const;
export const troopTraits = { mobile: '高机动：基础移动 4 格', guard: '固守：全国战役中所受攻击伤害降低 10%', naval: '射程 2 格，水战减伤且便于水上机动', archer: '远射：射程 3 格，山地机动稳定' } as const;
export const troopLabel = { mobile: '骑兵', guard: '步兵', naval: '水师', archer: '弓兵' } as const;
export const traitLabel = {
  order: '整军', statecraft: '经国', foresight: '先识', 'tiger-guard': '虎卫', stratagem: '奇策', 'hold-city': '据城', 'popular-will': '众望', 'river-lord': '镇江', 'red-flame': '赤焰', 'strong-bow': '劲弓', pacify: '安众', awe: '威震', 'rear-guard': '断后', 'protect-army': '护军', 'observe-sky': '观天', rejuvenate: '回春', breakthrough: '破阵', steadfast: '持重', precision: '校射', tidewise: '识潮',
} as const;
export const traitDescription = {
  order: '主将开战时，己方各队士气 +4，至多100。', statecraft: '每月首次亲自发展商贸，额外 +2，至多100。', foresight: '每战首次受敌控制计，敌方命中率 −8pp。', 'tiger-guard': '相邻己方主将每战首次受普击，承伤 −10%。', stratagem: '每战首次施放伏兵，命中率 +8pp。', 'hold-city': '守方每战首次固守修门，额外修复城门耐久 +6。', 'popular-will': '开战参战部队 ≥4 队时，非主将友军士气 +5。', 'river-lord': '守方主将开战时，己方水师士气 +6，至多100。', 'red-flame': '每战首次对林地或干草施放火计，命中率 +8pp。', 'strong-bow': '弓兵每战首次距离 3 主动普击伤害 +10%。', pacify: '每战首次鼓舞成功，邻接友军士气 +4。', awe: '每战首次单挑获胜，敌方全军额外士气 −4。', 'rear-guard': '每战首次反击，反击伤害 +10%。', 'protect-army': '相邻友军每战首次受持续火伤，火伤 −20%。', 'observe-sky': '每战首次施放借风，体力消耗由 24 降至 18。', rejuvenate: '每战首次施放急救，额外清除目标混乱状态。', breakthrough: '每战首次主动普击，伤害 +6%。', steadfast: '每战首次受到普击，承伤 −6%。', precision: '每战首次距离 ≥2 主动普击，伤害 +6%。', tidewise: '每战首次在水域格受到普击，承伤 −8%。',
} as const;
export const tacticNameLabel: Readonly<Record<string, string>> = {
  'tactic-fire': '火计', 'tactic-flood': '水计', 'tactic-ambush': '伏兵', 'tactic-rockfall': '落石',
  'tactic-disrupt': '扰乱', 'tactic-feint': '伪报', 'tactic-rally': '鼓舞', 'tactic-heal': '急救', 'tactic-repair': '固守',
};
export const formationLabel = { fish: '鱼鳞', arrow: '锋矢', snake: '长蛇', crane: '鹤翼', round: '方圆' } as const;
export const formationSummary = { fish: '攻守均衡，阵列稳固。', arrow: '集中突击，攻强守弱。', snake: '纵列穿行，利于机动。', crane: '两翼展开，夹击敌阵。', round: '盾列合拢，重守轻攻。' } as const;
export const formationPosture = { fish: '前窄后密', arrow: '锐角突进', snake: '纵列穿行', crane: '两翼夹入', round: '盾列合拢' } as const;
export const terrainLabel = { plain: '平地', water: '水域', mountain: '山地', forest: '林地', wall: '城垣', gate: '城门', camp: '营寨' } as const;
export const statusLabel = { disrupted: '扰乱', rallied: '振奋', burning: '灼烧', slowed: '迟缓', fortified: '固守' } as const;
export const battleLabel = { field: '野战', siege: '攻城' } as const;
export const mapTemplateLabel = {
  'central-citadel': '中原城关',
  'jiangdong-waterfront': '江东水寨',
  'bashu-mountain-pass': '巴蜀山隘',
  'northern-plains': '河朔平原',
} as const;
export const restoreLabel = { 'month-start': '月初', 'pre-dispatch': '出征前', 'post-battle': '战后' } as const;
export const scenarioTitle = { 'national-campaign': '汉末群雄' } as const;
export const aiDifficultyLabel = { classic: '经典 AI', standard: '标准 AI', advanced: '进阶 AI' } as const;
export const delegationLabel = { balanced: '均衡发展', farm: '优先农田', commerce: '优先商贸', defense: '优先城防', pacify: '优先安民' } as const;
export const delegationDisclaimer = '委任仅管内政城防，不出征或处置装备俘虏。';
export const officerStatusLabel = { stationed: '驻守', 'on-expedition': '出征', inactive: '在野', captured: '俘虏', dead: '已故' } as const;
export const equipmentLabel = { weapon: '兵刃', armor: '甲胄', mount: '坐骑', book: '兵书', aid: '医护' } as const;
export const tacticEffect = {
  'tactic-fire': '火攻敌军并附加灼烧；林地增伤，水域伤害减半',
  'tactic-flood': '水势冲击敌军并击退一格；非水域伤害减半，全局持续两轮迟缓',
  'tactic-ambush': '仅可在山地或林地伏击，造成伤害、降低士气并扰乱一轮',
  'tactic-rockfall': '仅可对山地敌军施放，造成较高伤害并扰乱两轮',
  'tactic-disrupt': '扰乱敌阵，造成少量伤害并削弱其行动两轮',
  'tactic-feint': '伪报惑敌，降低士气、击退一格并扰乱两轮',
  'tactic-rally': '鼓舞己军，恢复三十体力、十五士气并振奋两轮',
  'tactic-heal': '急救己军，恢复至多八十兵；医护装备可提高恢复比例',
  'tactic-repair': '加固己军两轮；守方在城门附近可修复十点耐久',
} as const;
export const domesticLabel = { developFarm: '发展农田', developCommerce: '发展商贸', pacifyCity: '安抚民心', buildDefense: '修筑城防', levyTroops: '征募守军' } as const;
const commandLabels: Record<Command['type'], string> = {
  ...domesticLabel, transportSupply: '运输粮草', tradeFood: '米市交易', assignTroops: '编练部队', moveOfficer: '调动将领', searchCity: '寻访名士', rewardOfficer: '赏赐将领', recruitOfficer: '招募将领', transferEquipment: '调配装备',
  changeTroopType: '更换兵种', refillCityTroops: '补充兵力', batchDomestic: '批量内政', setDelegation: '设定委任', clearDelegation: '解除委任', setRearDelegation: '设定后方委任', clearRearDelegation: '解除后方委任',
  proposeTruce: '提议停战', demandSurrender: '劝降势力', persuadePrisoner: '说服俘虏', releasePrisoner: '释放俘虏', dismissPrisoner: '遣散俘虏',
  dispatchExpedition: '派兵出征', openPrebattle: '战前准备', updatePrebattle: '调整战前部署', confirmPrebattle: '确认部署', cancelPrebattle: '取消部署', retreatPrebattle: '战前撤退', surrenderPrebattle: '投降', endFactionTurn: '结束回合', undoLastCommand: '撤销上令', cancel: '取消选择', sample: '随机抽取',
  battleMove: '移动', battleWait: '待机', battleAttack: '攻击', battleUseTactic: '施计', battleUseItem: '使用药物', battleChallengeDuel: '发起单挑',
  battleRespondDuel: '回应单挑', duelAction: '单挑招式', battleRetreat: '撤退', battleEndTurn: '结束战术回合',
  battleBorrowWind: '借风', battleQuenchWater: '水计灭火', battleDouseFire: '扑火', battleChangeFormation: '更换阵型',
};
export function commandLabel(type: string) {
  return Object.hasOwn(commandLabels, type) ? commandLabels[type as Command['type']] : '指令';
}
export function percentage(value: number) {
  return new Intl.NumberFormat('zh-CN', { style: 'percent', minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}
export function regionName(region?: string) { return region ?? '天下'; }
export function equipmentSummary(state: State, ids: readonly string[]) {
  return state.equipment.filter(({ id }) => ids.includes(id)).map((item) => `${equipmentLabel[item.category]}·${item.name}`).join('、') || '无装备';
}
export const saveIssueLabel = {
  'not-started': '尚未开局。', locked: '当前操作已锁定。', 'restore-point': '战斗中不能存档。',
  'storage-write': '浏览器存储空间不足或无法写入，原有效存档未覆盖。',
} as const;
export const loadIssueLabel = {
  locked: '当前操作已锁定。', empty: '没有可读取的存档内容。', 'storage-read': '无法读取浏览器存储。',
  malformed: '不是有效的存档 JSON。', unsupported: '存档版本不受支持或格式不完整。',
  prng: '存档的随机状态不一致。', digest: '存档摘要不一致。', invariant: '存档状态未通过规则校验。',
} as const;

const reasonLabels: Readonly<Record<string, string>> = {
  'no wounded troops': '无伤兵可救',
  'not strategic phase': '当前不是战略阶段。', 'out-of-turn faction': '未轮到该势力行动。',
  'no commands remaining': '本月命令已用完，可结束回合。', 'faction turn ended': '本回合已结束。',
  'invalid source': '请选择己方出发城市。', 'friendly target': '不能向己方城市出征。',
  'unregistered route': '目标不在直接连通的路线。', 'invalid commander': '出征将领必须驻守在出发城市。',
  'insufficient troops': '出征兵数必须为正整数，且不超过将领兵力及城市守军。',
  'city not owned': '请选择己方城市。', 'invalid levy': '兵数须为正整数，且不能超过粮草或守军容量。',
  'development unavailable': '金钱不足，无法发展。', 'invalid transport': '选择相邻己方城市，且运输量不能超过粮草。',
  'invalid recruit': '需有空位的己方城市和在野将领。', 'invalid equipment transfer': '需选择装备和己方驻守将领。',
  'invalid troop type change': '须选择己方驻守将领。', 'batch only modernized': '仅现代改良支持批量内政。',
  '驻将均已满编': '驻将均已满编。', '城中无预备守军，请先征募守军': '城中无预备守军，请先征募守军。', '粮草不足': '粮草不足。',
  'empty batch': '请先选择城市或将命令加入队列。', 'unsupported batch command': '批量内政只支持农田、商贸、城防及征募。',
  'batch precheck failed': '队列整体未通过预检；请检查城市归属、资源和剩余命令。',
  'undo sealed': '撤销已封口：没有可撤销命令，或已交权、进入战斗、读取存档。',
  'game ended': '战局已结束。', 'pending duel': '请先回应单挑。', 'active duel': '逐轮单挑进行中，请先完成当前回合。', 'no pending duel': '没有待回应的单挑。',
  'no battle': '当前不在战斗中。', 'unit acted': '这支部队本轮已行动。', 'unreachable tile': '这个格子不可达。',
  'invalid attack': '攻击需要尚未行动的本方部队和相邻敌方目标。',
  'invalid tactic': '请检查计谋目标、距离、体力和行动资格。', 'invalid tactic target': '计谋与所选目标不匹配。',
  'target already rallied': '目标已振奋，体力和士气均充足。', 'target already fortified': '目标已固守，附近没有待修复的城门。',
  'missing tactic target': '请选择计谋目标。',
  'invalid item use': '当前部队无法使用敷药。', 'unit already at full strength': '部队兵力、体力和状态均无需恢复。',
  'invalid duel': '单挑需要相邻的敌方将领，且发起方尚未行动。',
  'invalid formation': '请选择有效阵型。', 'formation change unavailable': '当前回合无法更换阵型。',
  'invalid wait': '当前部队无法待机。',
  'no qualified stationed officer': '没有符合条件的驻守将领。', 'city starving': '城池缺粮，无法执行此操作。',
  'pacify unavailable': '金粮不足，无法安抚民心。',
  'no attacking unit': '没有可撤退的进攻部队。', 'no retreat route': '没有相邻的己方城市可供撤退。',
  'invalid retreat unit': '只能指挥当前行动方的部队撤退。', 'defense unavailable': '金钱不足或城防已达上限。',
  'equipment slot occupied': '该类装备栏已被占用。', 'active truce': '双方仍处于停战期。',
  'invalid diplomatic target': '请选择仍存续的其他势力。', 'invalid truce duration': '停战期限须为一至十二个月。',
  'insufficient truce gold': '没有金钱足够的己方城市。', 'target not critically weaker and adjacent': '目标须相邻且兵力、城池明显弱于己方。',
  'invalid prisoner': '该将领不是本方俘虏。', 'invalid prisoner or city': '请选择本方俘虏和有驻将空位的己方城市。',
  'invalid delegation policy': '请选择有效的城市委任方针。', 'no delegation': '此城尚未委任。',
  'cities not connected': '两座己方城池之间没有连续通路。',
  'insufficient food for troop assignment': '城中粮草不足，无法调整兵力。',
  'insufficient market resource': '城中金钱或粮草不足，无法完成米市交易。',
  'insufficient movement food': '调动将领所需粮草不足。',
  'insufficient reward resource': '赏赐所需金钱或粮草不足。',
  'insufficient supply': '出征军粮不足，或携粮不符合最低需求。',
  'insufficient tactic tier': '将领智略尚不足以施展此计。',
  'same troop type': '该将领当前已是此兵种，无需更换。',
  'cannot reward ruler': '君主无需赏赐', 'loyalty already full': '该武将忠诚已满，无需赏赐',
  'invalid duel faction': '当前单挑行动方不正确。',
  'unknown duel action': '请选择有效的单挑招式。', 'no active duel': '当前没有进行中的单挑。',
  'invalid gate attack': '所选部队无法攻击这座城门。',
  'invalid fire target': '请选择可施展火计的目标。', 'invalid water quench': '当前没有可用水计的目标。',
  'invalid fire douse': '当前没有可扑灭的邻近火势。', 'invalid borrow wind': '当前无法借风。',
  'invalid item': '当前无法使用此物品。', 'no healing items': '没有可用的敷药。',
  'invalid attack target': '请选择射程内的敌方目标。', 'invalid move actor': '请选择当前可行动的己方部队。',
  'out of turn': '当前未轮到己方行动。', 'not enough stamina': '体力不足。', 'target out of range': '目标超出行动范围。',
  'already at full troops': '部队兵力已满。', 'fire-resisted': '目标抵御了火计。',
  'invalid market city': '只有己方城池可以进行米市交易。',
  'invalid market trade': '米市交易数量或方向无效。',
  'invalid officer group': '出征编队须有一至五名将领，且包含主将。',
  'invalid officer movement': '将领必须驻守己方城池，目标城还需有空位。',
  'invalid refill city': '请选择本方城池。', 'invalid refill officer': '请选择本城驻守且可补兵的将领。',
  'invalid reward': '请选择己方驻守将领及有效赏赐数量。',
  'invalid search': '寻访需要合资格的驻将及足够金粮。',
  'invalid tactic terrain': '当前地形不适合施展此计。',
  'invalid troop assignment': '请选择本城驻将并输入非零整数兵力。',
  'invalid troop return': '将领兵力不足，或城中守军已满。',
  'monthly market limit': '本月米市交易额度已用尽。',
  'no stationed recruiter': '城中没有可主持招募的驻守将领。',
  'starving or city cooldown': '城池正在缺粮或整军，本月不能出征。',
  'troop carry cap': '守军不足，或将领带兵已达上限。',
  'ai turn': '敌方势力行动中，请使用电脑行动按钮。',
  'choose unit': '请先选择一支当前回合的未行动部队。',
  'invalid duel state': '待单挑的部队已不在当前战场。', 'missing unit': '未找到该部队。',
  'unsupported battle command': '战术阶段不能执行此命令。', 'unsupported strategic command': '战略阶段不能执行此命令。',
  'illegal command': '此命令不符合当前规则。',
  'invalid wind command': '当前无法借风。', 'wind unavailable': '当前风向或行动条件不允许借风。',
  'friendly occupied tile': '不能对己方部队所在格施放火计。', 'fire attempt already used': '本方本轮已施放过火计。',
  'fire cap reached': '战场火势已达上限。', 'command is outside the repeatable whitelist': '此命令不能重复执行。',
  'missing prebattle': '未找到战前准备状态。', '当前无法进入战前准备': '当前无法进入战前准备。', '无法还原战前状态': '无法还原战前状态。',
  'missing expedition': '缺少出征方案。',
};
export function reasonLabel(reason?: string): string {
  return reason ? (/[\u4e00-\u9fff]/.test(reason) ? reason : Object.hasOwn(reasonLabels, reason) ? reasonLabels[reason]! : '此命令不符合当前规则。') : '可执行。';
}
export function factionName(state: State, id: string | null) {
  return state.factions.find((faction) => faction.id === id)?.name ?? '中立';
}
export function officerName(state: State, id: string | null) {
  return state.officers.find((officer) => officer.id === id)?.name ?? '中立守军';
}

export function narrate(entry: SimEvent, state: State): string {
  const text = (key: string) => typeof entry[key] === 'string' ? entry[key] : undefined;
  const metric = (key: string) => typeof entry[key] === 'number' && Number.isFinite(entry[key]) ? entry[key] as number : undefined;
  const tile = () => {
    const match = text('tileId')?.match(/^(\d+),(\d+)$/);
    return match ? `第 ${Number(match[1]) + 1} 列、第 ${Number(match[2]) + 1} 行` : '战场地块';
  };
  const target = state.cities.find(({ id }) => id === text('targetCityId'))?.name;
  const city = state.cities.find(({ id }) => id === text('cityId') || id === text('sourceCityId'))?.name;
  const attacker = text('attackerFactionId') ? factionName(state, text('attackerFactionId')!) : undefined;
  const defender = entry.defenderFactionId === null ? '中立守军' : text('defenderFactionId') ? factionName(state, text('defenderFactionId')!) : undefined;
  const actor = text('officerId') ? officerName(state, text('officerId')!) : '阵前将士';
  const tactic = state.tactics.find(({ id }) => id === text('tacticId'))?.name ?? '计谋';
  const equipmentName = state.equipment.find(({ id }) => id === text('equipmentId'))?.name ?? '名器';
  switch (entry.type) {
    case 'sampled': return '已完成随机抽取。';
    case 'event-command-commit': {
      const prefix = [text('factionId') ? factionName(state, text('factionId')!) : '', city].filter(Boolean).join(' · ');
      return `${prefix ? `${prefix}：` : ''}${text('officerId') ? `${actor}已行` : '已执行'}${commandLabel(text('command') ?? '')}${target ? `，目的地${target}` : ''}。`;
    }
    case 'event-illegal-command': return `命令未执行：${reasonLabel(text('reason'))}`;
    case 'event-command-cancelled': return '已取消选择。';
    case 'event-undo-accepted': return '已撤销最近一次命令。';
    case 'event-undo-sealed': return '无法撤销，记录已封口。';
    case 'event-turn-handoff': return `${factionName(state, text('factionId') ?? null)}结束战略回合。`;
    case 'event-seasonal-harvest': {
      const kind = entry.kind === 'gold' ? '金钱' : '粮草';
      const cityCount = Array.isArray(entry.cities) ? entry.cities.length : 0;
      return `${metric('month') === undefined ? '本季' : `${metric('month')! + 1}月`}季收完成，${cityCount} 座城池共收${kind} ${metric('totalGain') ?? 0}。`;
    }
    case 'event-food-shortage': return `${city ?? '一座城池'}粮草短缺 ${metric('shortage') ?? 0}，守军、秩序与将领体力受到影响。`;
    case 'event-loyalty-unrest': return `${actor}忠心动摇，本月需留意安抚与赏赐。`;
    case 'event-save-migrated': return `旧版全国战役存档已迁移：版本 ${metric('fromVersion') ?? 1}→${metric('toVersion') ?? 2}。`;
    case 'event-month-open': return metric('month') === undefined ? '月度结算完成。' : `月度结算完成，${metric('month')! + 1}月开始。`;
    case 'event-dispatch-departure': return attacker && target
      ? `${attacker}${text('commanderId') ? `遣${officerName(state, text('commanderId')!)}` : ''}自${city ?? '本阵'}出征${target}，带兵 ${metric('troops') ?? '若干'} 人。`
      : '鼓角齐鸣，出征队伍已离城。';
    case 'event-battle-encounter': return attacker && defender && target
      ? `${attacker}与${defender}在${target}交兵，${entry.battleType === 'siege' ? '攻城战' : '野战'}开始。`
      : entry.battleType === 'siege' ? '城头旌旗相望，攻城战开始。' : '两军阵列相接，野战开始。';
    case 'event-move-commit': return '号旗一展，部队已移动。';
    case 'event-wait-commit': return '部队原地待命，结束本轮行动。';
    case 'event-attack-resolve': return metric('damage') === undefined
      ? `${actor}冲阵，交锋已结束。`
      : text('gate')
        ? `${actor}猛攻城门，削减 ${metric('damage')} 点耐久。`
        : `${actor}奋勇突进；交锋结束，敌军损兵 ${metric('damage')} 人。`;
    case 'event-legal-attempt-failed': return '军令已发，虚耗一番行动，未能得手。';
    case 'event-tactic-resolve': return entry.success
      ? tactic === '急救' && (metric('recovered') ?? 0) > 0 ? `${tactic}救回 ${metric('recovered')} 伤兵，余伤兵 ${metric('woundedTroops') ?? 0}。` : `${tactic}成功${metric('damage') ? `，敌阵损兵 ${metric('damage')} 人` : ''}。`
      : `阵前虚实难测，计谋未能奏效。`;
    case 'event-duel-offer': return '一将驰出阵前搦战，双方暂且收兵，等待回应。';
    case 'event-duel-start': return '两将策马出阵，逐轮单挑开始！';
    case 'event-market-trade': return `${city ?? '城池'}米市：${entry.direction === 'buy' ? '买入' : '卖出'}粮草 ${metric('amount') ?? 0}。`;
    case 'event-officer-discovered': return `${city ?? '城中'}寻访得贤：发现名士${actor}！`;
    case 'event-equipment-discovered': return `${city ?? '城中'}寻访得宝：发掘名器${equipmentName}，已入城库。`;
    case 'event-search-empty': return metric('gain') ? `${city ?? '城中'}寻访未遇贤才，获乡绅捐助金钱 ${metric('gain')}。` : `${city ?? '城中'}寻访未有所获。`;
    case 'event-officer-recruited': return `${actor}慨然出山，已登庸入驻${city ?? '城中'}。`;
    case 'event-officer-rewarded': return `赏赐${actor}${entry.reward === 'food' ? '粮草' : '金钱'} ${metric('amount') ?? 0}，忠诚有所提升。`;
    case 'event-equipment-looted': return `${target ?? '城池'}战后缴获名器${equipmentName}。`;
    case 'event-expedition-supply-consumed': return `出征军粮消耗 ${metric('amount') ?? 0}，尚余 ${metric('remaining') ?? 0}。`;
    case 'event-duel-action': {
      const action = { steady: '沉稳交锋', strike: '奋力猛击', guard: '谨慎守御', retreat: '鸣金退回' }[text('action') ?? ''] ?? '阵前交锋';
      return `单挑第 ${metric('round') ?? '本'} 轮：${action}，战况已更新。`;
    }
    case 'event-duel-outcome': {
      switch (entry.result) {
        case 'declined': return '应战方拨马回阵，已拒绝单挑。';
        case 'challenger-win': return '刀光过处，单挑结束，挑战方获胜。';
        case 'challenged-win': return '应战方回身占先，单挑结束，应战方获胜。';
        case 'tie': return '两将各不相让，单挑以平局告终。';
        case 'ongoing': return '数合过后，单挑未分胜负，双方收兵。';
        default: return '单挑已结算。';
      }
    }
    case 'event-battle-end-turn': return '战术行动权已交接。';
    case 'event-battle-withdrawal': {
      if (entry.singleUnit) {
        return `${typeof entry.officerId === 'string' ? officerName(state, entry.officerId) : '部队'}率残部撤回${target ?? '友军城池'}。`;
      }
      return entry.defender ? '守城方已撤往邻城。' : '进攻方已撤退。';
    }
    case 'event-burning-tick': return `灼烧造成 ${metric('damage') ?? 0} 点伤害。`;
    case 'fire-start': return `${tile()}燃起火势，火线开始蔓延。`;
    case 'fire-spread': return `烈焰蔓延至${tile()}，须防火势扩大。`;
    case 'fire-hit': return `${tile()}火伤 ${metric('damage') ?? 0}，${text('reason') === 'depot-blast' ? '粮仓爆燃波及部队' : '部队受到灼烧'}。`;
    case 'wind-borrow': return `${text('reason') === 'attacker' ? '攻方' : '守方'}借风改向，火势将随新风向推进。`;
    case 'fire-quench': return `${tile()}火势已被${text('reason') === 'manual-douse' ? '扑灭' : '水势压制'}。`;
    case 'tile-char': return `${tile()}燃料耗尽，留下焦土。`;
    case 'wind-shift': {
      const wind = { n: '北风', e: '东风', s: '南风', w: '西风' };
      const before = entry.before && typeof entry.before === 'object' ? (entry.before as Record<string, unknown>).wind : undefined;
      const after = entry.after && typeof entry.after === 'object' ? (entry.after as Record<string, unknown>).wind : undefined;
      return `风向由${wind[before as keyof typeof wind] ?? '平风'}转为${wind[after as keyof typeof wind] ?? '平风'}。`;
    }
    case 'depot-blast': return `粮仓在${tile()}遭火势引爆，爆燃波及周边部队。`;
    case 'event-unit-captured': return `${actor}兵败被俘，已押入敌营。`;
    case 'event-unit-killed': return `${actor}战死沙场，军械随之散失。`;
    case 'event-unit-routed': return `${actor}阵脚溃散，已退出战场。`;
    case 'event-supply-starvation': return `${text('factionId') ? factionName(state, text('factionId')!) : '一方'}断粮，士气受挫并发生 ${metric('attrition') ?? 0} 人损耗。`;
    case 'event-defender-supply-consumed': return `守城粮仓消耗 ${metric('amount') ?? 0}，尚余 ${metric('remaining') ?? 0}。`;
    case 'event-defender-supply-burn': return `粮仓遭焚，守城军粮减少 ${metric('amount') ?? 0}。`;
    case 'event-gate-defense-counter': return `城门守军放箭反击，攻军损兵 ${metric('damage') ?? 0}。`;
    case 'event-item-use': return `${actor}敷药救回 ${metric('recovered') ?? metric('amount') ?? 0} 伤兵，余药 ${metric('healingItems') ?? 0}/${metric('maxHealingItems') ?? 2}。`;
    case 'event-garrison-mobilized': return `${city ?? '城池'}紧急动员预备守军，补入守将麾下。`;
    case 'event-formation-change': return `${factionName(state, text('factionId') ?? null)}变换为${formationLabel[text('formation') as keyof typeof formationLabel] ?? '新阵型'}，各队依阵列整备。`;
    case 'event-rear-delegation-set': return `${city ?? '后方城池'}已设后方委任，方针为${delegationLabel[text('policy') as keyof typeof delegationLabel] ?? '均衡发展'}。`;
    case 'event-rear-delegation-cleared': return `${city ?? '后方城池'}已解除后方委任。`;
    case 'event-rear-delegation-skipped': return `${city ?? '后方城池'}本次后方委任未执行：${text('reason') ?? '条件不足'}。`;
    case 'event-rear-delegation-executed': return `${city ?? '后方城池'}依委任方针执行${commandLabel(text('command') ?? '')}。`;
    case 'event-officer-died': return text('cause') === 'aging'
      ? `${actor}寿终正寝，享年 ${metric('age') ?? '未载'} 岁。`
      : `${actor}在战阵中殒命。`;
    case 'event-storage-maintenance': return `${city ?? '城池'}仓储养护：${entry.resource === 'gold' ? '金钱' : '粮草'}修剪 ${metric('amount') ?? 0}。`;
    case 'event-delegation-executed': return `${city ?? '城池'}委任执行：${commandLabel(text('command') ?? '')}。`;
    case 'event-truce-agreed': return text('factionId') && text('targetFactionId') ? `${factionName(state, text('factionId')!)}与${factionName(state, text('targetFactionId')!)}遣使盟约，议停战 ${metric('durationMonths') ?? '数'} 月。` : '两方势力已达成停战协议，暂罢干戈。';
    case 'event-truce-expired': return '盟约期满，停战协议已到期。';
    case 'event-prisoner-captured': return `${actor}在${city ?? '阵前'}被${factionName(state, text('factionId') ?? null)}俘获。`;
    case 'event-prisoner-persuaded': return `${text('officerId') ? actor : '俘虏'}已归顺。`;
    case 'event-prisoner-persuade-failed': return '未能说服俘虏。';
    case 'event-prisoner-released': return '俘虏已获释。';
    case 'event-prisoner-dismissed': return '俘虏已遣散。';
    case 'event-faction-surrendered': return `${factionName(state, text('factionId') ?? null)}放下军旗，已投降。`;
    case 'event-ruler-succession': return `${officerName(state, text('officerId') ?? null)}继任领袖。`;
    case 'event-battle-settlement': {
      const verdict = entry.attackerWon ? '进攻方获胜' : '守城方获胜';
      if (!target || !attacker || !defender) return entry.attackerWon ? '战斗结算：进攻方占领目标。' : '战斗结算：守方击退来军，保住城市。';
      const losses = (key: string) => metric(key) === undefined ? '未记载' : `${metric(key)} 人`;
      return `${target}战斗结算：${attacker}对${defender}，${verdict}。攻方损兵 ${losses('attackerLosses')}，守方损兵 ${losses('defenderLosses')}，剩余城防 ${metric('gateDefenseRemaining') ?? '未记载'}。`;
    }
    case 'event-upgrade-unlock': return `${officerName(state, text('officerId') ?? null)}已升级，能力更新。`;
    case 'event-faction-eliminated': return `${factionName(state, text('factionId') ?? null)}失去所有城市。`;
    case 'event-unification-ending': return `${state.factions.find(({ player }) => player)?.name ?? '玩家'}获胜，战局结束。`;
    case 'event-defeat-ending': return `${state.factions.find(({ player }) => player)?.name ?? '玩家'}败亡，战局结束。`;
    case 'event-save-accepted': return entry.exported ? '已生成 JSON 存档。' : '存档已写入浏览器。';
    case 'event-save-rejected': return `存档被拒：${typeof entry.issue === 'string' && Object.hasOwn(saveIssueLabel, entry.issue) ? saveIssueLabel[entry.issue as keyof typeof saveIssueLabel] : '无法保存。'}`;
    case 'event-load-rejected': return `读档被拒：${typeof entry.issue === 'string' && Object.hasOwn(loadIssueLabel, entry.issue) ? loadIssueLabel[entry.issue as keyof typeof loadIssueLabel] : '无法读取。'}`;
    default: return '战局记录已更新。';
  }
}
