<template>
  <section class="scenario">
    <div class="question">
      <h3>{{ offered ? `机器人${step.from} 打出${getTileName(offered)}，怎么应对？` : '轮到你了，怎么打？' }}</h3>
      <span>鬼牌 · {{ getTileName(ghost) }}</span>
    </div>
    <p v-if="melds.length">你的碰杠 · {{ step.melds[0].map(meldName).join('、') }}</p>
    <div class="hand" aria-label="当时的手牌">
      <button v-for="t in hand" :key="t.id" class="piece" :disabled="!!offered || !!answer"
        :aria-label="`选择${getTileName(t)}`" :aria-pressed="selected === t.id" @click="selected = selected === t.id ? null : t.id">
        <TileComponent :tile="t" :ghost-type="ghost.type" :ghost-value="ghost.value" />
        <span>{{ getTileName(t) }}</span>
      </button>
    </div>
    <details>
      <summary>查看当时的弃牌和碰杠</summary>
      <p v-for="(row, i) in step.discards" :key="i">
        <strong>{{ i ? '机器人' + i : '你' }}</strong> · 弃牌 {{ row.map(id => getTileName(tileById(id))).join('、') || '无' }}
        · 碰杠 {{ step.melds[i].map(meldName).join('、') || '无' }}
      </p>
    </details>

    <div v-if="blind" class="choices">
      <button v-if="!offered" class="btn btn--primary" :disabled="selected === null"
        @click="selected !== null && submit({ kind: 'discard', id: selected })">
        {{ selected === null ? '先选一张手牌' : '确认打' + getTileName(tileById(selected)) }}
      </button>
      <button v-for="o in options" :key="describeChoice(o)" class="btn btn--secondary"
        @click="submit(o)">{{ describeChoice(o) }}</button>
    </div>
    <template v-else>
      <div class="response" aria-live="polite">
        <p v-if="answer || selected !== null"><strong>{{ answer ? '这次练习' : '试选' }} · {{ describeChoice(current) }}</strong>　原局 · {{ describeChoice(step.choice) }}</p>
        <p v-else><strong>原局 · {{ describeChoice(step.choice) }}</strong></p>
        <p v-if="step.canHu && current.kind !== 'hu'">这手牌已经可以自摸，继续打会放弃这次胡牌机会。</p>
        <p>{{ change }}{{ feedback(current, ghost, analysis, visible) }}</p>
        <p v-if="answer && previous">上次{{ previous.mode === 'live' ? '续练' : '盲练' }} · {{ describeChoice(previous.choice) }}。{{ previousChange }}</p>
        <p v-if="!analysis" role="status">正在计算当时的牌效…</p>
        <p v-else-if="analysis.failed" role="status">暂时无法估计牌效，仍可回顾操作和重练。</p>
      </div>
      <details v-if="step.recent?.length" class="attempts">
        <summary>练习记录 · 最近 {{ step.recent.length }} 次</summary>
        <p v-for="(a, i) in [...step.recent].reverse()" :key="i">
          {{ new Date(a.at).toLocaleString('zh-CN') }} · {{ a.mode === 'live' ? '续练' : '盲练' }} · {{ describeChoice(a.choice) }}
          <template v-if="evaluationFor(a.choice, analysis)"> · {{ evaluationFor(a.choice, analysis)?.shanten }} 向听 · 理论 {{ evaluationFor(a.choice, analysis)?.acceptanceCount }} 种</template>
        </p>
      </details>
      <ReactionAdvisor v-if="offered" review :visible="visible" :analysis="analysis?.reaction ?? null" :loading="!analysis"
        :ghost-type="ghost.type" :ghost-value="ghost.value"
        :discarded-tile="offered" :can-peng="options.some(o => o.kind === 'peng')"
        :can-ming-gang="options.some(o => o.kind === 'ming_gang')" />
      <template v-else>
        <p v-if="!answer" class="tip">点手牌比较其他打法，不会改变原局。</p>
        <div v-for="row in rows" :key="row.label" class="comparison">
          <span>{{ row.label }}</span>
          <strong>{{ describeChoice(row.choice) }}</strong>
          <div v-if="row.ev">
            {{ row.ev.shanten }} 向听{{ row.ev.shanten === 0 ? '（预计听牌）' : '' }} · {{ row.ev.acceptanceCount }} 种进张
            <AcceptanceInfo :visible="visible" :tiles="row.ev.acceptanceTiles" />
          </div>
          <span v-else>{{ feedback(row.choice, ghost, analysis) || '暂无估计' }}</span>
        </div>
        <p v-for="o in alternatives" :key="describeChoice(o)">也可以{{ describeChoice(o) }}。{{ feedback(o, ghost, analysis) }}</p>
        <p class="limit">向听数越小，预计越接近听牌。同向听时按理论进张种数排序，未见牌另列。未考虑十三幺、番数和防守。牌效不代表胜率。</p>
      </template>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Tile } from '../engine/types';
