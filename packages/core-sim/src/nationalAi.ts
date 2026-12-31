import { computeReachableTiles, previewCommand } from './index.js';
import { monthlyCityConsumption, relationBetween } from './factions.js';
import { SCENARIO_START_YEAR } from './nationalScenario.js';
import { derivedOfficerAttributes } from './scenario.js';
import type { AiDifficulty, City, Command, Officer, RouteKind, State } from './types.js';
import { previewWindAndFire } from './v3Previews.js';
import { officerCarryCap } from './nationalEconomy.js';
import { troopProfiles } from './battle.js';
import { getFireFlammability, isTileIgnitable } from './fireTerrain.js';
import { previewLevyV36 } from './v3Economy.js';
import { getFactionAiPersonality, type FactionAiPersonality } from './v3AiPersonality.js';

const bounded = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const stationed = (state: State, city: City) => state.officers.filter((officer) =>
  officer.status === 'stationed' && officer.cityId === city.id && officer.factionId === city.factionId);

function officerPower(state: State, officer: Officer, troops: number): number {
  const { martial, defense, intellect } = derivedOfficerAttributes(state, officer.id);
  const usableTactics = state.tactics.filter((tactic) => officer.tacticIds.includes(tactic.id) && officer.stamina >= tactic.staminaCost).length;
  return troops * (1 + (martial + defense) / 400) + Math.min(troops, usableTactics * (4 + intellect / 20));
}

export function evaluateCityDefensePower(state: State, city: City, routeKind?: RouteKind): number {
  const rank = { capital: 36, pass: 12, commandery: 5, neutral: 0 } as const;
  const garrisonDefense = Math.min(city.garrison, 58) + Math.max(0, city.garrison - 58) * 0.15;
  const officerDefense = stationed(state, city).reduce(
    (sum, officer) => sum + 4 + officerPower(state, officer, officer.troops) * 0.06,
    0,
  );
  return garrisonDefense + officerDefense + city.defense * 0.5 + (city.rank ? rank[city.rank] : 0) + (routeKind === 'mountain' ? 12 : 0);
}

