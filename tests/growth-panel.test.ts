// @vitest-environment happy-dom
import { afterEach, expect, it, vi } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import GrowthPanel from '../src/components/GrowthPanel.vue';
import { loadBook } from '../src/review/assessment';
import { createGame } from '../src/engine/game';
import { getDiscardRecommendation } from '../src/engine/advisor';
import { captureDecision } from '../src/review/decision';
import type { GameSummary } from '../src/storage/store';

let wrapper: VueWrapper;
async function open(history: GameSummary[] = []) {
  wrapper = mount(GrowthPanel, { props: { history } });
  await flushPromises();
  return wrapper;
}
afterEach(() => { wrapper?.unmount(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

it('无提示作答，重复提交只记一题，刷新保留进度并继续未完成的题', async () => {
  const w = await open();
  await w.get('.begin').trigger('click');
  await flushPromises();
  const pieces = w.findAll('.piece');
  expect(pieces).toHaveLength(14);
  await pieces[2].trigger('click');
  expect(w.text()).not.toMatch(/首选|向听|理论进张/);
  expect(loadBook().count).toBe(0);
  const confirm = w.get('.confirm');
  await Promise.all([confirm.trigger('click'), confirm.trigger('click')]);
  expect(loadBook().count).toBe(1);
  expect(w.get('.result').text()).toContain('首选');
  await w.get('.result button').trigger('click');
  await flushPromises();
  const hand = w.get('.tiles').text();
  w.unmount();
  const reloaded = await open();
  expect(reloaded.text()).toContain('已完成 1 题');
  expect(reloaded.text()).toContain('本组未完');
  await reloaded.get('.begin').trigger('click');
  await flushPromises();
  expect(reloaded.get('.tiles').text()).toBe(hand);
  expect(reloaded.find('.result').exists()).toBe(false);
});

it('存储失败不显示答案、不冒充已提交；存储损坏时不覆盖原始数据', async () => {
  const w = await open();
  await w.get('.begin').trigger('click');
  await flushPromises();
  await w.get('.piece').trigger('click');
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => { throw new Error('quota'); } });
  await w.get('.confirm').trigger('click');
  expect(w.get('[role=alert]').text()).toContain('未能提交');
  expect(w.find('.result').exists()).toBe(false);
  w.unmount();
  vi.unstubAllGlobals();
  localStorage.setItem('mahjong_independent_v1', 'bad');
  const corrupt = await open();
  expect(corrupt.get('[role=alert]').text()).toContain('暂停测评');
  expect(corrupt.find('.begin').exists()).toBe(false);
  expect(localStorage.getItem('mahjong_independent_v1')).toBe('bad');
});

it('一键直达差距最大的原局步骤，实战表现不混入测评', async () => {
  const game = createGame(0,936);
  const { ghostType, ghostValue } = game;
  const list = getDiscardRecommendation(game.hands[0], ghostType, ghostValue, 0, 14).evaluations;
  const steps = [list[0],list[list.length-1]].map(e => captureDecision(game, {kind:'discard',id:e.discardTile.id}, false));
  const item: GameSummary = {date: new Date().toISOString(), winner:null, turns:2, ghostType,ghostValue,
    review:{version:1,seed:936,steps}};
  const w = await open([item]);
  expect(w.text()).toContain('已完成 0 题');
  expect(w.get('.practice').text()).toContain('命中 1/2');
  await w.get('.retry').trigger('click');
  expect(w.emitted('practice')).toEqual([[item,1]]);
});
