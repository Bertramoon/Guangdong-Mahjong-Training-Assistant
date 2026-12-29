import { afterEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { useGame } from '../../src/composables/useGame';
import type { AppSettings } from '../../src/storage/store';

const settings: AppSettings = {
  autoAnalysis: false,
  robotDifficulty: 'off',
  robotCanHu: false,
  robotOpenHand: false,
};

describe('useGame', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('放弃天胡出牌后立即撤销自摸，机器人回合的迟到点击无效', async () => {
    vi.useFakeTimers();
    const game = useGame(ref(settings));
    const opening = game.startGameAndAutoPlay(5716);
    expect(game.canHuNow.value).toBe(true);
    game.selectTile(game.playerHand.value[0]);
    game.playerDiscard();
    expect(game.canHuNow.value).toBe(false);
    game.playerHu();
    await vi.advanceTimersByTimeAsync(350);
    expect(game.gameState.value!.currentPlayer).not.toBe(0);
    game.playerHu();
    expect(game.settlement.value).toBeNull();
    expect(game.decisions.map(s => s.choice.kind)).toEqual(['discard']);
    await vi.runAllTimersAsync();
    await opening;
    expect(game.gameState.value!.winner).toBeNull();
  });

  it('合法自摸只结算一次，结算取开局固定的马牌', () => {
    const game = useGame(ref(settings));
    game.startNewGame(5716);
    const reserved = game.gameState.value!.wall.slice(0, 6);
    game.playerHu();
    game.playerHu();
    expect(game.canHuNow.value).toBe(false);
    expect(game.decisions).toHaveLength(1);
    expect(game.settlement.value!.horseTiles).toEqual(reserved.slice(-4));
  });

  it('新局或结算后旧机器人任务不能覆盖牌桌', async () => {
    vi.useFakeTimers();
    const game = useGame(ref(settings));
    game.startNewGame(5716);
    game.selectTile(game.playerHand.value[0]);
    game.playerDiscard();
    await vi.advanceTimersByTimeAsync(100);
    game.startNewGame(5716);
    game.playerHu();
    const result = game.gameState.value;
    await vi.runAllTimersAsync();
    expect(game.gameState.value).toBe(result);
    expect(game.decisions).toHaveLength(1);
  });

  it('非胡牌手牌不能结算，打出后不能继续暗杠', () => {
    const game = useGame(ref(settings));
    game.startNewGame(428);
    game.playerHu();
    expect(game.settlement.value).toBeNull();
    expect(game.anGangOptions.value).toHaveLength(1);
    game.selectTile(game.playerHand.value[0]);
    game.playerDiscard();
    expect(game.anGangOptions.value).toEqual([]);
    game.playerAnGang('tiao', 3);
    expect(game.playerMelds.value).toHaveLength(0);
    game.startNewGame(42);
  });

  it('机器人接庄后的新局能从庄家出牌继续推进', async () => {
    const game = useGame(ref(settings));
    game.startNewGame(123);
    game.gameState.value = { ...game.gameState.value!, phase: 'hu', winner: 1 };

    await expect(game.startGameAndAutoPlay(456)).resolves.toBeUndefined();

    expect(game.gameLog.value.some(msg => msg.startsWith('机器人1打出:'))).toBe(true);
  });
});