export function chooseNationalBattleCommand(state: State): Command | undefined {
  const battle=state.battle;
  if(!battle)return undefined;
  const preview=previewWindAndFire(state);
  const riskIds=new Set([...preview.unitRisks.attackerUnitIds,...preview.unitRisks.defenderUnitIds]);
  const actors=battle.units.filter((unit)=>unit.troops>0&&!unit.acted&&unit.factionId===battle.activeFactionId).sort((a,b)=>a.id.localeCompare(b.id));
  if(!actors.length)return undefined;
  const fires=battle.tiles.filter((tile)=>tile.burnState==='burning').sort((a,b)=>Number(b.hasWarehouse)-Number(a.hasWarehouse)||a.y*9+a.x-(b.y*9+b.x));
  const legal=(command:Command)=>previewCommand(state,command).valid;
  const injured = actors.filter((unit) => (unit.healingItems ?? 0) > 0 && unit.maxTroops !== undefined && unit.woundedTroops >= 25 && unit.troops < unit.maxTroops * .45)
    .map((unit) => {
      const rawHealCap = Math.min(unit.maxTroops! - unit.troops, Math.max(35, Math.ceil(unit.maxTroops! * .28)));
      const recoverable = Math.min(rawHealCap, unit.woundedTroops, unit.maxTroops! - unit.troops);
      return { command: { type: 'battleUseItem' as const, unitId: unit.id, itemKind: 'medicine' as const }, score: recoverable };
    });
  if (injured.sort((a, b) => b.score - a.score || a.command.unitId.localeCompare(b.command.unitId)).some((candidate) => legal(candidate.command))) {
    return injured.sort((a, b) => b.score - a.score || a.command.unitId.localeCompare(b.command.unitId)).find((candidate) => legal(candidate.command))!.command;
  }
  const rescue=actors.flatMap((actor)=>{
    const officer=state.officers.find((item)=>item.id===actor.officerId);
    const commands: Array<{command:Command;score:number}> = [];
    for(const fire of fires){
      const range=Math.abs(actor.x-fire.x)+Math.abs(actor.y-fire.y);
      const threatened = battle.units.some((unit) => unit.factionId === battle.activeFactionId && unit.troops > 0 && !unit.eliminated
        && (riskIds.has(unit.id) || Math.abs(unit.x - fire.x) + Math.abs(unit.y - fire.y) <= 1))
        || battle.activeFactionId === battle.defenderFactionId && fire.hasWarehouse;
      if(!threatened)continue;
      if(range<=1){const command:Command={type:'battleDouseFire',unitId:actor.id,x:fire.x,y:fire.y};if(legal(command))commands.push({command,score:fire.hasWarehouse?180:120});}
      if(officer?.tacticIds.includes('tactic-flood')&&range<=2){const command:Command={type:'battleQuenchWater',unitId:actor.id,x:fire.x,y:fire.y};if(legal(command))commands.push({command,score:fire.hasWarehouse?220:140});}
    }
    return commands;
  }).sort((a,b)=>b.score-a.score||JSON.stringify(a.command).localeCompare(JSON.stringify(b.command)));
  if(rescue[0])return rescue[0].command;
  const fireChoices=actors.flatMap((actor)=>{
    const officer=state.officers.find((item)=>item.id===actor.officerId);
    if(!officer?.tacticIds.includes('tactic-fire'))return [];
    const windVector = preview.effectiveWind === 'n' ? { x: 0, y: -1 } : preview.effectiveWind === 'e' ? { x: 1, y: 0 }
      : preview.effectiveWind === 's' ? { x: 0, y: 1 } : { x: -1, y: 0 };
    const enemies = battle.units.filter((unit) => unit.factionId !== battle.activeFactionId && unit.troops > 0 && !unit.eliminated);
    const allies = battle.units.filter((unit) => unit.factionId === battle.activeFactionId && unit.troops > 0 && !unit.eliminated);
    return battle.tiles.filter((tile) => tile.burnState !== 'burning').flatMap((tile) => {
      const directEnemy = enemies.some((unit) => unit.x === tile.x && unit.y === tile.y);
      const shipEnemy = enemies.some((unit) => unit.x === tile.x && unit.y === tile.y && state.officers.find((officer)=>officer.id===unit.officerId)?.troopType==='naval');
      if (!shipEnemy && !isTileIgnitable(battle,{x:tile.x,y:tile.y})) return [];
      if (getFireFlammability(tile)==='none'&&!shipEnemy) return [];
      const enemyWarehouse = battle.activeFactionId === battle.attackerFactionId && tile.hasWarehouse;
      const safeException = directEnemy || enemyWarehouse;
      const nearFriendly = allies.some((unit) => Math.abs(unit.x - tile.x) + Math.abs(unit.y - tile.y) <= 1);
      if (nearFriendly && !safeException) return [];
      const downwindEnemy = enemies.some((unit) => unit.x === tile.x + windVector.x && unit.y === tile.y + windVector.y);
      const targetValue = enemyWarehouse ? 110 : directEnemy ? 95 : downwindEnemy ? 65 : 0;
      const command: Command = { type: 'battleUseTactic', unitId: actor.id, tacticId: 'tactic-fire', targetPoint: { x: tile.x, y: tile.y } };
      const score = targetValue + (tile.fuel ?? 0) * 5 + (shipEnemy ? 10 : 0);
      return score >= 60 && legal(command) ? [{ command, score }] : [];
    });
  }).sort((a,b)=>b.score-a.score||JSON.stringify(a.command).localeCompare(JSON.stringify(b.command)));
  if(fireChoices[0])return fireChoices[0].command;
  const windChoices=actors.flatMap((actor)=>{
    const officer=state.officers.find((item)=>item.id===actor.officerId);
    if(!officer||officer.baseAttributes.intellect<90||!officer.tacticIds.some((id)=>id==='tactic-fire'||id==='tactic-flood'))return [];
    return (['n','e','s','w'] as const).filter((direction)=>direction!==preview.effectiveWind).map((direction)=>{
      const command:Command={type:'battleBorrowWind',unitId:actor.id,direction};
      const vector=direction==='n'?{x:0,y:-1}:direction==='e'?{x:1,y:0}:direction==='s'?{x:0,y:1}:{x:-1,y:0};
      const projected=battle.tiles.filter((tile)=>(tile.fuel??0)>0&&tile.burnState==='dry'&&battle.tiles.some((fire)=>fire.burnState==='burning'&&fire.x+vector.x===tile.x&&fire.y+vector.y===tile.y)).length;
      return {command,score:projected};
    }).filter((candidate)=>candidate.score>0&&legal(candidate.command));
  }).sort((a,b)=>b.score-a.score||JSON.stringify(a.command).localeCompare(JSON.stringify(b.command)));
  if(windChoices[0])return windChoices[0].command;
  if(fires.some((fire)=>riskIds.has(battle.units.find((unit)=>unit.x===fire.x&&unit.y===fire.y)?.id??''))){
    const unsafe=new Set([...fires.map((tile)=>`${tile.x},${tile.y}`),...preview.spreadCandidates.map((item)=>item.targetTileId)]);
    for(const actor of actors){
      if(!unsafe.has(`${actor.x},${actor.y}`))continue;
      const enemies=battle.units.filter((unit)=>unit.troops>0&&unit.factionId!==actor.factionId);
      const destination=enemies[0]??battle.defenderCamp??{x:4,y:3};
      const moves=computeReachableTiles(state,actor.id).filter((point)=>!unsafe.has(`${point.x},${point.y}`)).sort((a,b)=>Math.abs(a.x-destination.x)+Math.abs(a.y-destination.y)-Math.abs(b.x-destination.x)-Math.abs(b.y-destination.y)||a.y*9+a.x-b.y*9-b.x);
      const point=moves[0];const command=point&&{type:'battleMove' as const,unitId:actor.id,...point};if(command&&legal(command))return command;
    }
  }
  if (battle.defenderFactionId === battle.activeFactionId && battle.defenderCamp) {
    const camp = battle.defenderCamp;
    const enemies = battle.units.filter((unit) => unit.troops > 0 && unit.factionId !== battle.activeFactionId)
      .sort((a, b) => Math.abs(a.x-camp.x)+Math.abs(a.y-camp.y)-Math.abs(b.x-camp.x)-Math.abs(b.y-camp.y) || a.id.localeCompare(b.id));
    const closest = enemies[0];
    const campHeld = battle.units.some((unit) => unit.troops > 0 && unit.factionId === battle.activeFactionId && unit.x === camp.x && unit.y === camp.y);
    const intactGate = (battle.gates ?? []).some((gate) => gate.gateHp > 0);
    const wallX = battle.gates?.find((gate) => gate.gateHp > 0)?.x;
    const canInterceptCamp = closest && (!intactGate && Math.abs(closest.x-camp.x)+Math.abs(closest.y-camp.y) <= 4
      || intactGate && wallX !== undefined && closest.x >= wallX);
    if (closest && canInterceptCamp && !campHeld) {
      const intercept = actors.flatMap((actor) => {
        const attack = enemies.filter((enemy) => Math.abs(actor.x-enemy.x)+Math.abs(actor.y-enemy.y) <= 1)
          .map((enemy) => ({ command: { type: 'battleAttack' as const, attackerUnitId: actor.id, defenderUnitId: enemy.id }, score: 100 - (Math.abs(enemy.x-camp.x)+Math.abs(enemy.y-camp.y))*8 }));
        const moves = computeReachableTiles(state, actor.id).filter((point) => Math.abs(point.x-camp.x)+Math.abs(point.y-camp.y) <= 1)
          .map((point) => ({ command: { type: 'battleMove' as const, unitId: actor.id, ...point }, score: point.x === camp.x && point.y === camp.y ? 96 : 90 - Math.abs(point.x-closest.x)-Math.abs(point.y-closest.y) }));
        return [...attack, ...moves].filter((candidate) => legal(candidate.command));
      }).sort((a,b)=>b.score-a.score||JSON.stringify(a.command).localeCompare(JSON.stringify(b.command)));
      if (intercept[0]) return intercept[0].command;
    }
  }
  if (battle.defenderFactionId === battle.activeFactionId) {
    const intactGates = (battle.gates ?? []).filter((gate) => gate.gateHp > 0);
    for (const actor of actors) {
      for (const gate of intactGates) {
        if (battle.units.some((unit) => unit.factionId === battle.defenderFactionId && unit.troops > 0 && !unit.eliminated && unit.x === gate.x && unit.y === gate.y)) continue;
        const officer = state.officers.find((item) => item.id === actor.officerId);
        const range = officer ? troopProfiles[officer.troopType].attackRange : 1;
        const enemyInRange = battle.units.some((unit) => unit.factionId !== battle.activeFactionId && unit.troops > 0 && !unit.eliminated
          && Math.abs(actor.x - unit.x) + Math.abs(actor.y - unit.y) <= range);
        const enemyThreatensGate = battle.units.some((unit) => unit.factionId !== battle.activeFactionId && unit.troops > 0 && !unit.eliminated
          && Math.abs(unit.x - gate.x) + Math.abs(unit.y - gate.y) <= 2);
        if (enemyInRange && !enemyThreatensGate) continue;
        const command: Command = { type: 'battleMove', unitId: actor.id, x: gate.x, y: gate.y };
        if (legal(command)) return command;
      }
    }
  }
  return undefined;
}

