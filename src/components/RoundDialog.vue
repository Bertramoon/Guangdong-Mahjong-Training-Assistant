<template>
  <Teleport to="body">
    <dialog ref="dialog" aria-labelledby="round-title" @cancel.prevent="emit('cancel')">
      <h2 id="round-title">{{ title }}</h2>
      <template v-if="mode === 'pause'">
        <p>{{ summary }}</p>
        <p v-if="!error" class="saved">进度已保存在本机，可从首页继续。</p>
      </template>
      <p v-else>未完成的进度将被清除，无法恢复。已结束的牌局和练习记录会保留。</p>
      <p v-if="error" class="warning" role="alert">{{ error }}<template v-if="mode === 'pause'"> 目前可在本页继续，刷新或退出可能丢失进度。</template></p>
      <div class="actions">
        <button type="button" class="btn" :class="mode === 'pause' ? 'btn--primary' : 'btn--ghost'"
          autofocus @click="emit('cancel')">{{ mode === 'pause' ? '继续对局' : '取消' }}</button>
        <button type="button" class="btn" :class="mode === 'pause' ? 'btn--secondary' : 'btn--danger'"
          @click="emit('confirm')">{{ mode === 'pause' ? '返回首页' : mode === 'replace' ? '放弃并开局' : '确认放弃' }}</button>
      </div>
    </dialog>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
const props = defineProps<{ mode: 'pause' | 'replace' | 'abandon'; summary: string; error: string }>();
const emit = defineEmits<{ cancel: []; confirm: [] }>();
const dialog = ref<HTMLDialogElement>();
const title = computed(() => props.mode === 'pause' ? '牌局已暂停'
  : props.mode === 'replace' ? '放弃上局，开始新游戏？' : '放弃这局游戏？');
onMounted(() => dialog.value?.showModal());
</script>

<style scoped>
dialog {
  margin: auto;
  width: min(420px, 88vw);
  max-height: 92dvh;
  padding: clamp(16px, 5vh, 26px);
  color: var(--color-text-inverse);
  background: linear-gradient(145deg, #1e462d, #0d281b);
  border: 1px solid var(--color-glass-border);
  border-radius: var(--radius-lg);
  box-shadow: 0 16px 64px #0006;
}
dialog::backdrop { background: #020e09b8; }
h2 { font-size: 21px; }
p { margin-top: 10px; line-height: 1.5; }
.saved { font-size: 14px; color: #b5d6be; }
.warning { font-size: 14px; color: var(--color-gold); }
.actions { display: flex; gap: 12px; margin-top: 20px; }
.btn { flex: 1; min-height: 46px; padding: 8px; }
</style>
