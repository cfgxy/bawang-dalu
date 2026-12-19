import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, describe, test } from 'node:test';
import { stateDigest } from '@bawang-dalu/core-sim';
import { AI, HUMAN, LARGE, SMALL, startHarness } from './browser-harness.mjs';

const CITY = ['city-001', 'city-002', 'city-003', 'city-004', 'city-005'];
const [EAST, RIVER, NEUTRAL, WEST, NORTH] = CITY;
const [LEADER, SECOND, THIRD, FOURTH, RECRUIT] = ['officer-001', 'officer-002', 'officer-003', 'officer-004', 'officer-005'];
const VICTORY_SEED = 8;

async function disabled(g, ...ids) {
  for (const id of ids) assert.equal(await g.get(id).isDisabled(), true, `${id} must be disabled`);
}

async function modalLock(g, id, controls) {
  assert.equal(await g.get(id).isVisible(), true);
  const digest = await g.digest();
  await g.page.keyboard.press('Escape');
  assert.equal(await g.get(id).isVisible(), true, 'Escape must not dismiss a required decision');
  assert.equal(await g.digest(), digest);
  const interactive = g.get('hud-bar').locator('button').or(g.page.locator('.layout button, .layout input, .layout select'));
  const unlocked = await interactive.evaluateAll((elements) => elements.filter((element) => !element.matches(':disabled'))
    .map((element) => element.dataset.testid));
  assert.deepEqual(unlocked, [], `controls behind ${id} must be locked`);
  await g.layout([id, ...controls]);
}

async function checkEnding(g, ending, owner) {
  assert.equal(await g.attr('modal-ending', 'data-ending'), ending);
  assert.equal(await g.events(`event-${ending}-ending`).count(), 1);
  for (const city of CITY) assert.equal(await g.attr(`city-btn-${city}`, 'data-faction'), owner);
  await modalLock(g, 'modal-ending', ['ending-new-game']);
}

async function strategicLayout(g) {
  await g.layout(['btn-save-load', 'btn-new-game', `city-btn-${EAST}`, 'action-dispatch-expedition', 'action-end-turn']);
}

async function battleLayout(g, type) {
  await g.layout(['btn-save-load', 'battle-action-attack', 'battle-action-end-turn', 'battle-mode-move',
    ...(type === 'siege' ? ['battle-gate-hp'] : [])]);
  assert.equal(await g.get('battle-gate-hp').count(), Number(type === 'siege'));
}

async function drawerLayout(g, { canvas = true } = {}) {
  await g.layout(['modal-save-load', 'btn-close-save-load', 'btn-save-local', 'btn-load-local', 'btn-export-json', 'btn-import-json'], { canvas });
}

async function saveLocal(g) {
  await g.click('btn-save-load');
  await g.click('btn-save-local');
  assert.match(await g.text('save-notice'), /存档已写入此浏览器/);
  const slot = await g.slot();
  assert.ok(slot, 'browser localStorage received no save');
  return slot;
}

async function reloadAt(t, g, kind) {
  const savedDigest = await g.digest();
  const slot = await saveLocal(g);
  const envelope = JSON.parse(slot);
  assert.equal(envelope.stateDigest, savedDigest);
  assert.equal(envelope.state.step, g.state.step);
  // “Pre-dispatch” means the prepared strategic form before clicking Dispatch.
  // The engine only emits the pre-dispatch marker when it enters battle (when
  // writing a save is forbidden), so the saved snapshot retains its prior marker.
  if (kind !== 'pre-dispatch') assert.equal(envelope.state.lastRestorePoint.kind, kind);
  await drawerLayout(g);
  assert.equal((await g.page.reload())?.status(), 200);
  assert.equal(await g.get('screen-new-game').isVisible(), true);
  assert.equal(await g.get('hud-digest').count(), 0);
  await g.click('btn-open-load');
  await drawerLayout(g, { canvas: false });
  await g.click('btn-load-local');
  assert.equal(await g.get('modal-save-load').count(), 0);
  assert.equal(await g.digest(), savedDigest);
  assert.equal(await g.slot(), slot);
  await disabled(g, 'action-undo');
  await g.checkpoint();
  t.diagnostic(`${kind}: restored step=${g.state.step} digest=${savedDigest}`);
}

