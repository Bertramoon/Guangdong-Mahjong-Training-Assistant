<template>
  <GameView v-if="branch" :key="run" :start-at="branch.start" @retry="run++"
    @leave="leavePractice" @practiced="recordPractice(branch.item, branch.index)" />
  <div v-show="!branch" ref="table" class="game-view">
    <div v-if="!gameState" class="start-screen" :inert="showTutorial">
      <h1>广东麻将训练助手</h1>
      <div class="seed-panel">
        <label for="game-seed" class="seed-label">种子号（留空随机生成）</label>
        <input
          id="game-seed"
          v-model="seedInput"
          class="seed-input"
          type="text"
          placeholder="输入种子号重播牌局"
          :aria-invalid="!!seedError"
          :aria-describedby="seedError ? 'seed-error' : undefined"
          @input="seedError = ''"
          @keyup.enter="handleStart"
        />
        <p v-if="seedError" id="seed-error" class="start-message start-error" role="alert">{{ seedError }}</p>
        <button class="btn btn--primary btn--lg" :disabled="!initialized || starting" @click="handleStart">
          {{ starting ? '开局中…' : initialized ? '开始新游戏' : '准备中…' }}
        </button>
        <p v-if="!initialized" class="start-message" role="status">
          <template v-if="cacheTotal && cacheCount >= cacheTotal">正在保存准备结果，请稍候…</template>
          <template v-else-if="cacheTotal">首次准备牌效计算：{{ Math.floor(cacheCount / cacheTotal * 100) }}%。可以先看看新手引导。</template>
          <template v-else>正在准备牌效计算，首次使用可能需要一些时间。可以先看看新手引导。</template>
        </p>
        <p v-else-if="starting" class="start-message" role="status">正在加载牌效数据，请稍候…</p>
        <p v-else-if="cacheStatus === 'none'" class="start-message">牌效数据未能预先准备，仍可开始游戏，首次计算可能较慢。</p>
        <div class="start-links">
          <button class="btn btn--secondary" type="button" @click="openTutorial">新手引导与规则</button>
          <button class="btn btn--secondary" type="button" @click="reviewMode = 'history'">复盘与练习</button>
        </div>
      </div>
    </div>

    <div v-else class="game-container" :class="{ 'game-container--compact': compact }" :inert="showTutorial">
      <div class="top-bar">
        <div class="top-bar-info">
          <span class="ghost-badge">鬼牌: {{ ghostName }}</span>
          <span v-if="startAt" class="ghost-badge">实战续练 · 第 {{ startAt.number }} 步</span>
          <span v-else class="seed-badge">种子: {{ gameState.seed }}</span>
        </div>
        <div class="top-bar-actions">
          <template v-if="startAt">
            <button class="btn btn--secondary btn--sm" @click="emit('retry')">重试这步</button>
            <button class="btn btn--primary btn--sm" @click="emit('leave')">返回复盘</button>
          </template>
          <template v-else-if="revealMode">
            <button class="btn btn--secondary btn--sm" @click="reviewMode = 'latest'">复盘练习</button>
            <button class="btn btn--primary btn--sm" @click="handleNewGame">再来一局</button>
          </template>
          <button class="btn btn--ghost btn--sm" type="button" @click="openTutorial">新手引导</button>
          <button class="btn btn--ghost btn--sm" @click="showSettings = true">⚙ 设置</button>
        </div>
      </div>

      <div class="game-row" :class="{ 'game-row--ai-expanded': compact && aiExpanded }">
        <div class="compact-main">
          <GameBoard
            :hands="gameState.hands"
            :melds="gameState.melds"
            :discards="gameState.discards"
            :discard-order="gameState.discardOrder"
            :selected-tile-id="selectedTile?.id ?? null"
            :highlighted-tile-ids="highlightedTileIds"
            :matched-tile-ids="matchedTileIds"
            :ghost-type="gameState.ghostType"
            :ghost-value="gameState.ghostValue"
            :ghost-name="ghostName"
            :current-player="gameState.currentPlayer"
            :phase="gameState.phase"
            :turn-text="`轮次: ${gameState.turnCount} | 当前: ${currentPlayerName}`"
            :reveal-mode="revealMode || appSettings.robotOpenHand"
            :wall-tiles="revealMode ? gameState.wall : undefined"
            @select-tile="selectTile"
          />

          <ActionPanel
            :phase="gameState.phase"
            :current-player="gameState.currentPlayer"
            :last-discard-player="gameState.lastDiscardPlayer"
            :can-hu="canHuNow"
            :show-peng="gameState.phase === 'reaction' && gameState.lastDiscardPlayer !== 0 && canPeng(gameState.hands[0], gameState.lastDiscard!)"
            :show-ming-gang="gameState.phase === 'reaction' && gameState.lastDiscardPlayer !== 0 && canMingGang(gameState.hands[0], gameState.lastDiscard!)"
            :show-pass="gameState.phase === 'reaction' && gameState.lastDiscardPlayer !== 0"
            :show-discard="gameState.currentPlayer === 0 && gameState.phase === 'discard'"
            :jia-gang-options="jiaGangOptions"
            :an-gang-options="anGangOptions"
            :selected-tile="selectedTile"
            @discard="playerDiscard"
            @peng="playerPeng"
            @ming-gang="playerMingGang"
            @jia-gang="(t, v) => playerJiaGang(t, v)"
            @an-gang="(t, v) => playerAnGang(t, v)"
            @hu="playerHu"
            @pass="playerPass"
          />
        </div>
        <InfoDrawer v-model:open="drawerOpen" v-model:expanded="aiExpanded" v-model:active="drawerActive" :expandable="compact" :tabs="drawerTabs" class="game-drawer">
          <template #ai>
            <AIAnalysisPanel v-model:draft="aiDraft" :result="aiResult" :loading="aiLoading" :error="aiError"
              :snapshot="aiSnapshot" :comparison="aiComparison" :comparison-source="aiComparisonSource" :messages="aiMessages" :pending-question="aiPendingQuestion" :failed-question="aiFailedQuestion" :error-kind="aiErrorKind" :stale="aiStale"
              :can-ask="aiCanAsk" :at-limit="aiAtLimit" :status="aiStatus"
              :can-switch="!!discardAdvice?.evaluations.length" @switch-question="switchQuestion"
              @analyze="() => analyzeCurrentGame()" @send="sendQuestion" @retry-question="retryQuestion" @cancel="cancelAI"
              @restart="restartAI" @settings="showSettings = true" />
          </template>
          <template #advice>
            <DiscardAdvisorVue v-if="discardAdvice && gameState.phase === 'discard' && gameState.currentPlayer === 0"
              v-model:candidates-open="candidatesOpen"
              :evaluations="discardAdvice.evaluations" :selected-tile="selectedTile" :can-hu="canHuNow"
              :ghost-type="gameState.ghostType" :ghost-value="gameState.ghostValue" :ask-hint="askHint" @choose="chooseAdviceTile" @ask="askAboutAdvice" />
            <ReactionAdvisorVue v-else-if="gameState.phase === 'reaction' && gameState.currentPlayer === 0 && gameState.lastDiscardPlayer !== 0 && gameState.lastDiscard"
              :analysis="reactionAdvice" :loading="reactionAdviceLoading" :discarded-tile="gameState.lastDiscard"
              :ghost-type="gameState.ghostType" :ghost-value="gameState.ghostValue"
              :can-peng="canPeng(gameState.hands[0], gameState.lastDiscard)" :can-ming-gang="canMingGang(gameState.hands[0], gameState.lastDiscard)" />
            <p v-else-if="discardAdviceLoading" class="drawer-empty" role="status">正在分析这手牌…</p>
            <p v-else-if="discardAdviceError" class="drawer-empty" role="alert">出牌建议暂时无法计算，仍可继续对局。</p>
            <p v-else class="drawer-empty">轮到你出牌或需要应对时，这里会显示推荐</p>
          </template>
          <template #log>
            <div class="log-panel log-panel--drawer glass-panel">
              <div
                v-for="(msg, i) in gameLog.slice(-8)"
                :key="i"
                class="log-line"
                :style="{ color: logColor(msg) }"
              >{{ msg }}</div>
            </div>
          </template>
        </InfoDrawer>
      </div>

      <GameResult
        :show="(gameState.phase === 'hu' || gameState.phase === 'draw_end') && !revealMode"
        :winner="gameState.winner"
        :turn-count="gameState.turnCount"
        :seed="gameState.seed"
        :hu-result="lastHuResult"
        :settlement="settlement"
        :decision-count="history[0]?.review?.steps.length"
        :practice-step="startAt?.number"
        @leave="emit('leave')"
        @retry="emit('retry')"
        @review="reviewMode = 'latest'"
        @new-game="handleNewGame"
        @view-details="revealMode = true"
        @replay="handleReplay"
      />
    </div>

    <SettingsModal
      :show="showSettings"
      :config="aiConfig"
      :settings="appSettings"
      @close="showSettings = false"
      @save="onSaveSettings"
    />
    <BeginnerTutorial v-if="showTutorial" @close="closeTutorial" />
    <GameReview v-if="reviewMode" :latest="reviewMode === 'latest'" :history="history" :paused="!!branch" @play="playFrom"
      :saved="historySaved" :ready="gameReadyPromise" @close="reviewMode = null" @practice="recordPractice" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch, onMounted, onUnmounted, nextTick } from 'vue';
