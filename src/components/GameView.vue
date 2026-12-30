<template>
  <GameView v-if="branch" :key="run" :start-at="branch.start" @retry="run++"
    @leave="leavePractice" @practiced="recordPractice(branch.item, branch.index, $event, 'live')" />
  <div v-show="!branch" ref="table" class="game-view">
    <div v-if="!gameState" class="start-screen" :inert="showTutorial">
      <h1>广东麻将训练助手</h1>
      <div class="start-options" :class="{ 'has-round': saved }">
        <section v-if="saved" class="resume-card" aria-labelledby="resume-title">
          <div class="resume-heading">
            <h2 id="resume-title">未完成的牌局</h2>
            <button class="btn btn--ghost abandon" @click="menu = 'abandon'">放弃本局</button>
          </div>
          <p>{{ summary }}</p>
          <button class="btn btn--primary btn--lg resume" @click="continueGame">继续上局</button>
        </section>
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
          <button class="btn btn--lg" :class="saved ? 'btn--secondary' : 'btn--primary'" @click="handleStart">
            开始新游戏
          </button>
        </div>
      </div>
      <p v-if="warning" class="start-message start-error" role="alert">{{ warning }}{{ saved ? ' 退出前请先确认已保存。' : '' }}</p>
      <p v-else-if="cacheStatus === 'loading'" class="start-message" role="status">
        正在后台准备牌效数据<span v-if="cacheTotal">（{{ Math.floor(cacheCount / cacheTotal * 100) }}%）</span>，可以直接开局。
      </p>
      <p v-else-if="cacheStatus === 'none'" class="start-message">牌效数据未能预先准备，仍可开始游戏，首次计算可能较慢。</p>
      <div class="start-links">
        <button class="btn btn--secondary" type="button" @click="openTutorial">新手引导与规则</button>
        <button class="btn btn--secondary" type="button" @click="reviewMode = 'history'">复盘与练习</button>
        <button class="btn btn--secondary" type="button" @click="reviewMode = 'growth'">我的进步</button>
      </div>
    </div>

    <div v-else class="game-container" :class="{ 'game-container--compact': compact }" :inert="showTutorial">
      <div class="top-bar">
        <div class="top-bar-info">
          <span class="ghost-badge">鬼牌: {{ ghostName }}</span>
          <span v-if="startAt" class="ghost-badge">实战续练 · 第 {{ startAt.number }} 步</span>
          <span v-else-if="warning" class="save-warning" role="alert">{{ active ? '未保存 · 点暂停查看' : warning }}</span>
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
          <button v-if="active && !startAt" class="btn btn--ghost btn--sm pause" @click="pause">暂停</button>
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
              :evaluations="discardAdvice.evaluations" :hand="gameState.hands[0]" :visible="visible" :selected-tile="selectedTile" :can-hu="canHuNow"
              :ghost-type="gameState.ghostType" :ghost-value="gameState.ghostValue" :ask-hint="askHint" @choose="chooseAdviceTile" @ask="askAboutAdvice" />
            <ReactionAdvisorVue v-else-if="gameState.phase === 'reaction' && gameState.currentPlayer === 0 && gameState.lastDiscardPlayer !== 0 && gameState.lastDiscard"
              :visible="visible" :analysis="reactionAdvice" :loading="reactionAdviceLoading" :discarded-tile="gameState.lastDiscard"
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

    <RoundDialog v-if="menu" :mode="menu" :summary="summary" :error="warning"
      @cancel="menu = null" @confirm="confirmMenu" />
    <SettingsModal
      :show="showSettings"
      :config="aiConfig"
      :settings="appSettings"
      @close="showSettings = false"
      @save="onSaveSettings"
    />
    <BeginnerTutorial v-if="showTutorial" @close="closeTutorial" />
    <GameReview v-if="reviewMode" :growth="reviewMode === 'growth'" :latest="reviewMode === 'latest'" :history="history" :paused="!!branch" @play="playFrom"
      :saved="historySaved" @close="reviewMode = null" @practice="recordPractice" />
  </div>
