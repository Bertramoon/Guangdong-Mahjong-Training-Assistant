<template>
  <section class="reaction-advisor" aria-label="碰杠决策教学">
    <h2>碰杠怎么选？</h2>
    <p>对方打出 <strong>{{ tileName(discardedTile) }}</strong>。可以碰或杠，不代表一定要做。<template v-if="!review">用牌桌下方的按钮决定。</template></p>
    <div class="recommendation" aria-live="polite">
      <strong>{{ guidance.action }}</strong>
      <p>{{ guidance.reason }}</p>
      <p v-if="ghostInPlay" class="ghost-note">这张牌是鬼牌。鬼牌可代替其他牌，使用前留意失去的搭配空间。</p>
    </div>
    <p v-if="loading" role="status" class="notice">正在计算当前局面的牌效，下面可以先看每种操作。</p>
    <p v-else-if="!analysis" role="status" class="notice">当前无法提供牌效计算，仍可参考操作说明并继续对局。</p>

    <div class="options">
      <article class="option">
        <h3>过牌</h3>
        <p>不拿这张牌，保留手牌，对局继续；不一定马上轮到你摸牌。</p>
        <p v-if="analysis" class="metric">当前手牌：{{ shanten(analysis.currentShanten) }}</p>
      </article>
      <article v-if="canPeng" class="option">
        <h3>碰</h3>
        <p>用手里两张相同牌和对方的牌亮出一组，然后从手牌打出一张；亮出后牌型更公开、调整空间可能变小，也无法再做七对。</p>
        <template v-if="analysis?.pengResult">
          <p class="metric">碰后若打{{ tileName(analysis.pengResult.bestDiscard) }}：{{ shanten(analysis.pengResult.bestShanten) }}，有效进张 {{ analysis.pengResult.acceptanceCount }} 种。</p>
          <p>{{ pengComparison }}</p>
          <AcceptanceInfo :visible="visible" :tiles="analysis.pengResult.acceptanceTiles" />
        </template>
        <p v-else-if="analysis">碰后暂无可用的出牌评估。</p>
      </article>
      <article v-if="canMingGang" class="option">
        <h3>明杠</h3>
        <p>用手里三张相同牌和对方的牌亮出四张，补摸一张后再决定出牌或自摸；会公开这组牌，也无法再做七对。明杠有杠分，流局时杠分作废。</p>
        <template v-if="analysis?.mingGangResult">
          <p class="metric">补牌前：{{ shanten(analysis.mingGangResult.shanten) }}；理论上 {{ analysis.mingGangResult.acceptanceCount }} 种补牌可降低向听数。</p>
          <p>补到哪张未知，补牌后的出牌与结果不能提前确定。</p>
          <AcceptanceInfo :visible="visible" :tiles="analysis.mingGangResult.acceptanceTiles" />
        </template>
        <p v-else-if="analysis">明杠后的牌效暂无评估。</p>
      </article>
    </div>
    <p class="note">向听数越小，离听牌越近。0 表示预计听牌。理论进张按牌种统计，未扣除已见牌。未见张数另列，不代表胜率。算法未评估十三幺、番数和对手进度。向听数相同也不能判定哪种操作更好。本游戏只能自摸，不能靠别人打出的牌胡。</p>
  </section>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { ReactionAnalysis } from '../engine/advisor';
