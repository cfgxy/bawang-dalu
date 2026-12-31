import { activeOfficer } from './factions.js';
import type { State } from './types.js';
import { formationProfiles } from './v3Formations.js';
import { computeFactionOrderBudget } from './v3Economy.js';
import { getFireFlammability } from './fireTerrain.js';

const nonNegativeInteger = (value: number) => Number.isSafeInteger(value) && value >= 0;
const mapCoordinate = (value: number | undefined) => typeof value === 'number' && value >= 0 && value <= 1;
const nonBlankString = (value: unknown) => typeof value === 'string' && value.trim().length > 0;
const cityRanks = ['capital', 'commandery', 'pass', 'neutral'];
const routeKinds = ['road', 'water', 'mountain'];
const troopTypes = ['mobile', 'guard', 'naval', 'archer'];

const officerArchetypes = ['ruler', 'strategist', 'warrior', 'commander', 'admiral', 'civil'];

function indexById<T extends { id: string }>(items: T[]): Map<string, T> {
  const index = new Map<string, T>();
  for (const item of items) index.set(item.id, item);
  return index;
}

export function validateStateInvariants(state: State) {
  const errors: string[] = [];
  const cities = indexById(state.cities);
  const factions = indexById(state.factions);
  const officers = indexById(state.officers);
  const edges = indexById(state.edges);
  const equipment = indexById(state.equipment);
  const equipmentIds = new Set<string>();
  if (state.version !== 1 || !['classic', 'modernized'].includes(state.ruleMode) || state.scenarioId !== 'national-campaign'
    || !['classic', 'standard', 'advanced'].includes(state.aiDifficulty) || !['strategic', 'prebattle', 'battle', 'ended'].includes(state.phase)
    || typeof state.ended !== 'boolean' || !nonNegativeInteger(state.step) || !nonNegativeInteger(state.month) || state.month > 11 || !nonNegativeInteger(state.year) || state.year < 1) errors.push('invalid state metadata');
  if (cities.size !== state.cities.length || factions.size !== state.factions.length || officers.size !== state.officers.length) errors.push('duplicate entity');
  const activeFaction = factions.get(state.activeFactionId);
  if (!activeFaction || (!state.ended && activeFaction.ended) || state.factions.filter(({ player }) => player === true).length !== 1) errors.push('invalid active or player faction');
  if (cities.size !== 24 || factions.size < 6 || officers.size < 96
    || Array.from({ length: 96 }, (_, index) => `officer-${String(index + 1).padStart(3, '0')}`).some((id) => !officers.has(id))) errors.push('incomplete national scenario');
  if (state.customFactionMeta && (state.customFactionMeta.factionId !== 'custom-faction-007' || !factions.has(state.customFactionMeta.factionId)
    || !Number.isInteger(state.customFactionMeta.flagColor) || state.customFactionMeta.flagColor < 0 || state.customFactionMeta.flagColor > 7
    || !Number.isInteger(state.customFactionMeta.flagPattern) || state.customFactionMeta.flagPattern < 0 || state.customFactionMeta.flagPattern > 7
    || !cities.has(state.customFactionMeta.siteCityId) || state.customFactionMeta.challengeMode !== true)) errors.push('invalid custom faction metadata');
  if (state.gameRules && (!['tight', 'standard', 'abundant'].includes(state.gameRules.resourceTier) || typeof state.gameRules.noAgingDeath !== 'boolean' || typeof state.gameRules.noBattleDeath !== 'boolean')) errors.push('invalid game rules');
  if (state.searchMissStreaks && Object.values(state.searchMissStreaks).some((value) => !nonNegativeInteger(value))) errors.push('invalid search streaks');
  if (state.searchClues && Object.values(state.searchClues).some((value) => !Array.isArray(value) || value.some((cityId) => typeof cityId !== 'string'))) errors.push('invalid search clues');
  if (state.rearDelegation && Object.values(state.rearDelegation).some((entry) => !entry || !['grain', 'levy', 'balanced'].includes(entry.policy) || entry.paused !== undefined && typeof entry.paused !== 'boolean')) errors.push('invalid rear delegation');
  const pairs = new Set<string>();
  for (const relation of state.diplomacy) {
    const ids = relation.factionIds;
    const [left, right] = ids;
    const key = left < right ? `${left}:${right}` : `${right}:${left}`;
    if (ids.length !== 2 || left === right || !factions.has(left) || !factions.has(right) || pairs.has(key)
      || !(relation.status === 'war' && relation.truceRemainingMonths === 0 || relation.status === 'truce' && Number.isInteger(relation.truceRemainingMonths) && relation.truceRemainingMonths > 0)) errors.push('invalid diplomatic relation');
    pairs.add(key);
  }
  let lastAuditStep = 0;
  for (const entry of state.undoAudit) {
    if (!nonNegativeInteger(entry.step) || entry.step <= lastAuditStep || entry.step > state.step || !nonNegativeInteger(entry.restoredStep)
      || entry.restoredStep !== entry.step - 2 || typeof entry.undoneCommandType !== 'string' || !entry.undoneCommandType) errors.push('invalid undo audit');
    lastAuditStep = entry.step;
  }
  const edgeIds = new Set<string>();
  for (const edge of state.edges) {
    if (edgeIds.has(edge.id) || edge.from === edge.to || !nonNegativeInteger(edge.transitLoss)
      || !cities.get(edge.from)?.edges.includes(edge.id) || !cities.get(edge.to)?.edges.includes(edge.id)) errors.push(`invalid edge ${edge.id}`);
    if ((edge.routeKind !== undefined && !routeKinds.includes(edge.routeKind))
      || (edge.corridor !== undefined && !nonBlankString(edge.corridor))) errors.push(`invalid edge metadata ${edge.id}`);
    edgeIds.add(edge.id);
  }
  const cityOwners = new Set<string>();
  for (const city of state.cities) {
    if (city.factionId !== null) {
      cityOwners.add(city.factionId);
      if (!factions.has(city.factionId)) errors.push(`city faction ${city.id}`);
    }
    if (!mapCoordinate(city.x) || !mapCoordinate(city.y) || !city.region) errors.push(`invalid city map position ${city.id}`);
    if (city.rank !== undefined && !cityRanks.includes(city.rank)) errors.push(`invalid city rank ${city.id}`);
    if (city.delegation != null && (!city.factionId || !['balanced', 'farm', 'commerce', 'defense', 'pacify'].includes(city.delegation))) errors.push(`invalid delegation ${city.id}`);
    for (const [index, officerId] of city.stationedOfficers.entries()) {
      if (city.stationedOfficers.indexOf(officerId) !== index) errors.push(`duplicate city officer ${officerId}`);
      const officer = officers.get(officerId);
      if (!officer || officer.status !== 'stationed' || officer.cityId !== city.id || officer.expeditionUnitId !== null || officer.factionId !== city.factionId) errors.push(`stationed reciprocity ${officerId}`);
    }
    for (const value of [city.population, city.food, city.gold, city.garrison, city.defense, city.farm, city.commerce, city.order ?? 50]) if (!nonNegativeInteger(value)) errors.push(`invalid city resource ${city.id}`);
    if ((city.order ?? -1) > 100 || city.population > 9999999 || city.garrison > 10000 || city.gold > 999999 || city.food > 999999) errors.push(`national city bounds ${city.id}`);
    for (const edgeId of city.edges) {
      const edge = edges.get(edgeId);
      if (!edge || edge.from !== city.id && edge.to !== city.id) errors.push(`dangling edge ${edgeId}`);
    }
  }
  for (const officer of state.officers) {
    if (officer.status === 'stationed') {
      if (!officer.cityId || !cities.get(officer.cityId)?.stationedOfficers.includes(officer.id)) errors.push(`missing city back-reference ${officer.id}`);
    }
    if (officer.status === 'inactive' && (officer.cityId !== null || officer.expeditionUnitId !== null || officer.factionId !== null)) errors.push(`inactive location ${officer.id}`);
    if (officer.status === 'captured') {
      if (officer.cityId !== null || officer.expeditionUnitId !== null || !officer.captorFactionId || !factions.has(officer.captorFactionId)
        || factions.get(officer.captorFactionId)?.ended || officer.captorFactionId === officer.factionId) errors.push(`captured location ${officer.id}`);
    } else if (officer.captorFactionId !== null) errors.push(`extraneous captor ${officer.id}`);
    if (officer.status === 'dead' && (officer.cityId !== null || officer.expeditionUnitId !== null || officer.factionId !== null || officer.captorFactionId !== null || officer.troops !== 0)) errors.push(`dead location ${officer.id}`);
    const { status, troopType, baseAttributes, loyalty, courtesyName, bio, archetype } = officer;
    if ((courtesyName !== undefined && !nonBlankString(courtesyName)) || (bio !== undefined && !nonBlankString(bio))
      || (archetype !== undefined && !officerArchetypes.includes(archetype))) errors.push(`invalid officer metadata ${officer.id}`);
    if (officer.morale !== undefined && (!nonNegativeInteger(officer.morale) || officer.morale > 100)) errors.push(`invalid morale ${officer.id}`);
    if (officer.compatibility !== undefined && (!nonNegativeInteger(officer.compatibility) || officer.compatibility > 100)) errors.push(`invalid compatibility ${officer.id}`);
    if ((status !== 'stationed' && status !== 'inactive' && status !== 'on-expedition' && status !== 'captured' && status !== 'dead')
      || (troopType !== 'mobile' && troopType !== 'guard' && troopType !== 'naval' && troopType !== 'archer')
      || officer.factionId !== null && !factions.has(officer.factionId) || !nonNegativeInteger(loyalty) || loyalty > 100
      || !nonNegativeInteger(officer.experience) || !nonNegativeInteger(officer.troops) || !nonNegativeInteger(officer.stamina)
      || !nonNegativeInteger(officer.troopLimit) || !nonNegativeInteger(officer.level) || !nonNegativeInteger(baseAttributes.martial)
      || !nonNegativeInteger(baseAttributes.intellect) || !nonNegativeInteger(baseAttributes.command) || !nonNegativeInteger(baseAttributes.defense)) errors.push(`invalid officer ${officer.id}`);
  }
  const holders = new Set<string>();
  for (const item of state.equipment) {
    if (equipmentIds.has(item.id)) errors.push(`duplicate equipment ${item.id}`);
    equipmentIds.add(item.id);
    if (!['weapon', 'armor', 'mount', 'book', 'aid'].includes(item.category) || !nonNegativeInteger(item.defenseModifier)) errors.push(`invalid equipment ${item.id}`);
    if (item.holderOfficerId !== null) { const holder = officers.get(item.holderOfficerId); if (item.ownerType !== 'officer' || item.ownerFactionId !== holder?.factionId) errors.push(`equipment ownership ${item.id}`); }
    if (item.ownerType === 'lost' && (item.holderOfficerId !== null || item.ownerFactionId !== null || item.ownerCityId !== null)) errors.push(`lost equipment ownership ${item.id}`);
    if (item.holderOfficerId !== null) {
      const slot = `${item.holderOfficerId}:${item.category}`;
      if (holders.has(slot)) errors.push(`duplicate equipment slot ${slot}`);
      holders.add(slot);
      const officer = officers.get(item.holderOfficerId);
      if (!officer || !officer.equipmentIds.includes(item.id)) errors.push(`equipment back-reference ${item.id}`);
    }
  }
  for (const officer of state.officers) {
    if (officer.equipmentIds.length > 1 && new Set(officer.equipmentIds).size !== officer.equipmentIds.length) errors.push(`duplicate officer equipment ${officer.id}`);
    for (const equipmentId of officer.equipmentIds) {
      const item = equipment.get(equipmentId);
      if (!item || item.holderOfficerId !== officer.id) errors.push(`equipment holder mismatch ${equipmentId}`);
    }
  }
  if (state.battle) {
    const ledger = state.battle.economyLedger;
    if (ledger) {
      for (const [sectionName, section] of Object.entries({ preTotal: ledger.preTotal, cityVault: ledger.cityVault, carried: ledger.carried,
        inBattleConsumed: ledger.inBattleConsumed, winnerRecoveredWounded: ledger.winnerRecoveredWounded, spoils: ledger.spoils,
        escapeLoss: ledger.escapeLoss, postWinner: ledger.postWinner, postLoserRetreated: ledger.postLoserRetreated })) {
        for (const [resource, value] of Object.entries(section)) if (!nonNegativeInteger(value)) errors.push(`invalid battle economy ledger ${sectionName}.${resource}`);
      }
      if (ledger.conserved && !(['troops', 'gold', 'food'] as const).every((resource) => ledger.postWinner[resource] + ledger.postLoserRetreated[resource]
        + ledger.escapeLoss[resource] + ledger.inBattleConsumed[resource] === ledger.preTotal[resource])) errors.push('battle economy ledger conservation mismatch');
    }
    const unitOfficers = new Set<string>();
    const tileKeys = new Set<string>();
    const { width, height } = state.battle;
    if (width !== undefined && (!Number.isSafeInteger(width) || width <= 0)) errors.push('invalid battle width');
    if (height !== undefined && (!Number.isSafeInteger(height) || height <= 0)) errors.push('invalid battle height');
    if (state.battle.commanderIds !== undefined) for (const [factionId, officerId] of Object.entries(state.battle.commanderIds)) {
      if (!state.factions.some((faction) => faction.id === factionId) || typeof officerId !== 'string'
        || !state.battle.units.some((unit) => unit.factionId === factionId && unit.officerId === officerId)) errors.push(`invalid battle commander ${factionId}`);
    }
    for (const tile of state.battle.tiles) {
      const key = `${tile.x},${tile.y}`;
      if (!Number.isSafeInteger(tile.x) || !Number.isSafeInteger(tile.y) || tile.x < 0 || tile.y < 0
        || width !== undefined && tile.x >= width || height !== undefined && tile.y >= height
        || tileKeys.has(key) || !['plain', 'water', 'mountain', 'forest', 'wall', 'gate', 'camp'].includes(tile.terrain)) errors.push(`invalid battle tile ${key}`);
      tileKeys.add(key);
      if (tile.burnState === 'burning' && getFireFlammability(tile) === 'none') errors.push(`water or stone tile burning ${key}`);
      if (tile.fireCooldownUntilRound !== undefined && !nonNegativeInteger(tile.fireCooldownUntilRound)) errors.push(`invalid fire cooldown ${key}`);
    }
    const hasBattleTile = (x: number, y: number) => Number.isSafeInteger(x) && Number.isSafeInteger(y) && tileKeys.has(`${x},${y}`);
    const livingPositions = new Set<string>();
    for (const unit of state.battle.units) {
      const key = `${unit.x},${unit.y}`;
      if (!hasBattleTile(unit.x, unit.y)) errors.push(`invalid battle unit position ${unit.id}`);
      if (unit.troops > 0 && !unit.eliminated) {
        if (livingPositions.has(key)) errors.push(`overlapping living battle units ${key}`);
        livingPositions.add(key);
      }
    }
    for (const gate of state.battle.gates ?? []) {
      if (!hasBattleTile(gate.x, gate.y)) errors.push(`invalid battle gate position ${gate.x},${gate.y}`);
      if (!nonNegativeInteger(gate.gateHp) || !nonNegativeInteger(gate.maxGateHp) || gate.gateHp > gate.maxGateHp) errors.push(`invalid battle gate durability ${gate.x},${gate.y}`);
    }
    for (const [name, camp] of [['attacker', state.battle.attackerCamp], ['defender', state.battle.defenderCamp]] as const) {
      if (camp && !hasBattleTile(camp.x, camp.y)) errors.push(`invalid ${name} camp position ${camp.x},${camp.y}`);
    }
    if (state.battle.activeDuel) {
      const duel = state.battle.activeDuel;
      if (duel.round < 1 || duel.round > duel.maxRounds || duel.maxRounds !== 10 || !['active', 'resolved'].includes(duel.status)
        || !Array.isArray(duel.log) || !state.battle.units.some((unit) => unit.id === duel.challengerId)
        || !state.battle.units.some((unit) => unit.id === duel.defenderId)) errors.push('invalid active duel');
    }
    for (const unit of state.battle.units) {
      // Eliminated units must have no troops; fate is terminal and only valid after elimination.
      if (!nonNegativeInteger(unit.troops) || !nonNegativeInteger(unit.stamina)) errors.push(`negative battle unit ${unit.id}`);
      if (typeof unit.woundedTroops === 'number' && typeof unit.killedTroops === 'number') {
        if (!nonNegativeInteger(unit.woundedTroops) || !nonNegativeInteger(unit.killedTroops)) errors.push(`invalid battle casualties ${unit.id}`);
        if (unit.initialTroops !== undefined && unit.troops + unit.woundedTroops + unit.killedTroops !== unit.initialTroops) errors.push(`battle casualty conservation ${unit.id}`);
        if (unit.maxTroops !== undefined && unit.troops + unit.woundedTroops > unit.maxTroops) errors.push(`battle unit over max available troops ${unit.id}`);
      }
      if (unit.eliminated === true && unit.troops !== 0 && unit.fate !== 'retreated') errors.push(`eliminated unit has troops ${unit.id}`);
      if (unit.maxTroops !== undefined && unit.troops > unit.maxTroops) errors.push(`battle unit over max troops ${unit.id}`);
      if (unit.fate !== undefined && !['captured', 'dead', 'routed', 'retreated'].includes(unit.fate)) errors.push(`invalid unit fate ${unit.id}`);
      if (unit.fate !== undefined && unit.eliminated !== true) errors.push(`living unit has fate ${unit.id}`);
      if (unit.retreatCityId !== undefined && (!nonBlankString(unit.retreatCityId) || unit.fate !== 'retreated' || !cities.has(unit.retreatCityId))) errors.push(`invalid retreat city ${unit.id}`);
      if (unit.maxTroops !== undefined && !nonNegativeInteger(unit.maxTroops)) errors.push(`invalid unit max troops ${unit.id}`);
      // Equipment and medicine counters are bounded resources; require their maxima.
      if (unit.weaponDurability !== undefined && (!nonNegativeInteger(unit.weaponDurability) || unit.maxDurability !== undefined && unit.weaponDurability > unit.maxDurability
        || unit.maxDurability === undefined)) errors.push(`invalid weapon durability ${unit.id}`);
      if (unit.maxDurability !== undefined && !nonNegativeInteger(unit.maxDurability)) errors.push(`invalid max durability ${unit.id}`);
      if (unit.healingItems !== undefined && (!nonNegativeInteger(unit.healingItems) || unit.maxHealingItems !== undefined && unit.healingItems > unit.maxHealingItems
        || unit.maxHealingItems === undefined)) errors.push(`invalid healing items ${unit.id}`);
      if (unit.maxHealingItems !== undefined && !nonNegativeInteger(unit.maxHealingItems)) errors.push(`invalid max healing items ${unit.id}`);
      {
        const required = [unit.maxTroops, unit.weaponDurability, unit.maxDurability, unit.healingItems, unit.maxHealingItems];
        if (required.some((value) => value === undefined || !nonNegativeInteger(value))) errors.push(`missing v3 battle unit resources ${unit.id}`);
        if (unit.maxTroops !== undefined && unit.troops > unit.maxTroops) errors.push(`v3 battle unit over max troops ${unit.id}`);
        if (unit.weaponDurability !== undefined && unit.maxDurability !== undefined && unit.weaponDurability > unit.maxDurability) errors.push(`v3 unit over max durability ${unit.id}`);
        if (unit.healingItems !== undefined && unit.maxHealingItems !== undefined && unit.healingItems > unit.maxHealingItems) errors.push(`v3 unit over max healing items ${unit.id}`);
      }
      if (unit.officerId !== null) {
        const officer = officers.get(unit.officerId);
        if (!officer || unitOfficers.has(unit.officerId)) errors.push(`battle officer ${unit.officerId}`);
        unitOfficers.add(unit.officerId);
        if (unit.fate === 'retreated') {
          if (!officer || officer.status !== 'stationed' || officer.expeditionUnitId !== null || officer.cityId !== unit.retreatCityId || officer.factionId !== unit.factionId) errors.push(`retreat reciprocity ${unit.officerId}`);
        } else if (!officer || officer.status !== 'on-expedition' || officer.expeditionUnitId !== unit.id || officer.cityId !== null || officer.factionId !== unit.factionId) errors.push(`expedition reciprocity ${unit.officerId}`);
      }
    }
    for (const [name, value] of Object.entries({ maxAttackerTroops: state.battle.attackerInitialTroops, attackerSupply: state.battle.attackerSupply, defenderSupply: state.battle.defenderSupply, defenderFoodConsumed: state.battle.defenderFoodConsumed, attackerStarveRounds: state.battle.attackerStarveRounds, defenderStarveRounds: state.battle.defenderStarveRounds })) {
      if (value !== undefined && !nonNegativeInteger(value)) errors.push(`invalid battle ${name}`);
    }
    const { defenderSupplyInitial, defenderSupply, defenderFoodConsumed } = state.battle;
    if (defenderSupplyInitial !== undefined && !nonNegativeInteger(defenderSupplyInitial)) errors.push('invalid battle defenderSupplyInitial');
    if (defenderSupplyInitial !== undefined && defenderSupply !== undefined && defenderSupply > defenderSupplyInitial) errors.push('defender supply exceeds initial supply');
    if (defenderSupplyInitial !== undefined && defenderFoodConsumed !== undefined && defenderFoodConsumed > defenderSupplyInitial) errors.push('defender food consumed exceeds initial supply');
    if (defenderSupplyInitial !== undefined && defenderSupply !== undefined && defenderFoodConsumed !== undefined
      && defenderSupply + defenderFoodConsumed !== defenderSupplyInitial) errors.push('defender supply conservation mismatch');
    if (state.battle.formations && Object.values(state.battle.formations).some((formation) => !formation || !Object.hasOwn(formationProfiles, formation))) {
      errors.push('invalid battle formation');
    }
    for (const officer of state.officers) if (officer.status === 'on-expedition' && !unitOfficers.has(officer.id)) errors.push(`orphan expedition ${officer.id}`);
  } else if (!state.prebattle || state.prebattle.mode !== 'wave') {
    if (state.officers.some((officer) => officer.status === 'on-expedition')) errors.push('expedition without battle');
  } else {
    const prep = state.prebattle;
    const prior = prep.priorBattleSnapshot;
    if (!prior) errors.push('wave missing prior battle snapshot');
    else {
      if (prior.attackerFactionId !== prep.attackerFactionId || prior.defenderFactionId !== prep.defenderFactionId
        || prior.sourceCityId !== prep.sourceCityId || prior.targetCityId !== prep.targetCityId) errors.push('wave prior battle snapshot mismatch');
      for (const unit of prior.units) {
        if (unit.factionId !== prep.attackerFactionId && unit.factionId !== prep.defenderFactionId && !(unit.factionId === null && !unit.officerId)) {
          errors.push(`invalid prior wave unit faction ${unit.id}`);
        }
        if (unit.officerId !== null) {
          const officer = officers.get(unit.officerId);
          if (!officer || officer.factionId !== unit.factionId) errors.push(`prior wave officer ownership ${unit.officerId}`);
          if (unit.fate === 'retreated' && (!officer || officer.status !== 'stationed' || officer.cityId !== unit.retreatCityId || officer.expeditionUnitId !== null)) {
            errors.push(`prior wave retreat reciprocity ${unit.officerId}`);
          }
        }
      }
      for (const officer of state.officers) if (officer.status === 'on-expedition') {
        const unit = prior.units.find((item) => item.officerId === officer.id && item.factionId === officer.factionId && item.fate !== 'retreated' && officer.expeditionUnitId === item.id);
        if (!unit) errors.push(`orphan expedition without prior wave unit ${officer.id}`);
      }
    }
  }
  if (state.phase === 'ended' !== state.ended) errors.push('ended phase mismatch');
  if ((state.phase === 'battle') !== (state.battle !== null)) errors.push('battle phase mismatch');
  if ((state.phase === 'prebattle') !== (state.prebattle != null)) errors.push('prebattle phase mismatch');
  if (state.prebattle) {
    const p = state.prebattle;
    if (p.selectedOfficerIds.length > 5 || p.isIsolatedCity !== (p.mode !== 'active' && p.retreatCandidates.length === 0)) errors.push('invalid prebattle preparation');
    if (p.mode !== 'wave' && p.ledger?.conserved !== true) errors.push('invalid prebattle ledger');
    if (p.mode !== 'wave' && p.ledger && !(['troops', 'gold', 'food'] as const).every((resource) => p.ledger.postWinner[resource] + p.ledger.postLoserRetreated[resource]
      + p.ledger.escapeLoss[resource] + p.ledger.inBattleConsumed[resource] === p.ledger.preTotal[resource])) errors.push('prebattle economy ledger conservation mismatch');
    if (p.ledger) for (const [sectionName, section] of Object.entries({ preTotal: p.ledger.preTotal, cityVault: p.ledger.cityVault, carried: p.ledger.carried,
      inBattleConsumed: p.ledger.inBattleConsumed, winnerRecoveredWounded: p.ledger.winnerRecoveredWounded, spoils: p.ledger.spoils,
      escapeLoss: p.ledger.escapeLoss, postWinner: p.ledger.postWinner, postLoserRetreated: p.ledger.postLoserRetreated })) {
      for (const [resource, value] of Object.entries(section)) if (!nonNegativeInteger(value)) errors.push(`invalid prebattle economy ledger ${sectionName}.${resource}`);
    }
  }
  if (cities.size === 0) errors.push('no cities');
  for (const officer of state.officers) if (officer.actedStrategicThisTurn !== undefined && typeof officer.actedStrategicThisTurn !== 'boolean') errors.push(`invalid strategic action marker ${officer.id}`);
  for (const faction of state.factions) {
    const budget = computeFactionOrderBudget(state, faction.id);
    if (!nonNegativeInteger(faction.commandsRemaining) || faction.commandsRemaining > budget.orderCap || !nonNegativeInteger(faction.orderCap ?? -1) || faction.orderCap !== budget.orderCap || !nonNegativeInteger(faction.ordersUsedThisTurn ?? -1) || state.phase === 'strategic' && faction.commandsRemaining !== budget.availableOrders || typeof faction.endedTurn !== 'boolean') errors.push(`invalid commands ${faction.id}`);
    if (!faction.ended) {
      const leads = (id: string) => {
        const officer = officers.get(id);
        return officer && officer.factionId === faction.id && activeOfficer(officer);
      };
      if (!leads(faction.rulerOfficerId) || faction.successorOfficerId !== null && (faction.successorOfficerId === faction.rulerOfficerId || !leads(faction.successorOfficerId))) errors.push(`invalid leadership ${faction.id}`);
    } else if (faction.ended && cityOwners.has(faction.id)) errors.push(`eliminated faction owns city ${faction.id}`);
  }
  return { valid: errors.length === 0, errors };
}
