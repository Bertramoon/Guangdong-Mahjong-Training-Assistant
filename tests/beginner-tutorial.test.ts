// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { mount } from '@vue/test-utils';
import BeginnerTutorial from '../src/components/BeginnerTutorial.vue';
import { hasSeenTutorial, markTutorialSeen } from '../src/storage/store';
import { createDiscardPractice, createReactionPractice, practiceDiscard, practiceReaction } from '../src/tutorial/practice';
import { canMingGang, canPeng } from '../src/engine/meld';

const wrappers: ReturnType<typeof mount>[] = [];
function open() {
  const wrapper = mount(BeginnerTutorial, { attachTo: document.body });
  wrappers.push(wrapper);
  return wrapper;
}
async function clickText(text: string) {
  const buttons = Array.from(document.body.querySelectorAll('button'));
  const button = buttons.find(element => element.textContent?.trim() === text);
  expect(button, `找不到按钮 ${text}`).toBeTruthy();
  button!.click();
  await Promise.resolve();
}
const content = () => document.body.textContent ?? '';
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); localStorage.clear(); });

describe('新手引导', () => {
  it('要求实际选牌、出牌和作出应对后才能完成，并可尝试其他应对', async () => {
    open();
    expect(content()).toContain('不能吃，只能自摸胡牌');
    await clickText('下一步');
    expect(content()).toContain('认识麻将牌和鬼牌');
    await clickText('下一步');
    expect(document.querySelector<HTMLButtonElement>('.tutorial-footer .btn--primary')?.disabled).toBe(true);
    const tile = document.querySelector<HTMLButtonElement>('[aria-label="选择北"]')!;
    tile.click();
    await Promise.resolve();
    expect(tile.getAttribute('aria-pressed')).toBe('true');
    await clickText('出牌: 北');
    expect(content()).toContain('已打出北');
    await clickText('下一步');
    expect(document.querySelector<HTMLButtonElement>('.tutorial-footer .btn--primary')?.disabled).toBe(true);
    await clickText('碰');
    expect(content()).toContain('已亮出三张五万');
    await clickText('再试其他选择');
    await clickText('明杠');
    expect(content()).toContain('已亮出四张五万');
    expect(content()).toContain('并补摸了');
    await clickText('再试其他选择');
    await clickText('过');
    expect(content()).toContain('由下一位玩家继续摸牌');
    await clickText('下一步');
    expect(content()).toContain('不能靠别人打出的牌胡');
    await clickText('上一步');
    expect(content()).toContain('你选择了过');
  });

  it('跳过和 Escape 均可关闭，完成后可主动重看', async () => {
    const wrapper = open();
    await clickText('跳过引导 ×');
    expect(wrapper.emitted('close')).toHaveLength(1);
    document.querySelector<HTMLElement>('.tutorial-backdrop')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(wrapper.emitted('close')).toHaveLength(2);
    expect(hasSeenTutorial()).toBe(false);
    markTutorialSeen();
    expect(hasSeenTutorial()).toBe(true);
    expect(document.querySelector('[role="dialog"]')).toBeTruthy();
  });
});

describe('独立练习使用真实引擎规则', () => {
  it('出牌只影响练习局；碰、杠、过分别进入正确阶段', () => {
    const discard = createDiscardPractice();
    const tile = discard.hands[0][0];
    const afterDiscard = practiceDiscard(discard, tile);
    expect(discard.hands[0]).toHaveLength(14);
    expect(afterDiscard.hands[0]).toHaveLength(13);
    expect(afterDiscard.discards[0]).toEqual([tile]);
    const reaction = createReactionPractice();
    expect(canPeng(reaction.hands[0], reaction.lastDiscard!)).toBe(true);
    expect(canMingGang(reaction.hands[0], reaction.lastDiscard!)).toBe(true);
    const peng = practiceReaction(reaction, 'peng');
    expect(peng.phase).toBe('discard');
    expect(peng.melds[0][0].tiles).toHaveLength(3);
    const gang = practiceReaction(reaction, 'mingGang');
    expect(gang.phase).toBe('discard');
    expect(gang.melds[0][0].tiles).toHaveLength(4);
    expect(gang.hands[0]).toHaveLength(11);
    expect(gang.wall).toHaveLength(reaction.wall.length - 1);
    const pass = practiceReaction(reaction, 'pass');
    expect(pass.phase).toBe('draw');
    expect(pass.currentPlayer).toBe(2);
    expect(pass.discards[3]).toHaveLength(1);
    expect(reaction.hands[0]).toHaveLength(13);
  });
});
