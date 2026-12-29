// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { createGame, discardPhase } from '../src/engine/game';
import { getDiscardRecommendation } from '../src/engine/advisor';
import { remaining, unseen, visibleCounts, visibleText } from '../src/engine/visibility';
import { buildUserPrompt } from '../src/ai/prompt';
import { getTileName } from '../src/engine/tile';
import { captureDecision } from '../src/review/decision';
import DiscardAdvisor from '../src/components/DiscardAdvisor.vue';
import ReviewStep from '../src/components/ReviewStep.vue';
import { feedback } from '../src/review/coach';

describe('可见进张口径', () => {
  it('936 的现场、复盘、AI 初始证据一致，七条不再作为可摸的例子', () => {
    const game = createGame(0, 936);
    game.phase = 'discard';
    const { hands, ghostType, ghostValue } = game;
    const analysis = getDiscardRecommendation(hands[0], ghostType, ghostValue, 0, 14);
    const best = analysis.evaluations[0];
    expect(getTileName(best.discardTile)).toBe('北');
    const visible = visibleCounts(game);
    const text = '理论 22 种 · 仍有未见牌 21 种，共 75 张。已见齐：七条';
    expect(visibleText(remaining(visible, best.acceptanceTiles))).toBe(text);
    expect(buildUserPrompt(game, 0, analysis)).toContain(text);
    const live = mount(DiscardAdvisor, { props: { evaluations: analysis.evaluations, visible,
      canHu: false, ghostType, ghostValue, selectedTile: best.discardTile } });
    expect(live.get('.recommendation summary').text()).toBe(text);
    expect(live.get('.selected-analysis .tile-list').text()).not.toContain('七条');
    const choice = { kind: 'discard' as const, id: best.discardTile.id };
    const ghost = { type: ghostType, value: ghostValue, id: -1 };
    const review = mount(ReviewStep, { props: { step: captureDecision(game, choice, false),
      ghost, analysis, blind: false, answer: null } });
    expect(review.get('.comparison summary').text()).toBe(text);
    const other = analysis.evaluations.find(e => e.shanten === best.shanten && e.acceptanceCount < best.acceptanceCount)!;
    expect(feedback({ kind: 'discard', id: other.discardTile.id }, ghost, analysis, visible)).not.toContain('七条');
    live.unmount();
    review.unmount();
  });
  it('打出去仍是已见牌，只扣一次，不根据牌墙和他家手牌推算', () => {
    const game = createGame(0, 936);
    game.phase = 'discard';
    const tile = game.hands[0].find(t => getTileName(t) === '北')!;
    const before = visibleCounts(game);
    const next = discardPhase(game, tile);
    expect(visibleCounts(next)).toEqual(before);
    next.hands[2] = [];
    next.wall = [];
    expect(visibleCounts(next)).toEqual(before);
    expect(unseen(before, tile)).toBe(3);
  });
});
