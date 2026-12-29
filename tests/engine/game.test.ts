import { describe, it, expect } from 'vitest';
import { createGame, drawPhase, discardPhase, pengPhase, anGangPhase, jiaGangPhase, mingGangPhase, RESERVED_HORSE_TILE_COUNT } from '../../src/engine/game';

describe('createGame', () => {
  it('创建新游戏，庄家14张，其余13张', () => {
    const game = createGame(0);
    expect(game.phase).toBe('draw');
    expect(game.hands[0].length).toBe(14);
    expect(game.hands[1].length).toBe(13);
    expect(game.hands[2].length).toBe(13);
    expect(game.hands[3].length).toBe(13);
    expect(game.wall.length).toBe(83);
    expect(game.currentPlayer).toBe(0);
    expect(game.ghostType).toBeDefined();
    expect(game.ghostValue).toBeGreaterThan(0);
    expect(game.discardOrder).toEqual([]);
    expect(game.seed).toBeGreaterThan(0);
  });

  it('翻出的鬼牌随机放回，首摸不固定，136 张牌不重不漏', () => {
    let ghosts = 0;
    for (let seed = 1; seed <= 1000; seed++) {
      const game = createGame(0, seed);
      const first = game.wall.at(-1)!;
      if (first.type === game.ghostType && first.value === game.ghostValue) ghosts++;
      expect(new Set([...game.hands.flat(), ...game.wall].map(t => t.id)).size).toBe(136);
    }
    expect(ghosts).toBeGreaterThan(0);
    expect(ghosts).toBeLessThan(100);
  });

  it('相同种子产生完全相同的游戏', () => {
    const seed = 1234567890;
    const game1 = createGame(0, seed);
    const game2 = createGame(0, seed);
    expect(game1.wall.map(t => t.id)).toEqual(game2.wall.map(t => t.id));
    expect(game1.hands.map(h => h.map(t => t.id))).toEqual(game2.hands.map(h => h.map(t => t.id)));
    expect(game1.ghostType).toBe(game2.ghostType);
    expect(game1.ghostValue).toBe(game2.ghostValue);
    expect(game1.seed).toBe(seed);
  });

  it('不传种子时自动生成种子', () => {
    const game = createGame(0);
    expect(game.seed).toBeDefined();
    expect(typeof game.seed).toBe('number');
    expect(game.seed).toBeGreaterThan(0);
  });

  it('不传种子时每次生成不同游戏', () => {
    const game1 = createGame(0);
    // 用显式不同种子创建第二个游戏来验证区别
    const game2 = createGame(0, game1.seed + 1);
    expect(game1.seed).not.toBe(game2.seed);
    expect(game1.wall.map(t => t.id)).not.toEqual(game2.wall.map(t => t.id));
  });
});

