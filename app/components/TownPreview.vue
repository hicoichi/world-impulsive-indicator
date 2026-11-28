<script setup lang="ts">
// 作成画面の街のプレビュー（大きなプレビューと、カードのサムネイル）。衝動の色を持たない淡い光で描く。
// 街タイプを選び直したら、描画エンジンを作り直す。装飾なので読み上げない
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { TownType } from '#shared/domain/page'
import { useReducedMotion } from '../composables/useReducedMotion'
import type { SceneEngine } from '../visuals/sceneEngine'
import { createTownEngine, type TownPreview } from '../visuals/town/engine'

const props = defineProps<{
  town: TownType
  preview: TownPreview
}>()

const root = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const reducedMotion = useReducedMotion()
let engine: SceneEngine | null = null

function build(): void {
  engine?.destroy()
  engine = null
  if (!canvas.value || !root.value) return
  try {
    engine = createTownEngine({
      canvas: canvas.value,
      root: root.value,
      stage: root.value,
      intro: false,
      reducedMotion: reducedMotion.value,
      town: props.town,
      impulse: null,
      preview: props.preview,
    })
  }
  catch (error) {
    // 描画できなくても、名前と選択は使えるようにする
    console.warn('街のプレビューを描画できない', error)
  }
}

onMounted(build)
watch(() => props.town, build)
watch(reducedMotion, value => engine?.setReducedMotion(value))
onBeforeUnmount(() => engine?.destroy())
</script>

<template>
  <div
    ref="root"
    class="town-preview"
    aria-hidden="true"
  >
    <canvas
      ref="canvas"
      class="town-preview-canvas"
    />
  </div>
</template>

<style scoped>
/* 外側のクラス名は親（作成画面）の .preview と重ならない名前にする。子部品の一番外側の要素には親の scoped CSS も効くため */
.town-preview {
  position: absolute;
  inset: 0;
  overflow: hidden;
  background: var(--color-space);
}

.town-preview-canvas {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}
</style>
