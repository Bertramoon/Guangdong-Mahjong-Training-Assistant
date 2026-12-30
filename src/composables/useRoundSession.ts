import { computed, onMounted, onUnmounted, ref, shallowRef, watch, type Ref } from 'vue';
import { getTileName } from '../engine/tile';
import type { GameState } from '../engine/types';
import { openRoundSlot } from '../storage/round';
import type { useGame } from './useGame';

function status(game: GameState) {
  if (game.phase === 'reaction') {
    return game.lastDiscardPlayer === 0 ? '等待对手应答' : '等你应答' + getTileName(game.lastDiscard!);
  }
  if (game.currentPlayer) return '机器人' + game.currentPlayer + '行动中';
  return game.phase === 'draw' ? '轮到你摸牌' : '轮到你出牌';
}

export function useRoundSession(
  table: ReturnType<typeof useGame>, practice: boolean, covered: Ref<boolean>,
) {
  const { gameState, selectedTile, snapshot, setPaused } = table;
  const slot = practice ? null : openRoundSlot();
  const saved = shallowRef(slot?.round ?? null);
  const damaged = ref(slot?.damaged ?? false);
  const warning = ref(slot?.error ?? '');
  const menu = ref<'pause' | 'replace' | 'abandon' | null>(null);
  const active = computed(() => {
    const game = gameState.value;
    return !!game && game.phase !== 'hu' && game.phase !== 'draw_end';
  });
  const summary = computed(() => {
    const game = gameState.value ?? saved.value?.game;
    if (!game) return '';
    const ghost = getTileName({ id: -1, type: game.ghostType, value: game.ghostValue });
    return (game.turnCount ? '第 ' + game.turnCount + ' 轮' : '开局') + ' · 鬼牌 ' + ghost + ' · ' + status(game);
  });

  function save() {
    if (!slot || !active.value) return;
    saved.value = snapshot();
    warning.value = slot.write(saved.value);
  }

  // 同一操作内合并牌面、选牌、高亮和复盘记录的变化，在下一次渲染前写入。
  if (slot) watch([gameState, selectedTile], ([game]) => {
    if (!game) return;
    if (active.value) save();
    else {
      saved.value = null;
      warning.value = slot.write(null);
    }
  });

  function pause() {
    if (active.value && !covered.value && !practice && !menu.value) {
      menu.value = 'pause';
      save();
    }
  }
  function onVisibility() {
    if (document.hidden) pause();
  }
  onMounted(() => {
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', pause);
  });
  onUnmounted(() => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', pause);
  });
  watch(() => covered.value || menu.value === 'pause', blocked => {
    if (active.value) setPaused(blocked);
  }, { flush: 'sync' });

  function goHome() {
    save();
    table.leaveTable();
    menu.value = null;
  }

  function abandon() {
    if (!slot) return false;
    warning.value = slot.write(null);
    menu.value = null;
    if (warning.value) return false;
    saved.value = null;
    damaged.value = false;
    return true;
  }

  return { saved, damaged, warning, menu, active, summary, pause, goHome, abandon };
}
