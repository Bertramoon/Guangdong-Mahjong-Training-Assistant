<template>
  <section class="lessons">
    <nav ref="nav" aria-label="选择课程">
      <button v-for="(lesson, i) in lessons" :key="lesson.title" :aria-current="i === index ? 'step' : undefined"
        @click="open(i)">{{ solved.has(i) ? '✓' : i + 1 }} {{ lesson.title }}</button>
    </nav>
    <p class="rule">{{ current.rule }}</p>
    <h3>{{ current.question }}</h3>
    <div class="options">
      <button v-for="(o, i) in current.options" :key="i" @click="answer(i)" :aria-pressed="choice === i">
        <span v-if="o.tiles" class="tiles">
          <TileComponent v-for="(t, n) in o.tiles" :key="n" :tile="t" :ghost-type="current.ghost?.type" :ghost-value="current.ghost?.value" />
        </span>
        {{ o.name }}
      </button>
    </div>
    <div v-if="choice !== null" ref="result" class="result" role="status">
      <strong>{{ choice === current.correct ? '选对了' : '再想一想' }}</strong>　{{ current.options[choice].reason }}
    </div>
    <div class="controls">
      <span>已完成 {{ solved.size }} / {{ lessons.length }} 课</span>
      <button v-if="choice === current.correct && solved.size < lessons.length" class="btn btn--primary" @click="next">下一课</button>
      <button v-else-if="solved.size === lessons.length" class="btn btn--primary" @click="emit('close')">完成课程</button>
      <button class="btn btn--ghost" @click="emit('close')">返回引导</button>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, ref } from 'vue';
import type { Tile } from '../engine/types';
import TileComponent from './TileComponent.vue';
const emit = defineEmits<{ close: [] }>();
const wan = (...values: number[]): Tile[] => values.map((value, id) => ({ type: 'wan', value, id }));
const lessons: { title: string; rule: string; question: string; ghost?: Tile; correct: number;
  options: { name: string; tiles?: Tile[]; reason: string }[] }[] = [
  { title: '认牌组', rule: '同花色连续三张是顺子，三张相同是刻子，两张相同是对子。普通胡牌通常要四组加一对。', question: '哪一组能当将，也就是那一对？', correct: 1,
    options: [
      { name: '一二三万', tiles: wan(1,2,3), reason: '这是顺子。将需要两张相同的牌。' },
      { name: '两张五万', tiles: wan(5,5), reason: '两张五万正好是一对，可以做将。' },
      { name: '三张八万', tiles: wan(8,8,8), reason: '整组是刻子。拿两张做将就会多出一张八万。' },
    ] },
  { title: '找搭子', rule: '再来一张就能凑成一组的两张牌叫搭子。两面搭子两头都能接。这里不算鬼牌。', question: '哪组有两种牌能补成顺子？', correct: 2,
    options: [
      { name: '一二万', tiles: wan(1,2), reason: '只能接三万，没有零万。这样的搭子叫边张。' },
      { name: '四六万', tiles: wan(4,6), reason: '只能补中间的五万，这叫嵌张。' },
      { name: '四五万', tiles: wan(4,5), reason: '摸到三万或六万都能连起来。' },
    ] },
  { title: '选弃牌', rule: '没有同伴的牌叫孤张。假设其他组合已经齐了，只剩三万、四万、九万，九万与另外两张相隔太远。', question: '打哪张能保留两面搭子？', correct: 0,
    options: [
      { name: '打九万', tiles: wan(9), reason: '留下三四万，二万和五万都能补成顺子。' },
      { name: '打四万', tiles: wan(4), reason: '三万和九万相隔太远，补一张也凑不成顺子。' },
      { name: '打三万', tiles: wan(3), reason: '四万和九万无法用一张牌连起来。' },
    ] },
  { title: '看进张', rule: '向听数越小，离听牌越近。0 向听表示预计已听牌。能降低向听数的牌叫进张。扣掉手牌、弃牌和碰杠，未见的牌也可能在对手手中。', question: '只等三万或六万。已见四张三万和一张六万，还能期待几种、几张？', correct: 1,
    options: [
      { name: '两种八张', reason: '这是完全没扣已见牌的理论上限。三万已经全部出现了。' },
      { name: '一种三张', reason: '三万已见齐，六万还有三张未见。它们未必在可摸的牌墙里。' },
      { name: '一种四张', reason: '已经见过一张六万，还要从四张中扣掉它。' },
    ] },
  { title: '碰还是过', rule: '碰后必须打牌，也不能再做七对。碰能加快成组，但有时会拆掉现成的搭配。', question: '已有六对和一张单牌，想保留七对机会。别人打出你有一对的牌，怎么选？', correct: 0,
    options: [
      { name: '过牌', reason: '保留六对，单牌再配成一对就可以自摸七对。' },
      { name: '碰', reason: '碰会把对子变成亮出的刻子，不能再做七对。换个目标才考虑碰。' },
    ] },
  { title: '用鬼牌', rule: '假设九万是鬼牌，可以代替别的牌。现在有二万、四万和一张鬼牌。', question: '让鬼牌代替几万可以凑成顺子？', correct: 1, ghost: wan(9)[0],
    options: [
      { name: '代替一万', tiles: wan(1,2,4), reason: '一二四万没有连起来，二和四之间少了三。' },
      { name: '代替三万', tiles: wan(2,9,4), reason: '把红色的九万当三万，就能组成二三四万。这也是教练通常建议留鬼牌的原因。' },
      { name: '代替四万', tiles: wan(2,4,4), reason: '两张四万可以配对，但二万还没连上。' },
    ] },
];
const index = ref(0);
const choice = ref<number | null>(null);
const solved = ref(new Set<number>());
const current = computed(() => lessons[index.value]);
const result = ref<HTMLElement>();
const nav = ref<HTMLElement>();
function open(i: number) {
  index.value = i;
  choice.value = null;
  void nextTick(() => nav.value?.scrollIntoView?.({ block: 'start' }));
}
function next() { open(lessons.findIndex((_, i) => !solved.value.has(i))); }
function answer(i: number) {
  choice.value = i;
  if (i === current.value.correct) solved.value.add(index.value);
  void nextTick(() => result.value?.scrollIntoView?.({ block: 'nearest' }));
}
</script>

<style scoped>
nav, .options, .controls, .tiles { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
nav button, .options button { font: inherit; color: inherit; cursor: pointer; background: var(--color-surface); border: 1px solid var(--color-surface-border); border-radius: var(--radius-sm); padding: 7px 10px; }
nav button { font-size: var(--font-sm); }
nav [aria-current], .options [aria-pressed=true] { color: var(--color-gold); border-color: currentColor; }
h3, p, .result, .controls { margin: 12px 0 0; }
h3 { font-size: var(--font-md); }
.options { margin-top: 10px; justify-content: center; }
.options button { flex: 1; min-width: max-content; }
.tiles { justify-content: center; gap: 2px; margin-bottom: 4px; --tile-w: 31px; --tile-h: 41px; }
.result { background: var(--color-surface); padding: 8px 12px; border-left: 3px solid var(--color-gold); }
strong { color: var(--color-gold); }
.controls { font-size: var(--font-sm); justify-content: flex-end; }
.controls span { margin-right: auto; }
</style>
