// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import DiscardAdvisor from '../src/components/DiscardAdvisor.vue';
import type { DiscardEvaluation } from '../src/engine/advisor';
import type { Tile } from '../src/engine/types';

const tile = (value: number, id = value): Tile => ({ type: 'wan', value, id });
const evaluation = (value: number, shanten: number, incoming: number[]): DiscardEvaluation => ({
  discardTile: tile(value), shanten, acceptanceCount: incoming.length,
  acceptanceTiles: incoming.map(value => ({ type: 'tiao', value, maxCount: 4 })), waitingTiles: [],
});
const evaluations = [evaluation(1, 1, [1, 2, 3]), evaluation(2, 1, [2, 3, 4]), evaluation(3, 1, [2]), evaluation(4, 2, [1, 2, 3, 4])];
const props = { evaluations, selectedTile: null, canHu: false, ghostType: 'wan' as const, ghostValue: 9 };

describe('出牌教练', () => {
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
