<script setup lang="ts">
// SCR-02 ページ作成画面（MVP USM US-02〜US-05）。配置・寸法は UI モック（docs/MVP_SP版_画面遷移あり/Create.dc.html）の値。
// モックにない状態（作成中・入力の誤り・作成の失敗）は、デザイン定義書 §6 に従って同じ画面の中に出す。
// 作成に失敗しても入力は残し、もう一度押せるようにする
import { computed, ref } from 'vue'
import { normalizePageName, PAGE_NAME_MAX_LENGTH, TOWN_TYPES, type PageInfo, type PageNameError, type TownType } from '#shared/domain/page'
import type { PageSource } from '../data/pageSource'
import { DEFAULT_RARE, TOWN_TYPE_INFO, townCode } from '../domain/townTypes'
import TownPreview from './TownPreview.vue'

const props = defineProps<{ source: PageSource }>()

const emit = defineEmits<{
  back: []
  created: [page: PageInfo]
}>()

const name = ref('')
const town = ref<TownType>('a')
const rare = ref(DEFAULT_RARE)
const submitting = ref(false)
/** 作成の失敗（通信・作りすぎ）。名前の誤りは nameError に出す */
const failure = ref<string | null>(null)
/** サーバーに名前を断られたとき（画面の検証をすり抜けたとき） */
const serverNameError = ref<PageNameError | null>(null)

const NAME_MESSAGES: Record<PageNameError, string> = {
  empty: 'ページ名を入力してください',
  too_long: `ページ名は${PAGE_NAME_MAX_LENGTH}文字までです`,
  invalid_character: 'ページ名に使えない文字（改行・制御文字など）が含まれています',
}

const checked = computed(() => normalizePageName(name.value))
const trimmed = computed(() => (checked.value.ok ? checked.value.name : ''))
/** 入力中に出す誤り。空欄は押せないボタンで示し、文章では出さない */
const nameError = computed(() => {
  if (serverNameError.value) return NAME_MESSAGES[serverNameError.value]
  const result = checked.value
  if (result.ok || result.error === 'empty') return null
  return NAME_MESSAGES[result.error]
})
const canCreate = computed(() => checked.value.ok && !submitting.value)
const current = computed(() => TOWN_TYPE_INFO[town.value])

function onName(event: Event): void {
  if (!(event.target instanceof HTMLInputElement)) return
  name.value = event.target.value
  serverNameError.value = null
  failure.value = null
}