import type { restoreLiveState } from '../review/live';
import { useGame } from '../composables/useGame';
import { useShantenCache } from '../composables/useShantenCache';
import { initComputeWorker } from '../engine/compute-client';
import { hasCachedVersion } from '../engine/shanten-cache';
import { canPeng, canMingGang } from '../engine/meld';
import { getTileName } from '../engine/tile';
import type { Tile } from '../engine/types';
import AIAnalysisPanel from './AIAnalysisPanel.vue';
import SettingsModal from './SettingsModal.vue';
import { useAIConversation } from '../composables/useAIConversation';
import {
  loadAIConfig, saveAIConfig, loadSettings, saveSettings, loadGameHistory,
  saveGameSummary, recordPracticeAttempt, HISTORY_LIMIT, type GameSummary,
} from '../storage/store';
import type { AIProviderConfig } from '../ai/provider';
import type { AppSettings } from '../storage/store';
import GameBoard from './GameBoard.vue';
import ActionPanel from './ActionPanel.vue';
import GameResult from './GameResult.vue';
import GameReview from './GameReview.vue';
import DiscardAdvisorVue from './DiscardAdvisor.vue';
import ReactionAdvisorVue from './ReactionAdvisor.vue';
import { Capacitor } from '@capacitor/core';
import { resolveBackAction } from '../composables/useBackButton';
import InfoDrawer from './InfoDrawer.vue';
import { useMediaQuery } from '../composables/useMediaQuery';
import BeginnerTutorial from './BeginnerTutorial.vue';
import { hasSeenTutorial, markTutorialSeen } from '../storage/store';

