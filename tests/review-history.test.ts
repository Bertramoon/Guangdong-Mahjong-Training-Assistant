// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ref } from 'vue';
import { useGame } from '../src/composables/useGame';
import { createReactionPractice } from '../src/tutorial/practice';
import { createGame, discardPhase, drawPhase, passReaction } from '../src/engine/game';
import { createAllTiles } from '../src/engine/tile';
import { isSelfHu } from '../src/engine/hu';
import type { GameState } from '../src/engine/types';
import { captureDecision, scenario, validReview, type Choice, type Review } from '../src/review/decision';
import { HISTORY_LIMIT, loadGameHistory, saveGameHistory, saveGameSummary, recordPracticeAttempt, type GameSummary } from '../src/storage/store';

const tiles = createAllTiles();
const range = (start: number, length: number) => Array.from({ length }, (_, i) => start + i);
function fixture(hand: number[], options: { from?: number; offered?: number; peng?: number[] } = {}): GameState {
  const game = createGame(0, 123);
  game.hands = [hand.map(id => tiles[id]), ...game.hands.slice(1)];
  game.melds = [options.peng ? [{ type: 'peng', tiles: options.peng.map(id => tiles[id]) }] : [], [], [], []];
  game.discards = [[], [], [], []];
  if (options.from !== undefined && options.offered !== undefined) {
    game.phase = 'reaction';
    game.lastDiscardPlayer = options.from;
    game.lastDiscard = tiles[options.offered];
    game.discards[options.from] = [tiles[options.offered]];
  } else {
    game.phase = 'discard';
  }
  return game;
}
function reviewFor(game: GameState, choice: Choice, canHu = false): Review {
  return { version: 1, seed: 123, steps: [captureDecision(game, choice, canHu)] };
}
function summary(n: number): GameSummary {
  return { date: new Date(2026, 0, n + 1).toISOString(), winner: null, turns: n, ghostType: 'wan', ghostValue: 1 };
}

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

describe('局后复盘快照', () => {
  it('旧版次数继续累加，刷新保留最近十次实答，损坏的答案单独丢弃', () => {
    const game = fixture(range(0, 14));
    const item = { ...summary(1), review: reviewFor(game, { kind: 'discard', id: 0 }) };
    item.review.steps[0].attempts = 1;
    saveGameSummary(item);
    for (let id = 0; id < 12; id++) {
      expect(recordPracticeAttempt(item, 0, { mode: 'blind', choice: { kind: 'discard', id }, at: id + 1 })).toBe(true);
    }
    const stored = loadGameHistory()[0];
    const step = stored.review!.steps[0];
    expect(step.attempts).toBe(13);
    expect(step.recent!.map(a => a.at)).toEqual(range(3, 10));
    step.recent![3].choice = { kind: 'discard', id: 100 };
    saveGameHistory([stored]);
    expect(loadGameHistory()[0].review!.steps[0].recent).toHaveLength(9);
  });

  it('实战提交碰牌和出牌时依次记录操作前的牌面，同种子重开不改变已归档的记录', () => {
    vi.useFakeTimers();
    try {
      const game = useGame(ref({ robotOpenHand: true, autoAnalysis: false, robotCanHu: false, robotDifficulty: 'off' as const }));
      const before = createReactionPractice();
      game.gameState.value = before;
      game.playerPeng();
      const discard = game.playerHand.value[0];
      game.selectTile(discard);
      expect(game.decisions).toHaveLength(1);
      game.playerDiscard();
      const archived = [...game.decisions];
      expect(archived[0]).toEqual(captureDecision(before, { kind: 'peng' }, false));
      expect(archived[1].choice).toEqual({ kind: 'discard', id: discard.id });
      expect(archived[1].hand).toContain(discard.id);
      expect(archived[1].melds[0][0].type).toBe('peng');
      expect(archived[1].discards[3]).toHaveLength(0);
      game.startNewGame(before.seed, false);
      expect(game.decisions).toHaveLength(0);
      expect(archived).toHaveLength(2);
      expect(validReview({ version: 1, seed: before.seed, steps: archived })).toBe(true);
      game.gameState.value = null;
    } finally {
      vi.useRealTimers();
    }
  });

  it('固定种子通过真实摸打引擎重播同一步得到相同快照', () => {
    function replay(seed: number) {
      let game = createGame(0, seed);
      game = { ...game, phase: 'discard' };
      const steps = [];
      for (let round = 0; round < 4; round++) {
        expect(game.currentPlayer).toBe(0);
        const tile = game.hands[0][0];
        steps.push(captureDecision(game, { kind: 'discard', id: tile.id }, false));
        game = passReaction(discardPhase(game, tile), 0);
        for (let i = 0; i < 4; i++) {
          game = drawPhase(game);
          if (game.currentPlayer === 0) break;
          game = discardPhase(game, game.hands[game.currentPlayer][0]);
        }
      }
      return steps;
    }
    const steps = replay(12345);
    expect(steps).toHaveLength(4);
    expect(replay(12345)).toEqual(steps);
    expect(replay(54321)).not.toEqual(steps);
    expect(validReview({ version: 1, seed: 12345, steps })).toBe(true);
  });

  it('仅保存本人手牌和公开副露、弃牌，且快照与后续修改隔离', () => {
    const game = createGame(0, 321);
    game.phase = 'discard';
    const step = captureDecision(game, { kind: 'discard', id: game.hands[0][0].id }, false);
    const before = JSON.stringify(step);
    expect(Object.keys(step).sort()).toEqual(['attempts', 'canHu', 'choice', 'discards', 'from', 'hand', 'melds', 'turn']);
    expect(step.hand).toEqual(game.hands[0].map(t => t.id));
    const altered = { ...game, wall: [], hands: [game.hands[0], [], [], []], history: [] };
    expect(captureDecision(altered, step.choice, false)).toEqual(step);
    game.hands[0].splice(0, 1);
    game.discards[1].push(tiles[0]);
    game.melds[2].push({ type: 'peng', tiles: tiles.slice(0, 3) });
    expect(JSON.stringify(step)).toBe(before);
  });

  it('碰、明杠及过牌的候选来自实际手牌和对手最后一张弃牌', () => {
    const game = fixture([0, 1, 2, ...range(4, 10)], { from: 2, offered: 3 });
    for (const kind of ['peng', 'ming_gang', 'pass'] as const) {
      const review = reviewFor(game, { kind });
      expect(validReview(review)).toBe(true);
      const result = scenario(review.steps[0]);
      expect(result.offered?.id).toBe(3);
      expect(result.options.map(o => o.kind)).toEqual(['pass', 'peng', 'ming_gang']);
      expect(review.steps[0].canHu).toBe(false);
    }
    const two = fixture([0, 1, ...range(4, 11)], { from: 1, offered: 3 });
    expect(scenario(reviewFor(two, { kind: 'peng' }).steps[0]).options.map(o => o.kind)).toEqual(['pass', 'peng']);
    expect(validReview(reviewFor(two, { kind: 'ming_gang' }))).toBe(false);
  });

  it('暗杠、加杠和自摸按对应阶段生成候选并校验', () => {
    const concealed = reviewFor(fixture([...range(0, 4), ...range(4, 10)]), { kind: 'an_gang', id: 0 });
    expect(validReview(concealed)).toBe(true);
    expect(scenario(concealed.steps[0]).options).toContainEqual({ kind: 'an_gang', id: 0 });
    const added = reviewFor(fixture([3, ...range(4, 10)], { peng: [0, 1, 2] }), { kind: 'jia_gang', id: 3 });
    expect(validReview(added)).toBe(true);
    expect(scenario(added.steps[0]).options).toContainEqual({ kind: 'jia_gang', id: 3 });
    const winning = fixture([0, 1, 2, 4, 8, 12, 16, 20, 24, 25, 28, 32, 36, 37]);
    const canHu = isSelfHu(winning.hands[0], 'jian', 3);
    expect(canHu).toBe(true);
    const selfDraw = reviewFor(winning, { kind: 'hu' }, canHu);
    expect(validReview(selfDraw)).toBe(true);
    expect(scenario(selfDraw.steps[0]).options).toContainEqual({ kind: 'hu' });
    expect(validReview(reviewFor(winning, { kind: 'hu' }, false))).toBe(false);
  });

  it('拒绝重复牌、越界 ID、无效动作和不完整副露', () => {
    const base = reviewFor(fixture(range(0, 14)), { kind: 'discard', id: 0 });
    expect(validReview(base)).toBe(true);
    const step = base.steps[0];
    for (const bad of [
      { ...step, hand: [...step.hand.slice(1), step.hand[1]] },
      { ...step, hand: [...step.hand.slice(1), 136] },
      { ...step, choice: { kind: 'discard', id: 135 } },
      { ...step, melds: [[{ type: 'peng', ids: [0, 1] }], [], [], []] },
      { ...step, from: 2 },
    ]) expect(validReview({ ...base, steps: [bad as typeof step] })).toBe(false);
    expect(validReview({ ...base, seed: 0 })).toBe(false);
  });
});

