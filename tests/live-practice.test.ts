// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import GameView from '../src/components/GameView.vue';
import GameBoard from '../src/components/GameBoard.vue';
import { createGame } from '../src/engine/game';
import { captureDecision } from '../src/review/decision';
import { captureLiveState } from '../src/review/live';
import { loadGameHistory, markTutorialSeen, saveGameSummary } from '../src/storage/store';

vi.mock('../src/engine/shanten-cache', async importOriginal => ({
  ...await importOriginal<typeof import('../src/engine/shanten-cache')>(),
  ensureCache: async () => 1, hasCachedVersion: async () => true,
}));
vi.mock('../src/engine/compute-client', () => ({
  initComputeWorker: async () => {},
  discardRecommendation: async (hand: ReturnType<typeof createGame>['wall']) => ({
    currentShanten: 1, evaluations: [{ discardTile: hand[0], shanten: 1, acceptanceCount: 0, acceptanceTiles: [], waitingTiles: [] }],
  }),
}));

let wrapper: VueWrapper;
async function click(text: string, selector = 'body') {
  const target = Array.from(document.querySelectorAll<HTMLButtonElement>(selector + ' button'))
    .find(b => b.textContent?.trim() === text);
  expect(target, text).toBeTruthy();
  target!.click();
  await flushPromises();
}
async function review(broken = false) {
  const game = { ...createGame(0, 5716), phase: 'discard' as const };
  const live = captureLiveState(game, 0, []);
  if (broken) live.wall.pop();
  const { seed, ghostType, ghostValue } = game;
  saveGameSummary({ winner: 0, turns: 0, date: new Date().toISOString(), ghostType, ghostValue,
    review: { version: 1, seed, steps: [captureDecision(game, { kind: 'hu' }, true)], live: [live] } });
  markTutorialSeen();
  wrapper = mount(GameView, { attachTo: document.body });
  await flushPromises();
  await click('复盘与练习');
  await click('复盘', 'dialog');
  return game;
}
afterEach(() => {
  wrapper?.unmount();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('实战续练', () => {
  it('点击进入不计次数，首次决策计一次，结算和重试不覆盖原局，退出回到同一步', async () => {
    const game = await review();
    await click('从这步实战', 'dialog');
    expect(document.querySelector('dialog')?.open).toBe(false);
    expect(wrapper.getComponent(GameBoard).props('hands')).toEqual(game.hands);
    expect(loadGameHistory()[0].review?.steps[0].attempts).toBe(0);
    await click('自摸胡！', '.action-panel');
    expect(document.querySelector('.result-card')?.textContent).toContain('原局结算已保留');
    await click('重试这步', '.result-card');
    expect(wrapper.getComponent(GameBoard).props('hands')).toEqual(game.hands);
    await click('返回复盘', '.top-bar');
    expect(document.querySelector('dialog')?.open).toBe(true);
    expect(document.querySelector('dialog select')?.textContent).toContain('第 1 步');
    const history = loadGameHistory();
    expect(history).toHaveLength(1);
    expect(history[0].review?.steps[0].attempts).toBe(1);
    expect(history[0].review?.live?.[0]).toEqual(captureLiveState(game, 0, []));
  });

  it('缺失牌墙时仍能复盘和练单步，不允许从不完整牌桌开始', async () => {
    await review(true);
    expect(document.querySelector('dialog')?.textContent).toContain('缺少完整牌桌记录');
    expect(document.querySelector('dialog')?.textContent).not.toContain('从这步实战');
    await click('练这一步', 'dialog');
    expect(document.querySelector('dialog .choices')).toBeTruthy();
  });

  it('多次打开 AI 追问保留手写内容，不会自动提交', async () => {
    await review();
    await click('从这步实战', 'dialog');
    await click('问 AI 为什么', '.discard-advisor');
    const input = wrapper.get('textarea#ai-question');
    expect((input.element as HTMLTextAreaElement).value).toContain('为什么建议打');
    await input.setValue('我想保留这张，可以吗？');
    await click('建议', '.drawer-tabs');
    await click('问 AI 为什么', '.discard-advisor');
    expect((input.element as HTMLTextAreaElement).value).toBe('我想保留这张，可以吗？');
    expect(document.querySelector('.ai-message')).toBeNull();
  });
});
