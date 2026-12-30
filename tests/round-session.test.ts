// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import { Capacitor } from '@capacitor/core';
import GameView from '../src/components/GameView.vue';
import { analyzeGame } from '../src/ai/analyzer';
import { loadGameHistory, markTutorialSeen } from '../src/storage/store';
import { openRoundSlot } from '../src/storage/round';

const native = vi.hoisted(() => ({
  listeners: new Map<string, () => void>(),
  exitApp: vi.fn(),
  addListener: vi.fn(async (name: string, fn: () => void) => {
    native.listeners.set(name, fn);
    return { remove: async () => native.listeners.delete(name) };
  }),
}));
vi.mock('@capacitor/app', () => ({ App: native }));
vi.mock('@capacitor/toast', () => ({ Toast: { show: vi.fn() } }));
vi.mock('../src/ai/analyzer', () => ({ analyzeGame: vi.fn(async () => ({ error: '离线测试' })) }));

vi.mock('../src/engine/shanten-cache', async original => ({
  ...await original<typeof import('../src/engine/shanten-cache')>(),
  ensureCache: () => new Promise<number>(() => {}),
}));
vi.mock('../src/engine/compute-client', () => ({
  initComputeWorker: async () => {},
  discardRecommendation: async () => ({ evaluations: [] }),
  reactionAnalysis: async () => null,
}));

let wrapper: VueWrapper;
const saved = () => openRoundSlot().round;
async function reload() {
  wrapper?.unmount();
  wrapper = mount(GameView, { attachTo: document.body });
  await nextTick();
}
async function click(text: string) {
  const button = Array.from(document.querySelectorAll('button')).find(b => b.textContent?.trim() === text);
  expect(button, text).toBeTruthy();
  button!.click();
  await nextTick();
}
async function start(seed = 352) {
  await wrapper.get('#game-seed').setValue(String(seed));
  await click('开始新游戏');
}
beforeEach(async () => {
  vi.useFakeTimers();
  markTutorialSeen();
  await reload();
});
afterEach(() => {
  wrapper.unmount();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.body.innerHTML = '';
});