describe('历史存储', () => {
  it('重练时保留其他页面写入的新局和练习次数，不恢复已淘汰的记录', () => {
    const old = { ...summary(1), review: reviewFor(fixture(range(0, 14)), { kind: 'discard', id: 0 }) };
    saveGameSummary(old);
    const copy = loadGameHistory()[0];
    saveGameSummary(summary(2));
    expect(recordPracticeAttempt(old, 0)).toBe(true);
    expect(recordPracticeAttempt(copy, 0)).toBe(true);
    expect(loadGameHistory()[0]).toEqual(summary(2));
    expect(loadGameHistory()[1].review?.steps[0].attempts).toBe(2);
    saveGameHistory([summary(3)]);
    expect(recordPracticeAttempt(old, 0)).toBe(false);
    expect(loadGameHistory()).toEqual([summary(3)]);
  });

  it('保存和读取最近 20 条，并保留旧版摘要', () => {
    for (let i = 0; i < 25; i++) expect(saveGameSummary(summary(i))).toBe(true);
    const history = loadGameHistory();
    expect(history).toHaveLength(HISTORY_LIMIT);
    expect(history[0]).toEqual(summary(24));
    expect(history[19]).toEqual(summary(5));
    expect(history[0].review).toBeUndefined();
  });

  it('忽略坏摘要并降级损坏的复盘数据', () => {
    localStorage.setItem('mahjong_game_history', JSON.stringify([
      null, { ...summary(0), ghostValue: 10 },
      { ...summary(1), review: { version: 1, seed: 42, steps: [{ hand: [] }] } },
      { ...summary(2), review: reviewFor(fixture(range(0, 14)), { kind: 'discard', id: 0 }) },
    ]));
    const history = loadGameHistory();
    expect(history).toHaveLength(2);
    expect(history[0]).toEqual(summary(1));
    expect(history[1].review?.seed).toBe(123);
    localStorage.setItem('mahjong_game_history', '{broken');
    expect(loadGameHistory()).toEqual([]);
    localStorage.setItem('mahjong_game_history', '{}');
    expect(loadGameHistory()).toEqual([]);
  });

  it('存储读取和写入异常不会阻断历史操作', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('quota'); },
    });
    expect(loadGameHistory()).toEqual([]);
    expect(saveGameHistory([summary(0)])).toBe(false);
    expect(saveGameSummary(summary(0))).toBe(false);
  });
});