async function create(): Promise<void> {
  const result = checked.value
  if (!result.ok || submitting.value) return
  // 二重送信を防ぐ（MVP USM US-05）
  submitting.value = true
  failure.value = null
  try {
    const created = await props.source.createPage({ name: result.name, town: town.value, rare: rare.value })
    if (created.status === 'created') {
      emit('created', created.page)
      return
    }
    if (created.status === 'invalid_name') serverNameError.value = created.error
    else failure.value = '短い時間に作れるページの数を超えました。しばらくしてから、もう一度お試しください。'
  }
  catch {
    failure.value = 'ページを作れませんでした。通信状態を確かめて、もう一度お試しください。'
  }
  finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="create-page">
    <div class="scroll">
      <div class="top">
        <button
          type="button"
          class="back"
          aria-label="トップへ戻る"
          @click="emit('back')"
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
          ><path d="M15 5l-7 7 7 7" /></svg>
          <span>もどる</span>
        </button>
      </div>

      <div class="preview">
        <TownPreview
          :town="town"
          preview="big"
        />
        <div
          class="pvname"
          aria-hidden="true"
        >
          <small>{{ townCode(town) }}</small>
          <div :class="{ ph: !trimmed }">
            {{ trimmed || 'ページ名' }}
          </div>
        </div>
      </div>

      <form
        class="panel"
        novalidate
        @submit.prevent="create"
      >
        <h1 class="h">
          新しいページを作る
        </h1>
        <p class="lead">
          街の名前とビジュアルを選ぶだけで、その街への衝動を表明できるページができます。
        </p>

        <div class="field">
          <div class="step">
            <b>01</b><label for="create-name">ページ名</label>
          </div>
          <input
            id="create-name"
            class="input"
            :class="{ invalid: nameError }"
            type="text"
            :maxlength="PAGE_NAME_MAX_LENGTH"
            autocomplete="off"
            enterkeyhint="done"
            placeholder="例：札幌市、横浜市、渋谷区"
            :value="name"
            :aria-invalid="nameError ? true : undefined"
            aria-describedby="create-name-hint create-name-error"
            @input="onName"
          >
          <p
            id="create-name-hint"
            class="hint"
          >
            入力した名前がそのままページのタイトルになります（{{ PAGE_NAME_MAX_LENGTH }}文字まで）
          </p>
          <p
            id="create-name-error"
            class="error"
            role="alert"
          >
            {{ nameError ?? '' }}
          </p>
        </div>

        <div class="field">
          <div class="step">
            <b>02</b><span id="create-town-label">街のビジュアル</span>
          </div>
          <div
            class="cards"
            role="radiogroup"
            aria-labelledby="create-town-label"
          >
            <button
              v-for="id in TOWN_TYPES"
              :key="id"
              type="button"
              class="card"
              :class="{ on: id === town }"
              role="radio"
              :aria-checked="id === town"
              :aria-label="`${TOWN_TYPE_INFO[id].title}（${TOWN_TYPE_INFO[id].sub}）`"
              :data-town="id"
              @click="town = id"
            >
              <div class="thumb">
                <TownPreview
                  :town="id"
                  preview="thumb"
                />
              </div>
              <div
                v-if="id === town"
                class="check"
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="3"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                ><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              </div>
              <div class="cap">
                <b>{{ TOWN_TYPE_INFO[id].title }}</b><span class="sub">{{ TOWN_TYPE_INFO[id].sub }}</span>
              </div>
            </button>
          </div>
          <p class="desc">
            {{ current.title }}：{{ current.desc }}
          </p>
        </div>

        <div class="field">
          <div class="step">
            <b>03</b><span id="create-rare-label">レア演出</span>
          </div>
          <div
            class="seg"
            role="radiogroup"
            aria-labelledby="create-rare-label"
          >
            <span
              class="pill"
              :class="{ off: !rare }"
              aria-hidden="true"
            />
            <button
              type="button"
              :class="{ on: rare }"
              role="radio"
              :aria-checked="rare"
              @click="rare = true"
            >
              ON
            </button>
            <button
              type="button"
              :class="{ on: !rare }"
              role="radio"
              :aria-checked="!rare"
              @click="rare = false"
            >
              OFF
            </button>
          </div>
          <p class="hint">
            {{ rare ? 'ON：通常の演出に加えて、ときどき特別な演出が起きます' : 'OFF：通常の演出のみが起きます' }}
          </p>
        </div>

        <div class="note">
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
          ><rect
            x="5"
            y="10.5"
            width="14"
            height="10"
            rx="2"
          /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></svg>
          <span>ページ名・街のビジュアル・レア演出は、作成後に変更できません。</span>
        </div>

        <p
          class="failure"
          role="alert"
        >
          {{ failure ?? '' }}
        </p>
        <button
          type="submit"
          class="go"
          :disabled="!canCreate"
          :aria-busy="submitting || undefined"
        >
          {{ submitting ? '作成中…' : 'ページを作る' }}
        </button>
      </form>
    </div>
  </div>
</template>

<style scoped>
.create-page {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--color-space);
  color: var(--color-text);
}

