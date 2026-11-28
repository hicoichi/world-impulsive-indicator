<script setup lang="ts">
// サービスのトップ・地球・ページ作成・街ページを、リロードせずに切り替える。
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { IMPULSE_KEYS, IMPULSE_LABELS, type ImpulseKey } from '#shared/domain/impulse'
import type { PageInfo } from '#shared/domain/page'
import CreatePage from './components/CreatePage.vue'
import HomeScreen from './components/HomeScreen.vue'
import ImpulseIcon from './components/ImpulseIcon.vue'
import ImpulseScene from './components/ImpulseScene.vue'
import LoopTrack from './components/LoopTrack.vue'
import RecentPages from './components/RecentPages.vue'
import RegionPill from './components/RegionPill.vue'
import SettingsMenu from './components/SettingsMenu.vue'
import TownPage from './components/TownPage.vue'
import { useRareSetting } from './composables/useRareSetting'
import { useRecentPages } from './composables/useRecentPages'
import { useRegion } from './composables/useRegion'
import { useScreen } from './composables/useScreen'
import { useWorld } from './composables/useWorld'
import { createPageSource, createTownSource, createWorldSource } from './data/createWorldSource'
import { IMPULSE_THEMES } from './domain/impulseTheme'
import type { SceneEngineFactory } from './visuals/sceneEngine'
import { createEngine } from './visuals/stage'

const config = useRuntimeConfig()
const apiBaseUrl = String(config.public.apiBaseUrl ?? '')
const region = useRegion()
const rare = useRareSetting()
const recent = useRecentPages()
const world = useWorld({
  source: createWorldSource(apiBaseUrl),
  region: () => region.region.value,
  allowRare: () => rare.enabled.value,
})
const pageSource = createPageSource(apiBaseUrl)
const createSource = (pageId: string) => createTownSource(apiBaseUrl, pageId)

const { screen, visit, go } = useScreen()
const isTop = computed(() => screen.value.name === 'top')
useHead(() => isTop.value
  ? {
      title: 'WORLD IMPULSIVE INDICATOR',
      meta: [{ name: 'description', content: '作品や街など関心のあるものに気持ちを向けるページを作ろう。' }],
    }
  : {})

const isEarth = computed(() => screen.value.name === 'earth')
const earthOpened = ref(false)
const pageId = computed(() => (screen.value.name === 'page' ? screen.value.id : null))

/** 作成した直後のページ（取得し直さずに表示する）と、そのときに出す知らせ */
const justCreated = ref<PageInfo | null>(null)
const CREATED_NOTICE = 'ページができました。「共有」からURLをコピーして保存できます'

/** 切替の光。同じアニメーションを続けて起こせるよう A と B を交互にする */
const warp = ref<0 | 1 | 2>(0)
/** 一度でも切り替えたか（最初の表示では入場の演出をしない） */
const switched = ref(false)

watch(visit, () => {
  warp.value = warp.value === 1 ? 2 : 1
  switched.value = true
})

// 地球を初めて開くまで投票画面をマウントせず、戻ったときは表示状態を引き継ぐ。
watch(isEarth, (earth) => {
  if (earth) {
    earthOpened.value = true
    world.start()
  }
  else world.stop()
})

function goTop(): void {
  justCreated.value = null
  go({ name: 'top' })
}

function onCreated(page: PageInfo): void {
  justCreated.value = page
  go({ name: 'page', id: page.id })
}

function reopen(): void {
  if (!pageId.value) return
  // 開き直したページは、共有先で初めて開いたときと同じ状態から始める（取得し直す）
  justCreated.value = null
  go({ name: 'page', id: pageId.value })
}

// 保存した地方・設定の読み直しと取得は、ブラウザでだけ行う（静的生成のときは通信しない）
onMounted(() => {
  region.restore()
  rare.restore()
  recent.restore()
})
onBeforeUnmount(() => world.stop())

const worldEngine = (impulse: ImpulseKey): SceneEngineFactory => options => createEngine({ ...options, impulse })

const warpBackground = computed(() => (isTop.value
  ? 'radial-gradient(circle at 55% 50%, rgba(180,210,255,0.4), rgba(80,120,255,0.12) 40%, rgba(0,0,0,0) 70%)'
  : 'radial-gradient(circle at 55% 50%, rgba(170,255,200,0.3), rgba(120,170,255,0.12) 40%, rgba(0,0,0,0) 70%)'))
</script>

