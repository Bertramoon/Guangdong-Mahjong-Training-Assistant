import { describe, expect, it } from 'vitest';
import {
  createGame, drawPhase, discardPhase, checkReactions, passReaction,
  pengPhase, mingGangPhase, anGangPhase,
} from '../src/engine/game';
import { getAnGangCandidates } from '../src/engine/meld';
import type { GameState } from '../src/engine/types';
import { captureDecision, type Choice } from '../src/review/decision';
import { captureLiveState, restoreLiveState } from '../src/review/live';

type Sample = { game: GameState; choice: Choice; dealer: number; highlighted: number[] };

// Drive the actual engine, keeping states immediately before player decisions.
function samples(): Sample[] {
  const result: Sample[] = [];
  for (let seed = 1; seed <= 40; seed++) {
    const dealer = seed % 4;
    let game: GameState = { ...createGame(dealer, seed), phase: 'discard' };
    for (let n = 0; n < 400; n++) {
      if (game.phase === 'draw') game = drawPhase(game);
      if (game.phase !== 'discard') break;
      const player = game.currentPlayer;
      const gangs = getAnGangCandidates(game.hands[player]);
      if (gangs.length) {
        if (player === 0) {
          const tile = game.hands[0].find(t => t.type === gangs[0].type && t.value === gangs[0].value)!;
          result.push({ game, choice: { kind: 'an_gang', id: tile.id }, dealer, highlighted: [tile.id] });
        }
        game = anGangPhase(game, gangs[0].type, gangs[0].value);
      }
      const hand = game.hands[player];
      if (player === 0) {
        result.push({ game, choice: { kind: 'discard', id: hand[0].id }, dealer, highlighted: [hand[0].id] });
      }
      const after = discardPhase(game, hand[(seed + n * 7) % hand.length]);
      const reaction: GameState = { ...after, phase: 'reaction' };
      const reactors = checkReactions(reaction);
      if (player !== 0 && reactors.includes(0)) {
        const tile = reaction.lastDiscard!;
        const highlighted = reaction.hands[0].filter(t => t.type === tile.type && t.value === tile.value).map(t => t.id);
        result.push({ game: { ...reaction, currentPlayer: 0 }, choice: { kind: 'peng' }, dealer, highlighted });
        game = highlighted.length === 3
          ? drawPhase(mingGangPhase(reaction, 0), 'gang_replacement')
          : pengPhase(reaction, 0);
      } else if (reactors.length && player === 0) {
        const other = reactors[0];
        game = pengPhase(reaction, other);
      } else {
        game = player === 0 ? passReaction(reaction, 0) : after;
      }
    }
    if (result.some(s => s.game.melds.flat().some(m => m.type === 'an_gang')) &&
      result.some(s => s.game.melds[0].some(m => m.type === 'peng')) &&
      result.some(s => s.choice.kind === 'peng')) break;
  }
  return result;
}

describe('续练局面', () => {
  const all = samples();
  function roundTrip(s: Sample) {
    const step = captureDecision(s.game, s.choice, false);
    const live = captureLiveState(s.game, s.dealer, s.highlighted);
    const restored = restoreLiveState(step, JSON.parse(JSON.stringify(live)), s.game.seed, s.game.ghostType, s.game.ghostValue);
    expect(restored).not.toBeNull();
    expect(restored!.dealer).toBe(s.dealer);
    expect(restored!.highlighted).toEqual(s.highlighted);
    expect(restored!.game).toEqual({ ...s.game, history: [], winner: null });
    expect(restored!.game.hands[0]).not.toBe(s.game.hands[0]);
    expect(restored!.game.wall).not.toBe(s.game.wall);
    return { step, live };
  }

  it('还原出牌、碰牌应对、副露和暗杠后的局面', () => {
    const cases = [
      all.find(s => s.game.phase === 'discard' && s.game.lastDiscard !== null),
      all.find(s => s.choice.kind === 'peng'),
      all.find(s => s.game.phase === 'discard' && s.game.melds[0].some(m => m.type === 'peng')),
      all.find(s => s.game.lastDrawSource === 'gang_replacement' && s.game.melds.flat().some(m => m.type === 'an_gang')),
    ];
    for (const s of cases) {
      expect(s).toBeDefined();
      roundTrip(s!);
    }
  });

  it('保留明杠来源并继续补牌后的出牌', () => {
    let game: GameState = { ...createGame(1, 42), phase: 'discard' };
    // 交换实体牌，构造可由引擎执行的明杠。
    for (let id = 0; id < 4; id++) {
      const target = id === 3 ? 1 : 0;
      if (game.hands[target].some(t => t.id === id)) continue;
      const tile = [...game.hands.flat(), ...game.wall].find(t => t.id === id)!;
      const replacement = game.hands[target].find(t => t.id >= 4)!;
      const swap = (row: typeof game.wall) => row.map(t =>
        t.id === id ? replacement : t.id === replacement.id ? tile : t);
      game = { ...game, hands: game.hands.map(swap), wall: swap(game.wall) };
    }
    const tile = game.hands[1].find(t => t.id === 3)!;
    const reaction: GameState = { ...discardPhase(game, tile), phase: 'reaction', currentPlayer: 0 };
    const after = drawPhase(mingGangPhase(reaction, 0), 'gang_replacement');
    expect(after.melds[0][0].source).toBe(1);
    roundTrip({ game: after, dealer: 1, highlighted: [], choice: { kind: 'discard', id: after.hands[0][0].id } });
  });

  it('拒绝缺失、重复、错位和不合理的牌与应对信息', () => {
    const s = all.find(s => s.choice.kind === 'peng')!;
    const { step, live } = roundTrip(s);
    const restore = (value: typeof live) => restoreLiveState(step, value, s.game.seed, s.game.ghostType, s.game.ghostValue);
    expect(restore(null as unknown as typeof live)).toBeNull();
    expect(restore({ ...live, wall: [...live.wall, step.hand[0]] })).toBeNull();
    expect(restore({ ...live, hands: [[], ...live.hands.slice(1)] })).toBeNull();
    expect(restore({ ...live, dealer: 4 })).toBeNull();
    expect(restore({ ...live, sources: [] })).toBeNull();
    expect(restore({ ...live, lastDiscard: null })).toBeNull();
    expect(restore({ ...live, lastDiscardPlayer: 0 })).toBeNull();
    expect(restore({ ...live, highlighted: [136] })).toBeNull();
    expect(restore({ ...live, discardOrder: [] })).toBeNull();
  });
});