type Restored = NonNullable<ReturnType<typeof restoreLiveState>>;
type PracticeStart = Restored & { number: number; canHu: boolean };
const props = defineProps<{ startAt?: PracticeStart }>();
const emit = defineEmits<{ leave: []; retry: []; practiced: [] }>();
// Each attempt gets a fresh table. The original game, AI discussion and review stay mounted.
const branch = shallowRef<{ item: GameSummary; index: number; start: PracticeStart } | null>(null);
const run = ref(0);
function playFrom(item: GameSummary, index: number, state: Restored) {
  if (!item.review || props.startAt) return;
  branch.value = { item, index, start: { ...state, number: index + 1, canHu: item.review.steps[index].canHu } };
}
function leavePractice() {
  branch.value = null;
  appSettings.value = loadSettings();
  aiConfig.value = loadAIConfig();
}
const appSettings = ref<AppSettings>(loadSettings());

const {
  gameState,
  decisions,
  liveStates,
  startPractice,
  selectedTile,
  gameLog,
  canHuNow,
  jiaGangOptions,
  anGangOptions,
  highlightedTileIds,
  matchedTileIds,
  lastHuResult,
  settlement,
  currentPlayerName,
  ghostName,
  startGameAndAutoPlay,
  selectTile,
  playerDiscard,
  playerPeng,
  playerMingGang,
  playerJiaGang,
  playerAnGang,
  playerPass,
  playerHu,
  discardAdvice,
  discardAdviceLoading,
  discardAdviceError,
  reactionAdvice,
  reactionAdviceLoading,
} = useGame(appSettings, props.startAt ? () => emit('practiced') : undefined);