type NationalCandidate = { command: Command; score: number };

function addCityEconomyCandidates(state: State, factionId: string, source: City, consumption: number, shortFood: boolean,
  threats: Array<{ city: City }>, bestWorker: Officer | undefined, candidates: NationalCandidate[], profile: FactionAiPersonality) {
  const base = { factionId, cityId: source.id };
  const order = source.order ?? 50;
  if (order < 55 && bestWorker) candidates.push({ command: { type: 'pacifyCity', ...base, officerId: bestWorker.id }, score: (92 + (55 - order)) * profile.developmentBias });
  else if (order < 70 && bestWorker) candidates.push({ command: { type: 'pacifyCity', ...base, officerId: bestWorker.id }, score: (52 + (70 - order) / 2) * profile.developmentBias });
  if (source.farm < 100) candidates.push({ command: { type: 'developFarm', ...base, ...(bestWorker ? { officerId: bestWorker.id } : {}) }, score: (shortFood ? 84 : 54 + (100 - source.farm) / 8) * profile.developmentBias });
  if (source.commerce < 100) candidates.push({ command: { type: 'developCommerce', ...base, ...(bestWorker ? { officerId: bestWorker.id } : {}) }, score: (54 + (100 - source.commerce) / 8) * profile.developmentBias });
  if (source.defense < (threats.length ? 30 : 20) && bestWorker) candidates.push({ command: { type: 'buildDefense', ...base, officerId: bestWorker.id }, score: (76 + (30 - source.defense) / 3) * profile.developmentBias });
  const marketLimit = Math.floor(source.population / 100);
  if (source.food < consumption * 3 && source.gold >= 20 && marketLimit >= 10) candidates.push({ command: { type: 'tradeFood', ...base, amount: 10, direction: 'buy' }, score: (94 + (consumption * 3 - source.food) / 10) * profile.developmentBias });
  else if (source.food > consumption * 6 && marketLimit >= 10) candidates.push({ command: { type: 'tradeFood', ...base, amount: 10, direction: 'sell' }, score: 42 * profile.developmentBias });
  if (!shortFood && !source.starving && source.garrison < 600 && bestWorker) {
    const levy = previewLevyV36(source, bestWorker);
    const desired = Math.floor(Math.min(300, 100 + Math.max(0, source.population - 10000) / 100 + Math.max(0, order - 55) * 2 + bestWorker.baseAttributes.command));
    const amount = Math.floor(Math.min(desired, levy.maxAffordableAmount, levy.levyCap, 600 - source.garrison) / 10) * 10;
    if (amount > 0) candidates.push({
    command: { type: 'levyTroops', ...base, officerId: bestWorker.id, amount },
    score: (source.garrison < 400 ? bounded(76 + (400 - source.garrison) / 12, 76, 94) : 61) * profile.developmentBias,
    });
  }
}