</template>

<script setup lang="ts">
import { computed, ref, shallowRef, watch, onMounted, onUnmounted, nextTick } from 'vue';
import type { restoreLiveState } from '../review/live';
import type { Attempt, Choice } from '../review/decision';
import { useGame } from '../composables/useGame';
import { useShantenCache } from '../composables/useShantenCache';
import { initComputeWorker } from '../engine/compute-client';
import { canPeng, canMingGang } from '../engine/meld';
import { getTileName } from '../engine/tile';
import { visibleCounts } from '../engine/visibility';
import type { Tile } from '../engine/types';
import AIAnalysisPanel from './AIAnalysisPanel.vue';
import RoundDialog from './RoundDialog.vue';
import { useRoundSession } from '../composables/useRoundSession';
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
const emit = defineEmits<{ leave: []; retry: []; practiced: [choice: Choice] }>();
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

const play = useGame(appSettings, props.startAt ? choice => emit('practiced', choice) : undefined);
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
} = play;

const { loadCache, cacheStatus, cacheCount, cacheTotal } = useShantenCache();
const visible = computed(() => gameState.value ? visibleCounts(gameState.value) : undefined);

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
  // 当前手牌可按需计算，不依赖全量缓存准备进度。
  void initComputeWorker();
  void loadCache();
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
});

const showSettings = ref(false);
const { saved, damaged, warning, menu, active, summary, pause, goHome, abandon } =
  useRoundSession(play, !!props.startAt, computed(() => showTutorial.value || showSettings.value));
