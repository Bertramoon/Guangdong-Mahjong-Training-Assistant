<template>
  <Transition name="modal">
  <div v-if="show" class="modal-overlay" @click.self="$emit('close')">
    <div class="modal-card glass-panel glass-panel--strong">
      <div class="modal-content">
      <h2>设置</h2>
      <p class="setup-hint">AI 可选：默认推荐 DeepSeek，也可填写其他兼容 OpenAI Chat Completions 的服务地址、密钥和模型。没有 AI 也能对局并使用本地建议。</p>
      <p class="setup-hint">测试会发送一条简短消息；分析时会向你配置的服务发送当前手牌和公开牌面。服务商可能收费，具体费用和数据处理方式请查看服务商说明。密钥保存在本设备浏览器中。</p>

      <label class="field">
        <span>API Endpoint</span>
        <input v-model="localConfig.endpoint" type="text" placeholder="https://api.deepseek.com" />
      </label>

      <label class="field">
        <span>API Key</span>
        <input v-model="localConfig.apiKey" type="password" placeholder="sk-..." />
      </label>

      <label class="field">
        <span>Model Name</span>
        <input v-model="localConfig.model" type="text" placeholder="deepseek-flash" />
      </label>
      <div class="connection-test">
        <button class="btn btn--secondary btn--sm" type="button" :disabled="testing" @click="testConnection">{{ testing ? '测试中…' : '测试连接' }}</button>
        <span v-if="testMessage" role="status">{{ testMessage }}</span>
      </div>

      <label class="checkbox-field">
        <input v-model="localSettings.autoAnalysis" type="checkbox" />
        <span>自动 AI 分析（每次轮到你时自动触发）</span>
      </label>

      <label class="field">
        <span>机器人出牌难度</span>
        <select v-model="localSettings.robotDifficulty">
          <option value="off">关闭（纯启发式）</option>
          <option value="low">低</option>
          <option value="medium">中</option>
          <option value="high">高</option>
          <option value="master">最高</option>
        </select>
      </label>

      <label class="checkbox-field">
        <input v-model="localSettings.robotCanHu" type="checkbox" />
        <span>机器人自摸胡（机器人摸牌后可自动胡牌）</span>
      </label>

      <label class="checkbox-field">
        <input v-model="localSettings.robotOpenHand" type="checkbox" />
        <span>机器人明牌（显示机器人手牌）</span>
      </label>

      <div class="cache-field">
        <span>出牌建议缓存：{{ cacheStatusText }}</span>
        <button
          class="btn btn--primary btn--sm"
          :disabled="cacheStatus === 'loading'"
          @click="refresh"
        >
          {{ cacheStatus === 'loading' ? '缓存中...' : '刷新缓存' }}
        </button>
      </div>
      </div>

      <div class="modal-buttons">
        <button class="btn btn--primary" @click="onSave">保存</button>
        <button class="btn btn--secondary" @click="$emit('close')">取消</button>
      </div>
    </div>
  </div>
  </Transition>
</template>

<script setup lang="ts">
import { ref, watch, computed, onUnmounted } from 'vue';
import { callAI, type AIProviderConfig } from '../ai/provider';
import type { AppSettings } from '../storage/store';
import { useShantenCache } from '../composables/useShantenCache';

const props = defineProps<{
  show: boolean;
  config: AIProviderConfig;
  settings: AppSettings;
}>();

const emit = defineEmits<{
  close: [];
  save: [config: AIProviderConfig, settings: AppSettings];
}>();

const localConfig = ref<AIProviderConfig>({ ...props.config });
const localSettings = ref<AppSettings>({ ...props.settings });
const testing = ref(false);
const testMessage = ref('');
let testController: AbortController | null = null;
let testSequence = 0;
function cancelTest() { testSequence++; testController?.abort(); testController = null; testing.value = false; }
watch(localConfig, () => { cancelTest(); testMessage.value = ''; }, { deep: true });
onUnmounted(cancelTest);