function addCityTroopCandidates(state: State, factionId: string, source: City, commanders: Officer[], workers: Officer[], adjacent: Array<{ city: City; edge: State['edges'][number] }>, consumption: number, candidates: NationalCandidate[]) {
  // Refill keeps an already stationed commander in place; assignment remains a separate garrison transfer.
  if (source.garrison > 0) {
    for (const officer of commanders.filter((item) => item.troops < officerCarryCap(item))) candidates.push({
      command: { type: 'refillCityTroops', factionId, cityId: source.id, officerId: officer.id },
      score: 105 + Math.min(40, (officerCarryCap(officer) - officer.troops) / 10),
    });
  }
  for (const officer of workers) {
    const cap = officerCarryCap(officer);
    const delta = Math.min(150, cap - officer.troops, source.garrison);
    if (delta >= 10 && source.food >= 1) candidates.push({ command: { type: 'assignTroops', factionId, cityId: source.id, officerId: officer.id, delta }, score: 63 + Math.min(20, (cap - officer.troops) / 20) });
  }
  for (const { city: target, edge } of adjacent) {
    if (target.factionId !== factionId) continue;
    const need = monthlyCityConsumption(state, target) * 2 - target.food;
    const amount = Math.min(120, need + edge.transitLoss, source.food - consumption * 2);
    if (need > 0 && amount > edge.transitLoss) candidates.push({ command: { type: 'transportSupply', factionId, fromCityId: source.id, toCityId: target.id, amount }, score: bounded(76 + need / 12, 76, 94) });
  }
}

