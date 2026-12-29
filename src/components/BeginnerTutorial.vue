<template>
  <Teleport to="body">
    <div class="tutorial-backdrop" @keydown="handleKeydown">
      <section ref="dialog" class="tutorial" role="dialog" aria-modal="true" aria-labelledby="tutorial-title" tabindex="-1">
        <header class="tutorial-header">
          <div><p class="progress">新手引导 · {{ step + 1 }} / {{ titles.length }}</p><h2 id="tutorial-title">{{ lessons ? '麻将基础课' : titles[step] }}</h2></div>
          <button type="button" class="close" aria-label="跳过并关闭新手引导" @click="emit('close')">跳过引导 ×</button>
        </header>

        <div class="tutorial-body" ref="body">
          <BasicsLessons v-if="lessons" @close="showLessons(false)" />
          <template v-else-if="step === 0">
            <p class="lead">第一次打广东麻将？先认识牌，再动手练一次出牌和碰杠。</p>
            <p>这是独立练习，不会操作你的真实牌局。在对局中打开时，机器人仍可能继续行动。随时可以跳过，之后从「新手引导」重新打开。</p>
            <div class="lesson-note">本游戏采用广东推倒胡的一个规则版本：不能吃，只能自摸胡牌。各地玩法可能不同。</div>
            <button class="text-button" @click="showLessons(true)">零基础？先练 6 个小问题 ›</button>
          </template>

          <template v-else-if="step === 1">
            <p>万、条、筒各有一至九；字牌包括东南西北和中发白。下面是几张例牌：</p>
            <div class="examples">
              <div v-for="example in examples" :key="example.label" class="example">
                <TileComponent :tile="example.tile" :ghost-type="example.ghost ? 'tiao' : undefined" :ghost-value="example.ghost ? 9 : undefined" />
                <span>{{ example.label }}</span>
              </div>
            </div>
            <p>每局随机确定一种<strong>鬼牌</strong>，牌桌顶部会显示；鬼牌可以代替其他牌帮助组成胡牌牌型。红色牌面是鬼牌的提示。</p>
            <p>出牌教练默认保留鬼牌，不评估打出鬼牌；游戏本身仍允许打出鬼牌。</p>
          </template>

          <template v-else-if="step === 2">
            <p v-if="!discardDone">轮到你时，先点一张手牌，再点「出牌」确认。请自己试一次，选择任何一张都可以。</p>
            <p v-if="!discardDone" class="practice-caption">试着保留已经成组的牌，找一张孤张。</p>
            <div class="practice-hand" aria-label="练习手牌">
              <button v-for="(tile, i) in discardGame.hands[0]" :key="tile.id" type="button" class="tile-button"
                :class="{ related: highlighted.includes(tile.id), intact: keptGroups && i < 12 }"
                :aria-label="`选择${tileName(tile)}`" :aria-pressed="selected?.id === tile.id"
                :disabled="discardDone" @click="selected = selected?.id === tile.id ? null : tile">
                <TileComponent :tile="tile" :selected="selected?.id === tile.id" :ghost-type="discardGame.ghostType" :ghost-value="discardGame.ghostValue" />
              </button>
            </div>
            <ActionPanel v-if="!discardDone" phase="discard" :current-player="0" :last-discard-player="-1"
              :can-hu="false" :show-peng="false" :show-ming-gang="false" :show-pass="false" :show-discard="true"
              :jia-gang-options="[]" :an-gang-options="[]" :selected-tile="selected" @discard="doDiscard" />
            <p v-if="discardDone" class="feedback" role="status">已打出{{ discardedName }}。{{ explanation }}
              <button class="text-button" type="button" @click="resetDiscard">再练一次</button>
            </p>
            <div v-if="discardDone" class="transfer">
              <p>换一手牌，不算鬼牌。哪三张已经成组？</p>
              <button v-for="(option, i) in transfer" :key="i" class="btn btn--ghost" :aria-pressed="check === i"
                @click="checkTransfer(i)">{{ option[0] }}</button>
              <span v-if="check !== null" role="status">{{ transfer[check][1] }}</span>
            </div>
          </template>

          <template v-else-if="step === 3">
            <p>对方打出<strong>五万</strong>，你手里有三张五万。可以选择碰、明杠或过牌；请选一种试试。</p>
            <div v-if="!reactionChoice" class="reaction-tiles" aria-label="碰杠练习牌面">
              <div><span>对方打出</span><TileComponent :tile="reactionTile" /></div>
              <div><span>你的手牌中有</span><div class="three-tiles"><TileComponent v-for="tile in reactionFives" :key="tile.id" :tile="tile" /></div></div>
            </div>
            <div v-if="!reactionChoice" class="choices-explained">
              <p><strong>碰：</strong>用手里两张加上对方的牌，亮出三张，随后出一张。</p>
              <p><strong>明杠：</strong>用手里三张加上对方的牌，亮出四张，补摸一张后再出牌。</p>
              <p><strong>过：</strong>不拿这张牌，对局继续。可以碰或杠，不代表一定要做。</p>
            </div>
            <ActionPanel v-if="!reactionChoice" phase="reaction" :current-player="0" :last-discard-player="3"
              :can-hu="false" :show-peng="true" :show-ming-gang="true" :show-pass="true" :show-discard="false"
              :jia-gang-options="[]" :an-gang-options="[]" :selected-tile="null"
              @peng="doReaction('peng')" @ming-gang="doReaction('mingGang')" @pass="doReaction('pass')" />
            <div v-if="reactionChoice" class="feedback" role="status">
              <template v-if="reactionChoice === 'peng'">已亮出三张五万。手里原本就有一组五万，碰后还多一张五万。可以把它打出，保留其余三组和单张东。</template>
              <template v-else-if="reactionChoice === 'mingGang'">已亮出四张五万，并补摸了{{ drawnName }}。明杠锁定了这组牌，换来一次补摸机会，补牌前不能确定能摸到什么。</template>
              <template v-else>你选择了过，由下一位玩家继续摸牌。手里的三张五万已经是刻子，不碰也能保留这一组。</template>
            </div>
            <div v-if="reactionChoice && reactionChoice !== 'pass'" class="reaction-tiles" aria-label="已亮出的牌">
              <div><span>已亮出的牌</span><div class="three-tiles"><TileComponent v-for="tile in reactionGame.melds[0][0]?.tiles ?? []" :key="tile.id" :tile="tile" /></div></div>
            </div>
            <button v-if="reactionChoice" class="text-button" type="button" @click="resetReaction">再试其他选择</button>
          </template>

          <template v-else>
            <p class="lead">你已经完成选牌、出牌和一次碰杠决策。</p>
            <div class="rules">
              <h3>对局时记住这些规则</h3>
              <p><strong>目标：</strong>通常凑成四组顺子或刻子，加一对相同的牌。游戏也支持七对、十三幺等特殊牌型。</p>
              <p><strong>摸打：</strong>轮到自己时摸牌，选一张打出；不能吃上家打出的牌。</p>
              <p><strong>杠：</strong>除了明杠，手里有四张相同牌可暗杠；已碰后摸到第四张可加杠。杠后补牌。</p>
              <p><strong>胡牌：</strong>本游戏只能自摸，摸到可胡的牌后点击「自摸胡！」；不能靠别人打出的牌胡。</p>
              <p><strong>流局：</strong>可摸的牌用完仍无人胡牌，本局流局。牌桌右侧「建议」可帮助比较出牌，但它只是参考。</p>
            </div>
            <p>随时点击「新手引导」重看；AI 分析需要另行配置，但正常对局和本地建议不需要。</p>
            <button class="text-button" @click="showLessons(true)">练习麻将基础课</button>
          </template>
        </div>

        <footer v-if="!lessons" class="tutorial-footer">
          <button v-if="step > 0 && step < titles.length - 1" class="text-button" @click="showLessons(true)">基础课</button>
          <button v-if="step > 0" class="btn btn--secondary" type="button" @click="go(step - 1)">上一步</button>
          <span class="footer-spacer"></span>
          <span v-if="step === 2 && !discardDone" class="step-hint">先完成一次出牌</span>
          <span v-if="step === 3 && !reactionChoice" class="step-hint">先选择一种应对</span>
          <button v-if="step < titles.length - 1" class="btn btn--primary" type="button" :disabled="!canContinue" @click="go(step + 1)">下一步</button>
          <button v-else class="btn btn--primary" type="button" @click="emit('close')">完成引导</button>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import type { Tile } from '../engine/types';
