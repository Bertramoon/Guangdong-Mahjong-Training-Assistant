import { ref, computed, watch, getCurrentScope, onScopeDispose } from 'vue';
import type { Ref } from 'vue';
import type { GameState, Tile, TileType } from '../engine/types';
import type { AppSettings } from '../storage/store';
import {
  createGame, drawPhase, discardPhase,
  pengPhase, mingGangPhase, jiaGangPhase, anGangPhase,
  checkReactions, passReaction, nextPlayerAfter,
  RESERVED_HORSE_TILE_COUNT,
} from '../engine/game';
import { isSelfHu } from '../engine/hu';
import { getTileName } from '../engine/tile';
import { canJiaGang, getJiaGangCandidates, canAnGang, getAnGangCandidates, canPeng, canMingGang } from '../engine/meld';
import { robotDiscard, robotShouldPeng, robotShouldMingGang, robotShouldJiaGang } from '../robot/robot';
import { shouldPlaySmart } from '../robot/difficulty';
import type { DiscardRecommendation, ReactionAnalysis } from '../engine/advisor';
import { discardRecommendation, reactionAnalysis } from '../engine/compute-client';
import { calculateFan, type FanContext, type FanResult } from '../engine/scoring';
import { computeSettlement, type Settlement } from '../engine/settlement';
import { captureDecision, type Choice, type Decision } from '../review/decision';
import { captureLiveState, type LiveState } from '../review/live';