function addCityPersonnelCandidates(state: State, factionId: string, source: City, commanders: Officer[], bestWorker: Officer | undefined,
  prisoner: Officer | undefined, advanced: boolean, candidates: NationalCandidate[], profile: FactionAiPersonality) {
  const base = { factionId, cityId: source.id };
  const searchable = state.officers.some((officer) => officer.status === 'inactive' && !officer.discovered && officer.discoveryCityId === source.id)
    || state.equipment.some((item) => item.ownerType === 'lost' && item.discoveryCityId === source.id);
  if (searchable && bestWorker && source.gold >= 20 && source.food >= 10) candidates.push({ command: { type: 'searchCity', ...base, officerId: bestWorker.id }, score: 88 * profile.developmentBias });
  if (source.stationedOfficers.length < 6) {
    const staffing = bounded(92 + (3 - commanders.length) * 2, 92, 96);
    const localRecruit = state.officers.filter((officer) => officer.status === 'inactive' && officer.factionId === null && officer.discovered && officer.discoveryCityId === source.id)
      .sort((a, b) => (b.baseAttributes.charisma ?? 50) - (a.baseAttributes.charisma ?? 50) || a.id.localeCompare(b.id))[0];
    if (localRecruit) candidates.push({ command: { type: 'recruitOfficer', ...base, officerId: localRecruit.id }, score: staffing * profile.developmentBias });
    if (prisoner) candidates.push({ command: { type: 'persuadePrisoner', ...base, officerId: prisoner.id }, score: Math.min(96, staffing + 1) * profile.developmentBias });
  }
  for (const officer of commanders) if ((officer.loyalty < 60 || (officer.shakenMonths ?? 0) > 0) && source.gold >= 30) {
    candidates.push({ command: { type: 'rewardOfficer', factionId, officerId: officer.id, reward: 'gold', amount: 20 }, score: (70 + (60 - officer.loyalty) / 2) * profile.developmentBias });
  }
  if (advanced) for (const officer of commanders) for (const item of state.equipment) {
    const holder = item.holderOfficerId ? state.officers.find(({ id }) => id === item.holderOfficerId) : undefined;
    const sameCity = item.ownerType === 'cityVault' && item.ownerCityId === source.id
      || holder?.factionId === factionId && holder.status === 'stationed' && holder.cityId === source.id;
    if (sameCity && !officer.equipmentIds.some((id) => state.equipment.find((gear) => gear.id === id)?.category === item.category)) candidates.push({
      command: { type: 'transferEquipment', factionId, officerId: officer.id, equipmentId: item.id },
      score: bounded(58 + (item.martialModifier ?? 0) + item.defenseModifier / 2 + 2 * (item.movementModifier ?? 0), 54, 74) * profile.developmentBias,
    });
  }
}

