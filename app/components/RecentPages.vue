<script setup lang="ts">
// 地球の画面の「最近のページ」：この端末で作った・開いた街ページへ戻る入口（docs/frontend-plan.md §6.6）。
// 端末の中だけの履歴で、ほかの人には見えない。サービス内の一覧・検索ではない（MVP USM §7）。
// 見た目は共有シート（ShareSheet.vue）と同じ系統。履歴がないときは入口を出さない
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { RecentPage } from '../domain/recentPages'
import { TOWN_TYPE_INFO } from '../domain/townTypes'

defineProps<{ pages: readonly RecentPage[] }>()

const emit = defineEmits<{
  open: [id: string]
  remove: [id: string]
}>()

const open = ref(false)
const entry = ref<HTMLButtonElement | null>(null)
const firstItem = ref<HTMLButtonElement[]>([])

async function setOpen(value: boolean): Promise<void> {
  open.value = value
  await nextTick()
  // 開いたら最初のページへ、閉じたら入口へフォーカスを移す
  if (value) firstItem.value[0]?.focus()
  else entry.value?.focus()
}

function onKeydown(event: KeyboardEvent): void {
  if (open.value && event.key === 'Escape') void setOpen(false)
}

function choose(id: string): void {
  open.value = false
  emit('open', id)
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <button
    v-if="pages.length"
    ref="entry"
    type="button"
    class="entry"
    :aria-expanded="open"
    aria-controls="recent-pages"
    @click="setOpen(!open)"
  >
    <svg
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    ><circle
      cx="12"
      cy="12"
      r="8.5"
    /><path d="M12 7.5V12l3 2" /></svg>
    <span>最近のページ</span>
    <b aria-hidden="true">{{ pages.length }}</b>
  </button>

  <template v-if="open && pages.length">
    <button
      type="button"
      class="scrim"
      aria-label="最近のページを閉じる"
      @click="setOpen(false)"
    />
    <div
      id="recent-pages"
      class="sheet"
      role="dialog"
      aria-labelledby="recent-title"
    >
      <h2 id="recent-title">
        この端末で開いたページ
      </h2>
      <p>この端末にだけ保存されています。ほかの人には見えません。</p>
      <ul class="list">
        <li
          v-for="page in pages"
          :key="page.id"
          class="item"
        >
          <button
            ref="firstItem"
            type="button"
            class="go"
            @click="choose(page.id)"
          >
            <span class="name">{{ page.name }}</span>
            <span class="sub">{{ TOWN_TYPE_INFO[page.town].title }} · {{ TOWN_TYPE_INFO[page.town].sub }}</span>
          </button>
          <button
            type="button"
            class="remove"
            :aria-label="`${page.name} を履歴から消す`"
            @click="emit('remove', page.id)"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              aria-hidden="true"
            ><path d="M6 6l12 12M18 6L6 18" /></svg>
          </button>
        </li>
      </ul>
    </div>
  </template>
</template>

<style scoped>
/* スマホ：ヘッダーの下の段の左。ヘッダーの行は作成・地域・設定で埋まっているため */
.entry {
  position: absolute;
  top: 60px;
  left: 16px;
  z-index: 12;
  display: flex;
  align-items: center;
  gap: 6px;
  height: 40px;
  padding: 0 12px 0 10px;
  border-radius: 20px;
  border: 1px solid rgba(244, 241, 234, 0.22);
  background: rgba(1, 3, 10, 0.5);
  color: var(--color-text);
  font-family: var(--font-body);
  font-weight: 700;
  font-size: 12.5px;
  cursor: pointer;
  white-space: nowrap;
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  transition: background 0.2s ease;
}

.entry:hover {
  background: rgba(244, 241, 234, 0.12);
}

.entry b {
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  box-sizing: border-box;
  border-radius: 9px;
  background: rgba(244, 241, 234, 0.9);
  color: #06101e;
  font-family: var(--font-latin);
  font-size: 11px;
  line-height: 18px;
  text-align: center;
}

.scrim {
  position: absolute;
  inset: 0;
  z-index: 13;
  border: none;
  background: transparent;
  padding: 0;
  cursor: default;
}

.sheet {
  position: absolute;
  top: 106px;
  left: 12px;
  right: 12px;
  z-index: 14;
  max-height: calc(100% - 130px);
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
  padding: 16px;
  border-radius: 16px;
  border: 1px solid rgba(244, 241, 234, 0.18);
  background: rgba(6, 10, 22, 0.94);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.5);
  color: var(--color-text);
  animation: sheetIn 0.22s ease-out;
}

@keyframes sheetIn {
  0% {
    opacity: 0;
    transform: translateY(-6px);
  }

  100% {
    opacity: 1;
    transform: translateY(0);
  }
}

h2 {
  margin: 0 0 4px;
  font-size: 15px;
  font-weight: 900;
}

p {
  margin: 0 0 10px;
  font-size: 12px;
  line-height: 1.6;
  color: rgba(244, 241, 234, 0.7);
}

.list {
  margin: 0;
  padding: 0;
  list-style: none;
  overflow-y: auto;
}

.item {
  display: flex;
  align-items: center;
  gap: 4px;
  border-top: 1px solid rgba(244, 241, 234, 0.1);
}

.go {
  flex: 1 1 auto;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  min-height: 52px;
  padding: 8px 6px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--color-text);
  font-family: var(--font-body);
  text-align: left;
  cursor: pointer;
}

.go:hover {
  background: rgba(244, 241, 234, 0.08);
}

.name {
  max-width: 100%;
  font-family: var(--font-display);
  font-size: 16px;
  line-height: 1.3;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.sub {
  font-size: 11.5px;
  color: rgba(244, 241, 234, 0.62);
}

.remove {
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  border: none;
  border-radius: 22px;
  background: transparent;
  color: rgba(244, 241, 234, 0.7);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.remove:hover {
  background: rgba(244, 241, 234, 0.1);
  color: var(--color-text);
}

.entry:focus-visible,
.go:focus-visible,
.remove:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 2px;
}

/* PC：トップへ戻るボタンの右に並べ、シートはヘッダーの下に出す */
@media (min-width: 900px) and (min-height: 520px) {
  .entry {
    top: 12px;
    left: 82px;
    height: 40px;
  }

  .sheet {
    top: 64px;
    left: 20px;
    right: auto;
    width: 380px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sheet {
    animation: none;
  }
}
</style>