const { loadCache, cacheStatus, cacheCount, cacheTotal } = useShantenCache();

// 游戏就绪门控：持久化缓存存在时按钮立即亮起（hasCachedVersion 毫秒级探测），整份缓存在后台载入。
// 主线程兜底为 O(1) 缓存命中；真正开局前 handleStart 会 await gameReadyPromise 确保 Map 已填满。
// 计算常驻 worker 后台初始化，ready 前的请求自动回退主线程 O(1) 命中。
let gameReadyPromise: Promise<void> = Promise.resolve();
const initialized = ref(false);
const starting = ref(false);
const showTutorial = ref(false);
let tutorialTrigger: HTMLElement | null = null;

function openTutorial() {
  tutorialTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  showTutorial.value = true;
}
function closeTutorial() {
  markTutorialSeen();
  showTutorial.value = false;
  void nextTick(() => tutorialTrigger?.focus());
}

onMounted(() => {
  window.addEventListener('keydown', onKeyDown);
  if (props.startAt) {
    const { game, dealer, highlighted, canHu } = props.startAt;
    startPractice(game, dealer, highlighted, canHu);
    return;
  }
  if (!hasSeenTutorial()) openTutorial();
  gameReadyPromise = loadCache();
  // 持久化缓存已存在 → 立即亮起按钮；无缓存 → 仍由 gameReadyPromise 完成后置 true（显示"准备中…"直至预计算结束）。
  hasCachedVersion().then(exists => { if (exists) initialized.value = true; });
  gameReadyPromise.then(() => { initialized.value = true; });
  gameReadyPromise.then(() => initComputeWorker());
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
});

const showSettings = ref(false);
const reviewMode = ref<'history' | 'latest' | null>(null);
const history = ref<GameSummary[]>(props.startAt ? [] : loadGameHistory());
const historySaved = ref(true);
function recordPractice(item: GameSummary, index: number) {
  if (!recordPracticeAttempt(item, index)) historySaved.value = false;
}
const revealMode = ref(false);
const aiConfig = ref<AIProviderConfig>(loadAIConfig());
const {
  result: aiResult, loading: aiLoading, error: aiError, errorKind: aiErrorKind, draft: aiDraft, pendingQuestion: aiPendingQuestion, failedQuestion: aiFailedQuestion,
  snapshot: aiSnapshot, comparison: aiComparison, comparisonSource: aiComparisonSource, messages: aiMessages,
  stale: aiStale, canAsk: aiCanAsk, atLimit: aiAtLimit, status: aiStatus,
  analyze: analyzeCurrentGame, send: sendQuestion, retryQuestion, cancel: cancelAI, restart: restartAI, reset: resetAI,
} = useAIConversation(gameState, aiConfig, reactionAdvice);

const seedInput = ref('');
const seedError = ref('');

function chooseAdviceTile(tile: Tile) {
  const match = gameState.value?.hands[0].find(t => t.type === tile.type && t.value === tile.value);
  if (match && selectedTile.value?.id !== match.id) selectTile(match);
}
const generatedDraft = ref('');
const table = ref<HTMLElement>();
const hasWrittenDraft = computed(() => !!aiDraft.value.trim() && aiDraft.value !== generatedDraft.value);
const askHint = computed(() => {
  if (aiLoading.value) return 'AI 正在回复，点击可查看进度。';
  if (aiStale.value) return '还在讨论上一手，打开后可切换到当前牌面。';
  if (hasWrittenDraft.value) return '已有草稿，点击继续编辑。';
  return '';
});
function askAboutAdvice(tile: Tile) {
  if (!aiLoading.value && !hasWrittenDraft.value && !aiStale.value) {
    generatedDraft.value = `请用新手能理解的方式解释：为什么建议打${getTileName(tile)}？`;
    aiDraft.value = generatedDraft.value;
  }
  drawerOpen.value = true;
  drawerActive.value = 'ai';
  void nextTick(() => table.value?.querySelector('textarea')?.focus());
}
function switchQuestion() {
  const best = discardAdvice.value?.evaluations[0];
  if (!best || aiLoading.value) return;
  const written = hasWrittenDraft.value ? aiDraft.value : '';
  resetAI();
  aiDraft.value = written;
  askAboutAdvice(best.discardTile);
}

