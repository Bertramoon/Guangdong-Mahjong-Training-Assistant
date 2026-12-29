<template>
  <section ref="panel" class="growth">
    <p v-if="error" role="alert">{{ error }}</p>
    <template v-if="testing">
      <div class="line">
        <h3>独立选牌 · 第 {{ Math.floor(number / GROUP) + 1 }} 组 · {{ number % GROUP + 1 }} / {{ GROUP }}</h3>
        <button class="btn btn--ghost" @click="report">查看报告</button>
      </div>
      <p v-if="!question && !error" role="status">正在准备新手牌…</p>
      <template v-if="question">
        <p>庄家起手，打哪张更容易听牌？鬼牌是{{ getTileName(question.ghost) }}。</p>
        <div class="tiles">
          <button v-for="t in question.hand" :key="t.id" class="piece" :aria-label="'选择' + getTileName(t)"
            :aria-pressed="selected === t.id" :disabled="done || !!error" @click="selected = t.id">
            <TileComponent :tile="t" :ghost-type="question.ghost.type" :ghost-value="question.ghost.value" />
            <span>{{ getTileName(t) }}</span>
          </button>
        </div>
        <div v-if="done && picked" class="result" role="status">
          <strong>{{ matched(book.rows[book.rows.length - 1]) ? '与首选同分' : '还有改进空间' }}</strong>
          · 你打{{ getTileName(picked.discardTile) }}（{{ picked.shanten }} 向听，{{ picked.acceptanceCount }} 种理论进张）
          <p>首选 · {{ bestNames }}（{{ question.evaluations[0].shanten }} 向听，{{ question.evaluations[0].acceptanceCount }} 种理论进张）</p>
          <p>{{ feedback({ kind: 'discard', id: picked.discardTile.id }, question.ghost, question) }}</p>
          <button v-if="book.count % GROUP" class="btn btn--primary" @click="start">下一题</button>
          <button v-else class="btn btn--primary" @click="report">查看本组成绩</button>
        </div>
        <button v-else class="btn btn--primary confirm" :disabled="!picked || !!error" @click="submit">
          {{ picked ? '确认打' + getTileName(picked.discardTile) : '先选一张牌' }}
        </button>
      </template>
    </template>
    <template v-else>
      <template v-if="!error">
        <div class="line">
          <div>
            <p>独立出牌测评 · 已完成 {{ book.count }} 题</p>
            <h3>{{ book.count ? result.title : '不看提示，我能选对几次？' }}</h3>
          </div>
          <button class="btn btn--primary begin" @click="start">{{ book.count ? '继续测评' : '开始测评' }} · {{ partial }}/{{ GROUP }}</button>
        </div>
        <p v-if="result.verdict === 'insufficient'">每组 10 道无提示新题，答完一题就能看解析，可随时退出。再答 {{ 2 * WINDOW - book.count }} 题可以判断趋势。</p>
        <p v-else>比较最近 6 个完整组。{{ sameDay ? '这些题都在同一天完成，只能反映当天状态，建议隔几天再测。' : '建议隔几天再做一组，观察变化能否保持。' }}</p>
        <p class="note">只看无鬼牌起手的进攻牌效。碰杠、防守和整局水平还需要实战检验。</p>
        <table v-if="samples.length">
          <thead><tr><th>样本</th><th>命中首选</th><th>平均多几向听</th><th>同向听平均少几种进张</th></tr></thead>
          <tbody><tr v-for="row in samples" :key="row.label">
            <th>{{ row.label }}<small>{{ row.date }}</small></th>
            <td>{{ score(row.data) }}</td><td>{{ decimal(row.data.meanDistance) }}</td>
            <td>{{ decimal(row.data.meanFewer) }}<small>可比 {{ row.data.same }} 题</small></td>
          </tr></tbody>
        </table>
        <p v-if="result.size" class="delta">{{ movement }}
          <template v-if="result.verdict === 'unclear'">小幅进步也可能被题目差异掩盖，暂时无法确定趋势。</template>
          <template v-else-if="result.verdict === 'insufficient'">目前只作对照，先别急着下结论。</template>
        </p>
        <p v-if="latest">{{ latest.label }} · 共 {{ latest.data.count }} 题，{{ latest.data.missedDistance }} 题离听牌更远，{{ latest.data.missedKinds }} 题同向听但进张更少。{{ advice(latest.data) }}</p>
        <details v-if="types.length">
          <summary>没有单张的风牌或箭牌时，选得怎么样？</summary>
          <p v-for="row in types" :key="row.label">{{ row.label }} · 前期 {{ score(row.before) }} → 近期 {{ score(row.after) }}</p>
          <p class="note">东南西北、中发白中，单独只有一张的就是孤张字牌。分开看能帮助发现哪类题需要多练，每类的题数较少。</p>
        </details>
        <details v-if="groups.length">
          <summary>逐组成绩 · 最近 {{ groups.length }} 组</summary>
          <div v-for="g in groups" :key="g.n" class="line group">
            第 {{ g.n }} 组 · {{ g.date }} <progress :value="g.hits" :max="GROUP" /> {{ g.hits }} / {{ GROUP }}
          </div>
        </details>
        <details>
          <summary>怎样判断进步？</summary>
          <p>先比向听，再比理论进张种数。同分都算命中，两个差距越小越好。每组各有 5 题最优为 2、3 向听，固定孤张字牌和同分答案的题型比例。难度仍可能有差别。</p>
          <p>前后各取最多 30 题，未完成的组单列。满 60 题后，命中至少相差 6 题，3 组中至少 2 组同方向变化，同题型配对的双侧符号检验通过 5% 门槛，且平均向听差没有反向变化超过 0.05，才提示趋势。</p>
          <p>记录只保存在本机，保留最近 10 个完整组和当前组。重复查看滚动结果也可能遇到偶然波动。</p>
        </details>
      </template>
      <button v-else class="btn btn--ghost" @click="report">重新读取测评</button>

      <div class="practice">
        <h3>实战与重练{{ history.length ? ' · 最近 ' + history.length + ' 局' : '' }}</h3>
        <p class="note">实战可能看过提示，重练可能记得答案，两者都不计入独立测评。</p>
        <p v-if="!practice" role="status">{{ practiceError || '正在分析本地记录…' }}</p>
        <template v-else>
          <template v-if="practice.original.count">
            <p>原局普通出牌命中 {{ score(practice.original) }}，平均多 {{ decimal(practice.original.meanDistance) }} 向听。</p>
            <p v-if="practice.periods">前 10 局命中 {{ score(practice.periods.before) }} → 近 10 局 {{ score(practice.periods.after) }}。
              平均向听差 {{ decimal(practice.periods.before.meanDistance) }} → {{ decimal(practice.periods.after.meanDistance) }}。只统计可评分的步骤，两期牌局难度可能不同。</p>
            <p>离听牌更远 {{ practice.original.missedDistance }} 次 · 同向听少留进张 {{ practice.original.missedKinds }} 次。{{ advice(practice.original) }}</p>
            <p v-if="practice.last.count">重练过的 {{ practice.last.count }} 步 · 原局 {{ score(practice.first) }} → 最近一次盲练 {{ score(practice.last) }}。
              平均向听差 {{ decimal(practice.first.meanDistance) }} → {{ decimal(practice.last.meanDistance) }}。每步只计一次。</p>
            <button v-if="practice.target" class="btn btn--secondary retry"
              @click="emit('practice', practice.target.item, practice.target.index)">重练{{ practice.target.gap.distance ? '离听牌更远' : '少留进张' }}的一步</button>
          </template>
          <p v-else>还没有可评分的普通出牌。完成一局后，来看看哪一步值得重练。</p>
          <p v-if="practice.skipped" class="note">另有 {{ practice.skipped }} 步涉及自摸、碰杠、打鬼牌或缺少评分，已排除。</p>
        </template>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef } from 'vue';
