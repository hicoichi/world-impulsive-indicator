<script setup lang="ts">
// SCR-03 感情表明ページ（MVP USM US-06〜US-08）。ヘッダー（戻る・ページ名・共有）、共有シート、トースト。
// 配置・寸法は UI モック（docs/MVP_SP版_画面遷移あり/App.dc.html）の値。
// モックにない状態（読み込み中・見つからない・読み込みの失敗）は、デザイン定義書 §6 に従って同じ画面に出す
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { PageInfo, TownImpulseKey } from '#shared/domain/page'
import type { PageSource } from '../data/pageSource'
import type { WorldSource } from '../data/worldSource'
import { pageUrl } from '../domain/screen'
import ShareSheet from './ShareSheet.vue'
import TownBoard from './TownBoard.vue'

const props = defineProps<{
  id: string
  pageSource: PageSource
  createSource: (pageId: string) => WorldSource<TownImpulseKey>
  /** 作成した直後なら、そのページ（取得し直さない） */
  initial?: PageInfo | null
  /** 開いたときに出す知らせ（作成直後など） */
  notice?: string | null
}>()

const emit = defineEmits<{
  back: []
  reopen: []
  /** ページを表示できた（この端末の履歴に残す） */
  visited: [page: PageInfo]
  /** ページが見つからなかった（履歴から外す） */
  missing: [id: string]
}>()

type Load = { state: 'loading' } | { state: 'ready', page: PageInfo } | { state: 'missing' } | { state: 'error' }

const load = ref<Load>(props.initial ? { state: 'ready', page: props.initial } : { state: 'loading' })
const shareOpen = ref(false)
const toast = ref<{ text: string, n: number, ms: number } | null>(null)
let toastTimer: ReturnType<typeof setTimeout> | undefined

/** トーストを出す時間（モックの 2.4 秒）。アニメーションもこの長さにする */
const TOAST_MS = 2400
/** 作成直後の知らせは、読む時間を長めにとる */
const NOTICE_MS = 4200

const page = computed(() => (load.value.state === 'ready' ? load.value.page : null))
const source = computed(() => (page.value ? props.createSource(page.value.id) : null))
const url = computed(() => (page.value && typeof location !== 'undefined' ? pageUrl(`${location.origin}${location.pathname}`, page.value.id) : ''))

function showToast(text: string, ms = TOAST_MS): void {
  toast.value = { text, n: (toast.value?.n ?? 0) + 1, ms }
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    toast.value = null
  }, ms)
}

async function fetchPage(): Promise<void> {
  load.value = { state: 'loading' }
  try {
    const found = await props.pageSource.fetchPage(props.id)
    load.value = found ? { state: 'ready', page: found } : { state: 'missing' }
    if (found) emit('visited', found)
    else emit('missing', props.id)
  }
  catch {
    load.value = { state: 'error' }
  }
}

onMounted(() => {
  if (props.initial) emit('visited', props.initial)
  else void fetchPage()
  if (props.notice) showToast(props.notice, NOTICE_MS)
})
onBeforeUnmount(() => clearTimeout(toastTimer))
</script>

<template>
  <div class="town-page">
    <TownBoard
      v-if="page && source"
      :key="page.id"
      :page="page"
      :source="source"
    />
    <div
      v-else
      class="status"
      :aria-busy="load.state === 'loading' || undefined"
    >
      <template v-if="load.state === 'loading'">
        <p
          class="status-text"
          role="status"
        >
          ページを読み込んでいます…
        </p>
      </template>
      <template v-else-if="load.state === 'missing'">
        <h1 class="status-title">
          このページは見つかりません
        </h1>
        <p class="status-text">
          URLが間違っているか、ページが公開されていない可能性があります。
        </p>
        <button
          type="button"
          class="status-button"
          @click="emit('back')"
        >
          トップへ戻る
        </button>
      </template>
      <template v-else-if="load.state === 'error'">
        <h1 class="status-title">
          ページを読み込めませんでした
        </h1>
        <p class="status-text">
          通信状態を確かめて、もう一度お試しください。
        </p>
        <div class="status-actions">
          <button
            type="button"
            class="status-button"
            @click="fetchPage"
          >
            もう一度読み込む
          </button>
          <button
            type="button"
            class="status-link"
            @click="emit('back')"
          >
            トップへ戻る
          </button>
        </div>
      </template>
    </div>

    <header class="head">
      <div class="left">
        <button
          type="button"
          class="icon"
          aria-label="トップページへ戻る"
          @click="emit('back')"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          ><path d="M15 5l-7 7 7 7" /></svg>
        </button>
        <div
          v-if="page"
          class="title"
        >
          <small>スパンコール・ウォッチャー</small>
          <h1>{{ page.name }}</h1>
        </div>
      </div>
      <button
        v-if="page"
        type="button"
        class="share"
        :aria-expanded="shareOpen"
        aria-label="このページを共有"
        @click="shareOpen = !shareOpen"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        ><path d="M10 14a4.5 4.5 0 0 0 6.4 0l3.2-3.2a4.5 4.5 0 0 0-6.4-6.4l-1 1" /><path d="M14 10a4.5 4.5 0 0 0-6.4 0l-3.2 3.2a4.5 4.5 0 0 0 6.4 6.4l1-1" /></svg>
        <span>共有</span>
      </button>
    </header>

    <ShareSheet
      v-if="shareOpen && page"
      :url="url"
      @close="shareOpen = false"
      @copied="showToast('URLをコピーしました')"
      @copy-failed="showToast('コピーできませんでした。URLを選んでコピーしてください')"
      @reopen="emit('reopen')"
    />

    <div
      class="toast-area"
      role="status"
      aria-live="polite"
    >
      <div
        v-if="toast"
        :key="toast.n"
        class="toast"
        :style="{ animationDuration: `${toast.ms}ms` }"
      >
        {{ toast.text }}
      </div>
    </div>
  </div>