<template>
  <main class="app">
    <div
      v-if="isTop"
      class="layer"
      :class="{ enter: switched }"
      data-screen="top"
    >
      <HomeScreen
        @create="go({ name: 'create' })"
        @earth="go({ name: 'earth' })"
      />
    </div>

    <div
      v-if="earthOpened"
      v-show="isEarth"
      class="layer"
      :class="{ enter: switched && isEarth }"
      data-screen="earth"
      :aria-hidden="!isEarth || undefined"
      :inert="!isEarth"
    >
      <LoopTrack
        :items="IMPULSE_KEYS"
        :labels="IMPULSE_LABELS"
      >
        <template #panel="{ item, clone }">
          <ImpulseScene
            :label="IMPULSE_LABELS[item]"
            :theme="IMPULSE_THEMES[item]"
            :view="world.views[item].value"
            :clone="clone"
            :origin-region="region.region.value"
            :vote="() => world.vote(item)"
            :create-engine="worldEngine(item)"
          >
            <template #icon>
              <ImpulseIcon :impulse="item" />
            </template>
          </ImpulseScene>
        </template>
      </LoopTrack>

      <RecentPages
        :pages="recent.pages.value"
        @open="id => go({ name: 'page', id })"
        @remove="recent.remove"
      />

      <header class="head">
        <button
          type="button"
          class="new home-link"
          aria-label="トップへ戻る"
          @click="goTop"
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
          ><path d="m15 18-6-6 6-6" /></svg>
        </button>
        <div class="right">
          <!-- ページ作成は二次的な導線。投票ボタンより目立たせない（デザイン定義書 §5 SCR-01） -->
          <button
            type="button"
            class="new"
            @click="go({ name: 'create' })"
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
            ><path d="M12 5v14M5 12h14" /></svg>
            <span>新しいページを作る</span>
          </button>
          <RegionPill
            :region="region.region.value"
            :status="region.status.value"
            @toggle="region.toggle()"
          />
          <SettingsMenu
            :rare-enabled="rare.enabled.value"
            @toggle-rare="rare.toggle()"
          />
        </div>
      </header>
    </div>

    <div
      v-if="screen.name === 'create'"
      :key="`create-${visit}`"
      class="layer enter"
      data-screen="create"
    >
      <CreatePage
        :source="pageSource"
        @back="goTop"
        @created="onCreated"
      />
    </div>

    <div
      v-if="pageId"
      :key="`page-${visit}`"
      class="layer enter"
      data-screen="page"
    >
      <TownPage
        :id="pageId"
        :page-source="pageSource"
        :create-source="createSource"
        :initial="justCreated && justCreated.id === pageId ? justCreated : null"
        :notice="justCreated && justCreated.id === pageId ? CREATED_NOTICE : null"
        @back="goTop"
        @reopen="reopen"
        @visited="recent.visit"
        @missing="recent.remove"
      />
    </div>

    <div
      class="warp"
      :class="{ warpA: warp === 1, warpB: warp === 2 }"
      :style="{ background: warpBackground }"
      aria-hidden="true"
    />
  </main>
</template>

<style scoped>
.app {
  position: relative;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
  background: var(--color-space);
}

.layer {
  position: absolute;
  inset: 0;
}

/* 切り替えて入ってきた画面：少し大きくぼけた状態から戻る */
.layer.enter {
  animation: enter 0.7s cubic-bezier(0.2, 0.8, 0.2, 1);
}

@keyframes enter {
  0% {
    opacity: 0;
    transform: scale(1.06);
    filter: blur(8px);
  }

  100% {
    opacity: 1;
    transform: scale(1);
    filter: blur(0);
  }
}

.warp {
  position: absolute;
  inset: 0;
  z-index: 9;
  pointer-events: none;
  opacity: 0;
}

.warpA {
  animation: warpA 0.8s ease-out;
}

.warpB {
  animation: warpB 0.8s ease-out;
}

@keyframes warpA {
  0% {
    opacity: 0.85;
  }

  100% {
    opacity: 0;
  }
}

@keyframes warpB {
  0% {
    opacity: 0.85;
  }

  100% {
    opacity: 0;
  }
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
  padding: 0 12px 0 16px;
  box-sizing: border-box;
  z-index: 12;
  pointer-events: none;
}

.right {
  display: flex;
  align-items: center;
  gap: 10px;
  pointer-events: auto;
}

.new {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 44px;
  padding: 0 16px 0 13px;
  border-radius: 22px;
  border: 1px solid rgba(244, 241, 234, 0.32);
  background: rgba(1, 3, 10, 0.5);
  color: var(--color-text);
  font-family: var(--font-body);
  font-weight: 700;
  font-size: 13px;
  letter-spacing: 0.04em;
  cursor: pointer;
  white-space: nowrap;
  -webkit-backdrop-filter: blur(8px);
  backdrop-filter: blur(8px);
  transition: background 0.2s ease, border-color 0.2s ease;
}

.home-link {
  justify-content: center;
  width: 44px;
  padding: 0;
  pointer-events: auto;
}

.new:hover {
  background: rgba(244, 241, 234, 0.12);
  border-color: rgba(244, 241, 234, 0.55);
}

.new:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 3px;
}

/* 幅の狭いスマホでは、ボタンの余白を詰めて3つを1行に収める */
@media (max-width: 374px) {
  .new {
    padding: 0 12px 0 10px;
    font-size: 12px;
  }

  .right {
    gap: 6px;
  }
}

@media (min-width: 900px) and (min-height: 520px) {
  .head {
    height: 64px;
    padding: 0 20px 0 28px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .layer.enter,
  .warpA,
  .warpB {
    animation: none;
  }
}
</style>
