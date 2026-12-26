import { createGame, discardPhase, drawPhase, mingGangPhase, passReaction, pengPhase } from '../engine/game';
import { createAllTiles } from '../engine/tile';
import type { GameState, Tile, TileType } from '../engine/types';

type TileSpec = [TileType, number];
const hand: TileSpec[] = [
  ['wan', 1], ['wan', 2], ['wan', 3], ['wan', 5], ['wan', 5], ['wan', 5],
  ['tiao', 1], ['tiao', 2], ['tiao', 3], ['tong', 3], ['tong', 4], ['tong', 5], ['feng', 1],
];

// Each lesson uses its own physically valid set of tiles, never the active game.
function createPractice(phase: 'discard' | 'reaction'): GameState {
  const available = createAllTiles();
  const take = ([type, value]: TileSpec): Tile => {
    const index = available.findIndex(tile => tile.type === type && tile.value === value);
    if (index < 0) throw new Error('Invalid tutorial tiles');
    return available.splice(index, 1)[0];
  };
  const playerHand = hand.map(take);
  const exampleTile = take(phase === 'discard' ? ['feng', 4] : ['wan', 5]);
  const base = createGame(0, 42);
  return {
    ...base,
    wall: available,
    hands: [phase === 'discard' ? [...playerHand, exampleTile] : playerHand, [], [], []],
    melds: [[], [], [], []],
    discards: [[], [], [], phase === 'reaction' ? [exampleTile] : []],
    discardOrder: phase === 'reaction' ? [{ playerIndex: 3, tile: exampleTile }] : [],
    currentPlayer: 0,
    phase,
    ghostType: 'tiao', ghostValue: 9,
    lastDiscard: phase === 'reaction' ? exampleTile : null,
    lastDiscardPlayer: phase === 'reaction' ? 3 : -1,
  };
}

export const createDiscardPractice = () => createPractice('discard');
export const createReactionPractice = () => createPractice('reaction');
export const practiceDiscard = (game: GameState, tile: Tile) => discardPhase(game, tile);

export function practiceReaction(game: GameState, action: 'peng' | 'mingGang' | 'pass'): GameState {
  if (action === 'peng') return pengPhase(game, 0);
  if (action === 'mingGang') return drawPhase(mingGangPhase(game, 0), 'gang_replacement');
  return passReaction(game, 0);
}
