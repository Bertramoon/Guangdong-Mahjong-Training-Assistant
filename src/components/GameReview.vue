<template>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="review-title" @cancel.prevent="emit('close')">
      <header>
        <h2 id="review-title">{{ growth ? '我的进步' : blind ? '独立练习' : game ? '逐步复盘' : '复盘与练习' }}</h2>
        <div v-if="game" class="progress">
          <span>已练 {{ completed(game) }} / {{ steps.length }} 步</span>
          <progress :max="steps.length" :value="completed(game)" aria-label="本局练习进度" />
          <span>本步练过 {{ steps[index].attempts }} 次</span>
        </div>
        <button v-if="game || growth" class="btn btn--ghost" @click="open(null)">历史记录</button>
        <button v-if="!game && !growth" class="btn btn--secondary" @click="growth = true">我的进步</button>
        <button class="btn btn--ghost" @click="emit('close')">关闭</button>
      </header>
      <div ref="body" class="content">
        <p v-if="!saved" class="notice" role="alert">本地保存失败，部分记录或练习进度可能在刷新后丢失。</p>
        <GrowthPanel v-if="growth" :history="history" @practice="(item, i) => open(item, true, i)" />
        <template v-else-if="!game">
          <h3>最近 {{ history.length }} 局 · 已练 {{ totalDone }} 步，共练习 {{ totalAttempts }} 次</h3>
          <p>仅在此设备保留最近 {{ HISTORY_LIMIT }} 局。先练向听和进张，再练碰杠取舍。重复练习不增加已练步数。</p>
          <p v-if="!history.length">完成一局后，就能在这里重练自己的选择。</p>
          <article v-for="(item, i) in history" :key="i">
            <div>
              <strong>{{ new Date(item.date).toLocaleString('zh-CN') }}</strong>
              <p>{{ result(item) }} · {{ item.turns }} 轮 · 鬼牌 {{ getTileName(ghostOf(item)) }}</p>
              <p v-if="item.review?.steps.length">已练 {{ completed(item) }} / {{ item.review.steps.length }} 步 · 种子 {{ item.review.seed }}</p>
              <p v-else>{{ item.review ? '本局没有轮到你决策' : '仅有摘要，无法逐步复盘' }}</p>
            </div>
            <button v-if="item.review?.steps.length" class="btn btn--secondary" @click="open(item)">复盘</button>
            <button v-if="item.review?.steps.length && completed(item) < item.review.steps.length"
              class="btn btn--primary" @click="open(item, true)">{{ completed(item) ? '继续练习' : '开始练习' }}</button>
          </article>
        </template>
        <template v-else>
          <template v-if="!blind">
            <div class="topics">
              <button v-for="topic in groups" :key="topic" class="btn btn--ghost btn--sm"
                :class="{ active: topics[index] === topic }" @click="jump(topic)">
                {{ topic }} · {{ topics.filter(t => t === topic).length }}
              </button>
            </div>
            <p class="hint">点上方分类跳到对应步骤。只按当时的牌面分析，不用输赢判断选择。</p>
          </template>
          <p v-if="analyzing && !blind" role="status">正在分析 {{ analyses.size }} / {{ steps.length }} 步…</p>
          <div class="position">
            <span v-if="blind">第 {{ index + 1 }} / {{ steps.length }} 步 · 先自己选，提交后看比较</span>
            <select v-else aria-label="跳转到某一步" :value="index" @change="go(Number(($event.target as HTMLSelectElement).value))">
              <option v-for="(s, i) in steps" :key="i" :value="i">
                第 {{ i + 1 }} 步 · {{ describeChoice(s.choice) }} {{ s.attempts ? '（已练）' : '' }}
              </option>
            </select>
            <span>{{ steps[index].turn ? '第 ' + steps[index].turn + ' 轮' : '开局' }}</span>
          </div>
          <p v-if="!blind" class="live-hint">
            {{ start ? '实战会还原四家手牌、碰杠、弃牌和剩余牌墙。后续打法可以改变，原局保留。' : '这一步缺少完整牌桌记录，可继续逐步复盘和单步练习。' }}
          </p>
          <ReviewStep :key="round" :step="steps[index]" :ghost="ghostOf(game)"
            :analysis="analyses.get(index)" :blind="blind" :answer="answer" @answer="record" />
          <p v-if="completed(game) === steps.length && !blind" class="notice">本局每一步都练过了，可以再试其他打法，或从历史记录挑一局。</p>
        </template>
      </div>
      <footer v-if="game">
        <button v-if="blind" class="btn btn--ghost" @click="go(index)">返回复盘</button>
        <template v-else>
          <button class="btn btn--ghost" :disabled="index === 0" @click="go(index - 1)">上一步</button>
          <button class="btn btn--ghost" :disabled="index === steps.length - 1" @click="go(index + 1)">下一步</button>
          <button class="btn btn--secondary" @click="go(index, true)">{{ steps[index].attempts ? '再练一次' : '练这一步' }}</button>
          <button v-if="next >= 0 && next !== index && !analyzing" class="btn btn--secondary" @click="go(next, true)">练下一道重点</button>
          <button v-if="start" class="btn btn--primary" @click="emit('play', game, index, start)">从这步实战</button>
        </template>
      </footer>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowReactive, shallowRef, watch } from 'vue';
