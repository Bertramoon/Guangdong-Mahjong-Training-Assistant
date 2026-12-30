// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { effectScope, ref, watch } from 'vue';
import { useGame } from '../src/composables/useGame';
import { openRoundSlot, type Round } from '../src/storage/round';
import { loadSettings } from '../src/storage/store';
import { canMingGang } from '../src/engine/meld';
import { jiaGangPhase } from '../src/engine/game';

vi.mock('../src/engine/compute-client', () => ({
  discardRecommendation: async () => ({ evaluations: [] }),
  reactionAnalysis: async () => null,
}));

const key = 'mahjong_round_v1';
const create = () => useGame(ref(loadSettings()));
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.4);
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
});

function roundTrip(snapshot: Round) {
  expect(openRoundSlot().write(snapshot)).toBe('');
  const slot = openRoundSlot();
  expect(slot.error).toBe('');
  expect(slot.round).toEqual(snapshot);
  return slot.round!;
}

describe('普通牌局存档', () => {
  it('拒绝重复实体牌、缺失马牌、错误操作方、选牌、阶段和复盘缺失', () => {
    const table = create();
    table.startNewGame(352);
    table.selectTile(table.playerHand.value[0]);
    roundTrip(table.snapshot());
    table.playerDiscard();
    roundTrip(table.snapshot());
    const good = localStorage.getItem(key)!;
    for (const change of [
      (d: any) => d.live.wall.pop(),
      (d: any) => d.live.wall[0] = d.live.wall[1],
      (d: any) => d.meta.currentPlayer = 2,
      (d: any) => d.meta.phase = 'hu',
      (d: any) => d.table.turn++,
      (d: any) => d.selected = d.live.wall[2],
      (d: any) => d.live.lastDiscard = null,
      (d: any) => d.liveStates.pop(),
      (d: any) => d.liveStates[0].hands[0].pop(),
    ]) {
      const value = JSON.parse(good);
      change(value);
      localStorage.setItem(key, JSON.stringify(value));
      expect(openRoundSlot().damaged).toBe(true);
    }
  });

  it('机器人加杠补牌后续局，打出的九条仍要等玩家决定是否碰', async () => {
    const table = create();
    table.dealerIndex.value = 3;
    table.startNewGame(4847);
    const game = table.gameState.value!;
    // 机器人 3 有四张一筒，把其中三张移到碰牌区，第四张用于加杠。
    const peng = game.hands[3].filter(t => t.type === 'tong' && t.value === 1).slice(0, 3);
    game.melds[3] = [{ type: 'peng', tiles: peng }];
    game.hands[3] = game.hands[3].filter(t => !peng.includes(t));
    const after = jiaGangPhase(game, 'tong', 1);
    const checkpoint = roundTrip({ ...table.snapshot(), game: after, followUp: 'added' });
    table.resumeRound(checkpoint);
    await vi.runAllTimersAsync();
    expect(table.gameState.value).toMatchObject({
      phase: 'reaction', currentPlayer: 0, lastDiscardPlayer: 3,
      lastDiscard: { type: 'tiao', value: 9 }, turnCount: after.turnCount,
    });
    expect(table.highlightedTileIds.value).toHaveLength(2);
  });

  it('过期页面不能覆盖或删除更新过的存档', () => {
    const old = openRoundSlot();
    const t = create();
    t.startNewGame(123);
    roundTrip(t.snapshot());
    t.startNewGame(456);
    expect(old.write(t.snapshot())).toContain('其他页面');
    expect(old.write(null)).toContain('其他页面');
    expect(openRoundSlot().round?.game.seed).toBe(123);
  });

  it('没有编号的旧存档可继续，各页面恢复的编号一致', () => {
    const table = create();
    table.startNewGame(352);
    const original = roundTrip(table.snapshot());
    const stored = JSON.parse(localStorage.getItem(key)!);
    delete stored.roundId;
    localStorage.setItem(key, JSON.stringify(stored));
    const restored = openRoundSlot().round!;
    expect(restored.game).toEqual(original.game);
    expect(restored.roundId).toBeTruthy();
    expect(openRoundSlot().round!.roundId).toBe(restored.roundId);
    roundTrip(restored);
  });

  it('固定机器人选牌，逐阶段中断并恢复，下一次决策或结算与不中断时一致', async () => {
    const seen = new Set<string>();
    for (const seed of [428, 352, 1, 2, 3, 4, 5, 6]) {
      const scope = effectScope();
      const table = scope.run(create)!;
      const pending: Round[] = [];
      scope.run(() => watch(table.gameState, game => {
        if (!game || game.winner !== null) return;
        const s = table.snapshot();
        const label = game.phase === 'reaction' ? (game.lastDiscardPlayer ? 'offer' : 'sent')
          : s.followUp ?? (game.currentPlayer ? 'robot-' : 'player-') + game.phase;
        if (!seen.has(label)) pending.push(s);
        seen.add(label);
      }));
      table.dealerIndex.value = seed % 4;
      void table.startGameAndAutoPlay(seed);
      for (let n = 0; n < 100; n++) {
        await vi.runAllTimersAsync();
        const game = table.gameState.value!;
        for (const before of pending.splice(0)) {
          const other = scope.run(create)!;
          other.resumeRound(roundTrip(before));
          await vi.runAllTimersAsync();
          expect(other.snapshot()).toEqual(table.snapshot());
          other.leaveTable();
        }
        if (game.winner !== null) break;
        expect(game.currentPlayer).toBe(0);
        if (game.phase === 'reaction') {
          if (canMingGang(game.hands[0], game.lastDiscard!)) table.playerMingGang();
          else if (n % 3 === 0) table.playerPass();
          else table.playerPeng();
        } else if (table.anGangOptions.value.length) {
          const t = table.anGangOptions.value[0];
          table.playerAnGang(t.type, t.value);
        } else if (table.jiaGangOptions.value.length) {
          const t = table.jiaGangOptions.value[0];
          table.playerJiaGang(t.type, t.value);
        } else {
          table.selectTile(game.hands[0][0]);
          table.playerDiscard();
        }
      }
      expect(table.gameState.value?.phase).toBe('draw_end');
      expect(table.gameState.value?.wall).toHaveLength(6);
      scope.stop();
    }
    expect([...seen]).toEqual(expect.arrayContaining([
      'sent', 'offer', 'robot-discard', 'robot-draw', 'player-discard', 'player-draw', 'claim', 'added',
    ]));
  });
});