import { getTileName, tilesEqual } from '../engine/tile';
import type { GameSummary } from '../storage/store';
import { feedback } from '../review/coach';
import { byHandType, loadBook, nextQuestion, submitQuestion, type Question, type RecordBook } from '../review/assessment';
import { gap, GROUP, matched, metrics, practiceReport, trend, WINDOW } from '../review/progress';
import TileComponent from './TileComponent.vue';

const props = defineProps<{ history: GameSummary[] }>();
const emit = defineEmits<{ practice: [item: GameSummary, index: number] }>();
const panel = ref<HTMLElement>();
const book = shallowRef<RecordBook>({ count: 0, rows: [] });
const question = shallowRef<Question>();
const practice = shallowRef<Awaited<ReturnType<typeof practiceReport>>>();
const error = ref('');
const practiceError = ref('');
const selected = ref<number | null>(null);
const done = ref(false);
const testing = ref(false);
const number = computed(() => question.value?.number ?? book.value.count);
const picked = computed(() => {
  const tile = question.value?.hand.find(t => t.id === selected.value);
  return tile && question.value?.evaluations.find(e => tilesEqual(e.discardTile, tile));
});
const bestNames = computed(() => {
  const list = question.value!.evaluations;
  return list.filter(e => matched(gap(list[0], e))).map(e => getTileName(e.discardTile)).join('、');
});