async function testConnection() {
  const config = { endpoint: localConfig.value.endpoint.trim(), apiKey: localConfig.value.apiKey.trim(), model: localConfig.value.model.trim() };
  if (!config.endpoint || !config.apiKey || !config.model) { testMessage.value = '请先填写服务地址、API Key 和模型名称。'; return; }
  try {
    const url = new URL(config.endpoint);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error();
  } catch { testMessage.value = '请输入有效的服务地址，例如 https://api.example.com。'; return; }
  cancelTest();
  const sequence = testSequence;
  const controller = new AbortController();
  testController = controller;
  testing.value = true;
  testMessage.value = '';
  let timedOut = false;
  const timer = setTimeout(() => { timedOut = true; controller.abort(); }, 15000);
  try {
    const response = await callAI(config, [{ role: 'user', content: '请回复：连接成功' }], 0, 64, controller.signal, 'text');
    if (sequence !== testSequence) return;
    if (timedOut) testMessage.value = '连接超时，请检查地址和网络后重试。';
    else if (response.error) {
      const status = response.error.match(/^API error (\d{3}):/);
      testMessage.value = status ? `连接失败（HTTP ${status[1]}），请检查密钥、模型和服务商配置。` : '连接失败，请检查地址、网络和浏览器跨域设置后重试。';
    } else testMessage.value = '连接成功，可以保存设置。';
  } catch {
    if (sequence === testSequence) testMessage.value = timedOut ? '连接超时，请检查地址和网络后重试。' : '连接失败，请检查配置和网络。';
  } finally {
    clearTimeout(timer);
    if (sequence === testSequence) { testing.value = false; testController = null; }
  }
}

const { cacheStatus, cacheCount, refresh } = useShantenCache();

const cacheStatusText = computed(() => {
  if (cacheStatus.value === 'loading') return '缓存中...';
  if (cacheStatus.value === 'ready') return `已缓存 ${cacheCount.value} 条`;
  if (cacheStatus.value === 'none') return '未缓存';
  return '未加载';
});

watch(() => props.show, (val) => {
  cancelTest();
  testMessage.value = '';
  if (val) {
    localConfig.value = { ...props.config };
    localSettings.value = { ...props.settings };
  }
});

function onSave() {
  emit('save', { ...localConfig.value }, { ...localSettings.value });
  emit('close');
}
</script>

<style scoped>
.modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: var(--z-modal);
}

.modal-card {
  max-width: 420px;
  width: 90%;
  display: flex;
  flex-direction: column;
  max-height: calc(100dvh - 32px);
  overflow: hidden;
}
.modal-content {
  padding: var(--space-8) var(--space-8) var(--space-4);
  min-height: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}
.setup-hint { color: var(--color-text-inverse); font-size: var(--font-xs); line-height: 1.5; }
.connection-test { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; color: var(--color-text-inverse); font-size: var(--font-sm); }

.modal-card h2 {
  margin: 0;
  font-size: var(--font-xl);
  color: var(--color-text-inverse);
}

.field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  font-size: var(--font-md);
  color: var(--color-text-inverse);
}

.field input {
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-surface-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text-inverse);
  font-size: var(--font-md);
  outline: none;
  transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}

.field input::placeholder {
  color: var(--color-text-muted);
}

.field input:focus {
  border-color: var(--color-accent);
  box-shadow: var(--shadow-focus);
}

.field select {
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-surface-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
  color: var(--color-text-inverse);
  font-size: var(--font-md);
  outline: none;
  cursor: pointer;
  transition: border-color var(--dur-fast) var(--ease-out), box-shadow var(--dur-fast) var(--ease-out);
}

.field select:focus {
  border-color: var(--color-accent);
  box-shadow: var(--shadow-focus);
}

.checkbox-field {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--font-md);
  color: var(--color-text-inverse);
  cursor: pointer;
}

.checkbox-field input {
  width: 16px;
  height: 16px;
  cursor: pointer;
  accent-color: var(--color-accent);
}

.modal-buttons {
  display: flex;
  gap: var(--space-3);
  justify-content: flex-end;
  flex-shrink: 0;
  padding: var(--space-3) var(--space-8) var(--space-8);
  border-top: 1px solid var(--color-surface-border);
}

.cache-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: var(--font-md);
  color: var(--color-text-inverse);
}

@media (orientation: landscape) and (max-height: 560px) {
  .modal-card {
    max-height: calc(100% - 16px);
  }
  .modal-content {
    padding: var(--space-4);
    gap: var(--space-2);
  }
  .modal-buttons { padding: var(--space-2) var(--space-4); }
  .modal-buttons .btn {
    min-height: calc(44px / var(--stage-scale, 1));
    min-width: calc(64px / var(--stage-scale, 1));
  }
}
</style>
