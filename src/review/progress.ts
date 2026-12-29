import type { DiscardEvaluation } from '../engine/advisor';
import type { GameSummary } from '../storage/store';
import { analyzeStep, evaluationFor } from './coach';
import { tileById, type Choice, type Decision } from './decision';
import { tileKey } from '../engine/visibility';

export const GROUP = 10;
export const WINDOW = GROUP * 3;
export interface Gap {
  distance: number;
  // 向听不同时进张的含义也不同，不参与进张差距均值。
  fewer: number | null;
}

export function gap(best: DiscardEvaluation, pick: DiscardEvaluation): Gap {
  const distance = pick.shanten - best.shanten;
  return { distance, fewer: distance ? null : best.acceptanceCount - pick.acceptanceCount };
}
export function matched(g: Gap) { return g.distance === 0 && g.fewer === 0; }

export function metrics(rows: Gap[]) {
  const same = rows.filter(g => g.fewer !== null);
  const count = rows.length;
  const hits = rows.filter(matched).length;
  return {
    count, hits, rate: count ? Math.round(100 * hits / count) : null,
    meanDistance: count ? rows.reduce((sum, g) => sum + g.distance, 0) / count : null,
    missedDistance: count - same.length, missedKinds: same.length - hits, same: same.length,
    meanFewer: same.length ? same.reduce((sum, g) => sum + g.fewer!, 0) / same.length : null,
  };
}

// 同一难度位置配对，忽略两期结果相同的题。仅作为保守的提示门槛，不作段位认证。
function pairedTail(wins: number, losses: number) {
  const n = wins + losses;
  let term = 1;
  let sum = 1;
  for (let i = 1; i <= Math.min(wins, losses); i++) {
    term *= (n - i + 1) / i;
    sum += term;
  }
  return Math.min(1, 2 * sum / 2 ** n);
}

export function trend(rows: (Gap & { slot?: number })[]) {
  const complete = Math.floor(rows.length / GROUP) * GROUP;
  const filled: Gap[] = [];
  for (let i = 0; i < complete; i += GROUP) {
    filled.push(...rows.slice(i, i + GROUP).sort((a, b) => (a.slot ?? 0) - (b.slot ?? 0)));
  }
  const size = Math.min(WINDOW, Math.floor(complete / (2 * GROUP)) * GROUP);
  const old = filled.slice(complete - size * 2, complete - size);
  const recent = filled.slice(complete - size);
  const before = metrics(old);
  const after = metrics(recent);
  const data = { size, before, after, complete };
  if (size < WINDOW) return { ...data, verdict: 'insufficient' as const, title: '还不能判断是否提高' };
  const delta = after.hits - before.hits;
  let wins = 0, losses = 0, consistent = 0;
  for (let i = 0; i < size; i++) {
    if (matched(recent[i]) && !matched(old[i])) wins++;
    if (matched(old[i]) && !matched(recent[i])) losses++;
    if (i % GROUP === 0) {
      const diff = metrics(recent.slice(i, i + GROUP)).hits - metrics(old.slice(i, i + GROUP)).hits;
      if (diff * delta > 0) consistent++;
    }
  }
  const conflict = (after.meanDistance! - before.meanDistance!) * Math.sign(delta) > 0.05;
  if (Math.abs(delta) < 6 || consistent < 2 || pairedTail(wins, losses) > 0.05 || conflict) {
    return { ...data, verdict: 'unclear' as const, title: conflict ? '两项指标方向不一致' : '暂未看到稳定变化' };
  }
  return delta > 0
    ? { ...data, verdict: 'up' as const, title: '独立选牌有进步迹象' }
    : { ...data, verdict: 'down' as const, title: '近期独立选牌表现回落' };
}

export function handKey(step: Decision) {
  return step.hand.map(id => tileKey(tileById(id))).sort().join(',');
}

export async function practiceReport(history: GameSummary[], stopped: () => boolean) {
  const original: Gap[] = [], first: Gap[] = [], last: Gap[] = [];
  const earlier: Gap[] = [], recent: Gap[] = [];
  let skipped = 0;
  const targets: { item: GameSummary; index: number; gap: Gap }[] = [];
  let yielded = Date.now();
  // 历史按新到旧排列，按整局分段，不能让一局的前后两步分属两个时期。
  const games = history.slice(0, 20);
  for (const [position, item] of games.entries()) {
    const steps = item.review?.steps ?? [];
    for (const [index, step] of steps.entries()) {
      // Worker 不可用时也要让出主线程，用户可先开始测评。
      if (Date.now() - yielded > 32) {
        await new Promise(resolve => setTimeout(resolve, 0));
        yielded = Date.now();
      }
      if (stopped()) return;
      if (step.canHu || step.choice.kind !== 'discard') { skipped++; continue; }
      const analysis = await analyzeStep(step, { type: item.ghostType, value: item.ghostValue, id: -1 });
      const best = analysis.evaluations?.[0];
      function assess(choice: Choice) {
        const ev = evaluationFor(choice, analysis);
        if (best && best.shanten >= 0 && ev) return gap(best, ev);
      }
      const base = assess(step.choice);
      if (!base) { skipped++; continue; }
      original.push(base);
      if (position < 10) recent.push(base);
      else earlier.push(base);
      const attempts = (step.recent ?? []).filter(a => a.mode === 'blind');
      const trial = attempts.length ? assess(attempts[attempts.length - 1].choice) : undefined;
      if (trial) { first.push(base); last.push(trial); }
      const current = trial ?? base;
      if (!matched(current)) targets.push({ item, index, gap: current });
    }
  }
  targets.sort((a, b) => b.gap.distance - a.gap.distance || (b.gap.fewer ?? 0) - (a.gap.fewer ?? 0));
  const periods = games.length === 20 && earlier.length && recent.length
    ? { before: metrics(earlier), after: metrics(recent) } : undefined;
  return { original: metrics(original), first: metrics(first), last: metrics(last), target: targets[0], skipped, periods };
}