const reviewMode = ref<'history' | 'latest' | 'growth' | null>(null);
const history = ref<GameSummary[]>(props.startAt ? [] : loadGameHistory());
const historySaved = ref(true);
function recordPractice(item: GameSummary, index: number, choice: Choice, mode: Attempt['mode'] = 'blind') {
  if (!recordPracticeAttempt(item, index, { choice, mode, at: Date.now() })) historySaved.value = false;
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
let pauseListener: typeof backListener;
let unmounted = false;
onUnmounted(() => {
  unmounted = true;
  void backListener?.remove();
  void pauseListener?.remove();
});
onMounted(() => {
  if (!Capacitor.isNativePlatform()) return;
  void (async () => {
    const { App } = await import('@capacitor/app');
    const { Toast } = await import('@capacitor/toast');
    if (!props.startAt) {
      pauseListener = await App.addListener('pause', pause);
      if (unmounted) { void pauseListener.remove(); return; }
    }
    let exitArmed = false;
    let armTimer: ReturnType<typeof setTimeout> | undefined;
    backListener = await App.addListener('backButton', () => {
      if (branch.value || unmounted) return;
      if (menu.value) { menu.value = null; return; }
      if (reviewMode.value) { reviewMode.value = null; return; }
      if (showTutorial.value) { closeTutorial(); return; }
      const resultOpen = (gameState.value?.phase === 'hu' || gameState.value?.phase === 'draw_end') && !revealMode.value;
      if (aiExpanded.value && !showSettings.value && !resultOpen) {
        aiExpanded.value = false;
        return;
      }
      if (props.startAt && !showSettings.value && !revealMode.value) { emit('leave'); return; }
      if (active.value && !showSettings.value) { pause(); return; }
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

function handleStart() {
  if (gameState.value) return;
  const trimmed = seedInput.value.trim();
  const seed = trimmed ? Number(trimmed) : undefined;
  if (trimmed && (!/^\d+$/.test(trimmed) || !Number.isSafeInteger(seed) || seed! <= 0)) {
    seedError.value = '请输入大于 0 的整数种子号，或留空随机开局。';
    return;
  }
  seedError.value = '';
  if (saved.value || damaged.value) { menu.value = 'replace'; return; }
  seedInput.value = '';
  resetAI();
  void startGameAndAutoPlay(seed);
}

function confirmMenu() {
  if (menu.value === 'pause') {
    cancelAI();
    aiExpanded.value = false;
    goHome();
    return;
  }
  const replace = menu.value === 'replace';
  if (abandon() && replace) handleStart();
}

let restoringTurn = false;
function continueGame() {
  const round = saved.value;
  if (!round || gameState.value) return;
  seedInput.value = seedError.value = '';
  restoringTurn = round.game.phase === 'discard' && round.game.currentPlayer === 0;
  play.resumeRound(round);
}

function onSaveSettings(config: AIProviderConfig, settings: AppSettings) {
  aiConfig.value = config;
  appSettings.value = settings;
  saveAIConfig(config);
  saveSettings(settings);
}

function handleNewGame() {
  resetAI();
  revealMode.value = false;
  seedInput.value = '';
  void startGameAndAutoPlay();
}

function handleReplay(seed: number) {
  resetAI();
  revealMode.value = false;
  void startGameAndAutoPlay(seed, false);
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
  if (showTutorial.value || reviewMode.value || showSettings.value || menu.value || branch.value) return;
  if (e.key === 'Escape' && aiExpanded.value && !showSettings.value) {
    aiExpanded.value = false;
    return;
  }
  if (e.key === 'Escape' && !props.startAt && active.value) { e.preventDefault(); pause(); return; }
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
    // 另一页面已结算这份存档时，保留首次结算和已有的复盘练习。
    const existing = history.value.findIndex(item => item.roundId === play.roundId.value);
    if (existing >= 0) {
      history.value.unshift(...history.value.splice(existing, 1));
      return;
    }
    const summary: GameSummary = {
      roundId: play.roundId.value,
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
    // 重新进入同一手牌时不重复发起可能计费的分析。
    if (restoringTurn) { restoringTurn = false; return; }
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
  margin-block: auto;
  width: 100%;
  max-width: 100%;
  max-height: 100%;
  overflow-y: auto;
  padding: 12px 14px;
  color: var(--color-text-inverse);
  animation: fadeInUp var(--dur-slow) var(--ease-out);
}
.start-screen h1 {
  font-family: var(--font-family-display);
  font-size: 32px;
  letter-spacing: 2px;
}
.start-options { display: flex; align-items: center; justify-content: center; gap: 24px; flex-wrap: wrap; width: 100%; }
.resume-card {
  width: min(348px, 100%);
  display: grid;
  gap: 16px;
  padding: 16px 20px 20px;
  background: linear-gradient(140deg, #235038, #112f20);
  border: 1px solid #c9b77588;
  border-radius: var(--radius-lg);
  box-shadow: 0 8px 24px #05180c44;
}
.resume-heading { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.resume-heading h2 { font-size: 20px; color: var(--color-gold); }
.resume-card p { color: #e0f1df; }
.abandon { font-size: 14px; padding: 6px 12px; color: #ffcbc4; }
.has-round .seed-panel .btn { width: 100%; }
.save-warning { color: var(--color-gold); font-size: 14px; }
.pause { color: var(--color-gold); }
.seed-panel {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
}
.start-links { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.start-links .btn { padding-inline: 14px; }
.seed-label {
  color: #c2d5c7;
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
  color: #b3c7b7;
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
  .start-screen {
    gap: 14px;
    padding: 8px max(12px, env(safe-area-inset-right)) 8px max(12px, env(safe-area-inset-left));
  }
  .start-screen h1 { font-size: 27px; }
  .start-screen .btn, .seed-input { min-height: calc(44px / var(--stage-scale, 1)); padding-block: 6px; }
  .start-options { gap: 36px; flex-wrap: nowrap; }
  .start-message { max-width: 680px; }
  .resume-card { gap: 12px; padding: 12px 18px 16px; }
  .seed-panel { gap: 9px; }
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
@media (orientation: landscape) and (max-height: 560px) and (max-width: 760px) {
  .resume-card { width: 388px; }
  .resume-heading h2 { font-size: 24px; }
  .start-screen .btn, .seed-input, .resume-card p, .seed-label, .start-message { font-size: 20px; }
  .seed-panel, .seed-input { width: 310px; }
  .game-container--compact .top-bar .btn { font-size: 18px; }
}
</style>
