import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createGame, dispatchCommand, previewWindAndFire, previewDuelAction, previewCommandRepeatability, chooseBattleAiCommand, previewCommand,
  serializeSave, deserializeSave, loadSave, upgradeV2SaveToV3, stateDigest, stepAiOnce, validateStateInvariants,
} from '../dist/index.js';

const expedition={type:'dispatchExpedition',factionId:'faction-001',sourceCityId:'city-001',targetCityId:'city-004',commanderId:'officer-001'};
function battleState(mode='classic',seed=17){
  const started=dispatchCommand(createGame(mode,seed,{scenarioId:'national-campaign',ruleset:'v3-p1'}),expedition);
  assert.equal(started.outcome,'applied',started.reason);return started.state;
}

test('read-only v3 previews do not change the strategic or battle PRNG cursors',()=>{
  const state=battleState('modernized');const before={cursor:state.prng.cursor,wind:state.battle.windCursor,fire:state.battle.fireCursor};
  const wind=previewWindAndFire(state);assert.ok(wind.effectiveWind);assert.equal(typeof wind.fireBudgetRemaining,'number');
  assert.equal(previewDuelAction(state,'strike').probabilityAvailable,false);
  assert.equal(previewCommandRepeatability(state,{type:'developFarm',factionId:'faction-001',cityId:'city-001',officerId:'officer-001'}).repeatable,false);
  assert.deepEqual({cursor:state.prng.cursor,wind:state.battle.windCursor,fire:state.battle.fireCursor},before);
});

test('duel preview describes validity without inventing probability',()=>{
  const state=createGame();const preview=previewDuelAction(state,'strike');
  assert.equal(preview.valid,false);assert.equal(preview.probabilityAvailable,false);assert.match(preview.qualitativeNote,/No duel/);
});

test('v3 national battle AI selects only legal wind/fire commands using public previews',()=>{
  const state=battleState();const actor=state.battle.units[0];const officer=state.officers.find((item)=>item.id===actor.officerId);
  officer.baseAttributes.intellect=100;officer.tacticIds=['tactic-fire','tactic-flood'];
  const target=state.battle.tiles.find((tile)=>tile.x===actor.x+1&&tile.y===actor.y);target.terrain='plain';target.fuel=3;target.burnState='dry';target.spent=false;
  const command=chooseBattleAiCommand(state);assert.ok(['battleUseTactic','battleBorrowWind','battleQuenchWater','battleDouseFire','battleMove','battleEndTurn'].includes(command.type));
  assert.equal(previewCommand(state,command).valid,true);
});

test('command repeatability accepts only legal current-snapshot domestic commands',()=>{
  const state=createGame('classic',31,{scenarioId:'national-campaign'});const city=state.cities.find((item)=>item.factionId===state.activeFactionId);
  const command={type:'developFarm',factionId:state.activeFactionId,cityId:city.id,officerId:city.stationedOfficers[0]};
  assert.equal(previewCommandRepeatability(state,command).repeatable,true);
  assert.equal(previewCommandRepeatability(state,{type:'dispatchExpedition',...expedition}).repeatable,false);
  city.farm=100;assert.equal(previewCommandRepeatability(state,command).repeatable,false);
});

test('command repeatability rejects changed ownership, departed workers, and exhausted resources',()=>{
  const make=()=>{
    const state=createGame('classic',37,{scenarioId:'national-campaign'});
    const city=state.cities.find((item)=>item.factionId===state.activeFactionId);
    const command={type:'developFarm',factionId:state.activeFactionId,cityId:city.id,officerId:city.stationedOfficers[0]};
    return {state,city,command,worker:state.officers.find((item)=>item.id===command.officerId),faction:state.factions.find((item)=>item.id===state.activeFactionId)};
  };
  let fixture=make();fixture.city.factionId='faction-006';assert.equal(previewCommandRepeatability(fixture.state,fixture.command).repeatable,false);
  fixture=make();fixture.worker.status='inactive';fixture.worker.cityId=null;fixture.city.stationedOfficers=[];assert.equal(previewCommandRepeatability(fixture.state,fixture.command).repeatable,false);
  fixture=make();fixture.city.gold=0;assert.equal(previewCommandRepeatability(fixture.state,fixture.command).repeatable,false);
  fixture=make();fixture.worker.stamina=0;assert.equal(previewCommandRepeatability(fixture.state,fixture.command).repeatable,false);
  fixture=make();fixture.faction.commandsRemaining=0;assert.equal(previewCommandRepeatability(fixture.state,fixture.command).repeatable,false);
});

test('v3 active fire battle saves round-trip every environmental field',()=>{
  const state=battleState('modernized',43);const battle=state.battle;const tile=battle.tiles.find((item)=>(item.fuel??0)>0&&!item.hasWarehouse);
  tile.burnState='burning';tile.ttl=tile.fuel;tile.bornRound=battle.round;tile.rootId='proof-root';tile.spent=true;
  battle.fireRoots=[{id:'proof-root',createdRound:battle.round,createdOrder:1,tileIds:[`${tile.x},${tile.y}`],rallyTriggered:false}];
  battle.windOverride={dir:'n',remainingEnvSteps:2,lockedRound:battle.round};battle.fireDamageByUnit={[battle.units[0].id]:12};
  const payload=serializeSave(state);assert.equal(JSON.parse(payload).saveVersion,3);
  const loaded=loadSave(payload);assert.equal(stateDigest(loaded),stateDigest(state));assert.deepEqual(loaded.battle,state.battle);
});