// 手机横屏（矮视口）紧凑布局开关
const compact = useMediaQuery('(orientation: landscape) and (max-height: 560px)');
const drawerOpen = ref(true);
const drawerActive = ref('advice');
const candidatesOpen = ref(false);
const aiExpanded = ref(false);
const drawerTabs = [
  { id: 'advice', label: '建议' },
  { id: 'ai', label: 'AI 分析' },
  { id: 'log', label: '日志' },
] as const;

// Android 返回键：仅当前牌桌响应。重试与退出时释放续练实例的监听器。
let backListener: { remove: () => Promise<void> } | undefined;
let unmounted = false;
onUnmounted(() => {
  unmounted = true;
  void backListener?.remove();
});
onMounted(() => {
  if (!Capacitor.isNativePlatform()) return;
  void (async () => {
    const { App } = await import('@capacitor/app');
    const { Toast } = await import('@capacitor/toast');
    let exitArmed = false;
    let armTimer: ReturnType<typeof setTimeout> | undefined;
    backListener = await App.addListener('backButton', () => {
      if (branch.value || unmounted) return;
      if (reviewMode.value) { reviewMode.value = null; return; }
      if (showTutorial.value) { closeTutorial(); return; }
      const resultOpen = (gameState.value?.phase === 'hu' || gameState.value?.phase === 'draw_end') && !revealMode.value;
      if (aiExpanded.value && !showSettings.value && !resultOpen) {
        aiExpanded.value = false;
        return;
      }
      if (props.startAt && !showSettings.value && !revealMode.value) { emit('leave'); return; }
      const action = resolveBackAction({
        settingsOpen: showSettings.value,
        gameResultOpen: resultOpen,
        revealMode: revealMode.value,
        exitArmed,
      });
      if (action === 'ignore') {
        return;
      }
      if (action === 'close-settings') {
        showSettings.value = false;
        return;
      }
      if (action === 'close-reveal') {
        revealMode.value = false;
        return;
      }
      if (action === 'exit') {
        void App.exitApp();
        return;
      }
      exitArmed = true;
      void Toast.show({ text: '再按一次退出' });
      clearTimeout(armTimer);
      armTimer = setTimeout(() => {
        exitArmed = false;
      }, 2000);
    });
    if (unmounted) void backListener.remove();
  })();
});

async function handleStart() {
  if (!initialized.value || starting.value) return;
  const trimmed = seedInput.value.trim();
  const seed = trimmed ? Number(trimmed) : undefined;
  if (trimmed && (!/^\d+$/.test(trimmed) || !Number.isSafeInteger(seed) || seed! <= 0)) {
    seedError.value = '请输入大于 0 的整数种子号，或留空随机开局。';
    return;
  }
  seedError.value = '';
  seedInput.value = '';
  starting.value = true;
  try {
    await gameReadyPromise;
    resetAI();
    startGameAndAutoPlay(seed);
  } finally {
    starting.value = false;
  }
}

function onSaveSettings(config: AIProviderConfig, settings: AppSettings) {
  aiConfig.value = config;
  appSettings.value = settings;
  saveAIConfig(config);
  saveSettings(settings);
}

async function handleNewGame() {
  resetAI();
  revealMode.value = false;
  seedInput.value = '';
  await gameReadyPromise;
  startGameAndAutoPlay();
}

async function handleReplay(seed: number) {
  resetAI();
  revealMode.value = false;
  await gameReadyPromise;
  startGameAndAutoPlay(seed, false);
}

/** 按日志内容着色：胡=红、杠=紫、你=白、机器人=灰、其余=浅灰 */
function logColor(msg: string): string {
  if (msg.includes('胡')) return '#ff7777';
  if (msg.includes('杠')) return '#cc77dd';
  if (msg.startsWith('你')) return '#ffffff';
  if (msg.startsWith('机器人')) return '#9a9a9a';
  return '#cccccc';
}

/** 键盘移动手牌选择（出牌阶段） */
function moveSelection(dir: -1 | 1) {
  const hand = gameState.value?.hands[0] ?? [];
  if (hand.length === 0) return;
  let idx = selectedTile.value
    ? hand.findIndex(t => t.id === selectedTile.value!.id)
    : -1;
  if (idx === -1) {
    idx = dir === 1 ? 0 : hand.length - 1;
  } else {
    idx = (idx + dir + hand.length) % hand.length;
  }
  selectedTile.value = hand[idx];
}