.scroll {
  position: absolute;
  inset: 0;
  overflow-x: hidden;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.top {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 60px;
  padding: 0 12px;
}

.back {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 44px;
  padding: 0 14px 0 10px;
  border-radius: 22px;
  border: 1px solid rgba(244, 241, 234, 0.22);
  background: rgba(1, 3, 10, 0.45);
  color: var(--color-text);
  font-family: var(--font-body);
  font-weight: 700;
  font-size: 13px;
  cursor: pointer;
}

.back:hover {
  background: rgba(244, 241, 234, 0.1);
}

.preview {
  position: relative;
  height: 300px;
  margin: 0 0 4px;
}

.pvname {
  position: absolute;
  left: 0;
  right: 0;
  top: 14px;
  text-align: center;
  pointer-events: none;
  z-index: 2;
}

.pvname small {
  display: block;
  font-family: var(--font-latin);
  font-weight: 600;
  font-size: 10.5px;
  letter-spacing: 0.26em;
  color: rgba(244, 241, 234, 0.6);
  margin-bottom: 6px;
}

.pvname div {
  font-family: var(--font-display);
  font-size: 24px;
  line-height: 1.2;
  color: var(--color-text);
  text-shadow: 0 0 24px rgba(150, 200, 255, 0.45);
  padding: 0 20px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pvname div.ph {
  color: rgba(244, 241, 234, 0.5);
}

.panel {
  position: relative;
  padding: 0 16px 32px;
  box-sizing: border-box;
  margin: 0;
}

.h {
  font-family: var(--font-display);
  font-weight: 400;
  font-size: 22px;
  line-height: 1.3;
  margin: 4px 0;
}

.lead {
  margin: 0 0 22px;
  font-size: 13px;
  line-height: 1.7;
  color: rgba(244, 241, 234, 0.72);
}

.step {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin: 0 0 10px;
}

.step b {
  font-family: var(--font-latin);
  font-weight: 700;
  font-size: 11px;
  letter-spacing: 0.2em;
  color: rgba(244, 241, 234, 0.55);
}

.step label,
.step span {
  font-weight: 700;
  font-size: 15px;
  color: var(--color-text);
}

.field {
  margin: 0 0 26px;
}

.input {
  display: block;
  width: 100%;
  box-sizing: border-box;
  height: 54px;
  padding: 0 16px;
  border-radius: 14px;
  border: 1px solid rgba(244, 241, 234, 0.26);
  background: rgba(244, 241, 234, 0.06);
  color: #fff;
  font-family: var(--font-body);
  font-weight: 700;
  font-size: 18px;
  outline: none;
  transition: border-color 0.2s ease, background 0.2s ease;
}

.input::placeholder {
  color: rgba(244, 241, 234, 0.4);
  font-weight: 500;
  font-size: 15px;
}

.input:focus {
  border-color: rgba(160, 210, 255, 0.9);
  background: rgba(160, 210, 255, 0.08);
}

/* 入力の誤り：枠の色だけに頼らず、下に文章でも出す（デザイン定義書 §7） */
.input.invalid {
  border-color: #ff9a85;
}

.hint {
  margin: 8px 2px 0;
  font-size: 11.5px;
  color: rgba(244, 241, 234, 0.6);
}

.error {
  margin: 6px 2px 0;
  font-size: 12.5px;
  font-weight: 700;
  color: #ffb4a3;
}

.error:empty,
.failure:empty {
  display: none;
}

.cards {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 8px;
}

.card {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  padding: 0;
  border-radius: 14px;
  border: 1px solid rgba(244, 241, 234, 0.18);
  background: rgba(244, 241, 234, 0.04);
  color: var(--color-text);
  font-family: var(--font-body);
  cursor: pointer;
  overflow: hidden;
  text-align: left;
  transition: border-color 0.2s ease, box-shadow 0.2s ease, transform 0.12s ease;
}

.card:hover {
  border-color: rgba(244, 241, 234, 0.45);
}

.card:active {
  transform: scale(0.97);
}

/* 選択中：太い枠・外側の光・チェック（色だけに頼らない） */
.card.on {
  border: 2px solid var(--color-text);
  box-shadow: 0 0 0 3px rgba(160, 210, 255, 0.25), 0 10px 30px rgba(120, 180, 255, 0.25);
}

.card:focus-visible,
.seg button:focus-visible,
.go:focus-visible,
.back:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 3px;
}

.thumb {
  position: relative;
  height: 84px;
  pointer-events: none;
}

.cap {
  padding: 6px 8px 8px;
}

.cap b {
  display: block;
  font-weight: 900;
  font-size: 11.5px;
  letter-spacing: 0.02em;
}

.cap .sub {
  display: none;
  font-size: 11.5px;
  color: rgba(244, 241, 234, 0.66);
  margin-top: 2px;
}

.check {
  position: absolute;
  right: 6px;
  top: 6px;
  width: 22px;
  height: 22px;
  border-radius: 11px;
  background: var(--color-text);
  color: #06101e;
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 2;
}

.desc {
  margin: 10px 2px 0;
  font-size: 12.5px;
  color: rgba(244, 241, 234, 0.72);
}

.seg {
  position: relative;
  display: flex;
  padding: 3px;
  border-radius: 24px;
  border: 1px solid rgba(244, 241, 234, 0.22);
  background: rgba(1, 3, 10, 0.55);
  width: max-content;
}

.seg button {
  position: relative;
  z-index: 1;
  height: 40px;
  min-width: 96px;
  padding: 0 18px;
  border: none;
  border-radius: 20px;
  background: transparent;
  color: rgba(244, 241, 234, 0.72);
  font-family: var(--font-latin);
  font-weight: 700;
  font-size: 14px;
  letter-spacing: 0.16em;
  cursor: pointer;
  transition: color 0.3s ease;
}

.seg button.on {
  color: #06101e;
}

.pill {
  position: absolute;
  top: 3px;
  bottom: 3px;
  left: 3px;
  width: calc(50% - 3px);
  border-radius: 20px;
  background: var(--color-text);
  box-shadow: 0 0 22px rgba(244, 241, 234, 0.35);
  transition: transform 0.45s cubic-bezier(0.3, 1.3, 0.5, 1);
}

.pill.off {
  transform: translateX(100%);
}

.note {
  display: flex;
  gap: 10px;
  align-items: flex-start;
  margin: 4px 0 16px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid rgba(255, 205, 120, 0.35);
  background: rgba(255, 190, 90, 0.08);
  font-size: 12.5px;
  line-height: 1.65;
  color: rgba(255, 236, 205, 0.95);
}

.note svg {
  flex: 0 0 auto;
  margin-top: 2px;
  color: #ffd27a;
}

.failure {
  margin: 0 0 12px;
  padding: 10px 14px;
  border-radius: 12px;
  border: 1px solid rgba(255, 150, 130, 0.45);
  background: rgba(255, 110, 90, 0.1);
  font-size: 12.5px;
  line-height: 1.6;
  color: #ffd0c5;
}

.go {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  width: 100%;
  height: 60px;
  border: none;
  border-radius: 30px;
  background: var(--color-text);
  color: #06101e;
  font-family: var(--font-body);
  font-weight: 900;
  font-size: 18px;
  letter-spacing: 0.08em;
  cursor: pointer;
  box-shadow: 0 10px 40px rgba(200, 225, 255, 0.25);
  transition: transform 0.12s ease, opacity 0.2s ease;
}

.go:active {
  transform: scale(0.97);
}

.go[disabled] {
  opacity: 0.35;
  cursor: not-allowed;
  box-shadow: none;
}

/* PC：左にフォーム、右に大きなプレビュー（モックの .cr-wide） */
@media (min-width: 900px) and (min-height: 520px) {
  .scroll {
    overflow: hidden;
  }

  .top {
    position: absolute;
    left: 28px;
    top: 10px;
    z-index: 4;
    height: 44px;
    padding: 0;
  }

  .preview {
    position: absolute;
    left: 460px;
    right: 0;
    top: 0;
    bottom: 0;
    height: auto;
    margin: 0;
  }

  .pvname {
    top: 84px;
  }

  .pvname small {
    font-size: 12px;
  }

  .pvname div {
    font-size: 40px;
  }

  .panel {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: 460px;
    padding: 84px 36px 36px 40px;
    overflow-y: auto;
    background: linear-gradient(90deg, rgba(4, 8, 20, 0.92), rgba(4, 8, 20, 0.72));
    border-right: 1px solid rgba(244, 241, 234, 0.1);
    z-index: 3;
  }

  .h {
    font-size: 30px;
    margin: 6px 0;
  }

  .cards {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
  }

  .thumb {
    height: 116px;
  }

  .cap {
    padding: 9px 12px 11px;
  }

  .cap b {
    font-size: 14px;
  }

  .cap .sub {
    display: block;
  }

  .desc {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pill,
  .card {
    transition: none;
  }
}
</style>
