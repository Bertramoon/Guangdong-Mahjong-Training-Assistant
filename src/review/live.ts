import type { GameState, TileType } from '../engine/types';
import { createAllTiles } from '../engine/tile';
import { canPeng } from '../engine/meld';
import { validReview, type Decision } from './decision';

// The decision already contains the player's hand, meld tiles and discard pools.
export interface LiveState {
  dealer: number;
  hands: number[][];
  wall: number[];
  sources: (number | null)[][];
  discardOrder: number[];
  lastDiscard: number | null;
  lastDiscardPlayer: number;
  lastDrawSource: GameState['lastDrawSource'];
  highlighted: number[];
}

export function captureLiveState(game: GameState, dealer: number, highlighted: number[]): LiveState {
  return {
    dealer,
    hands: game.hands.slice(1).map(hand => hand.map(t => t.id)),
    wall: game.wall.map(t => t.id),
    sources: game.melds.map(row => row.map(m => m.source ?? null)),
    discardOrder: game.discardOrder.map(entry => entry.tile.id),
    lastDiscard: game.lastDiscard?.id ?? null,
    lastDiscardPlayer: game.lastDiscardPlayer,
    lastDrawSource: game.lastDrawSource,
    highlighted: [...highlighted],
  };
}

export function restoreLiveState(
  step: Decision, live: LiveState, seed: number, ghostType: TileType, ghostValue: number,
): { game: GameState; dealer: number; highlighted: number[] } | null {
  try {
    if (!live || !validReview({ version: 1, seed, steps: [step] })) return null;
    const deck = createAllTiles();
    const seat = (n: number) => Number.isInteger(n) && n >= 0 && n < 4;
    const id = (n: number) => Number.isInteger(n) && n >= 0 && n < deck.length;
    const ids = (row: unknown): row is number[] => Array.isArray(row) && row.length <= deck.length && row.every(id);
    if (!seat(live.dealer) || !['wan', 'tiao', 'tong', 'feng', 'jian'].includes(ghostType) ||
      !deck.some(t => t.type === ghostType && t.value === ghostValue) ||
      !Array.isArray(live.hands) || live.hands.length !== 3 || !live.hands.every(ids) ||
      !ids(live.wall) || !ids(live.discardOrder) || !ids(live.highlighted) ||
      new Set(live.highlighted).size !== live.highlighted.length ||
      !live.highlighted.every(n => step.hand.includes(n)) ||
      !Array.isArray(live.sources) || live.sources.length !== 4 ||
      !live.sources.every((row, p) => Array.isArray(row) && row.length === step.melds[p].length &&
        row.every(source => source === null || (seat(source) && source !== p))) ||
      (live.lastDiscard !== null && !id(live.lastDiscard)) ||
      (live.lastDiscardPlayer !== -1 && !seat(live.lastDiscardPlayer)) ||
      !['normal', 'gang_replacement'].includes(live.lastDrawSource)) return null;

    const hands = [step.hand, ...live.hands];
    const all = [...hands.flat(), ...step.melds.flat().flatMap(m => m.ids), ...step.discards.flat(), ...live.wall];
    if (all.length !== deck.length || new Set(all).size !== deck.length ||
      !hands.every((hand, p) => hand.length + 3 * step.melds[p].length ===
        (p === 0 && step.from === null ? 14 : 13))) return null;

    const owners = new Map<number, number>();
    step.discards.forEach((row, p) => row.forEach(n => owners.set(n, p)));
    if (live.discardOrder.length !== owners.size || new Set(live.discardOrder).size !== owners.size ||
      !live.discardOrder.every(n => owners.has(n))) return null;
    for (let p = 0; p < 4; p++) {
      const ordered = live.discardOrder.filter(n => owners.get(n) === p);
      if (ordered.some((n, i) => n !== step.discards[p][i])) return null;
    }
    if (live.lastDiscard !== null && (!seat(live.lastDiscardPlayer) ||
      step.discards[live.lastDiscardPlayer][step.discards[live.lastDiscardPlayer].length - 1] !== live.lastDiscard)) return null;
    if (step.from !== null && (live.lastDiscardPlayer !== step.from || live.lastDiscard === null ||
      !canPeng(step.hand.map(n => deck[n]), deck[live.lastDiscard]) ||
      live.discardOrder[live.discardOrder.length - 1] !== live.lastDiscard)) return null;

    const game: GameState = {
      hands: hands.map(row => row.map(n => deck[n])),
      melds: step.melds.map((row, p) => row.map((m, i) => ({
        type: m.type, tiles: m.ids.map(n => deck[n]),
        ...(live.sources[p][i] === null ? {} : { source: live.sources[p][i]! }),
      }))),
      discards: step.discards.map(row => row.map(n => deck[n])),
      discardOrder: live.discardOrder.map(n => ({ playerIndex: owners.get(n)!, tile: deck[n] })),
      wall: live.wall.map(n => deck[n]),
      currentPlayer: 0,
      phase: step.from === null ? 'discard' : 'reaction',
      ghostType, ghostValue, seed, turnCount: step.turn,
      history: [], winner: null,
      lastDiscard: live.lastDiscard === null ? null : deck[live.lastDiscard],
      lastDiscardPlayer: live.lastDiscardPlayer,
      lastDrawSource: live.lastDrawSource,
    };
    return { game, dealer: live.dealer, highlighted: [...live.highlighted] };
  } catch {
    return null;
  }
}
