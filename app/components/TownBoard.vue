<script setup lang="ts">
// 街ページの横スクロール（骨を埋めたい → 一揆したい → 荷物をまとめたい）。UI モック（KnSwipe）の構成。
// 集計・上限はページ ID ごとに独立する（MVP USM US-07）。
// レア演出はページの作成時の設定に従い、閲覧者は切り替えられない（US-04、デザイン定義書 §4.4）
import { onBeforeUnmount, onMounted } from 'vue'
import { TOWN_IMPULSE_KEYS, TOWN_IMPULSE_LABELS, type PageInfo, type TownImpulseKey } from '#shared/domain/page'
import { useWorld } from '../composables/useWorld'
import type { WorldSource } from '../data/worldSource'
import { TOWN_THEMES } from '../domain/impulseTheme'
import type { SceneEngineFactory } from '../visuals/sceneEngine'
import { createTownEngine } from '../visuals/town/engine'
import ImpulseIcon from './ImpulseIcon.vue'
import ImpulseScene from './ImpulseScene.vue'
import LoopTrack from './LoopTrack.vue'

const props = defineProps<{
  page: PageInfo
  source: WorldSource<TownImpulseKey>
}>()

// 街ページは位置情報を使わない（函南町版と同じ）
const world = useWorld({
  source: props.source,
  keys: TOWN_IMPULSE_KEYS,
  allowRare: () => props.page.rare,
})

onMounted(() => world.start())
onBeforeUnmount(() => world.stop())

const engineOf = (impulse: TownImpulseKey): SceneEngineFactory => options => createTownEngine({ ...options, impulse, town: props.page.town })
</script>

<template>
  <LoopTrack
    :items="TOWN_IMPULSE_KEYS"
    :labels="TOWN_IMPULSE_LABELS"
  >
    <template #panel="{ item, clone }">
      <ImpulseScene
        :label="TOWN_IMPULSE_LABELS[item]"
        :theme="TOWN_THEMES[item]"
        :view="world.views[item].value"
        :clone="clone"
        :vote="() => world.vote(item)"
        :create-engine="engineOf(item)"
      >
        <template #icon>
          <ImpulseIcon :impulse="item" />
        </template>
      </ImpulseScene>
    </template>
  </LoopTrack>
</template>