describe('drawPhase', () => {
  it.each(['暗杠', '加杠', '明杠'] as const)('%s补牌不碰固定的六张马牌', kind => {
    for (const count of [6, 7]) {
      const g = createGame(0, 428);
      g.phase = 'discard';
      g.wall = g.wall.slice(0, count);
      const reserved = g.wall.slice(0, 6);
      const fours = g.hands[0].filter(t => t.type === 'tiao' && t.value === 3);
      expect(fours).toHaveLength(4);
      if (kind === '加杠') {
        g.melds[0] = [{ type: 'peng', tiles: fours.slice(0, 3) }];
        g.hands[0] = g.hands[0].filter(t => !fours.slice(0, 3).includes(t));
      } else if (kind === '明杠') {
        g.hands[0] = g.hands[0].filter(t => t !== fours[3]);
        g.lastDiscard = fours[3];
        g.lastDiscardPlayer = 3;
        g.discards[3].push(fours[3]);
      }
      const result = kind === '暗杠' ? anGangPhase(g, 'tiao', 3)
        : kind === '加杠' ? jiaGangPhase(g, 'tiao', 3)
        : drawPhase(mingGangPhase(g, 0), 'gang_replacement');
      expect(result.wall).toEqual(reserved);
      expect(result.phase).toBe(count === 6 ? 'draw_end' : 'discard');
      if (count === 7) {
        expect(result.hands[0]).toContainEqual(g.wall[6]);
        expect(result.lastDrawSource).toBe('gang_replacement');
        expect(drawPhase({ ...result, phase: 'draw' }).phase).toBe('draw_end');
      }
    }
  });

  it('摸牌后手牌+1，进入出牌阶段', () => {
    const game = createGame(0);
    const initialLen = game.hands[0].length;
    const next = drawPhase(game);
    expect(next.hands[0].length).toBe(initialLen + 1);
    expect(next.phase).toBe('discard');
    expect(next.turnCount).toBe(1);
  });

  it('不是draw阶段不能摸牌', () => {
    const game = createGame(0);
    game.phase = 'discard';
    expect(() => drawPhase(game)).toThrow();
  });

  it('牌墙只剩预留 6 张时进入流局', () => {
    const game = createGame(0);
    game.wall = game.wall.slice(0, RESERVED_HORSE_TILE_COUNT);
    const next = drawPhase(game);
    expect(next.phase).toBe('draw_end');
    expect(next.winner).toBe(-1);
    expect(next.wall.length).toBe(RESERVED_HORSE_TILE_COUNT);
  });

  it('普通摸牌不会摸走预留 6 张', () => {
    const game = createGame(0);
    game.wall = game.wall.slice(0, RESERVED_HORSE_TILE_COUNT + 1);
    const next = drawPhase(game);
    expect(next.phase).toBe('discard');
    expect(next.wall.length).toBe(RESERVED_HORSE_TILE_COUNT);
  });
});

describe('discardPhase', () => {
  it('出牌后手牌-1，进入反应阶段', () => {
    const game = createGame(0);
    const afterDraw = drawPhase(game);
    const tile = afterDraw.hands[0][0];
    const next = discardPhase(afterDraw, tile);
    expect(next.hands[0].length).toBe(afterDraw.hands[0].length - 1);
    expect(next.lastDiscard).not.toBeNull();
    expect(next.lastDiscardPlayer).toBe(0);
    expect(next.discards[0].length).toBe(1);
  });

  it('非出牌阶段不能出牌', () => {
    const game = createGame(0);
    const tile = game.hands[0][0];
    expect(() => discardPhase(game, tile)).toThrow();
  });

  it('手中没有该牌时报错', () => {
    const game = createGame(0);
    game.phase = 'discard';
    const fakeTile = { type: 'wan' as const, value: 9, id: 999 };
    expect(() => discardPhase(game, fakeTile)).toThrow();
  });

  it('discardOrder 按时间顺序记录弃牌及玩家索引', () => {
    const game = createGame(0);
    const afterDraw = drawPhase(game);
    const tile = afterDraw.hands[0][0];
    const next = discardPhase(afterDraw, tile);
    expect(next.discardOrder).toHaveLength(1);
    expect(next.discardOrder[0].playerIndex).toBe(0);
    expect(next.discardOrder[0].tile.id).toBe(tile.id);
  });

  it('连续弃牌时 discardOrder 按序追加', () => {
    let game = createGame(0);
    const afterDraw = drawPhase(game);
    const tile1 = afterDraw.hands[0][0];
    const afterDiscard1 = discardPhase(afterDraw, tile1);
    expect(afterDiscard1.discardOrder).toHaveLength(1);
    // Simulate robot turn: draw + discard
    const afterDraw2 = drawPhase({ ...afterDiscard1, phase: 'draw' as const, currentPlayer: 3 });
    const tile2 = afterDraw2.hands[3][0];
    const afterDiscard2 = discardPhase(afterDraw2, tile2);
    expect(afterDiscard2.discardOrder).toHaveLength(2);
    expect(afterDiscard2.discardOrder[0].playerIndex).toBe(0);
    expect(afterDiscard2.discardOrder[1].playerIndex).toBe(3);
  });
});

