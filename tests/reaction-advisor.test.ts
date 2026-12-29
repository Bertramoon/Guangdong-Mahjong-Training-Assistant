// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import ReactionAdvisor from '../src/components/ReactionAdvisor.vue';
import type { ReactionAnalysis } from '../src/engine/advisor';

const discardedTile = { type: 'wan' as const, value: 5, id: 4 };
const analysis: ReactionAnalysis = {
  discardedTile, currentShanten: 2,
  pengResult: { bestShanten: 1, bestDiscard: { type: 'tiao', value: 9, id: 7 }, acceptanceCount: 5, acceptanceTiles: [] },
  mingGangResult: { shanten: 1, acceptanceCount: 3, acceptanceTiles: [] },
};
const base = { discardedTile, canPeng: true, canMingGang: true, loading: false, analysis };

describe('碰杠决策教学', () => {
  it('碰与明杠都从同一可见牌面扣减，不假设补牌内容', () => {
    const info = { acceptanceCount: 2, acceptanceTiles: [
      {type: 'wan' as const, value: 5, maxCount: 4}, {type: 'tong' as const, value: 2, maxCount: 4},
    ] };
    const w = mount(ReactionAdvisor, {props: { ...base, visible: new Map([['wan-5', 4], ['tong-2', 1]]),
      analysis: { ...analysis, pengResult: { ...analysis.pengResult!, ...info }, mingGangResult: { ...analysis.mingGangResult!, ...info } } }});
    const summaries = w.findAll('.acceptance-info summary');
    expect(summaries).toHaveLength(2);
    for (const s of summaries) expect(s.text()).toContain('理论 2 种 · 仍有未见牌 1 种，共 3 张。已见齐：五万');
    w.unmount();
  });
  it('向听改善时在顶部给出碰后的具体出牌', () => {
    const wrapper = mount(ReactionAdvisor, { props: {
      ...base, discardedTile: { type: 'tong', value: 2, id: 76 }, canMingGang: false,
      analysis: { ...analysis, discardedTile: { type: 'tong', value: 2 }, currentShanten: 1, pengResult: {
        ...analysis.pengResult!, bestShanten: 0,
        bestDiscard: { type: 'tiao', value: 5, id: 8 },
      } },
    } });
    const recommendation = wrapper.get('.recommendation');
    expect(recommendation.text()).toContain('建议碰，碰后打五条');
    expect(recommendation.text()).toContain('0 向听（预计听牌）');
    expect(recommendation.text()).toContain('5 种有效进张');
  });
  it('同向听时保守建议过牌，较差时说明保留手牌', async () => {
    const wrapper = mount(ReactionAdvisor, { props: {
      ...base, canMingGang: false,
      analysis: { ...analysis, currentShanten: 1 },
    } });
    expect(wrapper.get('.recommendation').text()).toContain('建议先考虑过牌');
    await wrapper.setProps({ analysis: { ...analysis, currentShanten: 0 } });
    expect(wrapper.get('.recommendation').text()).toContain('建议过牌，保留手牌');
  });
  it('明杠只按补牌前评估，并说明补牌未知', () => {
    const wrapper = mount(ReactionAdvisor, { props: {
      ...base, canPeng: false,
      analysis: { ...analysis, mingGangResult: { ...analysis.mingGangResult!, shanten: 0 } },
    } });
    expect(wrapper.get('.recommendation').text()).toContain('可考虑明杠，随后补牌');
    expect(wrapper.get('.recommendation').text()).toContain('补牌未知');
    expect(wrapper.get('.recommendation').text()).toContain('补牌前');
  });
  it('鬼牌提醒仅在对方打出鬼牌时显示', async () => {
    const wrapper = mount(ReactionAdvisor, { props: { ...base, ghostType: 'wan', ghostValue: 5 } });
    expect(wrapper.get('.recommendation').text()).toContain('这张牌是鬼牌');
    await wrapper.setProps({ ghostValue: 6 });
    expect(wrapper.find('.ghost-note').exists()).toBe(false);
  });
  it('加载、缺失评估和特殊值不输出确定建议', async () => {
    const wrapper = mount(ReactionAdvisor, { props: { ...base, loading: true, analysis: null } });
    expect(wrapper.get('.recommendation').text()).toContain('建议计算中');
    await wrapper.setProps({ loading: false });
    expect(wrapper.get('.recommendation').text()).toContain('暂时无法给出牌效建议');
    await wrapper.setProps({ analysis: { ...analysis, mingGangResult: null } });
    expect(wrapper.get('.recommendation').text()).toContain('暂不判断优先操作');
    await wrapper.setProps({ analysis: { ...analysis, currentShanten: -1 } });
    expect(wrapper.get('.recommendation').text()).toContain('暂不判断优先操作');
  });
  it('说明三个可选动作、碰后出牌与真实计算口径', () => {
    const wrapper = mount(ReactionAdvisor, { props: base });
    expect(wrapper.text()).toContain('对方打出 五万');
    expect(wrapper.text()).toContain('碰后若打九条：1 向听，有效进张 5 种');
    expect(wrapper.text()).toContain('碰后向听数比过牌少 1');
    expect(wrapper.text()).toContain('补牌前：1 向听');
    expect(wrapper.text()).toContain('补到哪张未知');
    expect(wrapper.text()).toContain('未评估十三幺、番数和对手进度');
    expect(wrapper.text()).not.toContain('摸牌后：');
  });
  it('同向听不宣称最优，较差或负数也如实呈现', async () => {
    const wrapper = mount(ReactionAdvisor, { props: { ...base, analysis: { ...analysis, pengResult: { ...analysis.pengResult!, bestShanten: 2 } } } });
    expect(wrapper.text()).toContain('碰后与过牌的向听数相同');
    await wrapper.setProps({ analysis: { ...analysis, currentShanten: -1, pengResult: { ...analysis.pengResult!, bestShanten: 1 } } });
    expect(wrapper.text()).toContain('算法值 -1');
    expect(wrapper.text()).toContain('碰后向听数比过牌多 2');
  });
  it('只显示合法操作；加载或计算失败时仍能阅读规则', async () => {
    const wrapper = mount(ReactionAdvisor, { props: { ...base, analysis: null, canPeng: true, canMingGang: false, loading: true } });
    expect(wrapper.text()).toContain('正在计算');
    expect(wrapper.text()).toContain('用手里两张相同牌');
    expect(wrapper.findAll('h3').map(h => h.text())).toEqual(['过牌', '碰']);
    await wrapper.setProps({ loading: false });
    expect(wrapper.text()).toContain('当前无法提供牌效计算');
    expect(wrapper.text()).not.toContain('有效进张 5 种');
  });
});
