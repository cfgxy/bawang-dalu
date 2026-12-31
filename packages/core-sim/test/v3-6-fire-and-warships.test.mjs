import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceV3Environment, createGame, createV3CityBattleMap, dispatchCommand, getFireFlammability, initializeV3FireBattle, isTileIgnitable, normalizeBattleUnitCasualties, validateStateInvariants } from '../dist/index.js';

function fixture(){
  const state=createGame('modernized',7,{scenarioId:'national-campaign'});const map=createV3CityBattleMap('city-012',50);
  const actor=state.officers.find((item)=>item.id==='officer-001');const defender=state.officers.find((item)=>item.id==='officer-002');
  actor.baseAttributes.intellect=100;actor.tacticIds=['tactic-fire','tactic-flood'];actor.stamina=100;defender.troopType='naval';
  state.battle={id:'fire-v36',type:'field',scenarioId:'national-campaign',attackerFactionId:'faction-001',defenderFactionId:'faction-002',activeFactionId:'faction-001',sourceCityId:'city-009',targetCityId:'city-012',round:1,turnLimit:30,gateDefense:0,attackerSupply:1000,tiles:map.tiles,units:[
    {id:'actor',officerId:actor.id,factionId:'faction-001',x:0,y:3,troops:600,initialTroops:600,woundedTroops:0,killedTroops:0,stamina:100,acted:false,statusEffects:[]},
    {id:'ship',officerId:defender.id,factionId:'faction-002',x:2,y:3,troops:600,initialTroops:600,woundedTroops:0,killedTroops:0,stamina:100,acted:false,statusEffects:[]},
  ],pendingDuel:null};initializeV3FireBattle(state.battle,17);state.battle.fireCursor=1;state.battle.naturalWind='e';return state;
}
const tile=(s,x,y)=>s.battle.tiles.find((item)=>item.x===x&&item.y===y);
function luckyCursor(){for(let n=1;n<10000;n++){let v=n>>>0;v^=v<<13;v^=v>>>17;v^=v<<5;if((v>>>0)%100<5)return n;}return 1;}
const apply=(s,c)=>{const result=dispatchCommand(s,c);assert.equal(result.outcome,'applied',result.reason);return result.state;};

test('flammability grades forest and fuel tiers above ordinary terrain and rejects pure water',()=>{
  const state=fixture();const forest=tile(state,1,1);forest.terrain='forest';forest.fuel=1;
  const plain=tile(state,1,2);plain.terrain='plain';plain.fuel=1;
  const water=tile(state,2,3);water.terrain='water';water.surface='shoal';water.fuel=0;
  assert.equal(getFireFlammability(forest),'high');assert.equal(getFireFlammability(plain),'normal');assert.equal(getFireFlammability(water),'none');
  assert.equal(isTileIgnitable(state.battle,{x:2,y:3}),false);
});

test('water without a ship is rejected and water tiles cannot pass invariants while burning',()=>{
  const state=fixture();const water=tile(state,2,3);water.terrain='water';water.surface='river';water.fuel=0;
  state.battle.units[1].troops=0;
  const result=dispatchCommand(state,{type:'battleUseTactic',unitId:'actor',tacticId:'tactic-fire',targetPoint:{x:2,y:3}});
  assert.equal(result.outcome,'invalid');assert.equal(result.reason,'水面不可引燃');
  water.burnState='burning';assert.equal(validateStateInvariants(state).valid,false);
});

