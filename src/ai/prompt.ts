import type { GameState, MeldType, Tile, TileType } from '../engine/types';
import type { DiscardRecommendation, ReactionAnalysis } from '../engine/advisor';
import { getTileName } from '../engine/tile';
import { RESERVED_HORSE_TILE_COUNT } from '../engine/game';
import { remaining, visibleCounts, visibleText } from '../engine/visibility';

const MELD_TYPE_NAMES: Record<MeldType, string> = {
  peng: '碰',
  ming_gang: '明杠',
  an_gang: '暗杠',
  jia_gang: '加杠',
};

// Enumeration of natural structures, not a decomposition: groups may overlap.
export function describeHandStructure(hand: Tile[], ghostType: TileType, ghostValue: number): string {
  const natural = hand.filter(t => t.type !== ghostType || t.value !== ghostValue);
  const counts = new Map<string, number>();
  for (const tile of natural) {
    const key = `${tile.type}-${tile.value}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const name = (type: TileType, value: number) => getTileName({ type, value, id: -1 });
  const types: TileType[] = ['wan','tiao','tong','feng','jian'];
  const pairs: string[] = [], triplets: string[] = [], sequences: string[] = [], partials: string[] = [];
  for (const type of types) {
    const max = type === 'feng' ? 4 : type === 'jian' ? 3 : 9;
    for (let value = 1; value <= max; value++) {
      const count = counts.get(`${type}-${value}`) ?? 0;
      if (count >= 2) pairs.push(name(type, value));
      if (count >= 3) triplets.push(name(type, value));
      if (max !== 9 || !count) continue;
      for (const gap of [1, 2]) {
        if (value + gap <= 9 && counts.has(`${type}-${value + gap}`)) partials.push(`${name(type,value)}、${name(type,value + gap)}`);
      }
      if (value <= 7 && counts.has(`${type}-${value + 1}`) && counts.has(`${type}-${value + 2}`)) {
        sequences.push(`${name(type,value)}、${name(type,value + 1)}、${name(type,value + 2)}`);
      }
    }
  }
  const list = (items: string[]) => items.length ? items.join('；') : '无';
  return `以下为当前手牌中不使用鬼牌的自然结构候选，可能重叠，不代表可同时组成的最佳拆分或弃牌后的结构：\n对子：${list(pairs)}\n刻子：${list(triplets)}\n顺子：${list(sequences)}\n同花色相邻或隔一张的两牌（可能搭子）：${list(partials)}\n鬼牌可替代的结构和未来摸牌路线未在此计算。`;
}

export function buildSystemPrompt(): string {
  return `你是一名广东推倒胡麻将老手，熟悉自摸玩法和牌型结构，善于依据已验证的事实向玩家解释选择。

### 规则要点（必须严格遵守，不得套用其他麻将规则）
- 本局为广东麻将推倒胡玩法：只能自摸胡牌，不存在点炮（荣和/放铳），也不存在抢杠胡
- 因此任何人打出的牌都不可能让其他玩家胡牌，不存在“危险牌”“安全牌”“放铳”“防守”等概念，分析中绝对不要提及点炮、放铳或出牌安危
- 不允许吃牌（chi），只允许碰（peng）、杠（gang）、胡（hu）
- 有鬼牌（万能牌），鬼牌可以替代任意牌，并且可能有多个鬼牌
- 计分规则（纯推倒胡）：平胡基础 1 番；命中大胡牌型分数 ×2（大胡：清一色、字一色、七对、四暗刻、十八罗汉、大三元、小四喜、大四喜、十三幺、天胡、地胡，多个大胡不叠加）；无鬼硬胡（手牌与副露完全不含鬼牌）分数 ×2；杠上开花分数 ×2；满鬼（手牌集齐 4 张鬼牌）固定 6 番且可直接胡牌；除以上外不存在任何其他牌型加番，碰碰胡、混一色、门清等均不加分
- 碰后需要出一张牌。杠后先摸牌，若没有胡牌，需要出一张牌
- 共136张牌：万（1-9）、条（1-9）、筒（1-9）各4张，风牌（东南西北）各4张，箭牌（中发白）各4张
- 牌局阶段如下
  - discard: 出牌阶段，等待出牌。此时手牌14张（含副露），需要出一张
  - reaction: 反应阶段（等待决定碰/杠）

### 证据边界
- 解释手牌的自然对子、刻子、顺子、搭子时，只引用本地结构候选；副露另以“你的副露”为依据。数牌搭子必须同花色且相差1或2，不能将相差3的牌称为搭子。结构候选可能重叠，并非可同时成立的拆分；出牌后需确认所述结构仍存在。鬼牌替代及未来路线未经计算时不得断言。
- 不在自然结构候选中的两张牌，不得用“关联”“配合”等模糊说法暗示它们已经构成搭子或共同结构；若没有已验证的结构依据，直接省略该理由。
- 向听数和进张种数相同的候选，若没有可见牌或具体结构差异支持，必须说明并列，不编造唯一最优理由。
- 向听数和进张种数相同的候选，优先打孤张风箭只是并列时的排序习惯，不能将排序习惯说成速度优势，不能声称其他并列候选速度更慢。
- 不得仅凭风牌或箭牌身份断言某张牌更容易成对、成将或更容易摸到；任何概率或剩余张数结论都需要相应计算依据。

### 出牌阶段决策规则
进张数统一指有效进张牌种数（单位：种，未扣除可见牌）：摸入后能降低本地算法向听数的牌种数量。它不等于剩余张数或实际摸牌概率，不得将每种固定4张视为实际库存。
未见牌已扣除手牌、弃牌和可见碰杠，可能在对手手中或预留马牌中。不要把已见齐的牌举作还能摸到的例子。
当用户提供了”算法计算的出牌建议TOP10”时，你的任务是：
1. 从TOP10列表中选择最优的一个出牌，综合考虑向听数、进张数以及当前牌局情况（弃牌堆、副露）
2. 如果TOP10中有向听数相同的选项，优先选择进张数更大的
3. 如果已听牌（向听数=0），优先选择听牌面最广的

### 注意点
- **不要质疑牌组局势**，直接决策即可
- **优先打孤张风箭牌，其次打边张**：孤张风（东南西北）和箭（中发白）一般最优先打出，其次是不成搭子或者对子的边张（一九）
- **速度优先，顺势做大**：小胡与大胡只差一倍，多数局面应优先快速听牌自摸；只有当进张不受影响时，才顺势保留清一色、七对等大胡机会
- **硬胡意识**：手牌与副露完全无鬼时胡牌分数×2；进张相近时优先保留无鬼结构，但不要为凑硬胡强行拆搭子拖慢听牌
- **满鬼意识**：手中已有 3 张鬼牌时，第 4 张鬼牌价值极高（满鬼 6 番、可直接胡）
- **忌“乱碰乱杠”**：碰杠会向对手暴露你的做牌方向，无谓的杠还会消耗手牌灵活性；碰杠的唯一收益是提速，本玩法下碰碰胡等牌型没有额外加分
- **弃牌堆与对手副露只用于读牌**：据此推断对手的做牌进度与方向，用来权衡自己应当抢快胡还是做大牌；这与防守无关（本玩法不存在点炮）
- **忌“拆对子留搭子”**：除非番型必须（如强制平胡），一般不要拆已有的对子去做顺子，对子能碰能当将，价值更高。
- **忌“听口过窄”**：听边张、卡张、单吊且无改良时，实际进张机会很少，应主动转听更宽的听口。
- **忌“丢鬼牌”**：绝对不允许出鬼牌。
- **忌“只看向听数和进张数”**：牌局多变，只看向听数和进张数可能会忽略弃牌堆和对手副露情况，以及通过弃牌堆和对手副露可以推断的关键信息。

### 输出规则
请根据当前牌局状况，分析并给出建议。你的输出必须是JSON格式：
\`\`\`json
{
  "recommendation": "建议的操作",
  "reasoning": "分析原因。精简输出核心理由，不超过300字"
}
\`\`\``;
}

export function buildUserPrompt(game: GameState, playerIndex: number, discardAdvice?: DiscardRecommendation, reactionAnalysis?: ReactionAnalysis): string {
  const lines: string[] = [];

  // Current player's hand
  const visible = visibleCounts(game, playerIndex);
  const availability = (tiles: DiscardRecommendation['evaluations'][number]['acceptanceTiles']) =>
    visibleText(remaining(visible, tiles));
  const handNames = game.hands[playerIndex].map(getTileName).join('、');
  lines.push(`你的手牌：${handNames}`);
  lines.push(describeHandStructure(game.hands[playerIndex], game.ghostType, game.ghostValue));

  // Ghost tile
  const ghostName = getTileName({ type: game.ghostType, value: game.ghostValue, id: -1 });
  lines.push(`本局指定鬼牌（万能牌，每局共四张）：${ghostName}`);

  // Wall remaining
  lines.push(`牌墙剩余：${game.wall.length}张，其中可摸${Math.max(0, game.wall.length - RESERVED_HORSE_TILE_COUNT)}张，预留马牌不参与摸牌`);

  // Current player's melds
  const playerMelds = game.melds[playerIndex];
  if (playerMelds.length > 0) {
    const meldStrs = playerMelds.map(m => {
      const name = MELD_TYPE_NAMES[m.type];
      const tile =  m.tiles.length ? getTileName(m.tiles[0]) : '';
      return `${name}${tile}`;
    });
    lines.push(`你的副露：${meldStrs.join('、')}`);
  }

  // All discards
  const playerLabels = ['你', '西家', '北家', '东家'];
  const discardLines = game.discards.map((discards, i) => {
    const names = discards.map(getTileName).join('、');
    return `${playerLabels[i]}的弃牌：${names || '无'}`;
  });
  lines.push(discardLines.join('\n'));

  // Other players' melds
  for (let i = 0; i < 4; i++) {
    if (i === playerIndex) continue;
    if (game.melds[i].length > 0) {
      const meldStrs = game.melds[i].map(m => {
        const name = MELD_TYPE_NAMES[m.type];
        const tile = m.tiles.length ? getTileName(m.tiles[0]) : '';
        return `${name}${tile}`;
      });
      lines.push(`${playerLabels[i]}的副露：${meldStrs.join('、')}`);
    }
  }

  // Game phase and available actions
  lines.push(`当前阶段：${game.phase}`);
  lines.push(`当前操作玩家：${playerLabels[game.currentPlayer]}`);

  if (game.lastDiscard) {
    lines.push(`最近出牌：${playerLabels[game.lastDiscardPlayer]}打出${getTileName(game.lastDiscard)}`);
  }

  // Discard advisor TOP10 (only in discard phase)
  if (discardAdvice && game.phase === 'discard' && game.currentPlayer === playerIndex) {
    lines.push(`\n### 算法计算的出牌建议TOP10（只根据向听数 + 进张数，排名不代表质量）`);
    lines.push(`当前最优向听数：${discardAdvice.currentShanten}`);
    for (let i = 0; i < discardAdvice.evaluations.length; i++) {
      const e = discardAdvice.evaluations[i];
      const tileName = getTileName(e.discardTile);
      const waiting = e.waitingTiles.map(w => getTileName({ type: w.type, value: w.value, id: -1 })).join('、');
      const acceptance = e.acceptanceTiles.map(a => getTileName({ type: a.type, value: a.value, id: -1 })).join('、');
      lines.push(`${i + 1}. 打${tileName}：向听数=${e.shanten}，进张数=${e.acceptanceCount}${e.shanten === 0 && waiting ? `，理论听牌：${waiting}` : ''}（进张：${acceptance}）。${availability(e.acceptanceTiles)}`);
    }
    lines.push(`\n请从以上10个建议中选择最优的一个出牌，给出你的决策。`);
  } else if (reactionAnalysis && game.phase === 'reaction') {
    lines.push(`\n### 算法计算的碰杠分析`);
    const discardName = getTileName({ type: reactionAnalysis.discardedTile.type, value: reactionAnalysis.discardedTile.value, id: -1 });
    lines.push(`对方打出：${discardName}`);
    lines.push(`- 过牌：${reactionAnalysis.currentShanten}向听`);
    if (reactionAnalysis.pengResult) {
      const p = reactionAnalysis.pengResult;
      const accStr = p.acceptanceTiles.map(a => getTileName({ type: a.type, value: a.value, id: -1 })).join('、');
      lines.push(`- 碰后出${getTileName(p.bestDiscard)}最优：${p.bestShanten}向听，进张数=${p.acceptanceCount}（进张：${accStr}）。${availability(p.acceptanceTiles)}`);
    }
    if (reactionAnalysis.mingGangResult) {
      const m = reactionAnalysis.mingGangResult;
      const accStr = m.acceptanceTiles.map(a => getTileName({ type: a.type, value: a.value, id: -1 })).join('、');
      lines.push(`- 明杠（摸牌前）：${m.shanten}向听，进张数=${m.acceptanceCount}（进张：${accStr}）。${availability(m.acceptanceTiles)}`);
    }
    lines.push(`\n请根据以上碰杠分析，结合牌河和对手副露情况，判断是否应该碰/杠还是过牌。`);
  } else {
    lines.push(`\n请分析当前局面并给出建议。`);
  }

  return lines.join('\n');
}
