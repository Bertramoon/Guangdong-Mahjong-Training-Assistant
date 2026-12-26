import { afterEach, describe, expect, it, vi } from 'vitest';
import { reactive } from 'vue';

class CloneCheckingWorker {
  static latest: CloneCheckingWorker;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: unknown) => void) | null = null;
  requests: Record<string, unknown>[] = [];
  constructor() { CloneCheckingWorker.latest = this; }
  postMessage(message: Record<string, unknown>) {
    // Mirrors the browser's structured-clone boundary, which rejects Vue proxies.
    const cloned = structuredClone(message);
    if (cloned.type === 'init') {
      queueMicrotask(() => this.onmessage?.({ data: { type: 'ready' } }));
      return;
    }
    this.requests.push(cloned);
    queueMicrotask(() => this.onmessage?.({ data: { type: 'result', id: cloned.id, result: { fromWorker: true } } }));
  }
}

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });
describe('计算线程', () => {
  it('可以处理响应式手牌及碰杠数据，并使用 worker 结果', async () => {
    vi.stubGlobal('Worker', CloneCheckingWorker);
    const client = await import('../../src/engine/compute-client');
    await client.initComputeWorker();
    const hand = reactive([{ type: 'wan' as const, value: 1, id: 1 }, { type: 'wan' as const, value: 2, id: 2 }]);
    const tile = reactive({ type: 'wan' as const, value: 1, id: 3 });
    const options = reactive({ peng: true, mingGang: false });
    expect(await client.discardRecommendation(hand, 'tong', 3, 0, 14)).toEqual({ fromWorker: true });
    expect(await client.reactionAnalysis(hand, tile, 'tong', 3, 0, options)).toEqual({ fromWorker: true });
    expect(CloneCheckingWorker.latest.requests).toMatchObject([
      { type: 'discardRecommendation', hand: [{ type: 'wan', value: 1, id: 1 }, { type: 'wan', value: 2, id: 2 }], limit: 14 },
      { type: 'reactionAnalysis', tile: { type: 'wan', value: 1, id: 3 }, options: { peng: true, mingGang: false } },
    ]);
  });
});
