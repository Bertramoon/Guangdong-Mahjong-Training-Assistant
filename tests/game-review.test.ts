// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import GameReview from '../src/components/GameReview.vue';
import { createAllTiles } from '../src/engine/tile';
import type { DiscardEvaluation, ReactionAnalysis } from '../src/engine/advisor';
import type { Decision } from '../src/review/decision';
import type { GameSummary } from '../src/storage/store';
import { focusFor, nextExercise } from '../src/review/coach';

const compute = vi.hoisted(() => ({
  discardRecommendation: vi.fn(),
  reactionAnalysis: vi.fn(),
}));
vi.mock('../src/engine/compute-client', () => compute);

const deck = createAllTiles();
const range = (n: number, start = 0) => Array.from({ length: n }, (_, i) => i + start);
const discard = (id = 0, extra: Partial<Decision> = {}): Decision => ({
  turn: 1, hand: range(14), melds: [[], [], [], []], discards: [[], [], [], []],
  from: null, canHu: false, choice: { kind: 'discard', id }, attempts: 0, ...extra,
});
const reaction = (): Decision => ({
  ...discard(), hand: [0, 1, 2, ...range(10, 4)], from: 1,
  discards: [[], [3], [], []], choice: { kind: 'peng' },
});
const game = (...steps: Decision[]): GameSummary => ({
  date: '2026-01-01T12:00:00Z', winner: null, turns: 4,
  ghostType: 'jian', ghostValue: 3, review: { version: 1, seed: 42, steps },
});
const ghost = deck[132];
const ev = (id: number, shanten: number, acceptanceCount: number): DiscardEvaluation => ({
  discardTile: deck[id], shanten, acceptanceCount, acceptanceTiles: [], waitingTiles: [],
});
const reactionResult: ReactionAnalysis = {
  discardedTile: deck[3], currentShanten: 2,
  pengResult: { bestShanten: 1, bestDiscard: deck[4], acceptanceCount: 3, acceptanceTiles: [] },
  mingGangResult: { shanten: 1, acceptanceCount: 2, acceptanceTiles: [] },
};
let wrapper: VueWrapper;
function render(history: GameSummary[], latest = true) {
  wrapper = mount(GameReview, { attachTo: document.body, global: { stubs: { teleport: true } }, props: { history, latest, saved: true } });
  return wrapper;
}
function button(text: string) {
  const found = wrapper.findAll('button').find(b => b.text() === text);
  if (!found) throw new Error('找不到按钮 ' + text);
  return found;
}
beforeEach(() => {
  compute.discardRecommendation.mockReset().mockImplementation(async () => ({
    evaluations: [ev(4, 1, 5), ev(0, 2, 4)], currentShanten: 1,
  }));
  compute.reactionAnalysis.mockReset().mockResolvedValue(reactionResult);
});
afterEach(() => {
  wrapper?.unmount();
  document.body.innerHTML = '';
});

