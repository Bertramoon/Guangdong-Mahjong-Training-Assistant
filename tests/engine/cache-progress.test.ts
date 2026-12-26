import { afterEach, describe, expect, it, vi } from 'vitest';
import { generatePrecache } from '../../src/engine/shanten-cache';

class FakeWorker {
  static latest: FakeWorker;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: ((event: { message: string }) => void) | null = null;
  terminated = false;
  constructor() { FakeWorker.latest = this; }
  postMessage() {}
  terminate() { this.terminated = true; }
  send(data: unknown) { this.onmessage?.({ data }); }
}

afterEach(() => vi.unstubAllGlobals());
describe('首次准备进度', () => {
  it('报告实际总数和进度，完成后释放 worker', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const report = vi.fn();
    const pending = generatePrecache(report);
    const worker = FakeWorker.latest;
    worker.send({ type: 'batch', entries: [], progress: 500, total: 1000 });
    expect(report).toHaveBeenCalledWith(500, 1000);
    worker.send({ type: 'done', totalEntries: 1000 });
    await expect(pending).resolves.toBe(1000);
    expect(report).toHaveBeenLastCalledWith(1000, 1000);
    expect(worker.terminated).toBe(true);
  });

  it('worker 报错时结束等待并释放资源', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const pending = generatePrecache();
    const worker = FakeWorker.latest;
    worker.send({ type: 'error', message: '计算失败' });
    await expect(pending).rejects.toThrow('计算失败');
    expect(worker.terminated).toBe(true);
  });
});
