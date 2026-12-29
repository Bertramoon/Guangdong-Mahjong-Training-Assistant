import type { DiscardEvaluation, ReactionAnalysis } from '../engine/advisor';
import { discardRecommendation, reactionAnalysis } from '../engine/compute-client';
import { getTileName, tilesEqual } from '../engine/tile';
import { unseen, type Visible } from '../engine/visibility';
import type { Tile } from '../engine/types';
import { scenario, tileById, type Choice, type Decision } from './decision';

export interface Analysis {
  evaluations?: DiscardEvaluation[];
  reaction?: ReactionAnalysis;
  failed?: boolean;
}

export async function analyzeStep(step: Decision, ghost: Tile): Promise<Analysis> {
  const { hand, offered, melds, options } = scenario(step);
  try {
    if (offered) {
      const reaction = await reactionAnalysis(hand, offered, ghost.type, ghost.value, melds.length, {
        peng: options.some(o => o.kind === 'peng'),
        mingGang: options.some(o => o.kind === 'ming_gang'),
      });
      return { reaction };
    }
    const result = await discardRecommendation(hand, ghost.type, ghost.value, melds.length, 14);
    return { evaluations: result.evaluations };
  } catch {
    return { failed: true };
  }
}

export function evaluationFor(choice: Choice, analysis?: Analysis) {
  if (choice.kind === 'discard') {
    return analysis?.evaluations?.find(e => tilesEqual(e.discardTile, tileById(choice.id)));
  }
}

export function focusFor(step: Decision, ghost: Tile, analysis?: Analysis) {
  const { choice } = step;
  if (step.canHu && choice.kind !== 'hu') return '可自摸';
  if (choice.kind === 'hu') return '自摸胡';
  if (choice.kind !== 'discard') return '碰杠取舍';
  if (tilesEqual(tileById(choice.id), ghost)) return '打出鬼牌';
  const best = analysis?.evaluations?.[0];
  const original = evaluationFor(choice, analysis);
  if (!best || !original) return analysis ? '暂无估计' : '分析中';
  if (original.shanten > best.shanten) return '离听牌更远';
  if (original.acceptanceCount < best.acceptanceCount) return '进张种类较少';
  return '与推荐同分';
}

export const priorities = ['可自摸', '离听牌更远', '进张种类较少', '碰杠取舍', '打出鬼牌', '与推荐同分', '自摸胡', '暂无估计'];

// Each step is introduced once before repeats. Never use the winner or later draws.
export function nextExercise(steps: Decision[], topics: string[]) {
  for (const topic of priorities) {
    const index = steps.findIndex((s, i) => !s.attempts && topics[i] === topic);
    if (index !== -1) return index;
  }
  return -1;
}

export function feedback(choice: Choice, ghost: Tile, analysis?: Analysis, visible?: Visible) {
  switch (choice.kind) {
    case 'hu': return '当时已经可以自摸，选择胡牌会直接结束本局。';
    case 'pass': return '过牌保留手里的搭配，接下来不一定轮到你摸牌。';
    case 'peng': return '碰后要马上打出一张，不能再做七对。先想好打哪张，再决定碰不碰。';
    case 'ming_gang': return '明杠后要补摸一张，不能再做七对。补到哪张当时还不知道。';
    case 'an_gang': return '暗杠把四张相同的牌固定成一组，再补摸一张。要考虑拆开这组能否搭成顺子。';
    case 'jia_gang': return '加杠把手里这张牌补到碰出的刻子里，再补摸一张。也可以留下它搭配其他牌。';
  }
  if (tilesEqual(tileById(choice.id), ghost)) return '鬼牌可以代替别的牌。教练默认保留它，没有估计打出鬼牌的牌效。';
  const best = analysis?.evaluations?.[0];
  const current = evaluationFor(choice, analysis);
  if (!best || !current) return '';
  const alternative = '打' + getTileName(best.discardTile);
  const distance = current.shanten - best.shanten;
  if (distance > 0) {
    const reason = current.acceptanceCount > best.acceptanceCount
      ? '这张牌打出去虽然进张更多，但要先看离听牌还有多远。'
      : '先看哪种打法更接近听牌，再比较进张。';
    return `${alternative}预计能少走 ${distance} 步${best.shanten === 0 ? '，直接听牌' : ''}。${reason}`;
  }
  const fewer = best.acceptanceCount - current.acceptanceCount;
  if (fewer > 0) {
    const extra = best.acceptanceTiles.filter(t => !current.acceptanceTiles.some(c => c.type === t.type && c.value === t.value));
    const examples = extra.filter(t => !visible || unseen(visible, t)).slice(0, 3).map(t => getTileName({ ...t, id: -1 })).join('、');
    return `离听牌一样近，${alternative}能多留 ${fewer} 种理论进张。${examples ? '例如摸到' + examples + '就能改善手牌。' : ''}`;
  }
  if (tilesEqual(current.discardTile, best.discardTile)) return '这也是教练的首选。它在向听数最少的打法里，进张种数最多。';
  return `和${alternative}同分，两种打法都值得考虑。进张种数相同，具体牌名可能不同。`;
}
