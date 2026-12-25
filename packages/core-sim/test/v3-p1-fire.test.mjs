import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, createV3CityBattleMap, dispatchCommand, initializeV3FireBattle, previewCommand } from '../dist/index.js';

const key=(x,y)=>`${x},${y}`;
const tile=(state,x,y)=>state.battle.tiles.find((item)=>item.x===x&&item.y===y);
function nextXor(cursor){let value=cursor>>>0;value^=value<<13;value^=value>>>17;value^=value<<5;value>>>=0;return {value,cursor:value||1};}
function cursorWithRemainders(remainders){for(let cursor=1;cursor<5_000_000;cursor++){let next=cursor;let ok=true;for(const wanted of remainders){const draw=nextXor(next);next=draw.cursor;if(draw.value%100!==wanted){ok=false;break;}}if(ok)return cursor;}throw new Error('no cursor');}
function fixture(cityId='city-012'){
  const state=createGame('classic',7,{scenarioId:'national-campaign',ruleset:'v3-p1'});
  const map=createV3CityBattleMap(cityId,50);
  const actor=state.officers.find((officer)=>officer.id==='officer-001');
  const defender=state.officers.find((officer)=>officer.id==='officer-002');
  actor.baseAttributes.intellect=100;actor.tacticIds=['tactic-fire','tactic-flood'];actor.stamina=100;
  defender.baseAttributes.intellect=60;defender.troops=600;
  state.battle={id:'fire-test',type:'field',scenarioId:'national-campaign',ruleset:'v3-p1',mapRevision:'v3-p1-24maps',attackerFactionId:'faction-001',defenderFactionId:'faction-002',activeFactionId:'faction-001',sourceCityId:'city-009',targetCityId:cityId,round:1,turnLimit:30,gateDefense:0,attackerSupply:1000,tiles:map.tiles,units:[
    {id:'attacker',officerId:actor.id,factionId:'faction-001',x:0,y:3,troops:600,initialTroops:600,stamina:100,morale:80,acted:false,statusEffects:[]},
    {id:'defender',officerId:defender.id,factionId:'faction-002',x:8,y:3,troops:600,initialTroops:600,stamina:100,morale:80,acted:false,statusEffects:[]},
  ],pendingDuel:null};
  initializeV3FireBattle(state.battle,12345);
  state.battle.naturalWind='e';state.battle.plannedNaturalWind='e';
  return state;
}
function apply(state,command){const result=dispatchCommand(state,command);assert.equal(result.outcome,'applied',result.reason);return result.state;}
function endEnvironment(state){state=apply(state,{type:'battleEndTurn'});state=apply(state,{type:'battleEndTurn'});return state;}
function igniteManual(state,x,y){const spot=tile(state,x,y);spot.burnState='burning';spot.bornRound=state.battle.round;spot.ttl=spot.fuel;spot.rootId='test-root';spot.spent=true;state.battle.fireRoots=[{id:'test-root',createdRound:state.battle.round,createdOrder:1,tileIds:[key(x,y)],rallyTriggered:false}];}

test('v3 battle fire streams initialize independently and borrowing wind spends one side action',()=>{
  const state=fixture();
  assert.equal(state.battle.windCursor>0,true);assert.equal(state.battle.fireCursor>0,true);assert.notEqual(state.battle.windCursor,state.battle.fireCursor);
  const before=state.prng.cursor;
  const result=dispatchCommand(state,{type:'battleBorrowWind',unitId:'attacker',direction:'n'});
  assert.equal(result.outcome,'applied');assert.equal(result.state.battle.windOverride.dir,'n');assert.equal(result.state.battle.windOverride.remainingEnvSteps,2);
  assert.equal(result.state.battle.windUsedSides.includes('attacker'),true);assert.equal(result.state.battle.units[0].stamina,76);assert.equal(result.state.prng.cursor,before);
  assert.equal(previewCommand(result.state,{type:'battleBorrowWind',unitId:'attacker',direction:'s'}).valid,false);
  const forecast=result.state.battle.plannedNaturalWind;
  let next=endEnvironment(result.state);
  assert.equal(next.battle.plannedNaturalWind,forecast);
  assert.equal(previewCommand(next,{type:'battleBorrowWind',unitId:'attacker',direction:'s'}).valid,false);
});