function addCityMilitaryCandidates(state: State, factionId: string, source: City, commanders: Officer[], adjacent: Array<{ city: City; edge: State['edges'][number] }>,
  threats: Array<{ city: City }>, sourceDefense: number, firstMonth: boolean, alreadyExpanded: boolean, cooledCities: Set<unknown>,
  shortFood: boolean, stalled: boolean, advanced: boolean, consumption: number, neighbors: (city: City) => Array<{ city: City; edge: State['edges'][number] }>,
  rivals: Map<string, number>, candidates: NationalCandidate[], profile: FactionAiPersonality, elapsedMonths: number, monthsSinceEnemyCampaign: number) {
  // Ratios use the same defense estimate on both sides to keep expansion scores comparable by city.
  for (const { city } of threats) {
    const threatRatio = evaluateCityDefensePower(state, city) / Math.max(1, sourceDefense);
    rivals.set(city.factionId!, Math.max(threatRatio, rivals.get(city.factionId!) ?? 0));
  }
  const sourceIsBorder = adjacent.some(({ city }) => city.factionId !== factionId);
  const borderTargets = sourceIsBorder ? [] : adjacent.filter(({ city: target }) => target.factionId === factionId
    && neighbors(target).some(({ city }) => city.factionId && city.factionId !== factionId));
  for (const target of borderTargets) {
    const distanceEdge = state.edges.find((edge) => edge.from === source.id && edge.to === target.city.id || edge.to === source.id && edge.from === target.city.id);
    const rearOfficer = commanders.find((officer) => officer.troops > 0);
    if (distanceEdge && source.id !== target.city.id && rearOfficer && target.city.stationedOfficers.length < 5) candidates.push({
      command: { type: 'moveOfficer', factionId, officerId: rearOfficer.id, toCityId: target.city.id, withTroops: true }, score: stalled ? 160 : 120,
    });
  }
  if (alreadyExpanded || cooledCities.has(source.id) || shortFood || source.starving || (source.cooldownMonths ?? 0) > 0) return;
  for (const { city: target, edge } of adjacent) {
    if (!stalled && target.factionId !== null && monthsSinceEnemyCampaign < profile.postCampaignCooldownMonths) continue;
    if (target.factionId === factionId || target.factionId !== null && !threats.some(({ city }) => city.id === target.id)
      || elapsedMonths < profile.openingDomesticMonths && target.factionId !== null && !(target.rank === 'capital' && target.garrison + stationed(state, target).reduce((sum, officer) => sum + officer.troops, 0) < 250 && target.defense <= 15)
      || elapsedMonths === 0 && profile.aggression < .30 && target.factionId === null) continue;
    const defense = evaluateCityDefensePower(state, target, edge.routeKind);
    const vulnerable = target.factionId === null || !stationed(state, target).length
      || !neighbors(target).some(({ city }) => city.factionId === target.factionId);
    let group = commanders.filter((officer) => officer.troops > 0).slice()
      .sort((a, b) => officerPower(state, b, b.troops) - officerPower(state, a, a.troops)).slice(0, 5);
    // Keep a rear officer and enough troops in the source castle. Trim the weakest
    // expedition members until both retention floors are satisfied.
    while (group.length > 0) {
      const retained = commanders.filter((officer) => !group.some((member) => member.id === officer.id));
      const retainedTroops = source.garrison + retained.reduce((sum, officer) => sum + officer.troops, 0);
      if ((commanders.length < 2 || retained.length >= profile.minRetainedOfficers) && retainedTroops >= profile.sourceGarrisonFloor) break;
      group = group.slice(0, -1);
    }
    const groupTroops = group.reduce((sum, officer) => sum + officer.troops, 0);
    const groupPower = group.reduce((sum, officer) => sum + officerPower(state, officer, officer.troops), 0);
    const groupRatio = groupPower / Math.max(1, defense);
    const supplyFood = Math.max(1, Math.ceil(groupTroops / 15));
    const targetTotalTroops = target.garrison + stationed(state, target).reduce((sum, officer) => sum + officer.troops, 0);
    const exposedCapital = target.rank === 'capital' && targetTotalTroops < 250 && target.defense <= 15;
    let minimumRatio = vulnerable ? profile.minPowerRatio.vulnerable : profile.minPowerRatio.normal;
    if (target.rank === 'capital') minimumRatio = profile.minPowerRatio.capital;
    if (exposedCapital) minimumRatio = Math.min(minimumRatio, 1.10);
    if (stalled) minimumRatio = target.rank === 'capital' ? 2.4 : vulnerable ? 1.15 : 1.45;
    if (group.length === 0 || groupTroops < 55 || source.food < consumption * profile.foodReserveMonths + supplyFood
      || source.defense < profile.minSourceDefense && !stalled
      || groupRatio < minimumRatio) continue;
    const command: Command = { type: 'dispatchExpedition', factionId, sourceCityId: source.id, targetCityId: target.id,
      commanderId: group[0]!.id, officerIds: group.map(({ id }) => id), troops: groupTroops, supplyFood };
    const commandBonus = advanced ? (group[0]!.baseAttributes.command - 50) / 10 : 0;
    const relationAdjustment = target.factionId && profile.historicalRivals.includes(target.factionId) ? 8
      : target.factionId && (profile.historicalAffinities[target.factionId] ?? 0) > 0 ? -12 : 0;
    const expeditionScale = .75 + profile.aggression * .5;
    const exposedCapitalBonus = exposedCapital ? 90 : 0;
    candidates.push({ command, score: bounded((76 + exposedCapitalBonus + (groupRatio - minimumRatio) * 22 + (target.factionId === null ? 6 : 0)
      + (stalled ? 60 : 0) + commandBonus + relationAdjustment) * expeditionScale, 76, stalled ? 180 : (exposedCapitalBonus ? 240 : 150)) });
  }
}