import { HISTORY_LIMIT, type GameSummary } from '../storage/store';
import { getTileName } from '../engine/tile';
import { describeChoice, type Choice } from '../review/decision';
import { restoreLiveState } from '../review/live';
import { analyzeStep, focusFor, nextExercise, priorities, type Analysis } from '../review/coach';
import ReviewStep from './ReviewStep.vue';
import GrowthPanel from './GrowthPanel.vue';

const props = defineProps<{ history: GameSummary[]; latest: boolean; saved: boolean; paused?: boolean; growth?: boolean }>();
const growth = ref(!!props.growth);
const emit = defineEmits<{
  close: [];
  practice: [game: GameSummary, index: number, choice: Choice];
  play: [game: GameSummary, index: number, start: NonNullable<ReturnType<typeof restoreLiveState>>];
}>();
const dialog = ref<HTMLDialogElement>();
const body = ref<HTMLElement>();
const game = shallowRef<GameSummary | null>(null);
const steps = computed(() => game.value?.review?.steps ?? []);
const index = ref(0);
const round = ref(0);
const blind = ref(false);
const answer = ref<Choice | null>(null);
const analyses = shallowReactive(new Map<number, Analysis>());
const analyzing = computed(() => analyses.size < steps.value.length);
const ghostOf = (item: GameSummary) => ({ type: item.ghostType, value: item.ghostValue, id: -1 });
const result = (item: GameSummary) => item.winner == null || item.winner < 0 ? '流局'
  : item.winner === 0 ? '你自摸' : `机器人${item.winner} 自摸`;
const completed = (item: GameSummary) => item.review?.steps.filter(s => s.attempts > 0).length ?? 0;
const totalDone = computed(() => props.history.reduce((sum, item) => sum + completed(item), 0));
const totalAttempts = computed(() => props.history.reduce((sum, item) =>
  sum + (item.review?.steps.reduce((n, s) => n + s.attempts, 0) ?? 0), 0));
const topics = computed<string[]>(() => steps.value.map((s, i) => focusFor(s, ghostOf(game.value!), analyses.get(i))));
const groups = computed(() => priorities.filter(t => topics.value.includes(t)));
const next = computed(() => nextExercise(steps.value, topics.value));
const start = computed(() => {
  const item = game.value;
  const review = item?.review;
  const live = review?.live?.[index.value];
  if (!item || !review || !live) return null;
  return restoreLiveState(steps.value[index.value], live, review.seed, item.ghostType, item.ghostValue);
});
let generation = 0;

onMounted(() => {
  dialog.value!.showModal();
  if (props.latest && props.history[0]?.review?.steps.length) void open(props.history[0]);
});
watch(() => props.paused, paused => {
  if (paused) dialog.value?.close();
  else dialog.value?.showModal();
});
onUnmounted(() => { generation++; dialog.value?.close(); });