// A single legal campaign also gives all three reload tests a real mixed
// strategic, AI, and tactical suffix. No browser state injection or engine
// mutation is used; the hooks only touch the save/load UI at named checkpoints.
async function victory(g, at = async () => {}) {
  await g.layout(['btn-start-game', 'btn-open-load'], { canvas: false });
  await g.start('modernized', VICTORY_SEED);
  await strategicLayout(g);
  await at('month-start');
  await g.domestic('developFarm', 'develop-farm');
  await g.domestic('developCommerce', 'develop-commerce');
  await g.fill('input-amount', 100);
  await g.domestic('levyTroops', 'levy-troops', { amount: 100 });
  const field = await g.expeditionForm(RIVER, NEUTRAL, FOURTH);
  assert.equal(await g.get('action-dispatch-expedition').isEnabled(), true);
  await at('pre-dispatch');
  // Reload intentionally resets presentation fields; prepare the same order again.
  await g.expeditionForm(RIVER, NEUTRAL, FOURTH);
  await g.command('action-dispatch-expedition', field);
  await battleLayout(g, 'field');
  await g.move(2, 1);
  await g.battleEnd();
  await g.tactic('unit-neutral');
  assert.equal(await g.events('event-move-commit').count(), 1);
  assert.equal(await g.attr(`city-btn-${NEUTRAL}`, 'data-faction'), HUMAN);
  await at('post-battle');

  const firstDate = await g.text('hud-date');
  await g.end();
  await g.ai('step');
  await g.aiUntilHuman();
  assert.equal(await g.text('hud-date'), '1 年 2 月');
  assert.notEqual(await g.text('hud-date'), firstDate);
  await g.select('input-officer', RECRUIT);
  await g.domestic('recruitOfficer', 'recruit-officer', { officerId: RECRUIT });
  assert.match(await g.get('input-officer').locator(`option[value="${RECRUIT}"]`).innerText(), /东望城/);
  await g.select('input-officer', FOURTH);
  await g.select('input-equipment', 'equipment-001');
  await g.command('action-transfer-equipment', { type: 'transferEquipment', factionId: HUMAN, officerId: FOURTH, equipmentId: 'equipment-001' });
  await g.select('input-troop-type', 'mobile');
  await g.command('action-change-troop-type', { type: 'changeTroopType', factionId: HUMAN, officerId: FOURTH, troopType: 'mobile' });
  await g.select('input-target-city', RIVER);
  await g.fill('input-amount', 100);
  await g.command('action-transport-supply', { type: 'transportSupply', factionId: HUMAN, fromCityId: EAST, toCityId: RIVER, amount: 100 });
  await g.end();
  await g.aiUntilHuman();
  assert.equal(await g.text('hud-date'), '1 年 3 月');

  await g.expedition(EAST, NORTH, LEADER);
  await battleLayout(g, 'siege');
  assert.equal(await g.attr('battle-gate-hp', 'data-hp'), '60');
  await g.tactic(); // Clears the garrison; normal attacks can now target the gate.
  for (const hp of [50, 40, 30, 20, 10]) {
    await g.battleEnd();
    await g.aiUntilHuman();
    await g.attack();
    assert.equal(Number(await g.attr('battle-gate-hp', 'data-hp')), hp);
  }
  await g.battleEnd();
  await g.aiUntilHuman();
  await g.attack();
  assert.equal(await g.attr(`city-btn-${NORTH}`, 'data-faction'), HUMAN);
  assert.match(await g.events('event-upgrade-unlock').last().innerText(), /林岳已升级/);

  await g.expedition(NEUTRAL, WEST, FOURTH);
  assert.equal(await g.attr('battle-gate-hp', 'data-hp'), '40');
  for (const hp of [29, 18]) {
    await g.attack();
    assert.equal(Number(await g.attr('battle-gate-hp', 'data-hp')), hp);
    await g.battleEnd();
    await g.aiUntilHuman();
  }
  // Third attack and a normal AI response take the gate to zero with a living
  // defender, so the test can read the actual 0 badge before final settlement.
  await g.attack();
  await g.battleEnd();
  await g.aiUntilHuman();
  assert.equal(await g.get('battle-gate-hp').isVisible(), true);
  assert.equal(await g.attr('battle-gate-hp', 'data-hp'), '0');
  await g.tactic();
  await checkEnding(g, 'unification', HUMAN);
}

