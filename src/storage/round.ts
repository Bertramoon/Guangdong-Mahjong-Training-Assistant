import type { GameState } from '../engine/types';
import { RESERVED_HORSE_TILE_COUNT } from '../engine/game';
import { capturePosition, validReview, type Decision, type Position } from '../review/decision';
import { captureLiveState, restoreLiveState, restorePosition, type LiveState } from '../review/live';

const KEY = 'mahjong_round_v1';
const INITIAL_WALL_SIZE = 136 - (13 * 4 + 1);

// 碰、杠后的机器人只需完成出牌，不能再执行一次普通摸牌后的判断。
export interface Round {
  roundId: string;
  game: GameState;
  dealer: number;
  highlighted: number[];
  selected: number | null;
  canHu: boolean;
  followUp: 'claim' | 'added' | null;
  log: string[];
  decisions: Decision[];
  liveStates: LiveState[];
}

interface SavedRound extends Omit<Round, 'game' | 'dealer' | 'highlighted'> {
  version: 1;
  table: Position;
  live: LiveState;
  meta: Pick<GameState, 'seed' | 'ghostType' | 'ghostValue' | 'currentPlayer' | 'phase'>;
}

function encode(round: Round) {
  const { game, dealer, highlighted, selected, canHu, followUp, log, decisions, liveStates } = round;
  const { seed, ghostType, ghostValue, currentPlayer, phase } = game;
  const data: SavedRound = {
    version: 1, roundId: round.roundId, table: capturePosition(game), live: captureLiveState(game, dealer, highlighted),
    meta: { seed, ghostType, ghostValue, currentPlayer, phase },
    selected, canHu, followUp, log, decisions, liveStates,
  };
  return JSON.stringify(data);
}

function decode(data: SavedRound): Round | null {
  if (data.version !== 1 ||
      (data.roundId !== undefined && (typeof data.roundId !== 'string' || !data.roundId))) return null;
  const table = restorePosition(data.table, data.live, data.meta);
  if (!table) return null;
  const { game } = table;
  const { seed, ghostType, ghostValue, currentPlayer, phase } = game;
  const { selected, canHu, followUp, log, decisions, liveStates } = data;
  const playerDiscard = phase === 'discard' && currentPlayer === 0;
  if (game.wall.length < RESERVED_HORSE_TILE_COUNT || game.wall.length + game.turnCount !== INITIAL_WALL_SIZE ||
      (game.lastDiscard === null) !== (game.lastDiscardPlayer === -1) ||
      (selected !== null && (!playerDiscard || !data.table.hand.includes(selected))) ||
      typeof canHu !== 'boolean' || (canHu && !playerDiscard) ||
      (followUp !== null && (phase !== 'discard' || !currentPlayer ||
        !['claim', 'added'].includes(followUp) || !game.melds[currentPlayer].length)) ||
      !Array.isArray(log) || log.length > 100 || !log.every(line => typeof line === 'string') ||
      !validReview({ version: 1, seed, steps: decisions }) ||
      !Array.isArray(liveStates) || liveStates.length !== decisions.length ||
      !decisions.every((step, i) => step.turn <= game.turnCount && step.choice.kind !== 'hu' &&
        liveStates[i]?.dealer === table.dealer && restoreLiveState(step, liveStates[i], seed, ghostType, ghostValue))) {
    return null;
  }
  // 兼容首版测试包中没有编号的单局存档，各页面读取时应得到同一个编号。
  const roundId = data.roundId ?? `legacy-${seed}-${table.dealer}`;
  return { ...table, roundId, selected, canHu, followUp, log, decisions, liveStates };
}

// 只更新本页读过的存档，避免旧标签页结算或放弃时删掉另一局。
export function openRoundSlot() {
  let previous: string | null = null;
  let round: Round | null = null;
  let error = '';
  try {
    previous = localStorage.getItem(KEY);
    if (previous !== null) {
      round = decode(JSON.parse(previous));
      if (!round) error = '上局存档损坏，无法恢复。';
    }
  } catch {
    error = previous === null ? '无法读取本机存档。' : '上局存档损坏，无法恢复。';
  }
  function write(next: Round | null) {
    try {
      if (localStorage.getItem(KEY) !== previous) return '其他页面已更新存档，请刷新后再试。';
      const value = next ? encode(next) : null;
      if (value === null) localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, value);
      previous = value;
      return '';
    } catch {
      // 从未读到或写入存档时，仍允许玩家放弃仅在内存中的牌局。
      if (!next && previous === null) return '';
      return next ? '自动保存失败，请检查本机存储空间或权限。' : '未能清除上局存档，请检查存储权限。';
    }
  }
  return { round, error, damaged: previous !== null && !round, write };
}
