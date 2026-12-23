import { describe, expect, it, vi } from 'vitest';
import { effectScope, ref } from 'vue';
import { createGame } from '../../src/engine/game';
import { useAIConversation } from '../../src/composables/useAIConversation';
import type { DiscardRecommendation } from '../../src/engine/advisor';

function setup() {
  const game = createGame(0, 123); game.phase = 'discard'; game.ghostType='jian'; game.ghostValue=3;
  game.hands[0] = [{type:'tong',value:4,id:1},{type:'tiao',value:7,id:2}];
  const state = ref(game);
  const advice: DiscardRecommendation = {currentShanten:1,evaluations: game.hands[0].map(discardTile => ({discardTile, shanten:1,acceptanceCount:1,acceptanceTiles:[{type:'wan',value: discardTile.value,maxCount:4}],waitingTiles:[]}))};
  const answer = vi.fn(async () => ({content:'本地依据的解释',comparison:null}));
  const analyze = vi.fn(async () => ({recommendation:'打七条',reasoning:'测试理由'}));
  const loadAdvice = vi.fn(async () => advice);
  const config = ref({endpoint:'https://example.test',apiKey:'test',model:'test'});
  const reaction = ref<any>(null);
  const scope = effectScope();
  const api = scope.run(() => useAIConversation(state, config, reaction, {answer,analyze,loadAdvice}))!;
  return {api,state,answer,analyze,loadAdvice,config,scope,reaction};
}
describe('AI conversation lifecycle', () => {
  it('prepares a clearly chosen comparison after analysis and keeps an in-progress draft', async () => {
    const {api,analyze,scope}=setup();
    let resolve!: (value: any) => void;
    analyze.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    const pending=api.analyze();
    await vi.waitFor(() => expect(analyze).toHaveBeenCalled());
    api.draft.value='正在写的问题';
    resolve({recommendation:'打七条',reasoning:'测试理由'});
    await pending;
    expect(api.draft.value).toBe('正在写的问题');
    expect(api.comparison.value?.a.discardTile.type).toBe('tiao');
    expect(api.comparison.value?.b.discardTile.type).toBe('tong');
    scope.stop();
  });
  it('shows a pending question immediately and preserves a new draft typed during the answer', async () => {
    const {api,answer,scope}=setup();
    let resolve!: (value: any) => void;
    answer.mockImplementationOnce(() => new Promise(r => { resolve = r; }));
    api.draft.value='四筒和七条有什么区别';
    const pending=api.send();
    await vi.waitFor(() => expect(answer).toHaveBeenCalled());
    expect(api.pendingQuestion.value).toBe('四筒和七条有什么区别');
    expect(api.draft.value).toBe('');
    api.draft.value='下一个问题';
    resolve({content:'解释',comparison:null}); await pending;
    expect(api.pendingQuestion.value).toBe('');
    expect(api.draft.value).toBe('下一个问题');
    expect(api.messages.value.map(m=>m.content)).toEqual(['四筒和七条有什么区别','解释']);
    scope.stop();
  });

  it('keeps a failed question separately when a new draft was typed and retries the failed question', async () => {
    const {api,answer,scope}=setup();
    let reject!: (error: Error) => void;
    answer.mockImplementationOnce(() => new Promise((_resolve, fail) => { reject = fail; }));
    api.draft.value='原来的问题'; const pending=api.send();
    await vi.waitFor(() => expect(answer).toHaveBeenCalled());
    api.draft.value='下一条草稿'; reject(new Error('离线')); await pending;
    expect(api.draft.value).toBe('下一条草稿');
    expect(api.failedQuestion.value).toBe('原来的问题');
    await api.retryQuestion();
    expect(answer.mock.calls[1][4]).toBe('原来的问题');
    expect(api.draft.value).toBe('下一条草稿');
    expect(api.failedQuestion.value).toBe('');
    scope.stop();
  });
  it('keeps both the canceled question and a new draft if a question was canceled while typing', async () => {
    const {api,answer,scope}=setup();
    let resolve!: (v:any)=>void;
    answer.mockImplementationOnce(() => new Promise(r=>{resolve=r;}));
    api.draft.value='第一问'; const pending=api.send();
    await vi.waitFor(()=>expect(answer).toHaveBeenCalled());
    api.draft.value='下一问'; api.cancel();
    expect(api.draft.value).toBe('下一问');
    expect(api.failedQuestion.value).toBe('第一问');
    resolve({content:'旧回答',comparison:null}); await pending;
    expect(api.messages.value).toHaveLength(0);
    scope.stop();
  });
  it('continues discussing the frozen reaction decision with its local evidence', async () => {
    const {api,state,answer,loadAdvice,reaction,scope}=setup();
    state.value.phase='reaction'; state.value.currentPlayer=0;
    state.value.lastDiscard={type:'tong',value:4,id:9}; state.value.lastDiscardPlayer=1;
    reaction.value={discardedTile:{type:'tong',value:4},currentShanten:2,pengResult:{bestShanten:1,bestDiscard:{type:'tiao',value:7,id:2},acceptanceCount:1,acceptanceTiles:[{type:'wan',value:3,maxCount:4}]},mingGangResult:null};
    await api.analyze();
    expect(api.canAsk.value).toBe(true);
    state.value.phase='discard'; reaction.value=null;
    api.draft.value='为什么不碰四筒？'; await api.send();
    expect(api.error.value).toBe('');
    expect(api.messages.value).toHaveLength(2);
    expect(answer.mock.calls[0][1].context).toContain('碰后出七条最优：1向听');
    expect(answer.mock.calls[0][1].game.phase).toBe('reaction');
    expect(loadAdvice).not.toHaveBeenCalled();
    scope.stop();
  });
  it('asks directly using all candidates and freezes the snapshot across further turns', async () => {
    const {api,state,answer,loadAdvice,scope}=setup();
    api.draft.value='四筒和七条有什么区别'; await api.send();
    expect(loadAdvice.mock.calls[0][4]).toBe(34);
    expect(api.comparison.value?.a.discardTile.value).toBe(4);
    expect(api.messages.value).toHaveLength(2);
    state.value.turnCount++;
    state.value.hands[0][0].value=9;
    expect(api.stale.value).toBe(true);
    api.draft.value='共有的有哪些'; await api.send();
    expect(answer.mock.calls[1][1].game.hands[0][0].value).toBe(4);
    expect(answer.mock.calls[1][3]).toHaveLength(2);
    expect(api.locked.value).toBe(true);
    scope.stop();
  });
  it('uses the existing recommendation when asking why not discard another tile', async () => {
    const {api,scope}=setup();
    await api.analyze();
    api.draft.value='为什么不打四筒'; await api.send();
    expect(api.comparison.value?.a.discardTile.type).toBe('tiao');
    expect(api.comparison.value?.b.discardTile.value).toBe(4);
    scope.stop();
  });
  it('labels the reanalyzed recommendation as this round rather than an earlier-round record', async () => {
    const {api,state,answer,analyze,scope}=setup();
    analyze.mockResolvedValue({recommendation:'打北',reasoning:'本轮依据'});
    await api.analyze();state.value.turnCount+=3;await api.analyze();
    api.draft.value='你看，前面我就说留着北吧，你非让我打出去';await api.send();
    expect(answer).toHaveBeenCalledTimes(1);
    const history=answer.mock.calls[0][3];
    expect(history[0].content).toContain('本轮第 3 轮');
    expect(history[0].content).not.toContain('此前推荐');
    scope.stop();
  });
  it('preserves local comparison, draft and successful history after failure; retry adds one exchange', async () => {
    const {api,answer,scope}=setup();
    answer.mockRejectedValueOnce(new Error('offline'));
    api.draft.value='四筒和七条有什么区别'; await api.send();
    expect(api.error.value).toContain('offline');
    expect(api.comparison.value).not.toBeNull();
    expect(api.draft.value).toBe('四筒和七条有什么区别');
    expect(api.messages.value).toHaveLength(0);
    await api.send();
    expect(api.messages.value).toHaveLength(2);
    expect(api.draft.value).toBe('');
    scope.stop();
  });
  it('ignores late answers after cancel/reset and preserves a canceled draft', async () => {
    const {api,answer,scope}=setup();
    let finish!: (v:any)=>void;
    answer.mockImplementationOnce(() => new Promise(resolve=>{finish=resolve;}));
    api.draft.value='四筒和七条有什么区别';
    const pending=api.send();
    await vi.waitFor(()=>expect(answer).toHaveBeenCalled());
    api.cancel();
    expect(api.draft.value).toContain('四筒');
    api.reset();
    finish({content:'旧回答',comparison:null}); await pending;
    expect(api.messages.value).toEqual([]);
    expect(api.snapshot.value).toBeNull();
    expect(api.loading.value).toBe(false);
    scope.stop();
  });
  it('does not let automatic analysis replace an active discussion', async () => {
    const {api,state,analyze,scope}=setup();
    api.draft.value='有哪些进张'; await api.send();
    state.value.turnCount++;
    await api.analyze(true);
    expect(analyze).not.toHaveBeenCalled();
    expect(api.messages.value).toHaveLength(2);
    await api.analyze();
    expect(api.messages.value).toHaveLength(0);
    expect(api.stale.value).toBe(false);
    scope.stop();
  });
  it('keeps an explicitly restarted old snapshot protected from automatic replacement', async () => {
    const {api,state,analyze,scope}=setup();
    api.draft.value='解释';await api.send();
    api.restart();state.value.turnCount++;
    await api.analyze(true);
    expect(analyze).not.toHaveBeenCalled();
    expect(api.stale.value).toBe(true);
    scope.stop();
  });
  it('rejects empty/long questions, missing config and the 21st successful round without losing messages', async () => {
    const {api,answer,config,scope}=setup();
    await api.send(); expect(answer).not.toHaveBeenCalled();
    api.draft.value='长'.repeat(1001); await api.send(); expect(api.error.value).toContain('1000');
    api.draft.value='问题'; config.value.apiKey=''; await api.send(); expect(api.error.value).toContain('设置');
    config.value.apiKey='test';
    for(let i=0;i<20;i++){api.draft.value='解释';await api.send();}
    api.draft.value='再问'; await api.send();
    expect(api.messages.value).toHaveLength(40);
    expect(api.error.value).toContain('20');
    api.restart(); expect(api.snapshot.value).not.toBeNull(); expect(api.messages.value).toHaveLength(0);
    scope.stop();
  });
});