function addDiplomacyCandidates(state: State, factionId: string, advanced: boolean, firstMonth: boolean, alreadyExpanded: boolean,
  truceCooldowns: Set<string>, rivals: Map<string, number>, candidates: NationalCandidate[], profile: FactionAiPersonality) {
  const multiFront = rivals.size >= 2;
  const activeTruces = state.diplomacy.filter((relation) => relation.factionIds.includes(factionId) && relation.status === 'truce').length;
  for (const [targetFactionId, threatRatio] of rivals) {
    if (multiFront && activeTruces < 1 && !truceCooldowns.has(targetFactionId)) candidates.push({
      command: { type: 'proposeTruce', factionId, targetFactionId, durationMonths: advanced ? 4 : 3 },
      score: bounded(88 + (threatRatio - 1) * 8 + (profile.historicalAffinities[targetFactionId] ?? 0) * 20, 84, 102) * profile.diplomacyBias,
    });
    if (!firstMonth && !alreadyExpanded && state.cities.filter(({ factionId: owner }) => owner === targetFactionId).length === 1) {
      const command: Command = { type: 'demandSurrender', factionId, targetFactionId };
      const terms = previewCommand(state, command);
      if (terms.valid) candidates.push({ command, score: (100 + 10 * (terms.successProbability ?? 0)) * profile.diplomacyBias });
    }
  }
}