import { getTileName } from '../engine/tile';
import type { Tile, TileType } from '../engine/types';
import type { Visible } from '../engine/visibility';
import AcceptanceInfo from './AcceptanceInfo.vue';
const props = defineProps<{ analysis: ReactionAnalysis | null; discardedTile: Tile; canPeng: boolean; canMingGang: boolean; loading: boolean; review?: boolean; ghostType?: TileType; ghostValue?: number; visible?: Visible }>();
const tileName = getTileName;
const shanten = (n: number) => n < 0 ? `算法值 ${n}` : n === 0 ? '0 向听（预计听牌）' : `${n} 向听`;
const ghostInPlay = computed(() => props.discardedTile.type === props.ghostType && props.discardedTile.value === props.ghostValue);
const guidance = computed(() => {
  const a = props.analysis;
  if (props.loading) return { action: '建议计算中', reason: '先看下面的操作说明，计算完成后再比较。' };
  if (!a) return { action: '暂时无法给出牌效建议', reason: '可以选择过牌保留手牌，或根据下面的说明自行判断。' };
  const peng = props.canPeng ? a.pengResult : null;
  const gang = props.canMingGang ? a.mingGangResult : null;
  if (a.currentShanten < 0 || (peng && peng.bestShanten < 0) || (gang && gang.shanten < 0)) {
    return { action: '暂不判断优先操作', reason: '牌效出现特殊算法值，请结合下面的解释检查牌型。' };
  }
  if ((props.canPeng && !peng) || (props.canMingGang && !gang)) {
    return { action: '暂不判断优先操作', reason: '部分操作缺少评估。可以先过牌保留手牌，再参考下面的说明。' };
  }
  if (gang && gang.shanten < a.currentShanten && (!peng || gang.shanten < peng.bestShanten)) {
    return { action: '可考虑明杠，随后补牌', reason: `补牌前为 ${shanten(gang.shanten)}，比过牌${peng ? '和碰后出牌' : ''}更接近听牌。补牌未知，摸到后再决定出牌或自摸。` };
  }
  if (peng && peng.bestShanten < a.currentShanten) {
    return { action: `建议碰，碰后打${tileName(peng.bestDiscard)}`, reason: `这样预计 ${shanten(peng.bestShanten)}，有 ${peng.acceptanceCount} 种有效进张，比过牌少 ${a.currentShanten - peng.bestShanten} 向听。` };
  }
  if ((peng && peng.bestShanten === a.currentShanten) || (gang && gang.shanten === a.currentShanten)) {
    return { action: '建议先考虑过牌', reason: '向听数没有改善。过牌能保留更多搭配，暂时不用亮牌。' + (gang ? '明杠能补到哪张仍未知。' : '') };
  }
  return { action: '建议过牌，保留手牌', reason: gang ? '过牌的向听数更低。明杠这里只能估计补牌前的情况。' : '按当前估计，碰后再出牌会离听牌更远。' };
});
const pengComparison = computed(() => {
  const a = props.analysis;
  if (!a?.pengResult) return '';
  const delta = a.currentShanten - a.pengResult.bestShanten;
  if (delta > 0) return `按这套出牌计算，碰后向听数比过牌少 ${delta}。`;
  if (delta < 0) return `按这套出牌计算，碰后向听数比过牌多 ${-delta}。`;
  return '按这套出牌计算，碰后与过牌的向听数相同。';
});
</script>

<style scoped>
.reaction-advisor { color: var(--color-text-inverse); font-size: var(--font-sm); line-height: 1.5; overflow-wrap: anywhere; }
h2 { font-size: var(--font-md); margin: 0 0 8px; }
h3 { font-size: var(--font-md); color: var(--color-gold); margin: 0 0 4px; }
p { margin: 0 0 8px; }
.options { display: flex; flex-direction: column; gap: 8px; }
.recommendation { padding: 10px; margin-bottom: 10px; border: 1px solid var(--color-gold); border-radius: var(--radius-sm); background: var(--color-surface); }
.recommendation strong { display: block; color: var(--color-gold); font-size: var(--font-md); margin-bottom: 4px; }
.recommendation p:last-child { margin-bottom: 0; }
.ghost-note { font-size: var(--font-xs); }
.option { padding: 10px; background: var(--color-surface); border-left: 2px solid var(--color-surface-border); border-radius: var(--radius-sm); }
.option p:last-child { margin-bottom: 0; }
.metric { color: var(--color-info); }
.notice { color: var(--color-gold); }
.note { margin-top: 12px; font-size: var(--font-xs); color: var(--color-text-inverse); }
</style>