type Stats = ReturnType<typeof metrics>;
const decimal = (n: number | null) => n === null ? '—' : n.toFixed(2);
const score = (s: Stats) => s.hits + '/' + s.count + '（' + s.rate + '%）';
function advice(s: Stats) {
  if (s.hits === s.count) return '这批选择都与首选同分。';
  return s.missedDistance >= s.missedKinds ? '先练保住完整牌组，少拆搭子。' : '下一步练比较两面搭子和嵌张。';
}
const result = computed(() => trend(book.value.rows));
const types = computed(() => byHandType(book.value.rows, result.value.complete, result.value.size));
const movement = computed(() => {
  const { before, after } = result.value;
  const hits = after.hits - before.hits;
  const missed = after.missedDistance - before.missedDistance;
  const hitChange = !hits ? '命中数持平' : (hits > 0 ? '多' : '少') + '命中 ' + Math.abs(hits) + ' 题';
  const distanceChange = !missed ? '次数持平' : (missed < 0 ? '减少' : '增加') + '了 ' + Math.abs(missed) + ' 次';
  return '近期比前期' + hitChange + '，离听牌更远的选择' + distanceChange + '。';
});
const partial = computed(() => book.value.count % GROUP);
const date = (i: number) => new Date(book.value.rows[i].at).toLocaleDateString('zh-CN');
function range(start: number, end: number) {
  return date(start) === date(end - 1) ? date(start) : date(start) + ' – ' + date(end - 1);
}
const sameDay = computed(() => date(result.value.complete - 2 * WINDOW) === date(result.value.complete - 1));
const samples = computed(() => {
  const { before, after, complete, size } = result.value;
  const list = [];
  if (size) {
    list.push({ label: '前期', date: range(complete - size * 2, complete - size), data: before },
      { label: '近期', date: range(complete - size, complete), data: after });
  } else if (complete) {
    list.push({ label: '首组', date: range(0, complete), data: metrics(book.value.rows.slice(0, complete)) });
  }
  if (partial.value) list.push({ label: '本组未完', date: range(complete, book.value.rows.length), data: metrics(book.value.rows.slice(complete)) });
  return list;
});
const latest = computed(() => samples.value[samples.value.length - 1]);
const groups = computed(() => Array.from({ length: result.value.complete / GROUP }, (_, i) => {
  const end = result.value.complete - i * GROUP;
  return { n: Math.floor(book.value.count / GROUP) - i, date: range(end - GROUP, end), hits: metrics(book.value.rows.slice(end - GROUP, end)).hits };
}));

let token = 0;
onMounted(report);
onUnmounted(() => { token++; });
function top() { void nextTick(() => panel.value?.scrollIntoView?.({ block: 'start' })); }
async function report() {
  const run = ++token;
  testing.value = false;
  question.value = undefined;
  error.value = '';
  top();
  try { book.value = loadBook(); }
  catch { error.value = '无法读取本机测评记录，已暂停测评并保留原数据。请检查浏览器存储权限或记录是否损坏。'; }
  if (practice.value) return;
  try {
    const data = await practiceReport(props.history, () => run !== token);
    if (run === token) practice.value = data;
  } catch { practiceError.value = '本次实战分析未完成，请重新打开。'; }
}
async function start() {
  const run = ++token;
  done.value = false;
  selected.value = null;
  question.value = undefined;
  testing.value = true;
  top();
  try {
    const q = await nextQuestion(book.value, props.history, () => token !== run);
    if (run === token) question.value = q;
  } catch { if (run === token) error.value = '暂时无法生成题目，成绩未改变。请返回报告重试。'; }
}
function submit() {
  if (done.value || !question.value || selected.value === null) return;
  try {
    book.value = submitQuestion(question.value, selected.value);
    done.value = true;
    void nextTick(() => panel.value?.querySelector('.result')?.scrollIntoView?.({ block: 'nearest' }));
  } catch { error.value = '未能提交。请返回报告检查其他页面的答题进度和本机存储空间。'; }
}
</script>

<style scoped>
.line, .tiles { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; justify-content: space-between; }
h3, strong, summary, [role=alert] { color: var(--color-gold); }
p, details, .btn { margin-block: 6px; }
.note, small { display: block; font-size: 13px; opacity: .85; }
.delta { color: var(--color-info); }
summary { cursor: pointer; }
.practice { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--color-surface-border); }
table { width: 100%; border-collapse: collapse; margin-block: 12px; text-align: center; font-size: 14px; }
th, td { padding: 6px; border-bottom: 1px solid var(--color-surface-border); }
thead, .result { background: var(--color-surface); }
progress { flex: 1; height: 12px; accent-color: var(--color-gold); }
.group { margin: 6px 0; }
.tiles { gap: 4px; justify-content: center; padding: 12px 0 6px; --tile-w: clamp(32px, 6.25vw, 48px); --tile-h: calc(var(--tile-w) * 1.34); }
.piece { font: inherit; font-size: 13px; background: none; border: none; color: inherit; cursor: pointer; padding: 0; }
.piece[aria-pressed=true] { color: var(--color-gold); transform: translateY(-6px); }
.piece[aria-pressed=true] .tile { outline: 3px solid var(--color-gold); }
.piece span { display: block; }
.confirm { display: block; margin-inline: auto; }
.result { padding: 10px; border-left: 3px solid var(--color-gold); }
@media (max-width: 520px) {
  table, small { font-size: 12px; }
  th, td { padding: 4px 2px; }
  .tiles { --tile-w: 11vw; }
}
</style>
