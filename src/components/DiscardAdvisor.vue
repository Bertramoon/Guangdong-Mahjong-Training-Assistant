<template>
  <section class="discard-advisor" aria-label="出牌教练">
    <header ref="header" class="advisor-header">
      <h2>出牌教练</h2>
      <span>本地分析</span>
    </header>

    <p v-if="canHu" class="hu-notice">你可以自摸胡牌，点击牌桌下方的「自摸胡！」结束本局。继续出牌会放弃这次自摸。</p>

    <component v-if="best" :is="canHu ? 'details' : 'div'" :open="canHu && !!selectedTile">
      <summary v-if="canHu">仍想出牌？查看备选方案</summary>
      <div v-if="comparison" class="choice-diff" aria-live="polite">
        <h3>你选的 {{ tileName(comparison.b.discardTile) }} · 对比 {{ tileName(best.discardTile) }}</h3>
        <template v-if="comparison.a.shanten !== comparison.b.shanten">
          <p>{{ comparisonText }}</p>
          <p v-if="sequenceExample" class="tile-list">{{ sequenceExample }}</p>
        </template>
        <template v-else>
          <p v-if="isTiedBest(comparison.b)">和首选同分，你的选择也属于推荐方案。{{ comparison.onlyA.length ? '两边的进张牌种有区别。' : '进张牌种也相同。' }}</p>
          <p v-else>按理论牌种比较，同为 {{ shantenLabel(best.shanten) }}，打{{ tileName(best.discardTile) }}多 {{ best.acceptanceCount - comparison.b.acceptanceCount }} 种进张。</p>
          <p v-if="available(comparison.onlyA).length" class="only-best">打{{ tileName(best.discardTile) }}多留{{ briefNames(available(comparison.onlyA)) }}</p>
          <p v-if="available(comparison.onlyB).length" class="tile-list">打{{ tileName(comparison.b.discardTile) }}多留{{ briefNames(available(comparison.onlyB)) }}</p>
        </template>
        <div v-for="ev in [comparison.a, comparison.b]" :key="tileKey(ev.discardTile)" class="option-total">
          <template v-if="visible">
            <strong>打{{ tileName(ev.discardTile) }}</strong>
            <AcceptanceInfo :tiles="ev.acceptanceTiles" :visible="visible" />
          </template>
        </div>
        <details :key="tileKey(comparison.b.discardTile)">
          <summary>理论共有 {{ comparison.common.length }} 种进张 · 查看明细</summary>
          <p v-if="best.shanten === comparison.b.shanten && !isTiedBest(comparison.b)">{{ comparisonText }}</p>
          <p>共有：{{ tileNames(comparison.common) }}</p>
          <p v-if="comparison.onlyA.length">仅打{{ tileName(best.discardTile) }}有：{{ tileNames(comparison.onlyA) }}</p>
          <p v-if="comparison.onlyB.length">仅打{{ tileName(comparison.b.discardTile) }}有：{{ tileNames(comparison.onlyB) }}</p>
          <p v-for="ev in [comparison.a, comparison.b]" :key="tileKey(ev.discardTile)">
            打{{ tileName(ev.discardTile) }}（{{ ev.acceptanceCount }} 种）：{{ tileNames(ev.acceptanceTiles) }}
          </p>
          <small>只比较理论牌种，未扣除已见牌。</small>
        </details>
      </div>
      <div class="recommendation">
        <span class="eyebrow">{{ canHu ? '若放弃自摸，可考虑' : '优先考虑' }}</span>
        <strong>打 {{ tileName(best.discardTile) }}</strong>
        <p>{{ bestExplanation }}</p>
        <AcceptanceInfo v-if="!comparison" :visible="visible" :tiles="best.acceptanceTiles" />
        <button type="button" class="choose-button" @click="$emit('choose', best.discardTile)">选中这张牌</button>
        <button type="button" class="choose-button" @click="$emit('ask', best.discardTile)">问 AI 为什么</button>
        <p v-if="askHint" class="ask-hint" role="status">{{ askHint }}</p>
        <small>选中后还需点击「出牌」确认</small>
      </div>

      <div v-if="!comparison" class="selected-analysis" aria-live="polite">
        <template v-if="selectedEvaluation">
          <h3>你选的 {{ tileName(selectedEvaluation.discardTile) }}</h3>
          <p>{{ comparisonText }}</p>
          <p class="tile-list">{{ selectedEvaluation.shanten === 0 ? '可能的听牌' : '有效进张' }}：{{ tileNames(available(selectedEvaluation.acceptanceTiles)) }}</p>
        </template>
        <p v-else-if="selectedIsGhost">你选的是鬼牌。出牌教练会保留鬼牌，因此没有评估打出它的方案。</p>
        <p v-else-if="selectedTile">这张牌暂无分析，请重新选择手牌。</p>
        <p v-else>点选手牌，可以和推荐方案比较。</p>
      </div>

      <details class="candidate-details" :open="candidatesOpen" @toggle="candidatesOpen = ($event.target as HTMLDetailsElement).open">
        <summary>查看全部 {{ evaluations.length }} 种出牌方案</summary>
        <button v-for="(ev, i) in evaluations" :key="`${ev.discardTile.type}-${ev.discardTile.value}`"
          type="button" class="candidate" :class="{ 'candidate--best': isTiedBest(ev), 'candidate--selected': sameTile(ev.discardTile, selectedTile) }"
          @click="$emit('choose', ev.discardTile)">
          <span>{{ i + 1 }}. 打{{ tileName(ev.discardTile) }}<em v-if="isTiedBest(ev)"> 推荐</em></span>
          <span>{{ shantenLabel(ev.shanten) }}<template v-if="!visible"> · 理论 {{ ev.acceptanceCount }} 种</template></span>
          <small v-if="visible">{{ visibleText(remaining(visible, ev.acceptanceTiles)) }}</small>
        </button>
      </details>
    </component>
    <p v-else>当前没有可分析的出牌方案。</p>

    <details class="help">
      <summary>怎么看这些数字？</summary>
      <p>向听数用于估计距离听牌还需多少次改良，越小越接近；0 表示算法判断已听牌。实际能否胡牌以游戏判定为准。</p>
      <p>进张是摸到后能降低向听数的牌种。理论种数没有扣除已见牌。未见张数已扣除自己的手牌、弃牌和可见碰杠，不能当成可摸张数或胜率。</p>
      <p>排序先比较向听数，再比较有效进张种数；同分方案都标为推荐。算法考虑普通牌型和七对，未计算十三幺，也未考虑番数、对手或防守。</p>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AcceptanceTile, DiscardEvaluation } from '../engine/advisor';