describe('暂停和继续上局', () => {
  it('Android 返回键先关设置再暂停，切后台也暂停，退出桌面时移除监听', async () => {
    vi.useRealTimers();
    vi.spyOn(Capacitor, 'isNativePlatform').mockReturnValue(true);
    await reload();
    await vi.waitFor(() => expect(native.listeners.size).toBe(2));
    await start(352);
    await click('⚙ 设置');
    native.listeners.get('backButton')!();
    await nextTick();
    expect(document.querySelector('dialog')).toBeNull();
    native.listeners.get('backButton')!();
    await nextTick();
    expect(document.querySelector('dialog')?.textContent).toContain('已暂停');
    native.listeners.get('backButton')!();
    await nextTick();
    expect(document.querySelector('dialog')).toBeNull();
    native.listeners.get('pause')!();
    await nextTick();
    await click('返回首页');
    expect(saved()!.game.seed).toBe(352);
    expect(native.exitApp).not.toHaveBeenCalled();
    wrapper.unmount();
    expect(native.listeners.size).toBe(0);
  });
  it('首手选牌、暂停、首页、刷新和自摸，清除存档并只结算一次', async () => {
    await start(5716);
    await wrapper.get('.player-hand .tile').trigger('click');
    const before = saved()!;
    expect(before.selected).toBe(before.game.hands[0][0].id);
    await click('暂停');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'h' }));
    await vi.runAllTimersAsync();
    expect(saved()).toEqual(before);
    await click('返回首页');
    expect(wrapper.text()).toContain('轮到你出牌');
    expect(loadGameHistory()).toHaveLength(0);
    await reload();
    await click('继续上局');
    expect(saved()).toEqual(before);
    expect(wrapper.get('.action-panel').text()).toContain('出牌:');
    await click('自摸胡！');
    await vi.runAllTimersAsync();
    expect(saved()).toBeNull();
    expect(loadGameHistory()[0].review?.steps.map(s => s.choice.kind)).toEqual(['hu']);
    await reload();
    expect(wrapper.find('.resume').exists()).toBe(false);
    expect(loadGameHistory()).toHaveLength(1);
  });

  it('两个页面继续同一局只计一次战绩，同一种子重播可以单独结算', async () => {
    await start(5716);
    const other = mount(GameView, { attachTo: document.body });
    try {
      await other.get('.resume').trigger('click');
      await wrapper.get('.btn--hu').trigger('click');
      await other.get('.btn--hu').trigger('click');
      expect(loadGameHistory()).toHaveLength(1);
      await click('重播本局');
      await wrapper.get('.btn--hu').trigger('click');
      expect(loadGameHistory()).toHaveLength(2);
    } finally {
      other.unmount();
    }
  });

  it('机器人摸牌后，引导、暂停和离开页面都阻止旧定时器推进，重开只打一张', async () => {
    await start();
    await wrapper.get('.player-hand .tile').trigger('click');
    await wrapper.get('.action-panel button').trigger('click');
    expect(saved()!.game.lastDiscardPlayer).toBe(0);
    await vi.advanceTimersByTimeAsync(100);
    const robot = saved()!;
    expect(robot.game).toMatchObject({ phase: 'discard', currentPlayer: 3, turnCount: 1 });
    await click('新手引导');
    await vi.advanceTimersByTimeAsync(3500);
    expect(saved()).toEqual(robot);
    await click('跳过引导 ×');
    await vi.advanceTimersByTimeAsync(100);
    await click('暂停');
    await vi.advanceTimersByTimeAsync(3100);
    expect(saved()).toEqual(robot);
    await click('继续对局');
    window.dispatchEvent(new Event('pagehide'));
    await nextTick();
    expect(document.querySelector('dialog')?.textContent).toContain('牌局已暂停');
    await click('返回首页');
    await vi.runAllTimersAsync();
    expect(saved()).toEqual(robot);
    await reload();
    await click('继续上局');
    await vi.runAllTimersAsync();
    const result = saved()!;
    expect(result.game).toMatchObject({ currentPlayer: 0, phase: 'discard', turnCount: 4 });
    expect(result.game.discardOrder).toHaveLength(4);
    expect(result.log.filter(l => l === '机器人3摸牌')).toHaveLength(1);
    expect(result.decisions).toEqual(robot.decisions);
    expect(result.liveStates).toEqual(robot.liveStates);
  });

  it('确认前不覆盖上局，取消放弃可继续，确认后清除', async () => {
    await start();
    await reload();
    await start(428);
    expect(saved()!.game.seed).toBe(352);
    await click('取消');
    await click('开始新游戏');
    await click('放弃并开局');
    expect(saved()!.game.seed).toBe(428);
    await click('暂停');
    await click('返回首页');
    await click('放弃本局');
    await click('取消');
    expect(saved()!.game.seed).toBe(428);
    await click('放弃本局');
    await click('确认放弃');
    expect(saved()).toBeNull();
    await reload();
    expect(wrapper.find('.resume').exists()).toBe(false);
    expect(loadGameHistory()).toEqual([]);
  });

  it('实战续练不占用普通局存档，原局仍可继续', async () => {
    await start(5716);
    await click('自摸胡！');
    await click('再来一局');
    await click('暂停');
    await click('返回首页');
    const original = saved()!;
    await click('复盘与练习');
    await click('复盘');
    await click('从这步实战');
    await click('自摸胡！');
    expect(saved()).toEqual(original);
    expect(loadGameHistory()).toHaveLength(1);
    expect(loadGameHistory()[0].review?.steps[0].attempts).toBe(1);
  });

  it('存储空间不足时明确告警，仍能从本页首页继续', async () => {
    vi.stubGlobal('localStorage', {
      getItem: localStorage.getItem.bind(localStorage),
      setItem: () => { throw new Error('quota'); },
    });
    await start(5716);
    expect(wrapper.text()).toContain('未保存');
    await click('暂停');
    expect(document.querySelector('dialog')?.textContent).toContain('自动保存失败');
    await click('返回首页');
    vi.unstubAllGlobals();
    await click('继续上局');
    expect(saved()!.game.seed).toBe(5716);
    await click('自摸胡！');
    expect(loadGameHistory()).toHaveLength(1);
  });

  it('禁止访问存储时可放弃内存局并开新局', async () => {
    vi.stubGlobal('localStorage', {
      getItem: () => { throw new Error('denied'); },
      setItem: () => { throw new Error('denied'); },
    });
    await start();
    await click('暂停');
    await click('返回首页');
    await start(5716);
    await click('放弃并开局');
    expect(wrapper.find('.btn--hu').exists()).toBe(true);
    expect(wrapper.text()).toContain('未保存');
  });

  it('存档不含密钥，续局不重新请求同一手的自动 AI 分析', async () => {
    localStorage.setItem('mahjong_ai_config', JSON.stringify({ apiKey: 'fake-test-secret' }));
    localStorage.setItem('mahjong_settings', JSON.stringify({ autoAnalysis: true }));
    await reload();
    await start();
    await vi.advanceTimersByTimeAsync(350);
    expect(analyzeGame).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem('mahjong_round_v1')).not.toContain('fake-test-secret');
    await reload();
    await click('继续上局');
    await vi.runAllTimersAsync();
    expect(analyzeGame).toHaveBeenCalledTimes(1);
  });

  it('损坏的存档不会自动清空或导致白屏', async () => {
    localStorage.setItem('mahjong_round_v1', '{');
    await reload();
    expect(wrapper.text()).toContain('存档损坏');
    await start();
    await click('取消');
    expect(localStorage.getItem('mahjong_round_v1')).toBe('{');
    await start();
    await click('放弃并开局');
    expect(saved()!.game.seed).toBe(352);
  });
});
