// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import DiscardAdvisor from '../src/components/DiscardAdvisor.vue';
import type { DiscardEvaluation } from '../src/engine/advisor';
import type { Tile } from '../src/engine/types';
import { createGame } from '../src/engine/game';
import { getDiscardRecommendation } from '../src/engine/advisor';

const tile = (value: number, id = value): Tile => ({ type: 'wan', value, id });
const evaluation = (value: number, shanten: number, incoming: number[]): DiscardEvaluation => ({
  discardTile: tile(value), shanten, acceptanceCount: incoming.length,
  acceptanceTiles: incoming.map(value => ({ type: 'tiao', value, maxCount: 4 })), waitingTiles: [],
});
const evaluations = [evaluation(1, 1, [1, 2, 3]), evaluation(2, 1, [2, 3, 4]), evaluation(3, 1, [2]), evaluation(4, 2, [1, 2, 3, 4])];
const props = { evaluations, selectedTile: null, canHu: false, ghostType: 'wan' as const, ghostValue: 9 };

describe('出牌教练', () => {
  function seeded(seed: number) {
    const { hands, ghostType, ghostValue } = createGame(0, seed);
    const hand = hands[0];
    const { evaluations } = getDiscardRecommendation(hand, ghostType, ghostValue, 0, 14);
    return mount(DiscardAdvisor, { props: { ...props, hand, evaluations, ghostType, ghostValue } });
  }

  it('选二条直接看到双方独有进张、净差和共有明细，改选同分牌后即时更新', async () => {
    const w = seeded(12345);
    await w.setProps({ selectedTile: { type: 'tiao', value: 2, id: 999 } });
    const diff = () => w.get('.choice-diff').text();
    expect(diff()).toContain('打东多留一条、二条、三条');
    expect(diff()).toContain('打二条多留东');
    expect(diff()).toContain('打东多 2 种进张');
    expect(w.get('.choice-diff summary').text()).toContain('共有 15 种');
    expect(w.get('.choice-diff details').attributes('open')).toBeUndefined();
    await w.setProps({ selectedTile: { type: 'jian', value: 3, id: 999 } });
    expect(diff()).toContain('打东多留白');
    expect(diff()).toContain('打白多留东');
    expect(diff()).toContain('同分');
    expect(w.emitted('ask')).toBeUndefined();
    expect(w.emitted('choose')).toBeUndefined();
    await w.setProps({ selectedTile: null });
    expect(w.find('.choice-diff').exists()).toBe(false);
  });

  it('向听不同时先讲距离，用手中真实的搭子解释，不用进张数量误导', async () => {
    const w = seeded(42);
    await w.setProps({ selectedTile: { type: 'tiao', value: 4, id: 999 } });
    expect(w.get('.choice-diff').text()).toContain('四条和六条');
    expect(w.get('.choice-diff').text()).toContain('五条');
    expect(w.get('.choice-diff').text()).toContain('更接近听牌');
    expect(w.get('.choice-diff').text()).not.toContain('多 12 种进张');
    await w.setProps({ selectedTile: { type: 'feng', value: 1, id: 999 } });
    expect(w.find('.choice-diff').exists()).toBe(false);
  });

  it('同分且进张完全相同不编造差异', () => {
    const w = mount(DiscardAdvisor, { props: { ...props, selectedTile: tile(2),
      evaluations: [evaluation(1, 1, [1, 2]), evaluation(2, 1, [2, 1])] } });
    expect(w.get('.choice-diff').text()).toContain('进张牌种也相同');
    expect(w.get('.choice-diff').text()).not.toContain('多留');
  });
  it('有推荐时始终提供提问入口，重复点击只发出打开请求', async () => {
    const wrapper = mount(DiscardAdvisor, { props });
    const askButton = () => wrapper.findAll('button').find(button => button.text() === '问 AI 为什么')!;
    await askButton().trigger('click');
    await wrapper.setProps({ askHint: '已有草稿，打开后可继续编辑。' });
    await askButton().trigger('click');
    expect(wrapper.emitted('ask')).toEqual([[evaluations[0].discardTile], [evaluations[0].discardTile]]);
    expect(wrapper.get('[role="status"]').text()).toContain('已有草稿');
    await wrapper.setProps({ askHint: '正在回答上一条问题，可先打开对话。' });
    expect(askButton().exists()).toBe(true);
    expect(wrapper.get('[role="status"]').text()).toContain('正在回答');
    await wrapper.setProps({ askHint: '对话属于上一局面，请先重新分析。' });
    expect(askButton().exists()).toBe(true);
    expect(wrapper.get('[role="status"]').text()).toContain('上一局面');
  });

  it('没有推荐时不显示提问入口', () => {
    const wrapper = mount(DiscardAdvisor, { props: { ...props, evaluations: [] } });
    expect(wrapper.text()).not.toContain('问 AI 为什么');
  });

  it('给出首选、口径和明确的二次出牌确认', async () => {
    const wrapper = mount(DiscardAdvisor, { props });
    expect(wrapper.text()).toContain('打 一万');
    expect(wrapper.text()).toContain('1向听');
    expect(wrapper.text()).toContain('没有扣除已见牌');
    expect(wrapper.text()).toContain('选中后还需点击「出牌」确认');
    await wrapper.get('.choose-button').trigger('click');
    expect(wrapper.emitted('choose')).toEqual([[evaluations[0].discardTile]]);
  });

  it('按牌种比较同分、进张差异和向听差异', async () => {
    const wrapper = mount(DiscardAdvisor, { props });
    await wrapper.setProps({ selectedTile: tile(2, 99) });
    expect(wrapper.text()).toContain('也属于推荐方案');
    expect(wrapper.text()).toContain('二条、三条、四条');
    await wrapper.setProps({ selectedTile: tile(3) });
    expect(wrapper.text()).toContain('打这张有 1 种有效进张，首选有 3 种');
    await wrapper.setProps({ selectedTile: tile(4) });
    expect(wrapper.text()).toContain('打这张后是2向听；首选是1向听');
    expect(wrapper.findAll('.candidate--best')).toHaveLength(2);
  });

  it('说明鬼牌未被评估，并提示可以自摸', () => {
    const wrapper = mount(DiscardAdvisor, { props: { ...props, selectedTile: tile(9), canHu: true } });
    expect(wrapper.text()).toContain('没有评估打出它的方案');
    expect(wrapper.text()).toContain('你可以自摸胡牌');
  });

  it('支持听牌与算法返回负数的情况', async () => {
    const wrapper = mount(DiscardAdvisor, { props: { ...props, evaluations: [evaluation(1, 0, [2])], selectedTile: tile(1) } });
    expect(wrapper.text()).toContain('0向听（预计听牌）');
    expect(wrapper.text()).toContain('可能的听牌：二条');
    await wrapper.setProps({ evaluations: [evaluation(1, -1, [])] });
    expect(wrapper.text()).toContain('向听算法值为 -1');
  });
});