// The existing web unit glob also discovers this file. Keep regular `pnpm
// test` browser-free; the dedicated script builds and opts into real Chromium.
describe('M2.4 production Chromium E2E', { skip: process.env.npm_lifecycle_event !== 'test:e2e' }, () => {
  let harness;
  before(async () => { harness = await startHarness(); });
  after(async () => { await harness?.close(); });
  const e2e = (name, viewport, scenario) => test(name, { timeout: 60_000 }, async (t) => {
    t.diagnostic(`Chromium ${harness.version}; ${viewport.width}×${viewport.height}`);
    await harness.run(t, viewport, (g) => scenario(t, g));
  });

  for (const mode of ['classic', 'modernized']) {
    e2e(`M2-02 ${mode}: exact browser/headless command, digest and event-log parity`, SMALL, async (t, g) => {
      const modern = mode === 'modernized';
      await g.start(mode, 17);
      for (const id of ['action-undo', 'panel-batch-domestic']) assert.equal(await g.get(id).count(), Number(modern));
      if (modern) {
        await disabled(g, 'action-undo', 'action-batch-commit');
        await g.click('action-batch-add');
        await g.select('input-batch-kind', 'developCommerce');
        await g.click('action-batch-add');
        assert.equal(await g.get('batch-queue').locator('li').count(), 2);
        await g.command('action-batch-commit', { type: 'batchDomestic', factionId: HUMAN, commands: [
          { type: 'developFarm', factionId: HUMAN, cityId: EAST }, { type: 'developCommerce', factionId: HUMAN, cityId: EAST },
        ] });
        await g.command('action-undo', { type: 'undoLastCommand' });
        assert.equal(await g.events('event-undo-accepted').count(), 1);
      }
      await g.domestic('developFarm', 'develop-farm');
      if (modern) assert.equal(await g.get('action-undo').isEnabled(), true);
      await g.end();
      if (modern) await disabled(g, 'action-undo');
      await g.ai('step');
      await g.aiUntilHuman();
      if (modern) {
        await disabled(g, 'action-undo');
        assert.match(await g.text('preview-reason'), /撤销已封口/);
      }
      // AI now owns the neutral city, so use our original east-to-north edge.
      await g.domestic('developFarm', 'develop-farm');
      if (modern) assert.equal(await g.get('action-undo').isEnabled(), true);
      await g.expedition(EAST, NORTH, LEADER);
      assert.equal(await g.get('action-undo').count(), 0);
      assert.equal(await g.get('battle-preview-box').count(), Number(modern));
      if (modern) {
        assert.match(await g.text('battle-preview-bounds'), /伤害范围：\d+–\d+/);
        assert.match(await g.text('battle-preview-probability'), /成功概率：\d+(?:\.\d+)?%/);
        await g.click('battle-preview-tactic');
        assert.match(await g.text('battle-preview-bounds'), /伤害范围：\d+–\d+/);
        assert.match(await g.text('battle-preview-probability'), /成功概率：\d+(?:\.\d+)?%/);
      }
      await g.retreat();
      if (modern) await disabled(g, 'action-undo');
      t.diagnostic(`${mode} seed=17 commands=${g.commands.length} digest=${await g.digest()}`);
    });
  }

  e2e('M2-04 unification by domestic, field, siege and AI clicks; M2-07 small desktop', SMALL, async (t, g) => {
    await victory(g);
    t.diagnostic(`unification seed=${VICTORY_SEED} engineSteps=${g.state.step} commandClicks=${g.commandClicks} digest=${await g.digest()} gate=40→29→18→0`);
    await g.click('ending-new-game');
    await g.layout(['btn-start-game', 'btn-open-load'], { canvas: false });
    assert.equal(await g.get('screen-new-game').isVisible(), true);
    for (const id of ['modal-ending', 'hud-bar', 'event-log']) assert.equal(await g.get(id).count(), 0);
  });

  e2e('M2-04 defeat by legal retreats and AI capture of all five cities', SMALL, async (t, g) => {
    await g.start('modernized', 1);
    // Sending one troop then withdrawing makes each original city defender
    // available but depleted. The ordinary AI can now win both sieges.
    for (const [from, to, officer] of [[EAST, NORTH, LEADER], [EAST, NORTH, SECOND], [RIVER, NEUTRAL, THIRD], [RIVER, NEUTRAL, FOURTH]]) {
      await g.expedition(from, to, officer, 1);
      await g.retreat();
    }
    assert.equal(await g.events('event-battle-withdrawal').count(), 4);
    for (let i = 0; i < 40 && !g.state.ended; i++) {
      if (g.activeFaction === AI) await g.ai(i === 1 ? 'step' : 'turn');
      else if (g.state.battle) await g.battleEnd();
      else await g.end();
    }
    await checkEnding(g, 'defeat', AI);
    t.diagnostic(`defeat seed=1 engineSteps=${g.state.step} commandClicks=${g.commandClicks} digest=${await g.digest()}`);
  });

  for (const [viewport, response] of [[SMALL, 'decline'], [LARGE, 'accept']]) {
    e2e(`M2-04 pending duel locks controls, Escape cannot dismiss and ${response} resolves`, viewport, async (t, g) => {
      await g.start('modernized', 2);
      await g.expedition(EAST, NORTH, LEADER);
      await g.command('battle-action-duel', { type: 'battleChallengeDuel', challengerUnitId: 'unit-attacker', challengedUnitId: 'unit-defender' });
      await modalLock(g, 'modal-pending-duel', ['duel-accept', 'duel-decline']);
      await g.command(`duel-${response}`, { type: 'battleRespondDuel', response });
      assert.equal(await g.get('modal-pending-duel').count(), 0);
      assert.equal(await g.events('event-duel-outcome').count(), 1);
      assert.match(await g.events('event-duel-outcome').innerText(), response === 'decline' ? /已拒绝单挑/ : /单挑(?:结束|以平局|未分胜负)/);
      t.diagnostic(`duel=${response} seed=2 digest=${await g.digest()}`);
    });
  }

  e2e('M2-04 successful tactic shows status, failed tactic consumes action, then retreat', SMALL, async (t, g) => {
    await g.start('modernized', 6); // First draw succeeds against the fortified defender.
    await g.expedition(EAST, NORTH, LEADER);
    await g.tactic();
    const status = g.page.locator('[data-testid^="status-"]');
    assert.equal(await status.count(), 1);
    assert.equal(await status.isVisible(), true);
    assert.match(await status.innerText(), /扰乱 · 2 轮/);
    assert.match(await g.events('event-tactic-resolve').innerText(), /计谋成功/);
    await g.retreat();
    assert.equal(await g.attr('hud-phase', 'data-phase'), 'strategic');
    assert.equal(await g.events('event-battle-withdrawal').count(), 1);

    await g.click('btn-new-game');
    await g.start('modernized', 2); // First draw fails in this siege.
    await g.expedition(EAST, NORTH, LEADER);
    await g.tactic();
    assert.equal(await status.count(), 0);
    assert.equal(await g.events('event-legal-attempt-failed').count(), 1);
    assert.match(await g.events('event-tactic-resolve').innerText(), /计谋未能奏效/);
    assert.match(await g.text('unit-btn-unit-attacker'), /88 体力 · 已行动/);
    await disabled(g, 'battle-action-tactic');
    await g.retreat();
    assert.equal(await g.attr('hud-phase', 'data-phase'), 'strategic');
    assert.equal(await g.events('event-battle-withdrawal').count(), 1);
    t.diagnostic('tactic success seed=6; failure seed=2; both retreated legally');
  });

  e2e('M2-05 validates uint32 seeds, disables illegal commands and cancels without spending quota', SMALL, async (_t, g) => {
    for (const invalid of ['', '-1', '4294967296', '1.5']) {
      await g.fill('seed-input', invalid);
      await disabled(g, 'btn-start-game');
    }
    for (const valid of ['0', '4294967295']) {
      await g.fill('seed-input', valid);
      assert.equal(await g.get('btn-start-game').isEnabled(), true);
    }
    await g.start('classic', 0);
    const digest = await g.digest();
    const quota = await g.text('hud-commands');
    await g.expeditionForm(EAST, WEST, SECOND, -1);
    await g.select('input-troop-type', 'guard');
    await disabled(g, 'action-dispatch-expedition', 'action-levy-troops');
    assert.equal(await g.attr('action-dispatch-expedition', 'aria-describedby'), 'preview-reason');
    assert.match(await g.text('preview-reason'), /目标不在直接连通的路线/);
    assert.match(await g.text('preview-reason'), /兵数须为正整数/);
    await g.command('action-cancel', { type: 'cancel' }, 'cancelled');
    assert.equal(await g.get('input-target-city').inputValue(), RIVER);
    assert.equal(await g.get('input-officer').inputValue(), LEADER);
    assert.equal(await g.get('input-amount').inputValue(), '100');
    assert.equal(await g.get('input-troop-type').inputValue(), 'mobile');
    assert.equal(await g.text('hud-commands'), quota);
    assert.equal(await g.digest(), digest);
    assert.equal(await g.events('event-illegal-command').count(), 0);
    await g.expedition(RIVER, NEUTRAL, THIRD);
    await g.select('battle-input-target', 'unit-attacker');
    await disabled(g, 'battle-action-attack', 'battle-action-tactic');
    assert.match(await g.text('preview-reason'), /攻击需要尚未行动的本方部队和相邻敌方目标/);
  });

  for (const kind of ['month-start', 'pre-dispatch', 'post-battle']) {
    e2e(`M2-06 ${kind} survives page.reload, 20+ UI commands and uninterrupted replay`, kind === 'post-battle' ? LARGE : SMALL, async (t, g) => {
      let checkpoint;
      await victory(g, async (at) => {
        if (at !== kind) return;
        assert.equal(checkpoint, undefined);
        checkpoint = { commands: g.commands.length, clicks: g.commandClicks };
        if (at === 'pre-dispatch') assert.equal(await g.get('action-undo').isEnabled(), true);
        await reloadAt(t, g, kind);
      });
      const continued = g.commands.slice(checkpoint.commands);
      assert.ok(continued.length >= 20 && g.commandClicks - checkpoint.clicks >= 20);
      for (const type of ['recruitOfficer', 'endFactionTurn', 'battleAttack', 'battleEndTurn']) {
        assert.ok(continued.some((command) => command.type === type), type);
      }
      assert.ok(continued.some((command) => command.factionId === AI), 'continuation included strategic AI');
      assert.equal(await g.digest(), g.uninterruptedDigest());
      assert.equal(await g.digest(), stateDigest(g.state));
      t.diagnostic(`${kind}: seed=${VICTORY_SEED} continuedCommands=${continued.length} continuationClicks=${g.commandClicks - checkpoint.clicks} finalDigest=${await g.digest()}`);
    });
  }

  e2e('M2-06 JSON download/import round-trips without touching the local slot; rejects invalid envelopes and battle saves', LARGE, async (t, g) => {
    await g.start('modernized', 23);
    const oldDigest = await g.digest();
    const slot = await saveLocal(g);
    await g.click('btn-close-save-load');
    await g.domestic('developFarm', 'develop-farm');
    const newDigest = await g.digest();
    assert.notEqual(newDigest, oldDigest);
    await g.click('btn-save-load');
    const downloadPromise = g.page.waitForEvent('download');
    await g.click('btn-export-json');
    const download = await downloadPromise;
    assert.equal(download.suggestedFilename(), 'five-city-save.json');
    const json = await readFile(await download.path(), 'utf8');
    assert.equal(JSON.parse(json).stateDigest, newDigest);
    assert.equal(await g.slot(), slot);
    await g.click('btn-load-local');
    assert.equal(await g.digest(), oldDigest);
    await g.click('btn-save-load');
    await g.fill('input-import-json', json);
    await g.click('btn-import-json');
    assert.equal(await g.get('modal-save-load').count(), 0);
    assert.equal(await g.digest(), newDigest);
    assert.equal(await g.slot(), slot);
    await disabled(g, 'action-undo');
    await g.checkpoint();

    const envelope = JSON.parse(json);
    const bad = [
      ['{malformed', /不是有效的存档 JSON/],
      [JSON.stringify({ ...envelope, saveVersion: 999 }), /存档版本不受支持/],
      [JSON.stringify({ ...envelope, stateDigest: '0000000000000000' }), /存档摘要不一致/],
      [JSON.stringify({ ...envelope, prng: { ...envelope.prng, cursor: envelope.prng.cursor + 1 } }), /存档的随机状态不一致/],
    ];
    await g.click('btn-save-load');
    for (const [i, [payload, reason]] of bad.entries()) {
      await g.fill('input-import-json', payload);
      await g.click('btn-import-json');
      assert.equal(await g.get('load-error-banner').isVisible(), true);
      assert.equal(await g.attr('load-error-banner', 'data-event-type'), 'event-load-rejected');
      assert.match(await g.text('load-error-banner'), reason);
      assert.equal(await g.events('event-load-rejected').count(), i + 1);
      assert.match(await g.events('event-load-rejected').last().innerText(), reason);
      assert.equal(await g.digest(), newDigest);
      assert.equal(await g.slot(), slot);
    }
    await g.click('btn-close-save-load');

    await g.expedition(RIVER, NEUTRAL, THIRD);
    const battleDigest = await g.digest();
    await g.click('btn-save-load');
    await g.click('btn-save-local');
    assert.equal(await g.get('save-error-banner').isVisible(), true);
    assert.equal(await g.attr('save-error-banner', 'data-event-type'), 'event-save-rejected');
    assert.equal(await g.attr('save-error-banner', 'data-restore-point'), 'pre-dispatch');
    assert.match(await g.text('save-error-banner'), /战斗中不能存档/);
    assert.equal(await g.events('event-save-rejected').count(), 1);
    assert.equal(await g.digest(), battleDigest);
    assert.equal(await g.slot(), slot);
    t.diagnostic(`JSON download=five-city-save.json restoredDigest=${newDigest} rejectedImports=${bad.length} battleSaveRejected=pre-dispatch`);
  });
});