/** 全局键盘快捷键 */
function onKeyDown(e: KeyboardEvent) {
  if (showTutorial.value || reviewMode.value) return;
  if (e.key === 'Escape' && aiExpanded.value && !showSettings.value) {
    aiExpanded.value = false;
    return;
  }
  const tag = (document.activeElement?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'button' || tag === 'summary') return;
  const game = gameState.value;
  if (!game) return;

  const isDiscard = game.phase === 'discard' && game.currentPlayer === 0;
  const isReaction = game.phase === 'reaction' && game.lastDiscardPlayer !== 0 && game.lastDiscard;

  if (isDiscard) {
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault();
      moveSelection(e.key === 'ArrowLeft' ? -1 : 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      if (selectedTile.value) { e.preventDefault(); playerDiscard(); }
    } else if (e.key === 'h' || e.key === 'H') {
      if (canHuNow.value) { e.preventDefault(); playerHu(); }
    }
    return;
  }

  if (isReaction && game.lastDiscard) {
    const tile = game.lastDiscard;
    if (e.key === 'p' || e.key === 'P') {
      if (canPeng(game.hands[0], tile)) { e.preventDefault(); playerPeng(); }
    } else if (e.key === 'm' || e.key === 'M') {
      if (canMingGang(game.hands[0], tile)) { e.preventDefault(); playerMingGang(); }
    } else if (e.key === 'g' || e.key === 'G') {
      e.preventDefault(); playerPass();
    }
  }
}

watch(() => gameState.value?.phase, (phase) => {
  const game = gameState.value;
  if (!props.startAt && game && (phase === 'hu' || phase === 'draw_end')) {
    if (historySaved.value) history.value = loadGameHistory();
    const summary: GameSummary = {
      date: new Date().toISOString(),
      winner: game.winner,
      turns: game.turnCount,
      ghostType: game.ghostType,
      ghostValue: game.ghostValue,
      review: { version: 1, seed: game.seed, steps: [...decisions], live: [...liveStates] },
    };
    history.value.unshift(summary);
    history.value.splice(HISTORY_LIMIT);
    if (!saveGameSummary(summary)) historySaved.value = false;
  }
});

/** 自动 AI 分析：进入玩家出牌阶段时触发（仅在开启且配置了 API Key 时） */
watch(
  () => gameState.value?.phase === 'discard' && gameState.value?.currentPlayer === 0,
  (isPlayerTurn, wasPlayerTurn) => {
    if (isPlayerTurn && !wasPlayerTurn && appSettings.value.autoAnalysis && aiConfig.value.apiKey) {
      analyzeCurrentGame(true);
    }
  },
);
</script>

<style scoped>
.game-view {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 16px;
}
.start-screen {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-6);
  margin-top: 120px;
  color: var(--color-text-inverse);
  animation: fadeInUp var(--dur-slow) var(--ease-out);
}
.start-screen h1 {
  font-family: var(--font-family-display);
  font-size: 32px;
  letter-spacing: 2px;
}
.seed-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.start-links { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.start-links .btn { padding-inline: 14px; }
.seed-label {
  color: var(--color-text-muted);
  font-size: var(--font-md);
}
.seed-input {
  width: 280px;
  padding: var(--space-2) var(--space-4);
  border: 1px solid var(--color-surface-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text-inverse);
  font-size: var(--font-lg);
  text-align: center;
  transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}
.seed-input::placeholder {
  color: var(--color-text-muted);
}
.seed-input:focus {
  outline: none;
  border-color: var(--color-accent);
  box-shadow: var(--shadow-focus);
}
.start-message { max-width: 330px; color: var(--color-text-inverse); font-size: var(--font-sm); line-height: 1.5; text-align: center; }
.start-error { color: var(--color-gold); }
.game-container {
  flex: 1 1 auto;
  min-height: 0;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.top-bar {
  width: 100%;
  max-width: 600px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 0 8px;
}
.ghost-badge {
  font-size: var(--font-md);
  color: var(--color-gold);
  background: var(--color-surface);
  border: 1px solid var(--color-surface-border);
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-pill);
}
.top-bar-info {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}
.seed-badge {
  font-size: var(--font-sm);
  color: var(--color-text-muted);
  background: var(--color-surface);
  border: 1px solid var(--color-surface-border);
  padding: var(--space-1) var(--space-3);
  border-radius: var(--radius-pill);
}
.top-bar-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}
.log-panel {
  width: 100%;
  max-width: 600px;
  max-height: 140px;
  overflow-y: auto;
  padding: var(--space-2) var(--space-3);
}
.log-line {
  font-size: var(--font-sm);
  color: var(--color-text-muted);
  line-height: 1.6;
}

