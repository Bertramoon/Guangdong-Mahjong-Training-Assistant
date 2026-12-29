// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { createGame } from '../src/engine/game';
import { createRNG } from '../src/engine/rng';
import { getDiscardRecommendation } from '../src/engine/advisor';
import { captureDecision, type Attempt } from '../src/review/decision';
import { gap, matched, metrics, practiceReport, trend, type Gap } from '../src/review/progress';
import { byHandType, loadBook, nextQuestion, profile, submitQuestion } from '../src/review/assessment';
import type { GameSummary } from '../src/storage/store';

const hit = { distance: 0, fewer: 0 };
const narrow = { distance: 0, fewer: 2 };
const far = { distance: 1, fewer: null };
const copies = (n: number, g: Gap) => Array<Gap>(n).fill(g);
const groups = (...hits: number[]) => hits.flatMap(h => [...copies(h, hit), ...copies(10 - h, narrow)]);
afterEach(() => localStorage.clear());

describe('比较独立出牌', () => {
  it('空样本不报零分，跨向听不比进张', () => {
    expect(metrics([])).toMatchObject({ rate: null, meanDistance: null, meanFewer: null });
    expect(metrics([far])).toMatchObject({ meanDistance: 1, meanFewer: null, missedDistance: 1 });
    expect(metrics([far, narrow, hit, hit])).toMatchObject({ rate: 50, meanDistance: 0.25, same: 3, meanFewer: 2 / 3, missedKinds: 1 });
  });
  it('不足六组不下结论，未完成组不混入，满六组只看最近两个不重叠窗口', () => {
    expect(trend(groups(0,0,0,10,10,10).slice(0,59)).verdict).toBe('insufficient');
    const rows = [...groups(10,10,10,10,2,2,2,8,8,8), ...copies(9, far)];
    expect(trend(rows)).toMatchObject({ verdict: 'up', before: { count: 30, hits: 6 }, after: { count: 30, hits: 24 } });
    expect(trend(groups(8,8,8,2,2,2)).verdict).toBe('down');
  });
  it('高分持平、微小变化、单组突变和指标矛盾都不宣称提高', () => {
    for (const rows of [groups(10,10,10,10,10,10), groups(5,5,5,6,6,6), groups(0,0,0,0,0,10),
      [...copies(30,narrow), ...copies(20,hit), ...copies(10,far)]]) expect(trend(rows).verdict).toBe('unclear');
  });
  it('题型配对后才检验，六次净改善也可能是大量反向变化抵消后的偶然结果', () => {
    const old = groups(4,4,4);
    const newer = groups(6,6,6).reverse();
    expect(trend([...old, ...newer]).verdict).toBe('unclear');
    expect(trend([...old.map((g,i) => ({...g, slot: i%10})), ...newer.map((g,i) => ({...g, slot: 9-i%10}))]).verdict).toBe('up');
  });
  it('固定随机种子模拟同水平和大幅进步，约束误报并检查识别能力', () => {
    const random = createRNG(422);
    const trials = (p: number) => Array.from({ length: 30 }, () => random() < p ? hit : narrow);
    let falseSignals = 0, detected = 0;
    for (let i = 0; i < 2000; i++) {
      if (trend([...trials(.5), ...trials(.5)]).verdict !== 'unclear') falseSignals++;
      if (trend([...trials(.25), ...trials(.75)]).verdict === 'up') detected++;
    }
    expect(falseSignals).toBeLessThan(100);
    expect(detected).toBeGreaterThan(1600);
  });
});