import { getTileName } from '../engine/tile';
import { createDiscardPractice, createReactionPractice, practiceDiscard, practiceReaction } from '../tutorial/practice';
import ActionPanel from './ActionPanel.vue';
import TileComponent from './TileComponent.vue';
import BasicsLessons from './BasicsLessons.vue';

const emit = defineEmits<{ close: [] }>();
const titles = ['先练一遍，再上牌桌', '认识麻将牌和鬼牌', '练习选牌和出牌', '练习碰、杠或过', '可以开始对局了'];
const step = ref(0);
const dialog = ref<HTMLElement | null>(null);
const body = ref<HTMLElement | null>(null);
const lessons = ref(false);
function showLessons(show: boolean) {
  lessons.value = show;
  if (body.value) body.value.scrollTop = 0;
}
const examples: { tile: Tile; label: string; ghost?: boolean }[] = [
  { tile: { type: 'wan', value: 3, id: -1 }, label: '三万' },
  { tile: { type: 'tiao', value: 2, id: -2 }, label: '二条' },
  { tile: { type: 'tong', value: 5, id: -3 }, label: '五筒' },
  { tile: { type: 'feng', value: 1, id: -4 }, label: '东' },
  { tile: { type: 'jian', value: 1, id: -5 }, label: '中' },
  { tile: { type: 'tiao', value: 9, id: -6 }, label: '鬼牌示例', ghost: true },
];
const discardGame = ref(createDiscardPractice());
const selected = ref<Tile | null>(null);
const discardedName = ref('');
const explanation = ref('');
const highlighted = ref<number[]>([]);
const keptGroups = computed(() => highlighted.value.length === 1);
const check = ref<number | null>(null);
const transfer = [
  ['六七九筒', '还差八筒，六七九没有连起来。'],
  ['四五六条', '答对了，同花色的四五六条组成顺子。'],
  ['南南西', '两张南是一对，再来一张南才能组成刻子。'],
];
// 这副固定示例牌依次是三组顺子、一组刻子（第二组）和两张风牌。
function explainDiscard(t: Tile) {
  const hand = discardGame.value.hands[0];
  if (t.type === 'feng') {
    const single = hand.find(x => x.type === 'feng' && x.id !== t.id)!;
    highlighted.value = [single.id];
    return `下划线标出保住的四组牌。金框里的${tileName(single)}还缺一张配对，再摸到${tileName(single)}或鬼牌就能自摸。打东和打北都可以。`;
  }
  const start = Math.floor(hand.findIndex(x => x.id === t.id) / 3) * 3;
  const group = hand.slice(start, start + 3);
  highlighted.value = group.filter(x => x.id !== t.id).map(x => x.id);
  const kind = start === 3 ? '刻子，金框里的两张还能做对子' : '顺子，金框里的两张还需要补一张';
  return `原来的${group.map(tileName).join('、')}被拆开了。这组是${kind}。再试一次，打东或北就能保住四组牌。`;
}
const discardDone = computed(() => !!discardedName.value);
const reactionGame = ref(createReactionPractice());
const reactionTile = createReactionPractice().lastDiscard!;
const reactionFives = createReactionPractice().hands[0].filter(tile => tile.type === 'wan' && tile.value === 5);
const reactionChoice = ref<'peng' | 'mingGang' | 'pass' | null>(null);
const drawnName = ref('');
const canContinue = computed(() => (step.value !== 2 || discardDone.value) && (step.value !== 3 || !!reactionChoice.value));
const tileName = getTileName;

