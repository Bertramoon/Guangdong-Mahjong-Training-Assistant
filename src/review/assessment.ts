import { createGame } from '../engine/game';
import { createRNG } from '../engine/rng';
import { calculateShanten } from '../engine/shanten';
import { getAnGangCandidates } from '../engine/meld';
import { discardRecommendation } from '../engine/compute-client';
import { tileKey } from '../engine/visibility';
import type { DiscardEvaluation } from '../engine/advisor';
import type { Tile } from '../engine/types';
import type { GameSummary } from '../storage/store';
import { gap, GROUP, handKey, metrics, type Gap } from './progress';

// 版本同时标记出题方式和评分口径。改动任一项时不能把两种口径混算。
const KEY = 'mahjong_independent_v1';
const LIMIT = 10 * GROUP;
const baseSeed = (n: number) => 10000000 + n * 10000;
export interface Result extends Gap {
  slot: number;
  seed: number;
  at: number;
  choice: number;
  key: string;
}
export interface RecordBook { count: number; rows: Result[] }
export interface Question {
  number: number;
  seed: number;
  hand: Tile[];
  ghost: Tile;
  evaluations: DiscardEvaluation[];
  key: string;
}

const hasSingleHonor = (slot: number) => slot >= 4;

// 每组五手最优 2 向听、五手 3 向听。同一题型的同分首选种数也相同。
export function profile(n: number) {
  // 题型顺序逐组打乱，刷新后仍取得原题，统计时按题型重新配对。
  const random = createRNG(Math.floor(n / GROUP) + 1);
  const order = Array.from({ length: GROUP }, (_, i) => i);
  for (let i = GROUP - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  const slot = order[n % GROUP];
  return { slot, shanten: 2 + slot % 2, ties: slot < 6 ? 1 : slot < 8 ? 2 : 3, singleHonor: hasSingleHonor(slot) };
}

export function byHandType(rows: Result[], complete: number, size: number) {
  if (!size) return [];
  return [false, true].map(single => {
    const matches = (row: Result) => hasSingleHonor(row.slot) === single;
    return {
      label: single ? '有孤张字牌' : '无孤张字牌',
      before: metrics(rows.slice(complete - size * 2, complete - size).filter(matches)),
      after: metrics(rows.slice(complete - size, complete).filter(matches)),
    };
  });
}

export async function nextQuestion(book: RecordBook, history: GameSummary[], stopped = () => false): Promise<Question | undefined> {
  const number = book.count;
  const target = profile(number);
  const used = new Set(book.rows.map(r => r.key));
  for (const game of history) {
    for (const step of game.review?.steps ?? []) if (step.hand.length === 14) used.add(handKey(step));
  }
  // 未交卷时始终从同一段种子开始查找，重开不会跳过难题。
  for (let seed = baseSeed(number); seed < baseSeed(number + 1); seed++) {
    if (stopped()) return;
    const { hands, ghostType, ghostValue } = createGame(0, seed);
    const hand = hands[0];
    const ghost = { type: ghostType, value: ghostValue, id: -1 };
    if (hand.some(t => tileKey(t) === tileKey(ghost)) || getAnGangCandidates(hand).length) continue;
    const singleHonor = hand.some(t => (t.type === 'feng' || t.type === 'jian') &&
      !hand.some(u => u !== t && tileKey(t) === tileKey(u)));
    if (singleHonor !== target.singleHonor) continue;
    const key = hand.map(tileKey).sort().join(',');
    if (used.has(key) || calculateShanten(hand, ghostType, ghostValue) !== target.shanten) continue;
    const { evaluations } = await discardRecommendation(hand, ghostType, ghostValue, 0, 14);
    const best = evaluations[0];
    if (!best) throw new Error('未能取得牌效');
    if (best.shanten !== target.shanten || evaluations.length < 10 ||
        evaluations.filter(e => e.shanten === best.shanten && e.acceptanceCount === best.acceptanceCount).length !== target.ties) continue;
    return { number, seed, hand, ghost, evaluations, key };
  }
  throw new Error('未找到可比题目');
}

export function loadBook(): RecordBook {
  const raw = localStorage.getItem(KEY);
  if (raw === null) return { count: 0, rows: [] };
  const data: RecordBook = JSON.parse(raw);
  if (!data || !Number.isSafeInteger(data.count) || data.count < 0 || baseSeed(data.count) >= 2 ** 32 ||
      !Array.isArray(data.rows) || data.rows.length !== Math.min(data.count, LIMIT + data.count % GROUP) ||
      new Set(data.rows.map(r => r.key)).size !== data.rows.length) throw new Error('记录不完整');
  data.rows.forEach((r, i) => {
    const n = data.count - data.rows.length + i;
    if (r.slot !== profile(n).slot || !Number.isSafeInteger(r.seed) || r.seed < baseSeed(n) || r.seed >= baseSeed(n + 1) ||
        !Number.isSafeInteger(r.at) || r.at <= 0 || r.at > 8640000000000000 ||
        !Number.isInteger(r.distance) || r.distance < 0 || r.distance > 8 ||
        (r.distance ? r.fewer !== null : r.fewer === null || !Number.isInteger(r.fewer) || r.fewer < 0 || r.fewer > 34)) throw new Error('记录无效');
    const hand = createGame(0, r.seed).hands[0];
    if (!hand.some(t => t.id === r.choice) || hand.map(tileKey).sort().join(',') !== r.key) throw new Error('手牌无效');
  });
  return data;
}

export function submitQuestion(question: Question, id: number): RecordBook {
  const book = loadBook();
  if (book.count !== question.number) throw new Error('这道题已提交，请重新打开测评。');
  const tile = question.hand.find(t => t.id === id);
  const picked = tile && question.evaluations.find(ev => tileKey(ev.discardTile) === tileKey(tile));
  if (!picked || book.rows.some(r => r.key === question.key)) throw new Error('无效选择或重复题目');
  const count = book.count + 1;
  const row: Result = { seed: question.seed, slot: profile(question.number).slot, key: question.key, at: Date.now(), choice: id,
    ...gap(question.evaluations[0], picked) };
  const result = { count, rows: [...book.rows, row].slice(-(LIMIT + count % GROUP)) };
  localStorage.setItem(KEY, JSON.stringify(result));
  return result;
}
