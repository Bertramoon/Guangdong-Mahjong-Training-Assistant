<template>
  <section class="discard-advisor" aria-label="出牌教练">
    <header class="advisor-header">
      <h2>出牌教练</h2>
      <span>本地分析</span>
    </header>

    <p v-if="canHu" class="hu-notice">你可以自摸胡牌，点击牌桌下方的「自摸胡！」结束本局。也可以继续查看出牌方案。</p>

    <template v-if="best">
      <div class="recommendation">
        <span class="eyebrow">优先考虑</span>
        <strong>打 {{ tileName(best.discardTile) }}</strong>
        <p>{{ bestExplanation }}</p>
        <button type="button" class="choose-button" @click="$emit('choose', best.discardTile)">选中这张牌</button>
        <button type="button" class="choose-button" @click="$emit('ask', best.discardTile)">问 AI 为什么</button>
        <p v-if="askHint" class="ask-hint" role="status">{{ askHint }}</p>
        <small>选中后还需点击「出牌」确认</small>
      </div>

      <div class="selected-analysis" aria-live="polite">
        <template v-if="selectedEvaluation">
          <h3>你选的 {{ tileName(selectedEvaluation.discardTile) }}</h3>
          <p>{{ comparisonText }}</p>
          <p class="tile-list">{{ selectedEvaluation.shanten === 0 ? '可能的听牌' : '有效进张' }}：{{ tileNames(selectedEvaluation.acceptanceTiles) }}</p>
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
          <span>{{ shantenLabel(ev.shanten) }} · {{ ev.acceptanceCount }}种进张</span>
        </button>
      </details>
    </template>
    <p v-else>当前没有可分析的出牌方案。</p>

    <details class="help">
      <summary>怎么看这些数字？</summary>
      <p>向听数用于估计距离听牌还需多少次改良，越小越接近；0 表示算法判断已听牌。实际能否胡牌以游戏判定为准。</p>
      <p>有效进张是摸到后能降低向听数的牌种。这里按牌种数计算，没有扣除已见牌，不代表剩余张数、摸牌概率或胜率。</p>
      <p>排序先比较向听数，再比较有效进张种数；同分方案都标为推荐。算法考虑普通牌型和七对，未计算十三幺，也未考虑番数、对手或防守。</p>
    </details>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AcceptanceTile, DiscardEvaluation } from '../engine/advisor';
import { getTileName } from '../engine/tile';
import type { Tile, TileType } from '../engine/types';

const props = defineProps<{
  evaluations: DiscardEvaluation[];
  selectedTile: Tile | null;
  canHu: boolean;
  ghostType: TileType;
  ghostValue: number;
  askHint?: string;
}>();
const candidatesOpen = defineModel<boolean>('candidatesOpen', { default: false });
defineEmits<{ choose: [tile: Tile]; ask: [tile: Tile] }>();

const tileName = (tile: Tile) => getTileName(tile);
const tileNames = (tiles: AcceptanceTile[]) => tiles.length
  ? tiles.map(tile => getTileName({ ...tile, id: -1 })).join('、') : '无';
const sameTile = (a: Tile, b: Tile | null) => !!b && a.type === b.type && a.value === b.value;
const shantenLabel = (value: number) => value === 0 ? '0向听（预计听牌）' : value < 0 ? `算法值 ${value}` : `${value}向听`;
const best = computed(() => props.evaluations[0]);
const selectedEvaluation = computed(() => props.evaluations.find(ev => sameTile(ev.discardTile, props.selectedTile)));
const selectedIsGhost = computed(() => !!props.selectedTile && props.selectedTile.type === props.ghostType && props.selectedTile.value === props.ghostValue);
const isTiedBest = (ev: DiscardEvaluation) => !!best.value && ev.shanten === best.value.shanten && ev.acceptanceCount === best.value.acceptanceCount;
const bestExplanation = computed(() => {
  if (!best.value) return '';
  const ev = best.value;
  if (ev.shanten < 0) return `这个方案的向听算法值为 ${ev.shanten}；请优先检查是否可以自摸。`;
  return `打出后${shantenLabel(ev.shanten)}，有 ${ev.acceptanceCount} 种有效进张。排序先看向听数，再看进张种数。`;
});
const comparisonText = computed(() => {
  const choice = selectedEvaluation.value;
  const top = best.value;
  if (!choice || !top) return '';
  if (sameTile(choice.discardTile, top.discardTile)) return '这就是当前首选方案。';
  if (isTiedBest(choice)) return '和首选的向听数、有效进张种数相同，也属于推荐方案；具体进张牌可能不同。';
  if (choice.shanten !== top.shanten) return `打这张后是${shantenLabel(choice.shanten)}；首选是${shantenLabel(top.shanten)}。排序优先选择向听数较小的方案。`;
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