import { compareDiscards, tileKey } from '../ai/followup';
import { unseen, remaining, visibleText, type Visible } from '../engine/visibility';
import AcceptanceInfo from './AcceptanceInfo.vue';
import { getTileName } from '../engine/tile';
import type { Tile, TileType } from '../engine/types';

const props = defineProps<{
  evaluations: DiscardEvaluation[];
  selectedTile: Tile | null;
  hand?: Tile[];
  visible?: Visible;
  canHu: boolean;
  ghostType: TileType;
  ghostValue: number;
  askHint?: string;
}>();
const candidatesOpen = defineModel<boolean>('candidatesOpen', { default: false });
const header = ref<HTMLElement>();
watch(() => props.selectedTile, tile => {
  if (tile) header.value?.scrollIntoView?.({ block: 'nearest' });
}, { flush: 'post' });
defineEmits<{ choose: [tile: Tile]; ask: [tile: Tile] }>();

const tileName = (tile: Tile) => getTileName(tile);
const available = (tiles: AcceptanceTile[]) => tiles.filter(t => !props.visible || unseen(props.visible, t) > 0);
const tileNames = (tiles: AcceptanceTile[]) => tiles.length
  ? tiles.map(tile => getTileName({ ...tile, id: -1 })).join('、') : '无';
const briefNames = (tiles: AcceptanceTile[]) => tiles.length > 4
  ? tileNames(tiles.slice(0, 3)) + '等 ' + tiles.length + ' 种' : tileNames(tiles);
const sameTile = (a: Tile, b: Tile | null) => !!b && a.type === b.type && a.value === b.value;
const shantenLabel = (value: number) => value === 0 ? '0向听（预计听牌）' : value < 0 ? `算法值 ${value}` : `${value}向听`;
const best = computed(() => props.evaluations[0]);
const selectedEvaluation = computed(() => props.evaluations.find(ev => sameTile(ev.discardTile, props.selectedTile)));
const comparison = computed(() => {
  const choice = selectedEvaluation.value;
  if (!best.value || !choice || choice === best.value) return null;
  return compareDiscards(props.evaluations, [tileKey(best.value.discardTile), tileKey(choice.discardTile)]);
});