async function open(item: GameSummary | null, practice = false, target?: number) {
  growth.value = false;
  const token = ++generation;
  game.value = item;
  analyses.clear();
  // 首题无需等整局分析。可自摸的重点已知，否则先练第一道未练题。
  const missedHu = steps.value.findIndex(s => !s.attempts && s.canHu && s.choice.kind !== 'hu');
  const first = missedHu >= 0 ? missedHu : steps.value.findIndex(s => !s.attempts);
  go(target ?? (practice ? Math.max(0, first) : 0), practice);
  if (!item) return;
  // 优先算当前题，后台结果只更新反馈和下一题排序，不中断作答。
  while (analyzing.value) {
    const i = analyses.has(index.value) ? steps.value.findIndex((_, n) => !analyses.has(n)) : index.value;
    const analysis = await analyzeStep(steps.value[i], ghostOf(item));
    if (token !== generation) return;
    analyses.set(i, analysis);
  }
}

function go(i: number, practice = false) {
  index.value = i;
  answer.value = null;
  blind.value = practice;
  round.value++;
  if (body.value) body.value.scrollTop = 0;
}
function jump(topic: string) {
  const i = topics.value.indexOf(topic, index.value + 1);
  go(i < 0 ? topics.value.indexOf(topic) : i);
}
function record(choice: Choice) {
  if (!blind.value || !game.value) return;
  answer.value = choice;
  blind.value = false;
  emit('practice', game.value, index.value, choice);
  void nextTick(() => body.value?.querySelector('.response')?.scrollIntoView?.({ block: 'nearest' }));
}
</script>

<style scoped>
dialog {
  margin: auto; width: min(820px, 96vw); max-width: 100vw; max-height: 94dvh;
  background: var(--color-felt-deep); color: var(--color-text-inverse);
  border-radius: var(--radius-lg); border: 1px solid var(--color-glass-border);
  font-size: 15px; line-height: 1.55; box-shadow: var(--shadow-panel);
}
dialog[open] { display: flex; flex-direction: column; }
dialog::backdrop { background: rgb(0 0 0 / 68%); }
header, footer, article, .progress, .position, .topics { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
header, footer { background: var(--color-surface); padding: 12px 20px; }
header h2, article div { margin-right: auto; }
footer { justify-content: center; }
.content { overflow: auto; overscroll-behavior: contain; padding: 18px 22px; }
article { border-top: 1px solid var(--color-surface-border); margin-top: 14px; padding-top: 14px; }
strong, .notice, .active { color: var(--color-gold); }
.active { border-color: currentColor; }
.progress { flex: 1; margin: 0 14px; font-size: 14px; }
progress { flex: 1; min-width: 56px; width: 0; height: 10px; accent-color: var(--color-gold); }
.hint { margin: 6px 0 14px; font-size: 13px; }
.live-hint { font-size: 13px; color: var(--color-info); margin-bottom: 8px; }
.position { justify-content: space-between; margin-bottom: 12px; }
select { background: var(--color-felt-mid); border: 1px solid var(--color-surface-border); padding: 6px; font: inherit; border-radius: var(--radius-sm); }
.btn { min-height: 38px; padding: 6px 14px; }
@media (max-height: 560px), (max-width: 540px) {
  dialog { width: 100vw; max-height: 100dvh; border-radius: 0; font-size: 14px; }
  header, footer, .content { padding: 8px 12px; }
  header h2 { font-size: 18px; }
  .btn { padding: 4px 8px; font-size: 14px; min-height: 34px; }
}
@media (max-width: 650px) {
  .progress { order: 3; flex-basis: 100%; margin: 0; }
}
@media (orientation: landscape) and (max-height: 560px) {
  .topics { flex-wrap: nowrap; overflow-x: auto; margin-bottom: 4px; }
  .topics button { flex: none; }
  .position { margin-bottom: 4px; }
  .hint { display: none; }
  select { padding: 3px; }
}
</style>
