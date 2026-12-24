<template>
  <div class="game-view">
    <div v-if="!gameState" class="start-screen">
      <h1>广东麻将训练助手</h1>
      <div class="seed-panel">
        <label class="seed-label">种子号（留空随机生成）</label>
        <input
          v-model="seedInput"
          class="seed-input"
          type="text"
          placeholder="输入种子号重播牌局"
          @keyup.enter="handleStart"
        />
        <button class="btn btn--primary btn--lg" :disabled="!initialized || starting" @click="handleStart">
          {{ starting ? '开局中…' : initialized ? '开始新游戏' : '准备中…' }}
        </button>
      </div>
    </div>

    <div v-else class="game-container" :class="{ 'game-container--compact': compact }">
      <div class="top-bar">
        <div class="top-bar-info">
          <span class="ghost-badge">鬼牌: {{ ghostName }}</span>
          <span class="seed-badge">种子: {{ gameState.seed }}</span>
        </div>
        <div class="top-bar-actions">
          <button v-if="revealMode" class="btn btn--primary btn--sm" @click="handleNewGame">再来一局</button>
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
        <InfoDrawer v-model:open="drawerOpen" v-model:expanded="aiExpanded" :expandable="compact" :tabs="drawerTabs" class="game-drawer">
          <template #ai>
            <AIAnalysisPanel v-model:draft="aiDraft" :result="aiResult" :loading="aiLoading" :error="aiError"
              :snapshot="aiSnapshot" :comparison="aiComparison" :comparison-source="aiComparisonSource" :messages="aiMessages" :pending-question="aiPendingQuestion" :failed-question="aiFailedQuestion" :error-kind="aiErrorKind" :stale="aiStale"
              :can-ask="aiCanAsk" :at-limit="aiAtLimit" :status="aiStatus"
              @analyze="() => analyzeCurrentGame()" @send="sendQuestion" @retry-question="retryQuestion" @cancel="cancelAI"
              @restart="restartAI" @settings="showSettings = true" />
          </template>
          <template #advice>
            <DiscardAdvisorVue v-if="discardAdvice" :evaluations="discardAdvice.evaluations" :current-shanten="discardAdvice.currentShanten" />
            <ReactionAdvisorVue v-else-if="reactionAdvice" :analysis="reactionAdvice" />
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
  </div>
</template>

<script setup lang="ts">
import { ref, watch, onMounted, onUnmounted } from 'vue';
import { useGame } from '../composables/useGame';
import { useShantenCache } from '../composables/useShantenCache';
import { initComputeWorker } from '../engine/compute-client';
import { hasCachedVersion } from '../engine/shanten-cache';
import { canPeng, canMingGang } from '../engine/meld';
import AIAnalysisPanel from './AIAnalysisPanel.vue';
import SettingsModal from './SettingsModal.vue';
import { useAIConversation } from '../composables/useAIConversation';
import { loadAIConfig, saveAIConfig, loadSettings, saveSettings, saveGameSummary } from '../storage/store';
import type { AIProviderConfig } from '../ai/provider';
import type { AppSettings } from '../storage/store';
import GameBoard from './GameBoard.vue';
import ActionPanel from './ActionPanel.vue';
import GameResult from './GameResult.vue';
import DiscardAdvisorVue from './DiscardAdvisor.vue';
import ReactionAdvisorVue from './ReactionAdvisor.vue';
import { Capacitor } from '@capacitor/core';
import { resolveBackAction } from '../composables/useBackButton';
import InfoDrawer from './InfoDrawer.vue';
import { useMediaQuery } from '../composables/useMediaQuery';

const appSettings = ref<AppSettings>(loadSettings());

const {
  gameState,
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
  reactionAdvice,
} = useGame(appSettings);

const { loadCache } = useShantenCache();

// 游戏就绪门控：持久化缓存存在时按钮立即亮起（hasCachedVersion 毫秒级探测），整份缓存在后台载入。
// 主线程兜底为 O(1) 缓存命中；真正开局前 handleStart 会 await gameReadyPromise 确保 Map 已填满。
// 计算常驻 worker 后台初始化，ready 前的请求自动回退主线程 O(1) 命中。
let gameReadyPromise: Promise<void> = Promise.resolve();
const initialized = ref(false);
const starting = ref(false);

onMounted(() => {
  gameReadyPromise = loadCache();
  // 持久化缓存已存在 → 立即亮起按钮；无缓存 → 仍由 gameReadyPromise 完成后置 true（显示"准备中…"直至预计算结束）。
  hasCachedVersion().then(exists => { if (exists) initialized.value = true; });
  gameReadyPromise.then(() => { initialized.value = true; });
  gameReadyPromise.then(() => initComputeWorker());
  window.addEventListener('keydown', onKeyDown);
});

onUnmounted(() => {
  window.removeEventListener('keydown', onKeyDown);
});

const showSettings = ref(false);
const revealMode = ref(false);
const aiConfig = ref<AIProviderConfig>(loadAIConfig());
const {
  result: aiResult, loading: aiLoading, error: aiError, errorKind: aiErrorKind, draft: aiDraft, pendingQuestion: aiPendingQuestion, failedQuestion: aiFailedQuestion,
  snapshot: aiSnapshot, comparison: aiComparison, comparisonSource: aiComparisonSource, messages: aiMessages,
  stale: aiStale, canAsk: aiCanAsk, atLimit: aiAtLimit, status: aiStatus,
  analyze: analyzeCurrentGame, send: sendQuestion, retryQuestion, cancel: cancelAI, restart: restartAI, reset: resetAI,
} = useAIConversation(gameState, aiConfig, reactionAdvice);

const seedInput = ref('');

// 手机横屏（矮视口）紧凑布局开关
const compact = useMediaQuery('(orientation: landscape) and (max-height: 560px)');
const drawerOpen = ref(true);
const aiExpanded = ref(false);
const drawerTabs = [
  { id: 'advice', label: '建议' },
  { id: 'ai', label: 'AI 分析' },
  { id: 'log', label: '日志' },
] as const;

// Android 返回键：关弹窗 → 退复盘 → 2 秒内双击退出（仅原生环境注册）
onMounted(() => {
  if (!Capacitor.isNativePlatform()) return;
  void (async () => {
    const { App } = await import('@capacitor/app');
    const { Toast } = await import('@capacitor/toast');
    let exitArmed = false;
    let armTimer: ReturnType<typeof setTimeout> | undefined;
    await App.addListener('backButton', () => {
      const resultOpen = (gameState.value?.phase === 'hu' || gameState.value?.phase === 'draw_end') && !revealMode.value;
      if (aiExpanded.value && !showSettings.value && !resultOpen) {
        aiExpanded.value = false;
        return;
      }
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
  })();
});

async function handleStart() {
  if (!initialized.value || starting.value) return;
  const trimmed = seedInput.value.trim();
  const seed = trimmed ? parseInt(trimmed, 10) : undefined;
  if (trimmed && (isNaN(seed!) || seed! <= 0)) {
    return;
  }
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
  if (phase === 'hu' || phase === 'draw_end') {
    saveGameSummary({
      date: new Date().toISOString(),
      winner: gameState.value?.winner ?? null,
      turns: gameState.value?.turnCount ?? 0,
      ghostType: gameState.value?.ghostType ?? 'wan',
      ghostValue: gameState.value?.ghostValue ?? 1,
    });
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
  padding: 2px 8px;
  font-size: 12px;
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