describe('真实题组与持久化', () => {
  it('完整经历提高、回落、滚动截断，答案来自真实牌效且同分都算命中', async () => {
    const keys = new Set<string>();
    let book = loadBook();
    for (let n = 0; n < 110; n++) {
      const q = (await nextQuestion(book, []))!;
      const expected = profile(n);
      const best = q.evaluations[0];
      expect(q.hand).toHaveLength(14);
      expect(q.evaluations.length).toBeGreaterThanOrEqual(10);
      expect(best.shanten).toBe(expected.shanten);
      expect(q.hand.some(t => ['feng','jian'].includes(t.type) &&
        q.hand.filter(u => t.type === u.type && t.value === u.value).length === 1)).toBe(expected.singleHonor);
      const ties = q.evaluations.filter(e => matched(gap(best, e)));
      expect(ties).toHaveLength(expected.ties);
      const good = n >= 30 && n < 60;
      const choice = good ? ties[ties.length - 1] : q.evaluations[q.evaluations.length - 1];
      book = submitQuestion(q, choice.discardTile.id);
      keys.add(q.key);
      expect(matched(book.rows[book.rows.length - 1])).toBe(good);
      if (n === 59) {
        expect(trend(loadBook().rows).verdict).toBe('up');
        expect(byHandType(book.rows, 60, 30)).toMatchObject([
          { before: { count: 12, hits: 0 }, after: { count: 12, hits: 12 } },
          { before: { count: 18, hits: 0 }, after: { count: 18, hits: 18 } },
        ]);
      }
      if (n === 89) expect(trend(loadBook().rows).verdict).toBe('down');
      if (n === 108) expect(book.rows).toHaveLength(109);
    }
    expect(keys.size).toBe(110);
    expect(loadBook().rows).toHaveLength(100);
  }, 30000);

  it('刷新不能跳题，重交不能刷分，见过的实战手牌被替换，损坏记录不覆盖', async () => {
    const book = loadBook();
    expect(await nextQuestion(book, [], () => true)).toBeUndefined();
    const q = (await nextQuestion(book, []))!;
    expect((await nextQuestion(loadBook(), []))!.key).toBe(q.key);
    const game = createGame(0,q.seed);
    const step = captureDecision(game, { kind: 'discard', id: q.hand[0].id }, false);
    const item: GameSummary = { date: new Date().toISOString(), turns: 1, winner: null,
      ghostType: game.ghostType, ghostValue: game.ghostValue, review: { version: 1, seed: q.seed, steps: [step] } };
    expect((await nextQuestion(book, [item]))!.key).not.toBe(q.key);
    expect(() => submitQuestion(q, -1)).toThrow();
    const saved = submitQuestion(q, q.hand[0].id);
    expect(() => submitQuestion(q, q.hand[1].id)).toThrow();
    expect(loadBook()).toEqual(saved);
    saved.rows[0].choice = -5;
    localStorage.setItem('mahjong_independent_v1', JSON.stringify(saved));
    expect(() => loadBook()).toThrow();
    expect(localStorage.getItem('mahjong_independent_v1')).toBe(JSON.stringify(saved));
  });

  it('同一步盲练多次只对照最近一次，排除续练、可胡和不可评估的步骤，输赢不改变判断', async () => {
    const game = createGame(0, 936);
    const { ghostType, ghostValue } = game;
    const list = getDiscardRecommendation(game.hands[0], ghostType, ghostValue, 0, 14).evaluations;
    const best = { kind: 'discard' as const, id: list[0].discardTile.id };
    const bad = { kind: 'discard' as const, id: list[list.length - 1].discardTile.id };
    const step = captureDecision(game, bad, false);
    const recent: Attempt[] = [{ mode:'blind',choice:bad,at:1 }, { mode:'blind',choice:best,at:2 }, { mode:'live',choice:bad,at:3 }];
    const item: GameSummary = { date: new Date().toISOString(), winner: 0, turns: 4, ghostType, ghostValue,
      review: { version: 1, seed: 936, steps: [{...step, recent, attempts:3}, {...step, canHu:true}, step] } };
    const report = await practiceReport([item], () => false);
    expect(report).toMatchObject({ original:{count:2,hits:0}, first:{count:1,hits:0}, last:{count:1,hits:1}, skipped:1, target:{index:2} });
    expect((await practiceReport([{...item,winner:2}], () => false))?.original).toEqual(report?.original);
    const latestGame = { ...item, review: { ...item.review!, steps: [{ ...step, choice: best }] } };
    const sessions = [...Array(10).fill(latestGame), ...Array(11).fill(item)];
    expect((await practiceReport(sessions, () => false))?.periods).toMatchObject({
      before: { count: 20, hits: 0 }, after: { count: 10, hits: 10 },
    });
    expect(await practiceReport([item], () => true)).toBeUndefined();
    expect(loadBook().count).toBe(0);
  });
});