// 只讲手牌中确实存在、且会被这次选择拆开的两张数牌。
const sequenceExample = computed(() => {
  if (!props.hand || !comparison.value) return '';
  const { a, b } = comparison.value;
  const tile = b.discardTile;
  if (tile.type === 'feng' || tile.type === 'jian') return '';
  const kept = props.hand.filter(t => t.type === tile.type && t.id !== a.discardTile.id &&
    !(t.type === props.ghostType && t.value === props.ghostValue));
  if (kept.filter(t => t.value === tile.value).length !== 1) return '';
  for (const other of kept) {
    const distance = Math.abs(other.value - tile.value);
    if (distance < 1 || distance > 2) continue;
    const pair = [tile, other].sort((x, y) => x.value - y.value);
    const incoming = available(a.acceptanceTiles).find(t => t.type === tile.type &&
      !(t.type === props.ghostType && t.value === props.ghostValue) &&
      !kept.some(k => k.value === t.value) &&
      Math.max(pair[1].value, t.value) - Math.min(pair[0].value, t.value) === 2);
    if (incoming) return `打${tileName(a.discardTile)}能留住${tileName(pair[0])}和${tileName(pair[1])}，摸到${tileNames([incoming])}就能凑成顺子。`;
  }
  return '';
});
const selectedIsGhost = computed(() => !!props.selectedTile && props.selectedTile.type === props.ghostType && props.selectedTile.value === props.ghostValue);
const isTiedBest = (ev: DiscardEvaluation) => !!best.value && ev.shanten === best.value.shanten && ev.acceptanceCount === best.value.acceptanceCount;
const bestExplanation = computed(() => {
  if (!best.value) return '';
  const ev = best.value;
  if (ev.shanten < 0) return `这个方案的向听算法值为 ${ev.shanten}；请优先检查是否可以自摸。`;
  return `打出后${shantenLabel(ev.shanten)}。先看向听数，再看理论进张种数。`;
});
const comparisonText = computed(() => {
  const choice = selectedEvaluation.value;
  const top = best.value;
  if (!choice || !top) return '';
  if (sameTile(choice.discardTile, top.discardTile)) return '这就是当前首选方案。';
  if (choice.shanten !== top.shanten) {
    if (top.shanten < 0) return '先看看能否自摸，再决定是否继续出牌。';
    return `打这张后是${shantenLabel(choice.shanten)}；首选是${shantenLabel(top.shanten)}。打${tileName(top.discardTile)}更接近听牌。`;
  }
  return `两种方案都是${shantenLabel(choice.shanten)}；打这张有 ${choice.acceptanceCount} 种有效进张，首选有 ${top.acceptanceCount} 种。`;
});
</script>

<style scoped>
.discard-advisor { color: var(--color-text-inverse); font-size: var(--font-sm); line-height: 1.5; overflow-wrap: anywhere; }
.advisor-header { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; margin-bottom: 10px; }
.advisor-header h2, .selected-analysis h3 { margin: 0; font-size: var(--font-md); }
.advisor-header span, small, .eyebrow { font-size: var(--font-xs); color: var(--color-text-muted); }
.recommendation { border-left: 3px solid var(--color-gold); background: rgba(255, 215, 0, .08); padding: 10px 12px; }
.recommendation strong { display: block; color: var(--color-gold); font-size: var(--font-lg); }
p { margin: 5px 0; }
.choose-button { min-height: 38px; margin: 5px 8px 3px 0; padding: 4px 10px; border: 1px solid var(--color-gold); border-radius: var(--radius-sm); color: var(--color-gold); background: transparent; font: inherit; cursor: pointer; }
.recommendation small { display: block; }
.ask-hint { color: var(--color-info); font-size: var(--font-xs); }
.choice-diff { padding: 8px 12px; margin-bottom: 10px; background: var(--color-surface); border-radius: var(--radius-sm); }
.choice-diff h3 { font-size: var(--font-md); margin: 0; }
.choice-diff details { padding-top: 2px; }
.choice-diff summary { font-size: var(--font-xs); padding: 5px 0; }
.only-best { color: var(--color-gold); }
.option-total { font-size: var(--font-sm); margin-top: 6px; }
.option-total strong { color: var(--color-text-inverse); }
.candidate small { width: 100%; }
.selected-analysis { padding: 12px 0; border-bottom: 1px solid var(--color-surface-border); }
.tile-list { color: var(--color-info); }
.hu-notice { border-left: 3px solid var(--color-success); padding: 8px; margin-bottom: 10px; background: rgba(80, 180, 120, .12); }
details { padding-top: 10px; }
summary { cursor: pointer; color: var(--color-text-inverse); }
summary:focus-visible, button:focus-visible { outline: 2px solid var(--color-info); outline-offset: 2px; }
.candidate { width: 100%; min-height: 42px; display: flex; justify-content: space-between; flex-wrap: wrap; gap: 2px 8px; text-align: left; align-items: center; padding: 6px 8px; border: 1px solid transparent; border-radius: var(--radius-sm); background: transparent; color: inherit; font: inherit; cursor: pointer; }
.candidate--best { color: var(--color-gold); }
.candidate--selected { border-color: var(--color-info); background: var(--color-surface); }
.candidate em { font-style: normal; font-size: var(--font-xs); }
.help { color: var(--color-text-muted); font-size: var(--font-xs); }
</style>
