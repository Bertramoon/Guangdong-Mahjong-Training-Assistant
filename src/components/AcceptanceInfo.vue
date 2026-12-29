<template>
  <details v-if="items.length" class="acceptance-info">
    <summary>{{ visibleText(items) }}</summary>
    <p>每种牌共四张，扣除手牌、弃牌和可见的碰杠。未见牌可能在别人手里或预留马牌中，不等于牌墙库存或胜率。</p>
    <div class="counts">
      <span v-for="t in items" :key="tileKey(t)" :class="{ exhausted: !t.unseen }">
        {{ getTileName({ ...t, id: -1 }) }} {{ t.unseen ? t.unseen + '张' : '已见齐' }}
      </span>
    </div>
  </details>
</template>
<script setup lang="ts">
import { computed } from 'vue';
import { getTileName } from '../engine/tile';
import { remaining, tileKey, visibleText, type Visible } from '../engine/visibility';
import type { AcceptanceTile } from '../engine/advisor';
const props = defineProps<{ visible?: Visible; tiles: AcceptanceTile[] }>();
const items = computed(() => props.visible ? remaining(props.visible, props.tiles) : []);
</script>
<style scoped>
.acceptance-info { margin: 5px 0; line-height: 1.55; font-size: var(--font-sm); }
summary { cursor: pointer; color: var(--color-info); }
p { color: var(--color-text-muted); margin: 5px 0; }
.counts { display: flex; flex-wrap: wrap; gap: 3px 10px; }
.exhausted { color: var(--color-gold); }
</style>
