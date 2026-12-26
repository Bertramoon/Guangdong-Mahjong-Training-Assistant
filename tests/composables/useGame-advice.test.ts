import { beforeEach, describe, expect, it, vi } from 'vitest';
import { nextTick, ref } from 'vue';
import type { DiscardRecommendation, ReactionAnalysis } from '../../src/engine/advisor';
import type { AppSettings } from '../../src/storage/store';

const compute = vi.hoisted(() => ({ discard: vi.fn(), reaction: vi.fn() }));
vi.mock('../../src/engine/compute-client', () => ({ discardRecommendation: compute.discard, reactionAnalysis: compute.reaction }));
import { useGame } from '../../src/composables/useGame';

const settings: AppSettings = { autoAnalysis: false, robotDifficulty: 'off', robotCanHu: false, robotOpenHand: false };
const deferred = <T>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
};

describe('异步出牌建议', () => {
  beforeEach(() => { compute.discard.mockReset(); compute.reaction.mockReset(); });

  it('请求全部候选，离开出牌阶段后丢弃过期结果', async () => {
    const pending = deferred<DiscardRecommendation>();
    compute.discard.mockReturnValue(pending.promise);
    const game = useGame(ref(settings));
    game.startNewGame(123);
    game.gameState.value = { ...game.gameState.value!, currentPlayer: 0, phase: 'discard' };
    await nextTick();
    expect(game.discardAdviceLoading.value).toBe(true);
    expect(compute.discard.mock.calls.at(-1)?.[4]).toBe(14);
    game.gameState.value = { ...game.gameState.value!, currentPlayer: 1, phase: 'draw' };
    await nextTick();
    pending.resolve({ evaluations: [], currentShanten: 1 });
    await pending.promise;
    await nextTick();
    expect(game.discardAdvice.value).toBeNull();
    expect(game.discardAdviceLoading.value).toBe(false);
  });

  it('新局面计算期间不显示上一局面的建议，并忽略较晚返回的旧结果', async () => {
    const first = deferred<DiscardRecommendation>();
    const second = deferred<DiscardRecommendation>();
    compute.discard.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    const game = useGame(ref(settings));
    game.startNewGame(123);
    game.gameState.value = { ...game.gameState.value!, currentPlayer: 0, phase: 'discard' };
    await nextTick();
    game.gameState.value = { ...game.gameState.value!, hands: game.gameState.value!.hands.map((hand, i) => i === 0 ? [...hand].reverse() : hand) };
    await nextTick();
    const result = { evaluations: [], currentShanten: 2 };
    second.resolve(result);
    await second.promise;
    await nextTick();
    first.resolve({ evaluations: [], currentShanten: 7 });
    await first.promise;
    await nextTick();
    expect(game.discardAdvice.value?.currentShanten).toBe(2);
  });

  it('离开碰杠阶段后丢弃过期的碰杠建议', async () => {
    const pending = deferred<ReactionAnalysis>();
    compute.reaction.mockReturnValue(pending.promise);
    const game = useGame(ref(settings));
    game.startNewGame(123);
    const state = game.gameState.value!;
    game.gameState.value = { ...state, currentPlayer: 0, phase: 'reaction', lastDiscardPlayer: 1, lastDiscard: state.hands[1][0] };
    await nextTick();
    game.gameState.value = { ...game.gameState.value!, phase: 'draw', currentPlayer: 1 };
    await nextTick();
    pending.resolve({ discardedTile: { type: 'wan', value: 1 }, currentShanten: 1, pengResult: null, mingGangResult: null });
    await pending.promise;
    await nextTick();
    expect(game.reactionAdvice.value).toBeNull();
  });
});