function go(next: number) { step.value = next; if (body.value) body.value.scrollTop = 0; }
function doDiscard() {
  if (!selected.value || discardDone.value) return;
  discardedName.value = tileName(selected.value);
  explanation.value = explainDiscard(selected.value);
  discardGame.value = practiceDiscard(discardGame.value, selected.value);
  selected.value = null;
  void nextTick(() => { if (body.value) body.value.scrollTop = 0; });
}
function checkTransfer(i: number) {
  check.value = i;
  void nextTick(() => { if (body.value) body.value.scrollTop = body.value.scrollHeight; });
}
function resetDiscard() { discardGame.value = createDiscardPractice(); selected.value = null; discardedName.value = ''; highlighted.value = []; check.value = null; }
function doReaction(action: 'peng' | 'mingGang' | 'pass') {
  if (reactionChoice.value) return;
  const before = new Set(reactionGame.value.hands[0].map(tile => tile.id));
  reactionGame.value = practiceReaction(reactionGame.value, action);
  const drawn = reactionGame.value.hands[0].find(tile => !before.has(tile.id));
  drawnName.value = drawn ? tileName(drawn) : '';
  reactionChoice.value = action;
  void nextTick(() => { if (body.value) body.value.scrollTop = body.value.scrollHeight; });
}
function resetReaction() { reactionGame.value = createReactionPractice(); reactionChoice.value = null; drawnName.value = ''; }

