// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import { nextTick } from 'vue';
import AIAnalysisPanel from '../src/components/AIAnalysisPanel.vue';
import { captureSnapshot, compareDiscards } from '../src/ai/followup';
import { createGame } from '../src/engine/game';

const base = { result: null, loading: false, error: '', draft: '', canAsk: true };
describe('AI followup panel', () => {
  it('starts a new analysis at the beginning of a long result', async () => {
    const wrapper = mount(AIAnalysisPanel, { props: { ...base, loading: true } });
    const content = wrapper.get('.ai-content').element as HTMLElement;
    Object.defineProperty(content, 'scrollHeight', { value: 1000 });
    content.scrollTop = 500;
    await wrapper.setProps({ loading: false, result: { recommendation: '八万', reasoning: '分析理由' } });
    await nextTick();
    expect(content.scrollTop).toBe(0);
  });
  it('quick questions fill the draft without firing a paid request', async () => {
    const wrapper = mount(AIAnalysisPanel, {props:base});
    await wrapper.get('[data-question="acceptance"]').trigger('click');
    expect(wrapper.emitted('update:draft')?.[0]).toEqual(['有哪些有效进张？']);
    expect(wrapper.emitted('send')).toBeUndefined();
  });
  it('sends on Enter, but not during IME composition or Shift+Enter', async () => {
    const wrapper = mount(AIAnalysisPanel, {props:{...base,draft:'为什么'}});
    const input=wrapper.get('textarea');
    await input.trigger('keydown',{key:'Enter',isComposing:true});
    await input.trigger('keydown',{key:'Enter',shiftKey:true});
    expect(wrapper.emitted('send')).toBeUndefined();
    await input.trigger('keydown',{key:'Enter'});
    expect(wrapper.emitted('send')).toHaveLength(1);
  });
  it('shows the old hand, deterministic comparison and an AI error together', () => {
    const game=createGame(0,123);game.phase='discard';
    const entries=[4,7].map(value=>({discardTile:{type:'tong' as const,value,id:value},shanten:1,acceptanceCount:1,acceptanceTiles:[{type:'wan' as const,value,maxCount:4}],waitingTiles:[]}));
    const wrapper=mount(AIAnalysisPanel,{props:{...base,snapshot:captureSnapshot(game),stale:true,error:'离线',comparison:compareDiscards(entries,['tong-4','tong-7'],game)}});
    expect(wrapper.text()).toContain('正在讨论此前局面');
    expect(wrapper.text()).toContain('四筒');
    expect(wrapper.text()).toContain('未扣除可见牌');
    expect(wrapper.text()).toContain('未见张数');
    expect(wrapper.text()).toContain('不等于牌墙张数或摸牌概率');
    expect(wrapper.text()).toMatch(/未见：四万 \d张/);
    expect(wrapper.text()).toContain('离线');
    expect(wrapper.find('[data-action="settings"]').exists()).toBe(true);
  });
  it('keeps the composer editable while a request is running and blocks sending', async () => {
    const wrapper=mount(AIAnalysisPanel,{props:{...base,loading:true,draft:'我的草稿'}});
    expect(wrapper.get('textarea').attributes('readonly')).toBeUndefined();
    expect(wrapper.get('textarea').attributes('disabled')).toBeUndefined();
    await wrapper.get('textarea').setValue('继续写');
    expect(wrapper.emitted('update:draft')?.at(-1)).toEqual(['继续写']);
    expect(wrapper.get('[data-action="send"]').attributes('disabled')).toBeDefined();
  });
  it('places the pending question before a collapsed comparison', () => {
    const game=createGame(0,123);game.phase='discard';
    const entries=[4,7].map(value=>({discardTile:{type:'tong' as const,value,id:value},shanten:1,acceptanceCount:1,acceptanceTiles:[],waitingTiles:[]}));
    const wrapper=mount(AIAnalysisPanel,{props:{...base,loading:true,pendingQuestion:'为什么这样打？',comparison:compareDiscards(entries,['tong-4','tong-7'],game)}});
    const details=wrapper.get('[data-comparison]');
    expect(details.attributes('open')).toBeUndefined();
    expect(wrapper.text().indexOf('为什么这样打？')).toBeLessThan(wrapper.text().indexOf('查看本地出牌对比'));
  });
  it('collapses an opened comparison when a new question is sent', async () => {
    const game=createGame(0,123); game.phase='discard';
    const entries=[4,7].map(value=>({discardTile:{type:'tong' as const,value,id:value},shanten:1,acceptanceCount:1,acceptanceTiles:[],waitingTiles:[]}));
    const wrapper=mount(AIAnalysisPanel,{props:{...base,comparison:compareDiscards(entries,['tong-4','tong-7'],game)}});
    wrapper.get('[data-comparison]').element.open=true;
    await wrapper.setProps({pendingQuestion:'继续问',loading:true});
    expect(wrapper.get('[data-comparison]').element.open).toBe(false);
  });
  it('offers retry analysis even when a question draft was written while analysis failed', () => {
    const wrapper=mount(AIAnalysisPanel,{props:{...base,error:'请求失败',errorKind:'analysis',draft:'正在写的问题'}});
    expect(wrapper.text()).toContain('重试分析');
    expect(wrapper.text()).not.toContain('重试提问');
  });
  it('shows a failed question with a retry action while preserving a separate draft', async () => {
    const wrapper=mount(AIAnalysisPanel,{props:{...base,error:'离线',errorKind:'question',failedQuestion:'第一问',draft:'下一条草稿'}});
    expect(wrapper.get('[role="log"]').text()).toContain('第一问');
    expect(wrapper.get('textarea').element.value).toBe('下一条草稿');
    await wrapper.get('.ai-error button:last-child').trigger('click');
    expect(wrapper.emitted('retry-question')).toHaveLength(1);
  });
  it('offers cancel while busy and prevents duplicate sends', async () => {
    const wrapper=mount(AIAnalysisPanel,{props:{...base,loading:true,draft:'问题'}});
    expect(wrapper.get('[data-action="send"]').attributes('disabled')).toBeDefined();
    await wrapper.get('[data-action="cancel"]').trigger('click');
    expect(wrapper.emitted('cancel')).toHaveLength(1);
  });
  it('preserves text and exposes restarting when the discussion limit is reached', () => {
    const wrapper=mount(AIAnalysisPanel,{props:{...base,atLimit:true,draft:'保留的问题'}});
    expect(wrapper.get('textarea').element.value).toBe('保留的问题');
    expect(wrapper.get('[data-action="send"]').attributes('disabled')).toBeDefined();
    expect(wrapper.text()).toContain('20');
    expect(wrapper.find('[data-action="restart"]').exists()).toBe(true);
  });
});