test('fire tactic ignites a legal fuel tile, charges stamina and caps direct fire damage',()=>{
  const state=fixture();state.battle.fireCursor=1;
  const preview=previewCommand(state,{type:'battleUseTactic',unitId:'attacker',tacticId:'tactic-fire',targetPoint:{x:2,y:3}});
  assert.equal(preview.valid,true);
  const result=dispatchCommand(state,{type:'battleUseTactic',unitId:'attacker',tacticId:'tactic-fire',targetPoint:{x:2,y:3}});
  assert.equal(result.outcome,'applied');assert.equal(tile(result.state,2,3).burnState,'burning');assert.equal(tile(result.state,2,3).bornRound,1);
  assert.equal(result.state.battle.units[0].acted,true);assert.equal(result.state.battle.units[0].stamina,85);
  assert.ok(result.state.battle.fireRoots[0].tileIds.includes('2,3'));
  assert.equal(result.eventLog.some((entry)=>entry.type==='fire-start'),true);
});

test('water quench wets center and neighbors and manual douse chars one adjacent fire',()=>{
  const state=fixture();igniteManual(state,2,3);igniteManual(state,3,3);
  const quench=dispatchCommand(state,{type:'battleQuenchWater',unitId:'attacker',x:2,y:3});
  assert.equal(quench.outcome,'applied');assert.equal(tile(quench.state,2,3).burnState,'charred');assert.equal(tile(quench.state,2,3).wetThrough,2);
  assert.equal(tile(quench.state,3,3).burnState,'charred');assert.equal(quench.eventLog.filter((entry)=>entry.type==='fire-quench').length,4);
  const douseState=fixture();igniteManual(douseState,3,3);douseState.battle.units[0].x=2;
  const doused=dispatchCommand(douseState,{type:'battleDouseFire',unitId:'attacker',x:3,y:3});
  assert.equal(doused.outcome,'applied');assert.equal(tile(doused.state,3,3).burnState,'charred');assert.equal(doused.state.battle.units[0].stamina,100);
});

test('柴桑向东按轮蔓延 23/33, 43, 53 then detonates warehouse',()=>{
  const state=fixture();igniteManual(state,2,3);state.battle.fireCursor=cursorWithRemainders([99,99,99]);
  let next=endEnvironment(state);
  assert.equal(next.battle.round,2);assert.equal(tile(next,3,3).burnState,'burning');assert.equal(tile(next,3,4).burnState,'dry');
  next.battle.fireCursor=cursorWithRemainders([99,99,99]);next=endEnvironment(next);
  assert.equal(tile(next,4,3).burnState,'burning');
  next.battle.fireCursor=cursorWithRemainders([99,99,99]);next=endEnvironment(next);
  assert.equal(tile(next,5,3).burnState,'burning');assert.equal(next.battle.fireRoots[0].tileIds.length,4);
  next.battle.fireCursor=cursorWithRemainders([99,99,99]);next=endEnvironment(next);
  assert.equal(tile(next,5,3).warehouseDetonated,true);
  assert.equal(next.events.some((entry)=>entry.type==='depot-blast'),true);
});

test('defender water quench of the warehouse in round three prevents the round-four depot blast',()=>{
  const state=fixture();const defender=state.battle.units[1];const officer=state.officers.find((item)=>item.id===defender.officerId);
  officer.baseAttributes.intellect=80;officer.tacticIds=['tactic-flood'];officer.stamina=100;defender.stamina=100;
  state.battle.round=3;state.battle.activeFactionId=defender.factionId;defender.x=5;defender.y=4;
  const warehouse=tile(state,5,3);warehouse.burnState='burning';warehouse.bornRound=2;warehouse.ttl=3;warehouse.rootId='test-root';warehouse.spent=true;
  state.battle.fireRoots=[{id:'test-root',createdRound:2,createdOrder:1,tileIds:['5,3'],rallyTriggered:false}];
  let next=apply(state,{type:'battleQuenchWater',unitId:defender.id,x:5,y:3});
  assert.equal(tile(next,5,3).burnState,'charred');assert.equal(tile(next,5,3).wetThrough,4);
  next=apply(next,{type:'battleEndTurn'});next=apply(next,{type:'battleEndTurn'});
  assert.equal(tile(next,5,3).warehouseDetonated,false);
  assert.equal(next.events.some((entry)=>entry.type==='depot-blast'),false);
});

test('fire attempt over ten live tiles is rejected without action or stamina cost',()=>{
  const state=fixture();
  for(const spot of state.battle.tiles.slice(0,10)){spot.fuel=3;spot.burnState='burning';spot.bornRound=1;spot.ttl=3;spot.rootId='cap';}
  const before=state.battle.units[0].stamina;
  const result=dispatchCommand(state,{type:'battleUseTactic',unitId:'attacker',tacticId:'tactic-fire',targetPoint:{x:2,y:3}});
  assert.equal(result.outcome,'invalid');assert.equal(result.state.battle.units[0].acted,false);assert.equal(result.state.battle.units[0].stamina,before);
});