</template>

<style scoped>
.town-page {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--color-space);
}

.head {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: 56px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 0 12px 0 16px;
  box-sizing: border-box;
  z-index: 12;
  pointer-events: none;
}

.left {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  pointer-events: auto;
}

.icon {
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  border-radius: 22px;
  border: 1px solid rgba(244, 241, 234, 0.22);
  background: rgba(1, 3, 10, 0.45);
  color: var(--color-text);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  padding: 0;
  transition: background 0.2s ease;
}

.icon:hover {
  background: rgba(244, 241, 234, 0.12);
}

.title {
  min-width: 0;
}

.title small {
  display: block;
  font-family: var(--font-body);
  font-weight: 700;
  font-size: 9.5px;
  letter-spacing: 0.16em;
  color: rgba(244, 241, 234, 0.6);
  white-space: nowrap;
}

.title h1 {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 19px;
  line-height: 1.2;
  color: var(--color-text);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 56vw;
}

.share {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  gap: 7px;
  height: 44px;
  padding: 0 13px;
  border-radius: 22px;
  border: none;
  background: var(--color-text);
  color: #06101e;
  font-family: var(--font-body);
  font-weight: 900;
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
  box-shadow: 0 6px 24px rgba(200, 225, 255, 0.2);
  pointer-events: auto;
}

/* スマホは文字を隠しアイコンだけ（モックどおり）。名前は aria-label で読める */
.share span {
  display: none;
}

.icon:focus-visible,
.share:focus-visible,
.status-button:focus-visible,
.status-link:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 3px;
}

.status {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 0 24px;
  text-align: center;
  color: var(--color-text);
}

.status-title {
  margin: 0;
  font-family: var(--font-display);
  font-weight: 400;
  font-size: clamp(20px, 5vw, 30px);
  line-height: 1.3;
}

.status-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.7;
  color: rgba(244, 241, 234, 0.75);
}

.status-actions {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.status-button {
  margin-top: 8px;
  height: 52px;
  padding: 0 28px;
  border: none;
  border-radius: 26px;
  background: var(--color-text);
  color: #06101e;
  font-family: var(--font-body);
  font-weight: 900;
  font-size: 15px;
  letter-spacing: 0.06em;
  cursor: pointer;
}

.status-link {
  height: 40px;
  padding: 0 8px;
  border: none;
  background: transparent;
  color: #9fd2ff;
  font-family: var(--font-body);
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.toast-area {
  position: absolute;
  left: 16px;
  right: 16px;
  top: 72px;
  z-index: 15;
  display: flex;
  justify-content: center;
  pointer-events: none;
}

.toast {
  max-width: 100%;
  box-sizing: border-box;
  padding: 10px 16px;
  border-radius: 20px;
  background: rgba(244, 241, 234, 0.95);
  color: #06101e;
  font-weight: 900;
  font-size: 13px;
  line-height: 1.5;
  text-align: center;
  animation: toast 2.4s ease forwards;
}

@keyframes toast {
  0% {
    opacity: 0;
    transform: translateY(-6px);
  }

  10% {
    opacity: 1;
    transform: translateY(0);
  }

  80% {
    opacity: 1;
  }

  100% {
    opacity: 0;
  }
}

@media (min-width: 900px) and (min-height: 520px) {
  .head {
    height: 64px;
    padding: 0 20px 0 28px;
  }

  .title small {
    font-size: 10.5px;
  }

  .title h1 {
    font-size: 26px;
    max-width: 46vw;
  }

  .share {
    padding: 0 18px 0 14px;
  }

  .share span {
    display: inline;
  }
}

@media (prefers-reduced-motion: reduce) {
  .toast {
    animation: none;
  }
}
</style>
