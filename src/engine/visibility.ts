import type { GameState, Tile } from './types';
import { getTileName } from './tile';

type Kind = Pick<Tile, 'type' | 'value'>;
export type Visible = ReadonlyMap<string, number>;
export type UnseenTile = Kind & { unseen: number };
export const tileKey = (t: Kind) => `${t.type}-${t.value}`;

// 一次决策的可见牌。打出、碰或杠只改变牌的位置，不会让已知的牌重新变成未见牌。
export function visibleCounts(game: Pick<GameState, 'hands' | 'melds' | 'discards'>, seat = 0): Visible {
  const counts = new Map<string, number>();
  const add = (t: Tile, n = 1) => counts.set(tileKey(t), (counts.get(tileKey(t)) ?? 0) + n);
  for (const t of game.hands[seat]) add(t);
  for (const row of game.discards) for (const t of row) add(t);
  game.melds.forEach((row, player) => {
    for (const m of row) {
      // 对手暗杠只读取亮出的牌面，同种四张均可确定。
      if (player !== seat && m.type === 'an_gang') {
        if (m.tiles.length === 4) add(m.tiles[1], 4);
      } else for (const t of m.tiles) add(t);
    }
  });
  return counts;
}

export const unseen = (visible: Visible, t: Kind) => Math.max(0, 4 - (visible.get(tileKey(t)) ?? 0));
export function remaining(visible: Visible, tiles: Kind[]): UnseenTile[] {
  return tiles.map(({ type, value }) => ({ type, value, unseen: unseen(visible, { type, value }) }));
}

export function summarize(items: UnseenTile[]) {
  const exhausted = items.filter(t => !t.unseen);
  return { kinds: items.length - exhausted.length, total: items.reduce((n, t) => n + t.unseen, 0), exhausted };
}

export function visibleText(items: UnseenTile[]) {
  const { kinds, total, exhausted } = summarize(items);
  const names = exhausted.map(t => getTileName({ ...t, id: -1 })).join('、');
  return `理论 ${items.length} 种 · 仍有未见牌 ${kinds} 种，共 ${total} 张` + (names ? `。已见齐：${names}` : '');
}
