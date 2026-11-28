<script setup lang="ts">
// 街ページの共有シート（MVP USM US-08）。URL の表示・コピー・「このURLを開く」。
// 配置・寸法は UI モック（docs/MVP_SP版_画面遷移あり/App.dc.html の .ap-sheet）の値。
// コピーの成否は呼び出し側がトーストで知らせる（成功・失敗とも画面内に出す）
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

const props = defineProps<{ url: string }>()

const emit = defineEmits<{
  close: []
  copied: []
  copyFailed: []
  reopen: []
}>()

const input = ref<HTMLInputElement | null>(null)
const copied = ref(false)

/** クリップボードの API が使えないときは、入力欄を選んで古い方法でコピーする */
function copyBySelection(): boolean {
  const el = input.value
  if (!el) return false
  el.focus()
  el.select()
  try {
    return document.execCommand('copy')
  }
  catch {
    return false
  }
}

async function copy(): Promise<void> {
  let ok = false
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(props.url)
      ok = true
    }
  }
  catch {
    ok = false
  }
  if (!ok) ok = copyBySelection()
  if (ok) {
    copied.value = true
    emit('copied')
  }
  else {
    // 失敗しても URL を選んだままにして、手でコピーできるようにする
    input.value?.select()
    emit('copyFailed')
  }
}

function selectAll(event: FocusEvent): void {
  if (event.target instanceof HTMLInputElement) event.target.select()
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === 'Escape') emit('close')
}

onMounted(async () => {
  window.addEventListener('keydown', onKeydown)
  await nextTick()
  input.value?.focus()
})
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <button
    type="button"
    class="scrim"
    aria-label="共有を閉じる"
    @click="emit('close')"
  />
  <div
    class="sheet"
    role="dialog"
    aria-labelledby="share-title"
  >
    <h2 id="share-title">
      このページを共有
    </h2>
    <p>URLを知っている人は誰でも、このページで衝動を表明できます。</p>
    <div class="urlrow">
      <input
        ref="input"
        class="url"
        type="text"
        readonly
        :value="url"
        aria-label="ページのURL"
        @focus="selectAll"
      >
      <button
        type="button"
        class="copy"
        :class="{ done: copied }"
        @click="copy"
      >
        {{ copied ? 'コピー済み' : 'コピー' }}
      </button>
    </div>
    <button
      type="button"
      class="reopen"
      @click="emit('reopen')"
    >
      このURLを開く
    </button>
  </div>
</template>

<style scoped>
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
  top: 62px;
  right: 12px;
  left: 12px;
  z-index: 14;
  box-sizing: border-box;
  padding: 16px;
  border-radius: 16px;
  border: 1px solid rgba(244, 241, 234, 0.18);
  background: rgba(6, 10, 22, 0.94);
  -webkit-backdrop-filter: blur(10px);
  backdrop-filter: blur(10px);
  box-shadow: 0 18px 50px rgba(0, 0, 0, 0.5);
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
  margin: 0 0 12px;
  font-size: 12px;
  line-height: 1.6;
  color: rgba(244, 241, 234, 0.7);
}

.urlrow {
  display: flex;
  gap: 8px;
}

.url {
  flex: 1 1 auto;
  min-width: 0;
  height: 44px;
  box-sizing: border-box;
  padding: 0 12px;
  border-radius: 12px;
  border: 1px solid rgba(244, 241, 234, 0.22);
  background: rgba(244, 241, 234, 0.06);
  color: #fff;
  font-family: var(--font-latin);
  font-weight: 600;
  font-size: 13px;
  letter-spacing: 0.02em;
  outline: none;
  -webkit-user-select: text;
  user-select: text;
}

.url:focus-visible {
  border-color: rgba(160, 210, 255, 0.9);
}

.copy {
  flex: 0 0 auto;
  height: 44px;
  padding: 0 16px;
  border-radius: 12px;
  border: none;
  background: #4fb8ff;
  color: #03182c;
  font-family: var(--font-body);
  font-weight: 900;
  font-size: 13px;
  cursor: pointer;
  min-width: 92px;
}

.copy.done {
  background: #7fd4a6;
}

.reopen {
  margin-top: 10px;
  height: 36px;
  padding: 0;
  border: none;
  background: transparent;
  color: #9fd2ff;
  font-family: var(--font-body);
  font-weight: 700;
  font-size: 12.5px;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
}

.copy:focus-visible,
.reopen:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 3px;
}

@media (min-width: 900px) and (min-height: 520px) {
  .sheet {
    left: auto;
    width: 380px;
    top: 68px;
    right: 20px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sheet {
    animation: none;
  }
}
</style>