test('fire ignites a ship on water without igniting its tile, tracks ship fire, and water quench cools it',()=>{
  const state=fixture();state.battle.fireCursor=luckyCursor();const water=tile(state,2,3);water.terrain='water';water.surface='water';water.fuel=0;
  const result=apply(state,{type:'battleUseTactic',unitId:'actor',tacticId:'tactic-fire',targetPoint:{x:2,y:3}});
  assert.equal(result.battle.units[1].burningTurns,3);assert.notEqual(tile(result,2,3).burnState,'burning');
  result.battle.units[1].x=3;
  assert.equal(result.battle.units[1].burningTurns,3);assert.equal(tile(result,2,3).burnState,'dry');
  result.battle.activeFactionId='faction-001';result.battle.units[0].acted=false;result.battle.units[0].x=2;result.battle.units[0].y=2;
  const quenched=apply(result,{type:'battleQuenchWater',unitId:'actor',x:3,y:3});
  assert.equal(quenched.battle.units[1].burningTurns,0);assert.equal(quenched.battle.units[1].fireCooldownUntilRound,4);
  assert.equal(quenched.battle.units[1].troops+quenched.battle.units[1].woundedTroops+quenched.battle.units[1].killedTroops,600);
});

test('manual douse sets three-round cooldown and allows relighting from round four',()=>{
  const state=fixture();const ground=tile(state,1,3);ground.terrain='plain';ground.fuel=1;ground.burnState='burning';ground.bornRound=1;ground.ttl=1;
  state.battle.units[0].x=0;state.battle.units[0].y=3;
  const doused=apply(state,{type:'battleDouseFire',unitId:'actor',x:1,y:3});
  assert.equal(ground.fireCooldownUntilRound,undefined);
  const cooled=tile(doused,1,3);assert.equal(cooled.fireCooldownUntilRound,4);
  for(const round of [1,2,3]){doused.battle.round=round;assert.equal(isTileIgnitable(doused.battle,{x:1,y:3}),false);}
  doused.battle.round=4;assert.equal(isTileIgnitable(doused.battle,{x:1,y:3}),true);
});

test('natural burnout sets the same three-round cooldown and clears the old permanent lock',()=>{
  const state=fixture();const ground=tile(state,1,3);ground.terrain='plain';ground.fuel=1;ground.burnState='burning';ground.bornRound=1;ground.ttl=1;ground.spent=true;
  state.battle.round=2;advanceV3Environment(state);
  assert.equal(ground.burnState,'charred');assert.equal(ground.spent,false);assert.equal(ground.fireCooldownUntilRound,5);
  for(const round of [2,3,4]){state.battle.round=round;assert.equal(isTileIgnitable(state.battle,{x:1,y:3}),false);}
  state.battle.round=5;assert.equal(isTileIgnitable(state.battle,{x:1,y:3}),true);
});

test('burning warship takes environment fire damage while moving, then enters three-round cooldown',()=>{
  const state=fixture();const ship=state.battle.units[1];const water=tile(state,2,3);water.terrain='water';water.surface='water';water.fuel=0;
  ship.burningTurns=3;ship.x=4;ship.y=3;tile(state,4,3).terrain='water';tile(state,4,3).surface='water';tile(state,4,3).fuel=0;const starting=ship.troops;
  for(const [round,remaining] of [[1,2],[2,1],[3,0]]){
    state.battle.round=round;const before=ship.troops;const events=advanceV3Environment(state);
    assert.equal(ship.burningTurns,remaining);assert.ok(ship.troops<before);
    assert.equal(ship.troops+ship.woundedTroops+ship.killedTroops,ship.initialTroops);
    assert.ok(events.some((item)=>item.type==='fire-hit'&&item.unitId==='ship'));
  }
  assert.ok(ship.troops<starting);assert.equal(ship.fireCooldownUntilRound,6);
  state.battle.round=4;assert.ok(state.battle.round<ship.fireCooldownUntilRound);
  state.battle.round=5;assert.ok(state.battle.round<ship.fireCooldownUntilRound);
  state.battle.round=6;assert.ok(state.battle.round>=ship.fireCooldownUntilRound);
  assert.equal(tile(state,ship.x,ship.y).burnState,'dry');
});

test('legacy spent and charred debug tiles normalize to relightable terrain',()=>{
  const state=fixture();const old=tile(state,1,3);old.spent=true;old.burnState='charred';
  // The public migration helper is also used for pre-ledger battle snapshots.
  normalizeBattleUnitCasualties(state);
  assert.equal(old.spent,false);assert.equal(old.burnState,'dry');assert.equal(old.fireCooldownUntilRound,0);
});