onMounted(async () => { await nextTick(); dialog.value?.focus(); });
function handleKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); emit('close'); return; }
  if (event.key !== 'Tab' || !dialog.value) return;
  const focusable = Array.from(dialog.value.querySelectorAll<HTMLElement>('button:not(:disabled), [href], input:not(:disabled), [tabindex]:not([tabindex="-1"])'));
  if (!focusable.length) { event.preventDefault(); return; }
  const index = focusable.indexOf(document.activeElement as HTMLElement);
  if (event.shiftKey && index <= 0) { event.preventDefault(); focusable[focusable.length - 1].focus(); }
  else if (!event.shiftKey && (index === focusable.length - 1 || index === -1)) { event.preventDefault(); focusable[0].focus(); }
}
</script>

<style scoped>
.tutorial-backdrop { position: fixed; inset: 0; z-index: var(--z-modal); display: flex; align-items: center; justify-content: center; padding: 16px; background: rgba(0, 0, 0, .72); color: var(--color-text-inverse); }
.tutorial { width: min(760px, 100%); max-height: min(780px, 100%); display: flex; flex-direction: column; background: var(--color-felt-deep); border: 1px solid var(--color-glass-border); border-radius: var(--radius-lg); box-shadow: var(--shadow-panel); outline: none; }
.tutorial-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; padding: 20px 24px 12px; border-bottom: 1px solid var(--color-surface-border); }
.progress { color: var(--color-gold); font-size: var(--font-sm); margin: 0 0 4px; }
h2 { margin: 0; font-family: var(--font-family-display); font-size: var(--font-xl); }
.close, .text-button { border: 0; background: transparent; color: var(--color-info); font: inherit; cursor: pointer; padding: 6px; }
.close { color: var(--color-text-inverse); white-space: nowrap; }
.tutorial-body { overflow-y: auto; padding: 16px 24px; line-height: 1.6; font-size: var(--font-md); }
.tutorial-body p { margin: 0 0 12px; }
.lead { font-size: var(--font-lg); }
.lesson-note, .feedback { padding: 10px 12px; border-left: 3px solid var(--color-gold); background: var(--color-surface); }
.examples { display: flex; gap: 14px; flex-wrap: wrap; margin: 16px 0; }
.example { display: flex; flex-direction: column; align-items: center; gap: 5px; font-size: var(--font-sm); }
.example :deep(.tile), .reaction-tiles :deep(.tile) { cursor: default; }
.example :deep(.tile:hover), .reaction-tiles :deep(.tile:hover) { transform: none; }
.practice-caption { color: var(--color-gold); }
.practice-hand { --tile-w: 42px; --tile-h: 56px; display: flex; flex-wrap: wrap; justify-content: center; gap: 3px; padding: 16px 6px 8px; margin-bottom: 12px; border-radius: var(--radius-md); background: var(--color-surface); }
.tile-button { padding: 0; border: 0; background: none; cursor: pointer; border-radius: var(--radius-tile); }
.tile-button:disabled { cursor: default; }
.tile-button.related { outline: 3px solid var(--color-gold); }
.tile-button.intact { position: relative; }
.tile-button.intact::after { content: ''; position: absolute; left: 0; right: 0; bottom: -5px; height: 3px; background: var(--color-info); }
.tile-button.intact:nth-child(3n) { margin-right: 8px; }
.transfer { margin-top: 6px; }
.tutorial-body .transfer p { margin: 0; }
.feedback .text-button { padding: 0 4px; }
.transfer button { margin: 4px; }
.transfer [aria-pressed=true] { color: var(--color-gold); border-color: currentColor; }
.reaction-tiles, .three-tiles { display: flex; gap: 6px; }
.reaction-tiles { gap: 28px; margin: 12px 0; }
.reaction-tiles > div { display: flex; flex-direction: column; gap: 5px; }
.choices-explained p { margin-bottom: 5px; }
.rules h3 { font-size: var(--font-lg); margin: 8px 0; color: var(--color-gold); }
.tutorial-footer { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 12px 24px 16px; border-top: 1px solid var(--color-surface-border); }
.footer-spacer { flex: 1; }
.step-hint { color: var(--color-text-inverse); font-size: var(--font-xs); }
button:focus-visible { outline: 2px solid var(--color-info); outline-offset: 3px; }
@media (max-width: 650px), (max-height: 560px) {
  .tutorial-backdrop { padding: 8px; }
  .tutorial-header { padding: 10px 14px 8px; }
  .tutorial-body { padding: 10px 14px; }
  .tutorial-footer { padding: 8px 14px; }
  .practice-hand, .examples, .reaction-tiles { --tile-w: 34px; --tile-h: 46px; }
  .practice-hand { padding-top: 10px; margin-bottom: 6px; }
  .tutorial-body .feedback { margin-bottom: 6px; padding: 6px 10px; }
  .examples { gap: 8px; margin: 8px 0; }
}
</style>
