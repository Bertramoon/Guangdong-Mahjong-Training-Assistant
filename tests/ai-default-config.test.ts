// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';
import { loadAIConfig, saveAIConfig } from '../src/storage/store';

afterEach(() => localStorage.clear());
describe('AI 默认配置', () => {
  it('新用户默认使用 DeepSeek，密钥为空', () => {
    expect(loadAIConfig()).toEqual({ endpoint: 'https://api.deepseek.com', model: 'deepseek-flash', apiKey: '' });
  });
  it('保留用户已有的服务地址、模型和密钥', () => {
    const saved = { endpoint: 'https://custom.example', model: 'custom-model', apiKey: 'existing-key' };
    saveAIConfig(saved);
    expect(loadAIConfig()).toEqual(saved);
  });
});