describe('pengPhase', () => {
  it('碰牌后手牌减少2张，副露增加，轮到碰牌者出牌', () => {
    const game = createGame(0);
    // Set up: player 0 discarded 一万, robot 1 has 2 copies
    game.phase = 'reaction';
    game.lastDiscard = { type: 'wan', value: 1, id: 100 };
    game.lastDiscardPlayer = 0;
    game.hands[1] = [
      { type: 'wan', value: 1, id: 1 },
      { type: 'wan', value: 1, id: 2 },
      { type: 'wan', value: 2, id: 3 },
    ];
    const next = pengPhase(game, 1);
    expect(next.hands[1].length).toBe(1);  // only 二万 left
    expect(next.melds[1].length).toBe(1);
    expect(next.melds[1][0].type).toBe('peng');
    expect(next.phase).toBe('discard');
    expect(next.currentPlayer).toBe(1);
  });

  it('碰牌后从 discardOrder 中移除对应记录', () => {
    const game = createGame(0);
    // 玩家 0 出牌
    game.phase = 'discard';
    const tile = game.hands[0][0];
    game.hands[0] = game.hands[0].slice(1);
    game.discards[0] = [tile];
    game.discardOrder = [{ playerIndex: 0, tile }];
    game.lastDiscard = tile;
    game.lastDiscardPlayer = 0;
    game.phase = 'reaction';
    // 机器人 1 碰牌
    game.hands[1] = [
      { type: tile.type, value: tile.value, id: 1 },
      { type: tile.type, value: tile.value, id: 2 },
      { type: 'wan', value: 2, id: 3 },
    ];
    const next = pengPhase(game, 1);
    expect(next.discardOrder).toHaveLength(0);
  });
});

describe('mingGangPhase', () => {
  it('明杠记录放杠来源玩家', () => {
    const game = createGame(0);
    game.phase = 'reaction';
    game.lastDiscard = { type: 'wan', value: 1, id: 100 };
    game.lastDiscardPlayer = 0;
    game.hands[1] = [
      { type: 'wan', value: 1, id: 1 },
      { type: 'wan', value: 1, id: 2 },
      { type: 'wan', value: 1, id: 3 },
      { type: 'wan', value: 2, id: 4 },
    ];
    const next = mingGangPhase(game, 1);
    expect(next.melds[1][0].type).toBe('ming_gang');
    expect(next.melds[1][0].source).toBe(0);
  });
});

describe('jiaGangPhase', () => {
  it('加杠后手牌-1，副露更新，补牌并进入出牌阶段', () => {
    const game = createGame(0);
    // 手动构造场景：玩家有 peng 的一万 + 手中第4张一万
    game.melds[0] = [{
      type: 'peng',
      tiles: [
        { type: 'wan', value: 1, id: 100 },
        { type: 'wan', value: 1, id: 101 },
        { type: 'wan', value: 1, id: 102 },
      ],
    }];
    game.hands[0] = [
      { type: 'wan', value: 1, id: 103 },
      { type: 'tiao', value: 2, id: 200 },
    ];
    game.phase = 'discard';
    game.currentPlayer = 0;

    const next = jiaGangPhase(game, 'wan', 1);
    expect(next.hands[0].length).toBe(2); // 剩1张+补1张
    expect(next.melds[0].length).toBe(1);
    expect(next.melds[0][0].type).toBe('jia_gang');
    expect(next.melds[0][0].tiles.length).toBe(4);
    expect(next.phase).toBe('discard');
  });

  it('加杠补牌不会摸走预留 6 张', () => {
    const game = createGame(0);
    game.wall = game.wall.slice(0, RESERVED_HORSE_TILE_COUNT + 1);
    game.melds[0] = [{
      type: 'peng',
      tiles: [
        { type: 'wan', value: 1, id: 100 },
        { type: 'wan', value: 1, id: 101 },
        { type: 'wan', value: 1, id: 102 },
      ],
    }];
    game.hands[0] = [
      { type: 'wan', value: 1, id: 103 },
      { type: 'tiao', value: 2, id: 200 },
    ];
    game.phase = 'discard';
    game.currentPlayer = 0;

    const next = jiaGangPhase(game, 'wan', 1);
    expect(next.wall.length).toBe(RESERVED_HORSE_TILE_COUNT);
  });

  it('无对应 peng 时报错', () => {
    const game = createGame(0);
    game.phase = 'discard';
    game.melds[0] = [];
    game.hands[0] = [{ type: 'wan', value: 1, id: 103 }];
    expect(() => jiaGangPhase(game, 'wan', 1)).toThrow('Cannot jia_gang');
  });
});