/* —— 手机横屏紧凑布局：上（顶栏）/下（棋盘行）两段式，上下边界钉死 —— */
.game-container--compact {
  width: 100%;
  gap: 0;
  padding: 0 max(env(safe-area-inset-right), 4px) 0 max(env(safe-area-inset-left), 4px);
}
.game-container--compact .top-bar {
  max-width: none;
  padding: 0 8px;
}
.game-container--compact .top-bar .btn {
  min-width: calc(44px / var(--stage-scale, 1));
  min-height: calc(44px / var(--stage-scale, 1));
  padding: 4px 8px;
  font-size: 14px;
}
.game-container--compact .ghost-badge,
.game-container--compact .seed-badge {
  padding: 1px 8px;
  font-size: 12px;
}
.game-row {
  flex: 1 1 auto;
  min-height: 0;
  align-self: stretch;
  display: flex;
  flex-direction: row;
  align-items: stretch;
  gap: 0;
  padding: 0 4px 8px;
}
.game-row .compact-main {
  flex: 1 1 auto;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.game-row .game-drawer {
  flex: 0 0 280px;
  min-width: 0;
  height: auto;
  align-self: stretch;
}
.game-row .compact-main .game-board {
  flex: 1 1 auto;
  min-height: 0;
}
.game-drawer.info-drawer--closed {
  flex: 0 0 20px;
}
.drawer-empty {
  color: var(--color-text-muted);
  font-size: var(--font-sm);
  padding: var(--space-4);
  text-align: center;
}
.log-panel--drawer {
  width: 100%;
  max-height: none;
  height: 100%;
}

@media (orientation: landscape) and (max-height: 560px) {
  .game-row--ai-expanded { flex-direction: column-reverse; }
  .game-row--ai-expanded .compact-main { flex: 0 0 auto; }
  .game-row--ai-expanded .compact-main .game-board { flex: 0 0 auto; }
  .game-row--ai-expanded .compact-main :deep(.board-top),
  .game-row--ai-expanded .compact-main :deep(.board-middle),
  .game-row--ai-expanded .compact-main :deep(.action-panel) { display: none; }
  .game-row--ai-expanded .game-drawer { flex: 1 1 0; width: 100%; }
  .game-row--ai-expanded .game-drawer :deep(.drawer-tabs) { padding-top: 2px; }
  .game-row--ai-expanded .game-drawer :deep(.drawer-tab),
  .game-row--ai-expanded .game-drawer :deep(.drawer-expand) { min-height: 36px; }
  .game-row--ai-expanded .game-drawer :deep(.drawer-pane) { padding: 2px 8px 4px; }
  .game-row--ai-expanded .game-drawer :deep(.ai-analysis-panel) {
    display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(190px, 30%);
    grid-template-rows: auto auto auto minmax(0, 1fr);
    column-gap: 12px;
  }
  .game-row--ai-expanded .game-drawer :deep(.ai-header),
  .game-row--ai-expanded .game-drawer :deep(.ai-header + .ai-hint),
  .game-row--ai-expanded .game-drawer :deep(.ai-snapshot),
  .game-row--ai-expanded .game-drawer :deep(.ai-content) { grid-column: 1; }
  .game-row--ai-expanded .game-drawer :deep(.ai-content) { grid-row: 4; min-height: 0; }
  .game-row--ai-expanded .game-drawer :deep(.ai-composer) {
    grid-column: 2; grid-row: 1 / 5; min-height: 0; overflow-y: auto;
    border-top: 0; border-left: 1px solid var(--color-surface-border); padding: 0 0 0 10px;
  }
}
</style>
