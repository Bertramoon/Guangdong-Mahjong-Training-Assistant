// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises } from '@vue/test-utils';
import SettingsModal from '../src/components/SettingsModal.vue';

const api = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('../src/ai/provider', () => ({ callAI: api.call }));
const settings = { autoAnalysis: false, robotDifficulty: 'off' as const, robotCanHu: false, robotOpenHand: false };
const valid = { endpoint: 'https://example.test', apiKey: 'test-key', model: 'test-model' };
beforeEach(() => { api.call.mockReset(); });

describe('AI 连接设置', () => {
  it('滚动内容与操作按钮分离，保存修改且取消不保存', async () => {
    const wrapper = mount(SettingsModal, { props: { show: true, config: valid, settings } });
    expect(wrapper.get('.modal-content').find('.modal-buttons').exists()).toBe(false);
    await wrapper.findAll('input[type="text"]')[1].setValue('new-model');
    await wrapper.get('.modal-buttons .btn--primary').trigger('click');
    expect(wrapper.emitted('save')?.[0]).toEqual([{ ...valid, model: 'new-model' }, settings]);
    expect(wrapper.emitted('close')).toHaveLength(1);
    wrapper.unmount();
    const cancelled = mount(SettingsModal, { props: { show: true, config: valid, settings } });
    await cancelled.findAll('input[type="text"]')[1].setValue('not-saved');
    await cancelled.get('.modal-buttons .btn--secondary').trigger('click');
    expect(cancelled.emitted('save')).toBeUndefined();
    expect(cancelled.emitted('close')).toHaveLength(1);
    cancelled.unmount();
  });
  it('信息不全时提示，且不会发送请求', async () => {
    const wrapper = mount(SettingsModal, { props: { show: true, config: { ...valid, apiKey: '' }, settings } });
    await wrapper.get('.connection-test button').trigger('click');
    expect(wrapper.text()).toContain('请先填写');
    expect(api.call).not.toHaveBeenCalled();
  });
  it('主动测试发送固定短消息并反馈成功，修改配置后清除结果', async () => {
    api.call.mockResolvedValue({ content: '连接成功', model: 'test-model' });
    const wrapper = mount(SettingsModal, { props: { show: true, config: valid, settings } });
    await wrapper.get('.connection-test button').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('连接成功，可以保存设置');
    expect(api.call.mock.calls[0][1]).toEqual([{ role: 'user', content: '请回复：连接成功' }]);
    await wrapper.findAll('input[type="text"]')[1].setValue('other-model');
    expect(wrapper.text()).not.toContain('连接成功，可以保存设置');
  });
  it('失败只显示状态码，不显示服务端可能包含的敏感内容', async () => {
    api.call.mockResolvedValue({ content: '', model: 'test-model', error: 'API error 401: test-key' });
    const wrapper = mount(SettingsModal, { props: { show: true, config: valid, settings } });
    await wrapper.get('.connection-test button').trigger('click');
    await flushPromises();
    expect(wrapper.text()).toContain('HTTP 401');
    expect(wrapper.text()).not.toContain('test-key');
  });
  it('关闭设置时取消请求，迟到的结果不会显示', async () => {
    let resolve!: (value: unknown) => void;
    api.call.mockReturnValue(new Promise(r => { resolve = r; }));
    const wrapper = mount(SettingsModal, { props: { show: true, config: valid, settings } });
    await wrapper.get('.connection-test button').trigger('click');
    const signal = api.call.mock.calls[0][4] as AbortSignal;
    await wrapper.setProps({ show: false });
    expect(signal.aborted).toBe(true);
    resolve({ content: 'ok', model: 'test-model' });
    await flushPromises();
    await wrapper.setProps({ show: true });
    expect(wrapper.text()).not.toContain('连接成功，可以保存设置');
  });
  it('连接超时后提示并允许重试', async () => {
    vi.useFakeTimers();
    try {
      api.call.mockImplementation((_config, _messages, _temperature, _maxTokens, signal?: AbortSignal) => new Promise(resolve => {
        signal?.addEventListener('abort', () => resolve({ content: '', model: 'test-model', error: 'aborted' }));
      }));
      const wrapper = mount(SettingsModal, { props: { show: true, config: valid, settings } });
      await wrapper.get('.connection-test button').trigger('click');
      await vi.advanceTimersByTimeAsync(15000);
      expect(wrapper.text()).toContain('连接超时');
      expect(wrapper.get('.connection-test button').attributes('disabled')).toBeUndefined();
      wrapper.unmount();
    } finally { vi.useRealTimers(); }
  });
});
