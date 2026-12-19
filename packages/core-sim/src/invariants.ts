import { activeOfficer } from './factions.js';
import type { State } from './types.js';

const nonNegativeInteger = (value: number) => Number.isSafeInteger(value) && value >= 0;

export function validateStateInvariants(state: State) {
  const errors: string[] = [];
  const cityIds = new Set(state.cities.map((city) => city.id));
  const factionIds = new Set(state.factions.map((faction) => faction.id));
  const officerIds = new Set(state.officers.map((officer) => officer.id));
  const equipmentIds = new Set<string>();
  if (state.version !== 1 || !['classic', 'modernized'].includes(state.ruleMode) || !['five-city', 'national-campaign'].includes(state.scenarioId)
    || !['classic', 'standard', 'advanced'].includes(state.aiDifficulty) || !['strategic', 'battle', 'ended'].includes(state.phase)
    || typeof state.ended !== 'boolean' || !nonNegativeInteger(state.step) || !nonNegativeInteger(state.month) || state.month > 11 || !nonNegativeInteger(state.year) || state.year < 1) errors.push('invalid state metadata');
  if (cityIds.size !== state.cities.length || factionIds.size !== state.factions.length || officerIds.size !== state.officers.length) errors.push('duplicate entity');
  const activeFaction = state.factions.find(({ id }) => id === state.activeFactionId);
  if (!activeFaction || (!state.ended && activeFaction.ended) || state.factions.filter(({ player }) => player === true).length !== 1) errors.push('invalid active or player faction');
  if (state.scenarioId === 'national-campaign' && (cityIds.size !== 24 || factionIds.size !== 6 || officerIds.size !== 96)) errors.push('incomplete national scenario');
  const pairs = new Set<string>();
  for (const relation of state.diplomacy) {
    const ids = relation.factionIds;
    const key = [...ids].sort().join(':');
    if (ids.length !== 2 || ids[0] === ids[1] || ids.some((id) => !factionIds.has(id)) || pairs.has(key)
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
      || ![edge.from, edge.to].every((id) => state.cities.find((city) => city.id === id)?.edges.includes(edge.id))) errors.push(`invalid edge ${edge.id}`);
    edgeIds.add(edge.id);
  }
  for (const city of state.cities) {
    if (city.factionId !== null && !factionIds.has(city.factionId)) errors.push(`city faction ${city.id}`);
    const seen = new Set<string>();
    if (state.scenarioId === 'national-campaign' && (![city.x, city.y].every((coordinate) => typeof coordinate === 'number' && coordinate >= 0 && coordinate <= 1) || !city.region)) errors.push(`invalid city map position ${city.id}`);
    if (city.delegation != null && (!city.factionId || !['balanced', 'farm', 'commerce', 'defense'].includes(city.delegation))) errors.push(`invalid delegation ${city.id}`);
    for (const officerId of city.stationedOfficers) {
      if (seen.has(officerId)) errors.push(`duplicate city officer ${officerId}`);
      seen.add(officerId);
      const officer = state.officers.find((item) => item.id === officerId);
      if (!officer || officer.status !== 'stationed' || officer.cityId !== city.id || officer.expeditionUnitId !== null || officer.factionId !== city.factionId) errors.push(`stationed reciprocity ${officerId}`);
    }
    for (const value of [city.population, city.food, city.gold, city.garrison, city.defense, city.farm, city.commerce]) if (!nonNegativeInteger(value)) errors.push(`invalid city resource ${city.id}`);
    for (const edgeId of city.edges) if (!state.edges.some((edge) => edge.id === edgeId && (edge.from === city.id || edge.to === city.id))) errors.push(`dangling edge ${edgeId}`);
  }
  for (const officer of state.officers) {
    if (officer.status === 'stationed') {
      if (!officer.cityId || !state.cities.find((city) => city.id === officer.cityId)?.stationedOfficers.includes(officer.id)) errors.push(`missing city back-reference ${officer.id}`);
    }
    if (officer.status === 'inactive' && (officer.cityId !== null || officer.expeditionUnitId !== null || officer.factionId !== null)) errors.push(`inactive location ${officer.id}`);
    if (officer.status === 'captured') {
      if (officer.cityId !== null || officer.expeditionUnitId !== null || !officer.captorFactionId || !factionIds.has(officer.captorFactionId)
        || state.factions.some((faction) => faction.id === officer.captorFactionId && faction.ended) || officer.captorFactionId === officer.factionId) errors.push(`captured location ${officer.id}`);
    } else if (officer.captorFactionId !== null) errors.push(`extraneous captor ${officer.id}`);
    if (!['stationed', 'inactive', 'on-expedition', 'captured'].includes(officer.status) || !['mobile', 'guard', 'naval'].includes(officer.troopType)
      || officer.factionId !== null && !factionIds.has(officer.factionId) || !nonNegativeInteger(officer.loyalty) || officer.loyalty > 100
      || ![officer.experience, officer.troops, officer.stamina, officer.troopLimit, officer.level, officer.baseAttributes.martial,
        officer.baseAttributes.intellect, officer.baseAttributes.command, officer.baseAttributes.defense].every(nonNegativeInteger)) errors.push(`invalid officer ${officer.id}`);
  }
  const holders = new Set<string>();
  for (const item of state.equipment) {
    if (equipmentIds.has(item.id)) errors.push(`duplicate equipment ${item.id}`);
    equipmentIds.add(item.id);
    if (!['weapon', 'armor', 'mount'].includes(item.category) || !nonNegativeInteger(item.defenseModifier)) errors.push(`invalid equipment ${item.id}`);
    if (item.holderOfficerId !== null) {
      const slot = `${item.holderOfficerId}:${item.category}`;
      if (holders.has(slot)) errors.push(`duplicate equipment slot ${slot}`);
      holders.add(slot);
      const officer = state.officers.find((value) => value.id === item.holderOfficerId);
      if (!officer || !officer.equipmentIds.includes(item.id)) errors.push(`equipment back-reference ${item.id}`);
    }
  }
  for (const officer of state.officers) {
    if (new Set(officer.equipmentIds).size !== officer.equipmentIds.length) errors.push(`duplicate officer equipment ${officer.id}`);
    for (const equipmentId of officer.equipmentIds) {
      const equipment = state.equipment.find((item) => item.id === equipmentId);
      if (!equipment || equipment.holderOfficerId !== officer.id) errors.push(`equipment holder mismatch ${equipmentId}`);
    }
  }
  if (state.battle) {
    const unitOfficers = new Set<string>();
    for (const unit of state.battle.units) {
      if (unit.troops < 0 || unit.stamina < 0) errors.push(`negative battle unit ${unit.id}`);
      if (unit.officerId !== null) {
        if (!officerIds.has(unit.officerId) || unitOfficers.has(unit.officerId)) errors.push(`battle officer ${unit.officerId}`);
        unitOfficers.add(unit.officerId);
        const officer = state.officers.find((item) => item.id === unit.officerId)!;
        if (!officer || officer.status !== 'on-expedition' || officer.expeditionUnitId !== unit.id || officer.cityId !== null || officer.factionId !== unit.factionId) errors.push(`expedition reciprocity ${unit.officerId}`);
      }
    }
    for (const officer of state.officers) if (officer.status === 'on-expedition' && !unitOfficers.has(officer.id)) errors.push(`orphan expedition ${officer.id}`);
  } else if (state.officers.some((officer) => officer.status === 'on-expedition')) errors.push('expedition without battle');
  if (state.phase === 'ended' !== state.ended) errors.push('ended phase mismatch');
  if ((state.phase === 'battle') !== (state.battle !== null)) errors.push('battle phase mismatch');
  if (cityIds.size === 0) errors.push('no cities');
  for (const faction of state.factions) {
    if (!nonNegativeInteger(faction.commandsRemaining) || faction.commandsRemaining > 4 || typeof faction.endedTurn !== 'boolean') errors.push(`invalid commands ${faction.id}`);
    if (!faction.ended && state.scenarioId === 'national-campaign') {
      const roster = state.officers.filter((officer) => officer.factionId === faction.id && activeOfficer(officer));
      if (!roster.some(({ id }) => id === faction.rulerOfficerId) || faction.successorOfficerId !== null && (faction.successorOfficerId === faction.rulerOfficerId || !roster.some(({ id }) => id === faction.successorOfficerId))) errors.push(`invalid leadership ${faction.id}`);
    } else if (faction.ended && state.cities.some((city) => city.factionId === faction.id)) errors.push(`eliminated faction owns city ${faction.id}`);
  }
  return { valid: errors.length === 0, errors };
}