import { getTileName } from '../engine/tile';
import { actionNames, describeChoice, scenario, tileById, type Choice, type Decision } from '../review/decision';
import { evaluationFor, feedback, type Analysis } from '../review/coach';
import TileComponent from './TileComponent.vue';
import ReactionAdvisor from './ReactionAdvisor.vue';
import AcceptanceInfo from './AcceptanceInfo.vue';
import { visibleCounts } from '../engine/visibility';

const props = defineProps<{ step: Decision; ghost: Tile; analysis?: Analysis; blind: boolean; answer: Choice | null }>();
const emit = defineEmits<{ answer: [choice: Choice] }>();
// Parent keys the component by decision and exercise round.
const { hand, offered, melds, options } = scenario(props.step);
const visible = visibleCounts({
  hands: [hand], discards: props.step.discards.map(row => row.map(tileById)),
  melds: props.step.melds.map(row => row.map(m => ({ type: m.type, tiles: m.ids.map(tileById) }))),
});
const selected = ref<number | null>(null);
const previous = props.step.recent?.slice(-1)[0];
const previousChange = computed(() => {
  const before = previous && evaluationFor(previous.choice, props.analysis);
  const after = props.answer && evaluationFor(props.answer, props.analysis);
  if (!before || !after) return '';
  const distance = after.shanten - before.shanten;
  if (distance) return `这次比上次${distance > 0 ? '多' : '少'} ${Math.abs(distance)} 向听。`;
  const diff = after.acceptanceCount - before.acceptanceCount;
  return diff ? `同向听，这次比上次${diff > 0 ? '多' : '少'}留 ${Math.abs(diff)} 种理论进张。` : '两次选择的牌效同分。';
});
const meldName = (m: Decision['melds'][number][number]) => actionNames[m.type] + getTileName(tileById(m.ids[0]));
const current = computed<Choice>(() => props.answer ?? (selected.value === null
  ? props.step.choice : { kind: 'discard', id: selected.value }));
const change = computed(() => {
  if (!props.answer && selected.value === null) return '';
  const original = evaluationFor(props.step.choice, props.analysis);
  const trial = evaluationFor(current.value, props.analysis);
  if (!original || !trial) return '';
  const distance = trial.shanten - original.shanten;
  if (distance) return `比原局${distance > 0 ? '多' : '少'} ${Math.abs(distance)} 向听。`;
  const count = trial.acceptanceCount - original.acceptanceCount;
  return count ? `和原局一样接近听牌，进张${count > 0 ? '多' : '少'} ${Math.abs(count)} 种。` : '和原局牌效相同。';
});
const alternatives = computed(() => options.filter(o => describeChoice(o) !== describeChoice(current.value)
  && describeChoice(o) !== describeChoice(props.step.choice)));
const rows = computed(() => {
  const choices = [{ label: '原选择', choice: props.step.choice }];
  if (props.answer || selected.value !== null) {
    choices.push({ label: props.answer ? '本次练习' : '试一试', choice: current.value });
  }
  const best = props.analysis?.evaluations?.[0];
  if (best) choices.push({ label: '推荐出牌', choice: { kind: 'discard', id: best.discardTile.id } });
  return choices.map(row => ({ ...row, ev: evaluationFor(row.choice, props.analysis) }));
});
function submit(choice: Choice) {
  emit('answer', choice);
}
</script>

<style scoped>
.scenario { display: grid; gap: 12px; min-width: 0; }
.question, .choices, .hand { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.question { justify-content: space-between; }
.question span, strong { color: var(--color-gold); }
.hand { gap: 5px; padding-top: 6px; --tile-w: clamp(34px, 5.6vw, 46px); --tile-h: calc(var(--tile-w) * 1.34); }
.piece { background: transparent; color: inherit; font: inherit; font-size: 13px; border: 0; padding: 0; cursor: pointer; }
.piece span { display: block; margin-top: 4px; }
.piece[aria-pressed="true"] { color: var(--color-gold); transform: translateY(-6px); }
.piece[aria-pressed="true"] .tile { outline: 3px solid var(--color-gold); }
.piece:disabled, .piece:disabled .tile { cursor: default; transform: none; }
summary, .tip { cursor: pointer; color: var(--color-info); }
.tip { cursor: auto; }
.response { border-left: 3px solid var(--color-gold); padding: 10px 14px; background: var(--color-surface); }
.comparison { display: grid; grid-template-columns: 5em 6em 1fr; gap: 8px; border-bottom: 1px solid var(--color-surface-border); padding-bottom: 8px; }
.limit { font-size: 13px; }
@media (max-width: 520px) {
  .comparison { grid-template-columns: 5em 1fr; }
  .comparison > :last-child { grid-column: 1 / -1; }
}
@media (orientation: landscape) and (max-height: 560px) {
  .scenario { gap: 5px; }
  .hand { --tile-w: clamp(32px, 5.8vw, 40px); gap: 4px; }
  .response { padding: 5px 10px; }
  .piece span { margin-top: 0; }
}
</style>