export function chooseNationalCommand(state: State, factionId: string, difficulty: AiDifficulty): Command {
  // Build one shared candidate pool, then let legality and score ordering choose the command.
  const advanced = difficulty === 'advanced';
  const profile = getFactionAiPersonality(factionId);
  const elapsedMonths = (state.year - SCENARIO_START_YEAR) * 12 + state.month;
  const firstMonth = elapsedMonths === 0;
  const cooledCities = new Set<unknown>();
  let monthBoundaries = 0;
  let alreadyExpanded = false;
  for (let i = state.events.length - 1; i >= 0; i--) {
    const entry = state.events[i]!;
    if (entry.type === 'event-month-open' && ++monthBoundaries === 2) break;
    if (entry.type === 'event-battle-settlement' && entry.attackerWon === true) cooledCities.add(entry.targetCityId);
    if (entry.type === 'event-faction-surrendered' && Array.isArray(entry.cityIds)) {
      for (const cityId of entry.cityIds) cooledCities.add(cityId);
    }
    if (monthBoundaries === 0 && (entry.type === 'event-dispatch-departure' && entry.attackerFactionId === factionId
      || entry.type === 'event-faction-surrendered' && entry.toFactionId === factionId)) alreadyExpanded = true;
  }

  let monthsSinceCapture = 0;
  for (let index = state.events.length - 1; index >= 0 && monthsSinceCapture < 24; index -= 1) {
    const entry = state.events[index]!;
    if (entry.type === 'event-battle-settlement' && entry.attackerWon === true || entry.type === 'event-faction-surrendered') break;
    if (entry.type === 'event-month-open') monthsSinceCapture += 1;
  }
  const stalled = monthsSinceCapture >= 24;
  const truceCooldowns = new Set<string>();
  const truceMonths = new Map<string, number>();
  let truceBoundaries = 0;
  for (let index = state.events.length - 1; index >= 0 && truceBoundaries <= 6; index -= 1) {
    const entry = state.events[index]!;
    if (entry.type === 'event-month-open') truceBoundaries += 1;
    if (entry.factionId !== factionId || !(entry.type === 'event-truce-agreed' || entry.type === 'event-legal-attempt-failed' && entry.command === 'proposeTruce')) continue;
    const target = typeof entry.targetFactionId === 'string' ? entry.targetFactionId : undefined;
    if (target && !truceMonths.has(target)) truceMonths.set(target, truceBoundaries);
  }
  for (const [target, months] of truceMonths) if (months < 6) truceCooldowns.add(target);
  let monthsSinceEnemyCampaign = 999;
  let campaignBoundaries = 0;
  for (let index = state.events.length - 1; index >= 0; index -= 1) {
    const entry = state.events[index]!;
    if (entry.type === 'event-month-open') campaignBoundaries += 1;
    const enemyDispatch = entry.type === 'event-dispatch-departure' && entry.attackerFactionId === factionId && typeof entry.defenderFactionId === 'string';
    const enemySettlement = entry.type === 'event-battle-settlement' && entry.attackerFactionId === factionId && typeof entry.defenderFactionId === 'string';
    if (enemyDispatch || enemySettlement) { monthsSinceEnemyCampaign = campaignBoundaries; break; }
  }
  const cities = new Map(state.cities.map((city) => [city.id, city]));
  const neighbors = (city: City) => state.edges.flatMap((edge) => {
    const other = cities.get(edge.from === city.id ? edge.to : edge.to === city.id ? edge.from : '');
    return other ? [{ city: other, edge }] : [];
  });
  const candidates: NationalCandidate[] = [];
  const own = state.cities.filter((city) => city.factionId === factionId);
  const prisoner = state.officers.find((officer) => officer.status === 'captured' && officer.captorFactionId === factionId);
  const rivals = new Map<string, number>();
  for (const source of own) {
    const commanders = stationed(state, source);
    const sourceDefense = evaluateCityDefensePower(state, source);
    const adjacent = neighbors(source);
    const threats = adjacent.filter(({ city }) => city.factionId && city.factionId !== factionId
      && relationBetween(state, factionId, city.factionId)?.status !== 'truce');
    const consumption = monthlyCityConsumption(state, source);
    const shortFood = source.food < consumption * 3;
    const workers = commanders.filter((officer) => officer.stamina >= 15 && !officer.actedStrategicThisTurn);
    const bestWorker = workers.slice().sort((a, b) => {
      const score = (officer: Officer) => (officer.baseAttributes.politics ?? 50) + (officer.baseAttributes.charisma ?? 50);
      return score(b) - score(a) || a.id.localeCompare(b.id);
    })[0];
    addCityEconomyCandidates(state, factionId, source, consumption, shortFood, threats, bestWorker, candidates, profile);
    addCityTroopCandidates(state, factionId, source, commanders, workers, adjacent, consumption, candidates);
    addCityPersonnelCandidates(state, factionId, source, commanders, bestWorker, prisoner, advanced, candidates, profile);
    addCityMilitaryCandidates(state, factionId, source, commanders, adjacent, threats, sourceDefense, firstMonth,
      alreadyExpanded, cooledCities, shortFood, stalled, advanced, consumption, neighbors, rivals, candidates, profile, elapsedMonths, monthsSinceEnemyCampaign);
  }
  addDiplomacyCandidates(state, factionId, advanced, firstMonth, alreadyExpanded, truceCooldowns, rivals, candidates, profile);
  return candidates.sort((a, b) => b.score - a.score).find(({ command }) => previewCommand(state, command).valid)?.command
    ?? { type: 'endFactionTurn', factionId };
}