export function useGame(settings: Ref<AppSettings>, onPracticeChoice?: (choice: Choice) => void) {
  const gameState = ref<GameState | null>(null);
  const selectedTile = ref<Tile | null>(null);
  const gameLog = ref<string[]>([]);
  const isProcessing = ref(false);
  const dealerIndex = ref(0);
  const decisions: Decision[] = [];
  const liveStates: LiveState[] = [];
  let practiced = false;
  let disposed = false;
  // 人类操作或重新开局后，旧回合的定时器和异步计算不能再写回牌桌。
  let turnId = 0;
  function beginTurn() {
    isProcessing.value = false;
    return ++turnId;
  }
  const expired = (id: number) => disposed || id !== turnId;
  if (getCurrentScope()) onScopeDispose(() => { disposed = true; });

  const canHuNow = ref(false);
  const canJiaGangNow = ref(false);
  const canAnGangNow = ref(false);
  const jiaGangOptions = ref<{ type: TileType; value: number }[]>([]);
  const anGangOptions = ref<{ type: TileType; value: number }[]>([]);
  const highlightedTileIds = ref<number[]>([]);
  const lastHuResult = ref<FanResult | null>(null);

  function record(game: GameState, choice: Choice) {
    if (onPracticeChoice) {
      if (!practiced) onPracticeChoice(choice);
      practiced = true;
      return;
    }
    decisions.push(captureDecision(game, choice, canHuNow.value));
    liveStates.push(captureLiveState(game, dealerIndex.value, highlightedTileIds.value));
  }

  /** A fresh practice table starts at a decision, without dealing or drawing. */
  function startPractice(state: GameState, dealer: number, highlighted: number[], canHu: boolean) {
    beginTurn();
    dealerIndex.value = dealer;
    gameState.value = state;
    highlightedTileIds.value = [...highlighted];
    updateActions(state, canHu);
    addLog('实战续练 · 从原局决策前开始，后续出牌可能不同。');
    if (state.phase === 'reaction' && state.lastDiscard) {
      addLog(`机器人${state.lastDiscardPlayer}打出: ${getTileName(state.lastDiscard)}`);
    }
  }

  // 出牌建议：在 Web Worker 中计算（非阻塞）。用 token 丢弃过期的异步结果。
  const discardAdvice = ref<DiscardRecommendation | null>(null);
  const discardAdviceLoading = ref(false);
  const discardAdviceError = ref(false);
  let discardAdviceToken = 0;
  watch(
    () => {
      const game = gameState.value;
      if (!game || game.currentPlayer !== 0 || game.phase !== 'discard') return null;
      const hand = game.hands[0];
      if (hand.length < 2) return null;
      return { hand: [...hand], ghostType: game.ghostType, ghostValue: game.ghostValue, meldCount: game.melds[0].length };
    },
    async (params) => {
      const token = ++discardAdviceToken;
      discardAdvice.value = null;
      discardAdviceError.value = false;
      discardAdviceLoading.value = !!params;
      if (!params) return;
      try {
        const result = await discardRecommendation(params.hand, params.ghostType, params.ghostValue, params.meldCount, 14);
        if (token === discardAdviceToken) discardAdvice.value = result;
      } catch {
        if (token === discardAdviceToken) discardAdviceError.value = true;
      } finally {
        if (token === discardAdviceToken) discardAdviceLoading.value = false;
      }
    },
    { immediate: true },
  );

  // 反应分析：在 Web Worker 中计算（非阻塞）。用 token 丢弃过期的异步结果。
  const reactionAdvice = ref<ReactionAnalysis | null>(null);
  const reactionAdviceLoading = ref(false);
  let reactionAdviceToken = 0;
  watch(
    () => {
      const game = gameState.value;
      // 仅当别人出牌、轮到玩家反应时才计算（玩家自己刚出牌后 lastDiscardPlayer===0，无需计算）
      if (!game || game.phase !== 'reaction' || game.currentPlayer !== 0 || game.lastDiscardPlayer === 0 || !game.lastDiscard) return null;
      const hand = game.hands[0];
      const tile = game.lastDiscard;
      return {
        hand: [...hand], tile,
        ghostType: game.ghostType, ghostValue: game.ghostValue, meldCount: game.melds[0].length,
        peng: canPeng(hand, tile), mingGang: canMingGang(hand, tile),
      };
    },
    async (params) => {
      const token = ++reactionAdviceToken;
      reactionAdvice.value = null;
      reactionAdviceLoading.value = !!params;
      if (!params) return;
      try {
        const result = await reactionAnalysis(
          params.hand, params.tile, params.ghostType, params.ghostValue, params.meldCount,
          { peng: params.peng, mingGang: params.mingGang },
        );
        if (token === reactionAdviceToken) reactionAdvice.value = result;
      } catch {
        if (token === reactionAdviceToken) reactionAdvice.value = null;
      } finally {
        if (token === reactionAdviceToken) reactionAdviceLoading.value = false;
      }
    },
    { immediate: true },
  );

  const currentPlayerName = computed(() => {
    if (!gameState.value) return '';
    const p = gameState.value.currentPlayer;
    return p === 0 ? '你' : `机器人${p}`;
  });

  const playerHand = computed(() => {
    if (!gameState.value) return [];
    return gameState.value.hands[0];
  });

  const playerMelds = computed(() => {
    if (!gameState.value) return [];
    return gameState.value.melds[0];
  });

  const playerDiscards = computed(() => {
    if (!gameState.value) return [];
    return gameState.value.discards[0];
  });

  const matchedTileIds = computed(() => {
    if (!selectedTile.value || !gameState.value) return [];
    const { type, value } = selectedTile.value;
    const ids: number[] = [];
    for (const player of gameState.value.discards) {
      for (const t of player) {
        if (t.type === type && t.value === value) ids.push(t.id);
      }
    }
    for (const player of gameState.value.melds) {
      for (const meld of player) {
        for (const t of meld.tiles) {
          if (t.type === type && t.value === value) ids.push(t.id);
        }
      }
    }
    return ids;
  });

  const ghostName = computed(() => {
    if (!gameState.value) return '';
    return getTileName({
      type: gameState.value.ghostType,
      value: gameState.value.ghostValue,
      id: -1,
    });
  });

  const settlement = computed<Settlement | null>(() => {
    const game = gameState.value;
    if (!game || (game.phase !== 'hu' && game.phase !== 'draw_end')) return null;
    return computeSettlement({
      winner: game.winner,
      melds: game.melds,
      hands: game.hands,
      huResult: lastHuResult.value,
      dealerIndex: dealerIndex.value,
      reserveTiles: game.wall.slice(0, RESERVED_HORSE_TILE_COUNT),
      ghostType: game.ghostType,
      ghostValue: game.ghostValue,
    });
  });

  function addLog(msg: string) {
    gameLog.value.push(msg);
    if (gameLog.value.length > 100) gameLog.value.shift();
  }

  function updateActions(game: GameState, checkHu: boolean = true) {
    if (game.currentPlayer !== 0 || game.phase !== 'discard') {
      canHuNow.value = false;
      canJiaGangNow.value = false;
      canAnGangNow.value = false;
      jiaGangOptions.value = [];
      anGangOptions.value = [];
      return;
    }
    canHuNow.value = checkHu && isSelfHu(game.hands[0], game.ghostType, game.ghostValue);
    anGangOptions.value = getAnGangCandidates(game.hands[0]);
    canAnGangNow.value = anGangOptions.value.length > 0;
    jiaGangOptions.value = getJiaGangCandidates(game.hands[0], game.melds[0]);
    canJiaGangNow.value = jiaGangOptions.value.length > 0;
  }

  function startNewGame(seed?: number, advanceDealer: boolean = true) {
    beginTurn();
    const previous = gameState.value;
    if (advanceDealer && previous?.phase === 'hu' && previous.winner !== null && previous.winner >= 0) {
      dealerIndex.value = previous.winner;
    }
    let game = createGame(dealerIndex.value, seed);
    decisions.length = 0;
    liveStates.length = 0;
    // 庄家已有14张牌（初始发牌时已多摸一张），直接进入出牌阶段
    if (game.hands[game.currentPlayer].length === 14) {
      game = { ...game, phase: 'discard' as const };
    }
    gameState.value = game;
    selectedTile.value = null;
    gameLog.value = [];
    canHuNow.value = false;
    canJiaGangNow.value = false;
    canAnGangNow.value = false;
    jiaGangOptions.value = [];
    anGangOptions.value = [];
    highlightedTileIds.value = [];
    lastHuResult.value = null;
    addLog(`新游戏开始！鬼牌: ${getTileName({ type: game.ghostType, value: game.ghostValue, id: -1 })}`);
    addLog(`种子号: ${game.seed}`);

    updateActions(game);
  }

  function selectTile(tile: Tile) {
    if (!gameState.value || gameState.value.currentPlayer !== 0) return;
    if (gameState.value.phase !== 'discard') return;
    if (!gameState.value.hands[0].some(t => t.id === tile.id)) return;
    if (selectedTile.value?.id === tile.id) {
      selectedTile.value = null;
    } else {
      selectedTile.value = tile;
    }
  }

  function playerDiscard() {
    const game = gameState.value;
    if (!game || !selectedTile.value) return;
    if (game.currentPlayer !== 0 || game.phase !== 'discard') return;

    const tile = selectedTile.value;
    const next = discardPhase(game, tile);
    record(game, { kind: 'discard', id: tile.id });
    const id = beginTurn();
    updateActions(next);
    addLog(`你打出: ${getTileName(tile)}`);
    gameState.value = next;
    selectedTile.value = null;
    highlightedTileIds.value = [];

    // After player discards, robots may react.
    // 用 setTimeout 延后到下一事件循环，让浏览器先把玩家的出牌渲染出来，
    // 否则机器人回合同步逻辑会在渲染前执行，造成点击后卡顿。
    if (next.phase === 'reaction') {
      setTimeout(() => {
        if (expired(id)) return;
        handleRobotReactions(next, id)
          .then(() => autoPlayUntilPlayer(id))
          .catch(err => console.error('robot reactions error', err));
      }, 0);
    }
  }

  function playerPeng() {
    const game = gameState.value;
    if (!game || !game.lastDiscard || game.phase !== 'reaction' || game.lastDiscardPlayer === 0 ||
        game.currentPlayer !== 0 || !canPeng(game.hands[0], game.lastDiscard)) return;
    beginTurn();
    const next = pengPhase(game, 0);
    record(game, { kind: 'peng' });
    highlightedTileIds.value = [];
    addLog(`你碰了: ${getTileName(game.lastDiscard)}`);
    gameState.value = next;
    updateActions(next, false);
  }

  function playerMingGang() {
    const game = gameState.value;
    if (!game || !game.lastDiscard || game.phase !== 'reaction' || game.lastDiscardPlayer === 0 ||
        game.currentPlayer !== 0 || !canMingGang(game.hands[0], game.lastDiscard)) return;
    beginTurn();
    const afterGang = mingGangPhase(game, 0);
    record(game, { kind: 'ming_gang' });
    addLog(`你明杠了: ${getTileName(game.lastDiscard)}`);
    // Gang: draw replacement tile then enter discard phase
    if (afterGang.phase === 'draw') {
      const oldIds = new Set(afterGang.hands[0].map(t => t.id));
      const afterDraw = drawPhase(afterGang, 'gang_replacement');
      const newTile = afterDraw.hands[0].find(t => !oldIds.has(t.id));
      highlightedTileIds.value = newTile ? [newTile.id] : [];
      if (newTile) addLog('你摸牌');
      gameState.value = afterDraw;
      updateActions(afterDraw);
    } else {
      gameState.value = afterGang;
    }
  }

  function playerJiaGang(type: TileType, value: number) {
    const game = gameState.value;
    if (!game || game.currentPlayer !== 0 || game.phase !== 'discard' ||
        !jiaGangOptions.value.some(t => t.type === type && t.value === value)) return;
    beginTurn();
    const next = jiaGangPhase(game, type, value);
    const tile = game.hands[0].find(t => t.type === type && t.value === value)!;
    record(game, { kind: 'jia_gang', id: tile.id });
    highlightedTileIds.value = next.hands[0].filter(t => !game.hands[0].some(old => old.id === t.id)).map(t => t.id);
    selectedTile.value = null;
    addLog(`你加杠了: ${getTileName({ type, value, id: -1 })}`);
    gameState.value = next;
    updateActions(next);
  }

  function playerAnGang(type: TileType, value: number) {
    const game = gameState.value;
    if (!game || game.currentPlayer !== 0 || game.phase !== 'discard' ||
        !anGangOptions.value.some(t => t.type === type && t.value === value)) return;
    beginTurn();
    const oldIds = new Set(game.hands[0].map(t => t.id));
    const next = anGangPhase(game, type, value);
    const tile = game.hands[0].find(t => t.type === type && t.value === value)!;
    record(game, { kind: 'an_gang', id: tile.id });
    selectedTile.value = null;
    addLog(`你暗杠了: ${getTileName({ type, value, id: -1 })}`);
    const newTile = next.hands[0].find(t => !oldIds.has(t.id));
    highlightedTileIds.value = newTile ? [newTile.id] : [];
    gameState.value = next;
    updateActions(next);
  }

  function playerPass() {
    const game = gameState.value;
    if (!game || game.phase !== 'reaction' || game.currentPlayer !== 0 || game.lastDiscardPlayer === 0) return;
    const next = passReaction(game, 0);
    record(game, { kind: 'pass' });
    addLog('你选择过牌');
    gameState.value = next;
    highlightedTileIds.value = [];

    autoPlayUntilPlayer(beginTurn()).catch(err => console.error('autoplay error', err));
  }

  /** 胡牌计分上下文：杠上开花 + 天胡/地胡（纯推倒胡大小胡体系）。 */
  function huContext(game: GameState, winner: number): FanContext {
    const meldsEmpty = game.melds.every(m => m.length === 0);
    const noDiscards = game.discards.every(d => d.length === 0);
    return {
      isKongBlossom: game.lastDrawSource === 'gang_replacement',
      isHeavenlyHu: winner === dealerIndex.value && noDiscards && meldsEmpty,
      isEarthlyHu: winner !== dealerIndex.value && meldsEmpty && game.discards.every(d => d.length <= 1),
    };
  }

  function playerHu() {
    const game = gameState.value;
    if (!game || game.currentPlayer !== 0 || game.phase !== 'discard' || !canHuNow.value ||
        !isSelfHu(game.hands[0], game.ghostType, game.ghostValue)) return;
    beginTurn();
    lastHuResult.value = calculateFan(
      game.hands[0],
      game.melds[0],
      game.ghostType,
      game.ghostValue,
      huContext(game, 0),
    );
    const next = { ...game, phase: 'hu' as const, winner: 0 };
    record(game, { kind: 'hu' });
    updateActions(next);
    selectedTile.value = null;
    addLog('你胡了！');
    gameState.value = next;
  }

  function delay(ms: number): Promise<void> {
    return new Promise(r => setTimeout(r, ms));
  }

  /** 机器人出牌：按 robotDifficulty 概率掷骰，决定本回合走智能(worker)还是启发式。
   *  注意：smart 分支沿用既有 meldCount=0 约定（保持原行为，未修正副露计数）。 */
  async function chooseRobotDiscard(
    hand: Tile[],
    ghostType: TileType,
    ghostValue: number,
    rollRng: () => number = Math.random,
  ): Promise<Tile> {
    if (shouldPlaySmart(settings.value.robotDifficulty, rollRng)) {
      try {
        const rec = await discardRecommendation(hand, ghostType, ghostValue, 0);
        if (rec.evaluations.length > 0) return rec.evaluations[0].discardTile;
      } catch {
        // worker 不可用时降级到启发式
      }
    }
    return robotDiscard(hand, ghostType, ghostValue, Math.random, false);
  }

  async function handleRobotReactions(game: GameState, id: number): Promise<void> {
    if (!game.lastDiscard) return;
    const discardPlayer = game.lastDiscardPlayer;

    // Check robots in counter-clockwise order: after player 0 (South) → East(3), North(2), West(1)
    for (const i of [3, 2, 1]) {
      if (i === discardPlayer) continue;
      const hand = game.hands[i];

      // Check mingGang first (higher priority)
      if (robotShouldMingGang(hand, game.lastDiscard)) {
        const afterGang = mingGangPhase(game, i);
        addLog(`机器人${i}明杠了: ${getTileName(game.lastDiscard)}`);
        gameState.value = afterGang;
        // Gang: draw then discard
        if (afterGang.phase === 'draw') {
          const afterDraw = drawPhase(afterGang, 'gang_replacement');
          gameState.value = afterDraw;
          if (afterDraw.phase === 'discard') {
            const tile = await chooseRobotDiscard(afterDraw.hands[i], afterDraw.ghostType, afterDraw.ghostValue);
            if (expired(id)) return;
            const afterDiscard = discardPhase(afterDraw, tile);
            addLog(`机器人${i}打出: ${getTileName(tile)}`);
            // 机器人杠后续打的牌，玩家可能能碰/杠（与 executeRobotTurn 的延续路径一致）
            if (canPeng(afterDiscard.hands[0], tile) || canMingGang(afterDiscard.hands[0], tile)) {
              gameState.value = { ...afterDiscard, phase: 'reaction', currentPlayer: 0 };
              highlightedTileIds.value = afterDiscard.hands[0]
                .filter(t => t.type === tile.type && t.value === tile.value)
                .map(t => t.id);
              return;
            }
            gameState.value = afterDiscard;
          }
        }
        return;
      }

      // Then check peng
      if (robotShouldPeng(hand, game.lastDiscard)) {
        const afterPeng = pengPhase(game, i);
        addLog(`机器人${i}碰了: ${getTileName(game.lastDiscard)}`);
        gameState.value = afterPeng;
        // Peng: must discard
        if (afterPeng.phase === 'discard') {
          const tile = await chooseRobotDiscard(afterPeng.hands[i], afterPeng.ghostType, afterPeng.ghostValue);
          if (expired(id)) return;
          const afterDiscard = discardPhase(afterPeng, tile);
          addLog(`机器人${i}打出: ${getTileName(tile)}`);
          // 机器人碰后续打的牌，玩家可能能碰/杠（与 executeRobotTurn 的延续路径一致）
          if (canPeng(afterDiscard.hands[0], tile) || canMingGang(afterDiscard.hands[0], tile)) {
            gameState.value = { ...afterDiscard, phase: 'reaction', currentPlayer: 0 };
            highlightedTileIds.value = afterDiscard.hands[0]
              .filter(t => t.type === tile.type && t.value === tile.value)
              .map(t => t.id);
            return;
          }
          gameState.value = afterDiscard;
        }
        return;
      }
    }

    // No robot reacts - pass for everyone (advance to next player's draw phase)
    const next = passReaction(gameState.value!, 0);
    gameState.value = next;
  }

  async function executeRobotTurn(id: number): Promise<void> {
    const game = gameState.value;
    if (!game || game.currentPlayer === 0 || game.phase === 'draw_end' || game.phase === 'hu' || isProcessing.value) return;

    isProcessing.value = true;
    const player = game.currentPlayer;

    try {
      const afterDraw = game.phase === 'draw' ? drawPhase(game) : game;
      if (game.phase === 'draw') {
        gameState.value = afterDraw;
        if (afterDraw.phase === 'draw_end') return;
        addLog(`机器人${player}摸牌`);
      }
      // Robot self-draw hu check
      if (settings.value.robotCanHu) {
        const robotHand = afterDraw.hands[player];
        if (isSelfHu(robotHand, afterDraw.ghostType, afterDraw.ghostValue)) {
          addLog(`机器人${player}自摸胡牌！`);
          lastHuResult.value = calculateFan(
            robotHand,
            afterDraw.melds[player],
            afterDraw.ghostType,
            afterDraw.ghostValue,
            huContext(afterDraw, player),
          );
          gameState.value = { ...afterDraw, phase: 'hu' as const, winner: player };
          return;
        }
      }
      await delay(500);

      if (expired(id) || afterDraw.phase === 'draw_end' || afterDraw.phase === 'hu') return;

      // Check jiaGang
      if (robotShouldJiaGang(afterDraw.hands[player], afterDraw.melds[player])) {
        const candidates = getJiaGangCandidates(afterDraw.hands[player], afterDraw.melds[player]);
        if (candidates.length > 0) {
          const { type, value } = candidates[0];
          const afterJiaGang = jiaGangPhase(afterDraw, type, value);
          addLog(`机器人${player}加杠: ${getTileName({ type, value, id: -1 })}`);
          gameState.value = afterJiaGang;
          await delay(500);
          if (expired(id)) return;
          // Must discard after jiaGang
          if (afterJiaGang.phase === 'discard') {
            const tile = await chooseRobotDiscard(afterJiaGang.hands[player], afterJiaGang.ghostType, afterJiaGang.ghostValue);
            if (expired(id)) return;
            const afterDiscard = discardPhase(afterJiaGang, tile);
            addLog(`机器人${player}打出: ${getTileName(tile)}`);
            gameState.value = afterDiscard;
          }
          return;
        }
      }

      // Normal discard
      const tile = await chooseRobotDiscard(afterDraw.hands[player], afterDraw.ghostType, afterDraw.ghostValue);
      if (expired(id)) return;
      const afterDiscard = discardPhase(afterDraw, tile);
      addLog(`机器人${player}打出: ${getTileName(tile)}`);

      // Check if human player can react to this discard
      if (canPeng(afterDiscard.hands[0], tile) || canMingGang(afterDiscard.hands[0], tile)) {
        gameState.value = { ...afterDiscard, phase: 'reaction', currentPlayer: 0 };
        highlightedTileIds.value = afterDiscard.hands[0]
          .filter(t => t.type === tile.type && t.value === tile.value)
          .map(t => t.id);
        return; // Stop auto-play, wait for human decision
      }

      // Check if other robots can react (in counter-clockwise order, skipping human)
      let g: GameState = afterDiscard;
      const robotReactionOrder = [3, 2, 1].map(d => (player + d) % 4).filter(i => i !== 0);
      for (const i of robotReactionOrder) {
        if (i === player) continue;
        if (robotShouldMingGang(g.hands[i], tile)) {
          g = mingGangPhase(g, i);
          addLog(`机器人${i}明杠了: ${getTileName(tile)}`);
          gameState.value = g;
          if (g.phase === 'draw') {
            const rd = drawPhase(g, 'gang_replacement');
            gameState.value = rd;
            if (rd.phase === 'discard') {
              const rdTile = await chooseRobotDiscard(rd.hands[i], rd.ghostType, rd.ghostValue);
              if (expired(id)) return;
              g = discardPhase(rd, rdTile);
              addLog(`机器人${i}打出: ${getTileName(rdTile)}`);
              gameState.value = g;
              // Check if human can react to gang player's discard
              if (canPeng(g.hands[0], rdTile) || canMingGang(g.hands[0], rdTile)) {
                gameState.value = { ...g, phase: 'reaction', currentPlayer: 0 };
                highlightedTileIds.value = g.hands[0]
                  .filter(t => t.type === rdTile.type && t.value === rdTile.value)
                  .map(t => t.id);
                return;
              }
            }
          }
          return;
        }
        if (robotShouldPeng(g.hands[i], tile)) {
          g = pengPhase(g, i);
          addLog(`机器人${i}碰了: ${getTileName(tile)}`);
          gameState.value = g;
          if (g.phase === 'discard') {
            const rdTile = await chooseRobotDiscard(g.hands[i], g.ghostType, g.ghostValue);
            if (expired(id)) return;
            g = discardPhase(g, rdTile);
            addLog(`机器人${i}打出: ${getTileName(rdTile)}`);
            gameState.value = g;
            // Check if human can react to peng player's discard
            if (canPeng(g.hands[0], rdTile) || canMingGang(g.hands[0], rdTile)) {
              gameState.value = { ...g, phase: 'reaction', currentPlayer: 0 };
              highlightedTileIds.value = g.hands[0]
                .filter(t => t.type === rdTile.type && t.value === rdTile.value)
                .map(t => t.id);
              return;
            }
          }
          return;
        }
      }

      // No reactions
      gameState.value = afterDiscard;
      await delay(300);
    } finally {
      if (!expired(id)) isProcessing.value = false;
    }
  }

  async function autoPlayUntilPlayer(id: number): Promise<void> {
    while (
      !expired(id) &&
      gameState.value &&
      gameState.value.currentPlayer !== 0 &&
      gameState.value.phase !== 'draw_end' &&
      gameState.value.phase !== 'hu' &&
      gameState.value.phase !== 'reaction'
    ) {
      await executeRobotTurn(id);
      if (expired(id)) return;
      await delay(300);
    }
    if (expired(id)) return;
    if (gameState.value && gameState.value.currentPlayer === 0 && gameState.value.phase === 'draw') {
      const oldIds = new Set(gameState.value.hands[0].map(t => t.id));
      const next = drawPhase(gameState.value);
      const newTile = next.hands[0].find(t => !oldIds.has(t.id));
      highlightedTileIds.value = newTile ? [newTile.id] : [];
      if (newTile) addLog('你摸牌');
      gameState.value = next;
    }
    if (gameState.value) {
      updateActions(gameState.value);
    }
  }

  async function startGameAndAutoPlay(seed?: number, advanceDealer: boolean = true): Promise<void> {
    startNewGame(seed, advanceDealer);
    const id = turnId;
    await delay(300);
    await autoPlayUntilPlayer(id);
  }

  return {
    gameState,
    decisions,
    liveStates,
    startPractice,
    selectedTile,
    gameLog,
    isProcessing,
    canHuNow,
    canJiaGangNow,
    canAnGangNow,
    jiaGangOptions,
    anGangOptions,
    highlightedTileIds,
    lastHuResult,
    settlement,
    dealerIndex,
    matchedTileIds,
    currentPlayerName,
    playerHand,
    playerMelds,
    playerDiscards,
    ghostName,
    startNewGame,
    startGameAndAutoPlay,
    selectTile,
    playerDiscard,
    playerPeng,
    playerMingGang,
    playerJiaGang,
    playerAnGang,
    playerPass,
    playerHu,
    addLog,
    discardAdvice,
    discardAdviceLoading,
    discardAdviceError,
    reactionAdvice,
    reactionAdviceLoading,
  };
}