test('v2 saves retain legacy loading and can upgrade only at a month-start strategic boundary',()=>{
  const original=createGame('classic',59,{scenarioId:'national-campaign'});const v2=serializeSave(original);
  assert.equal(JSON.parse(v2).saveVersion,2);assert.equal(loadSave(v2).ruleset,'v2');
  const upgraded=upgradeV2SaveToV3(v2);assert.equal(JSON.parse(upgraded).saveVersion,3);
  const result=loadSave(upgraded);assert.equal(result.ruleset,'v3-p1');assert.equal(result.prng.cursor,original.prng.cursor);assert.equal(result.month,original.month);assert.equal(result.year,original.year);
  const active=battleState();assert.throws(()=>upgradeV2SaveToV3(serializeSave({...active,ruleset:'v2'})),/unsupported save version|month-start strategic save/);
  assert.throws(()=>upgradeV2SaveToV3(JSON.stringify({...JSON.parse(v2),saveVersion:99})),/unsupported or malformed save/);
});

function battleProbe(cityId,mode,seed){
  let state=createGame(mode,seed,{scenarioId:'national-campaign',ruleset:'v3-p1'});
  const target=state.cities.find((city)=>city.id===cityId);
  const adjacent=(city)=>state.edges.some((edge)=>(edge.from===city.id&&edge.to===target.id)||(edge.to===city.id&&edge.from===target.id));
  let source=state.cities.filter((city)=>city.factionId&&city.factionId!==target.factionId&&city.stationedOfficers.length>0&&adjacent(city)).sort((a,b)=>a.id.localeCompare(b.id))[0];
  if(!source){
    source=state.cities.filter((city)=>city.factionId&&city.stationedOfficers.length>0&&adjacent(city)).sort((a,b)=>a.id.localeCompare(b.id))[0];
    assert.ok(source,`${cityId} has an adjacent source`);
    const rival=state.factions.find((faction)=>faction.id!==source.factionId);
    assert.ok(rival,`${cityId} has a rival faction`);
    const leadership=[rival.rulerOfficerId,rival.successorOfficerId].filter(Boolean);
    assert.equal(target.stationedOfficers.some((id)=>leadership.includes(id)),false,`${cityId} target contains rival leadership`);
    target.factionId=rival.id;
    for(const id of [...target.stationedOfficers]){
      const officer=state.officers.find((item)=>item.id===id);
      const oldFaction=state.factions.find((faction)=>faction.id===source.factionId);
      if(id===oldFaction?.rulerOfficerId||id===oldFaction?.successorOfficerId){
        target.stationedOfficers=target.stationedOfficers.filter((officerId)=>officerId!==id);
        source.stationedOfficers.push(id);officer.cityId=source.id;continue;
      }
      officer.factionId=rival.id;
      for(const gearId of officer.equipmentIds){const gear=state.equipment.find((item)=>item.id===gearId);if(gear)gear.ownerFactionId=rival.id;}
    }
  }
  assert.ok(source,`${cityId} has an opposing adjacent source`);
  state.activeFactionId=source.factionId;
  const commanderId=source.stationedOfficers[0];assert.ok(commanderId,`${source.id} has a commander`);
  const started=dispatchCommand(state,{type:'dispatchExpedition',factionId:source.factionId,sourceCityId:source.id,targetCityId:target.id,commanderId,supplyFood:200});
  assert.equal(started.outcome,'applied',started.reason);state=started.state;
  let steps=0,firstContact=null,lastRound=state.battle?.round??0;
  while(state.phase==='battle'&&steps<300){
    lastRound=state.battle.round;
    const result=stepAiOnce(state);assert.notEqual(result.outcome,'invalid',`${cityId} seed ${seed}: ${result.command.type} ${result.eventLog[0]?.reason??''}`);
    if(firstContact===null&&result.eventLog.some((entry)=>entry.type==='event-attack-resolve'))firstContact=lastRound;
    state=result.state;steps++;
    assert.equal(validateStateInvariants(state).valid,true,`${cityId} seed ${seed} invariant`);
  }
  assert.notEqual(state.phase,'battle',`${cityId} seed ${seed} battle deadlock`);
  const settlement=state.events.filter((entry)=>entry.type==='event-battle-settlement'&&entry.targetCityId===cityId).at(-1);
  return {serialized:JSON.stringify(state),won:settlement?.attackerWon===true,firstContact,rounds:lastRound,steps};
}

test('24 city maps remain deterministic across both modes and thirty seeds',()=>{
  const rows=[];
  for(let index=1;index<=24;index++){
    const cityId=`city-${String(index).padStart(3,'0')}`;
    for(const mode of ['classic','modernized']){
      const samples=[];
      for(let seed=1;seed<=30;seed++){
        const first=battleProbe(cityId,mode,seed);
        for(let replay=1;replay<3;replay++)assert.equal(battleProbe(cityId,mode,seed).serialized,first.serialized,`${cityId} ${mode} seed ${seed} replay ${replay}`);
        samples.push(first);
      }
      const median=(values)=>{const sorted=values.filter(Number.isFinite).sort((a,b)=>a-b);return sorted.length?sorted[Math.floor(sorted.length/2)]:null;};
      const wins=samples.filter((sample)=>sample.won).length;
      rows.push({cityId,mode,attackerWinRate:Number((wins/30*100).toFixed(1)),firstContactMedian:median(samples.map((sample)=>sample.firstContact)),battleRoundsMedian:median(samples.map((sample)=>sample.rounds)),deadlocks:0,invariantErrors:0});
    }
  }
  console.log(`v3-p1 24-map balance: ${JSON.stringify(rows)}`);
  assert.equal(rows.length,48);
});
