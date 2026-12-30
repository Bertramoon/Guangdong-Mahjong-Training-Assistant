import { canMingGang, canPeng, getAnGangCandidates, getJiaGangCandidates } from '../engine/meld';
import { createAllTiles, getTileName, tilesEqual } from '../engine/tile';
import type { GameState, Meld, MeldType, Tile } from '../engine/types';
import type { LiveState } from './live';

export type Choice =
  | { kind: 'discard' | 'an_gang' | 'jia_gang'; id: number }
  | { kind: 'peng' | 'ming_gang' | 'pass' | 'hu' };

export interface Attempt { choice: Choice; mode: 'blind' | 'live'; at: number }
export const ATTEMPT_LIMIT = 10;

// V1 uses the physical tile IDs from createAllTiles. Never serialize a GameState.
export interface Position {
  turn: number;
  hand: number[];
  melds: { type: MeldType; ids: number[] }[][];
  discards: number[][];
}
export interface Decision extends Position {
  from: number | null;
  canHu: boolean;
  choice: Choice;
  attempts: number;
  recent?: Attempt[];
}

export interface Review {
  version: 1;
  seed: number;
  steps: Decision[];
  // Optional on older reviews. The coach only receives the public Decision.
  live?: LiveState[];
}

const deck = createAllTiles();
export const tileById = (id: number) => deck[id];
const ids = (tiles: Tile[]) => tiles.map(t => t.id);

export function capturePosition(game: GameState): Position {
  return {
    turn: game.turnCount,
    hand: ids(game.hands[0]),
    melds: game.melds.map(row => row.map(m => ({ type: m.type, ids: ids(m.tiles) }))),
    discards: game.discards.map(ids),
  };
}

export function captureDecision(game: GameState, choice: Choice, canHu: boolean): Decision {
  return {
    ...capturePosition(game),
    from: game.phase === 'reaction' ? game.lastDiscardPlayer : null,
    canHu: game.phase === 'discard' && canHu,
    choice,
    attempts: 0,
  };
}

export function scenario(step: Decision) {
  const hand = step.hand.map(tileById);
  const melds: Meld[] = step.melds[0].map(m => ({ type: m.type, tiles: m.ids.map(tileById) }));
  const pool = step.from === null ? null : step.discards[step.from];
  const offered = pool ? tileById(pool[pool.length - 1]) : null;
  const options: Choice[] = [];
  if (offered) {
    options.push({ kind: 'pass' });
    if (canPeng(hand, offered)) options.push({ kind: 'peng' });
    if (canMingGang(hand, offered)) options.push({ kind: 'ming_gang' });
  } else {
    if (step.canHu) options.push({ kind: 'hu' });
    for (const t of getAnGangCandidates(hand)) {
      options.push({ kind: 'an_gang', id: hand.find(h => tilesEqual(h, { ...t, id: -1 }))!.id });
    }
    for (const t of getJiaGangCandidates(hand, melds)) {
      options.push({ kind: 'jia_gang', id: hand.find(h => tilesEqual(h, { ...t, id: -1 }))!.id });
    }
  }
  return { hand, melds, offered, options };
}

export const actionNames = {
  discard: '打', hu: '自摸胡', pass: '过牌', peng: '碰', ming_gang: '明杠', an_gang: '暗杠', jia_gang: '加杠',
};
export function describeChoice(choice: Choice) {
  return actionNames[choice.kind] + ('id' in choice ? getTileName(tileById(choice.id)) : '');
}

// 旧记录只有次数。损坏的练习答案不应让整局复盘失效。
export function validAttempts(step: Decision): Attempt[] {
  if (!Array.isArray(step.recent)) return [];
  return step.recent.slice(-Math.min(step.attempts, ATTEMPT_LIMIT)).filter(a =>
    step.attempts > 0 && a && (a.mode === 'blind' || a.mode === 'live') &&
    Number.isSafeInteger(a.at) && a.at > 0 && a.at <= 8640000000000000 &&
    validDecision({ ...step, choice: a.choice }));
}

function validIds(row: unknown): row is number[] {
  return Array.isArray(row) && row.length <= deck.length &&
    row.every(id => Number.isInteger(id) && id >= 0 && id < deck.length);
}

export function validPosition(step: Position): boolean {
  if (!step || !Number.isSafeInteger(step.turn) || step.turn < 0 ||
    !validIds(step.hand) ||
    !Array.isArray(step.discards) || step.discards.length !== 4 || !step.discards.every(validIds) ||
    !Array.isArray(step.melds) || step.melds.length !== 4 ||
    !step.melds.every(row => Array.isArray(row) && row.length <= 4 && row.every(m =>
      m && ['peng', 'an_gang', 'jia_gang', 'ming_gang'].includes(m.type) && validIds(m.ids) &&
      m.ids.length === (m.type === 'peng' ? 3 : 4) &&
      m.ids.every((id: number) => tilesEqual(deck[id], deck[m.ids[0]]))))) return false;
  const visible = [...step.hand, ...step.discards.flat(), ...step.melds.flat().flatMap(m => m.ids)];
  return new Set(visible).size === visible.length;
}

function validDecision(step: Decision): boolean {
  if (!validPosition(step) || !Number.isSafeInteger(step.attempts) || step.attempts < 0 ||
    typeof step.canHu !== 'boolean' || !step.choice || typeof step.choice !== 'object') return false;
  if (step.from !== null && (![1, 2, 3].includes(step.from) || !step.discards[step.from].length || step.canHu)) return false;
  if (step.hand.length + 3 * step.melds[0].length !== (step.from === null ? 14 : 13)) return false;
  const { choice } = step;
  if (choice.kind === 'discard') return step.from === null && step.hand.includes(choice.id);
  const { offered, hand, options } = scenario(step);
  if (offered && !canPeng(hand, offered)) return false;
  return options.some(o => o.kind === choice.kind && ('id' in o
    ? 'id' in choice && choice.id === o.id : !('id' in choice)));
}

export function validReview(review: Review): boolean {
  return review?.version === 1 && Number.isSafeInteger(review.seed) && review.seed > 0 &&
    Array.isArray(review.steps) && review.steps.length <= 256 && review.steps.every(validDecision);
}