describe('复盘练习', () => {
  it('上次答案在提交后才显示，并比较上次、本次和原局', async () => {
    const step = discard(4, { attempts: 1, recent: [{ at: 1, mode: 'blind', choice: { kind: 'discard', id: 0 } }] });
    const w = render([game(step)]);
    await flushPromises();
    await button('再练一次').trigger('click');
    expect(w.text()).not.toContain('上次盲练');
    expect(w.text()).not.toContain('练习记录');
    await w.findAll('.piece')[4].trigger('click');
    await button('确认打二万').trigger('click');
    expect(w.text()).toContain('上次盲练 · 打一万。这次比上次少 1 向听');
    expect(w.text()).toContain('和原局牌效相同');
  });

  it('冷启动可立即练习、提交，后台计算不会切换题目', async () => {
    let finish!: () => void;
    const pending = new Promise<void>(resolve => { finish = resolve; });
    compute.discardRecommendation.mockImplementationOnce(async () => {
      await pending;
      return { evaluations: [ev(4, 1, 5), ev(0, 2, 4)] };
    });
    const w = render([game(discard(0, { attempts: 1 }), discard(4), discard(0))], false);
    await button('继续练习').trigger('click');
    expect(w.text()).toContain('第 2 / 3 步');
    await w.findAll('.piece')[0].trigger('click');
    await button('确认打一万').trigger('click');
    expect(w.text()).toContain('正在计算当时的牌效');
    finish();
    await flushPromises();
    expect(w.text()).toContain('这次练习 · 打一万');
    expect(w.text()).toContain('原局 · 打二万');
    expect(w.text()).toContain('推荐出牌');
  });

  it('独立练习隐藏原选择和推荐，确认后展示比较且只记录一次', async () => {
    const w = render([game(discard())], false);
    await button('开始练习').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('先自己选');
    expect(w.text()).not.toContain('原局 ·');
    expect(w.text()).not.toContain('推荐出牌');
    expect(button('先选一张手牌').attributes('disabled')).toBeDefined();
    await w.findAll('.piece')[4].trigger('click');
    expect(w.text()).not.toContain('原选择');
    expect(button('确认打二万').attributes('disabled')).toBeUndefined();
  });

  it('提交手牌后显示原选择和本次比较，重练产生新的记录', async () => {
    const w = render([game(discard())], false);
    await button('开始练习').trigger('click');
    await flushPromises();
    await w.findAll('.piece')[4].trigger('click');
    await button('确认打二万').trigger('click');
    expect(w.emitted('practice')).toHaveLength(1);
    expect(w.text()).toContain('这次练习 · 打二万');
    expect(w.text()).toContain('原局 · 打一万');
    expect(w.text()).toContain('比原局少 1 向听');
    expect(w.text()).toContain('推荐出牌');
    await button('练这一步').trigger('click');
    await w.findAll('.piece')[0].trigger('click');
    await button('确认打一万').trigger('click');
    expect(w.emitted('practice')).toHaveLength(2);
  });

  it('跳步和从历史继续优先未练步骤，已练步骤仍可重练', async () => {
    const w = render([game(discard(0, { attempts: 2 }), discard(4, { turn: 2, canHu: true }), reaction())], false);
    await button('继续练习').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('第 2 / 3 步');
    await button('返回复盘').trigger('click');
    await w.get('select').setValue('2');
    expect(w.text()).toContain('怎么应对');
    await button('上一步').trigger('click');
    expect(w.text()).toContain('可自摸');
    await button('历史记录').trigger('click');
    expect(w.text()).toContain('已练 1 步，共练习 2 次');
    await button('复盘').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('练下一道重点');
  });

  it('碰杠练习只展示合法动作，提交后才展示比较和规则', async () => {
    const w = render([game(reaction())], false);
    await button('开始练习').trigger('click');
    await flushPromises();
    expect(w.text()).not.toContain('碰杠怎么选');
    expect(w.findAll('.choices button').map(b => b.text())).toEqual(['过牌', '碰', '明杠']);
    expect(w.findAll('.piece').every(b => b.attributes('disabled') !== undefined)).toBe(true);
    await button('明杠').trigger('click');
    expect(w.emitted('practice')).toHaveLength(1);
    expect(w.text()).toContain('这次练习 · 明杠');
    expect(w.text()).toContain('原局 · 碰');
    expect(w.text()).toContain('碰杠怎么选');
    expect(w.text()).toContain('碰后向听数比过牌少 1');
    expect(w.text()).toContain('补到哪张未知');
    expect(compute.reactionAnalysis).toHaveBeenCalledWith(expect.any(Array), deck[3], 'jian', 3, 0, { peng: true, mingGang: true });
  });

  it('分类先比较向听再比较进张，同分和优先级稳定', () => {
    const analysis = { evaluations: [ev(4, 1, 5), ev(0, 2, 9), ev(8, 1, 3), ev(12, 1, 5)] };
    const steps = [discard(12), discard(8), discard(0), reaction(), discard(4, { canHu: true })];
    const topics = steps.map(s => focusFor(s, ghost, analysis));
    expect(topics).toEqual(['与推荐同分', '进张种类较少', '离听牌更远', '碰杠取舍', '可自摸']);
    expect(nextExercise(steps, topics)).toBe(4);
    steps[4].attempts = 1;
    expect(nextExercise(steps, topics)).toBe(2);
    steps.forEach(s => { s.attempts = 1; });
    expect(nextExercise(steps, topics)).toBe(-1);
  });

  it('快速切换历史时，迟到的计算不会覆盖新局', async () => {
    let resolveOld!: (value: unknown) => void;
    compute.discardRecommendation.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    const old = game(discard());
    const fresh = game(reaction());
    const w = render([old, fresh]);
    await flushPromises();
    await button('历史记录').trigger('click');
    await w.findAll('article')[1].get('button').trigger('click');
    await flushPromises();
    expect(w.text()).toContain('碰后向听数比过牌少 1');
    resolveOld({ evaluations: [ev(0, 9, 0)], currentShanten: 9 });
    await flushPromises();
    expect(w.text()).toContain('碰后向听数比过牌少 1');
    expect(w.text()).not.toContain('9 向听');
  });
});
