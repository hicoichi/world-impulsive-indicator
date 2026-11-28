<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useReducedMotion } from '../composables/useReducedMotion'
import { createEngine, type Engine } from '../visuals/stage'

defineEmits<{ create: [], earth: [] }>()

useHead({
  link: [{ rel: 'stylesheet', href: 'https://fonts.googleapis.com/css2?family=Shippori+Mincho&display=swap' }],
})

const root = ref<HTMLElement | null>(null)
const canvas = ref<HTMLCanvasElement | null>(null)
const stage = ref<HTMLElement | null>(null)
const reducedMotion = useReducedMotion()
let engine: Engine | undefined

onMounted(() => {
  if (!root.value || !canvas.value || !stage.value || !canvas.value.getContext('2d')) return
  engine = createEngine({
    canvas: canvas.value,
    root: root.value,
    stage: stage.value,
    impulse: 'exodus',
    ambient: true,
    intro: false,
    reducedMotion: reducedMotion.value,
  })
})
watch(reducedMotion, value => engine?.setReducedMotion(value))
onBeforeUnmount(() => engine?.destroy())
</script>

<template>
  <section
    ref="root"
    class="home"
    aria-labelledby="home-heading"
  >
    <div
      class="art"
      aria-hidden="true"
    >
      <canvas
        ref="canvas"
        class="sky"
      />
      <div
        ref="stage"
        class="stage"
      />
    </div>
    <svg
      class="mark"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.6"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle
        cx="12"
        cy="12"
        r="8.5"
      />
      <path d="M3.5 12h3.2l2-4.2 3.1 8.6 2.4-6.1 1.5 1.7h4.8" />
    </svg>

    <div class="copy">
      <p class="service">
        WORLD IMPULSIVE INDICATOR
      </p>
      <h1 id="home-heading">
        <span>応援したいものがある</span>
        <span>変わってほしいものがある</span>
      </h1>
      <p class="description">
        作品や街など関心のあるものに気持ちを向けるページを作ろう。
      </p>
      <div class="actions">
        <button
          type="button"
          class="primary"
          @click="$emit('create')"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <path d="M12 5v14M5 12h14" />
          </svg>
          街のページを作る
        </button>
        <button
          type="button"
          class="secondary"
          @click="$emit('earth')"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            aria-hidden="true"
          >
            <circle
              cx="12"
              cy="12"
              r="9"
            />
            <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
          </svg>
          地球の衝動を体験する
        </button>
      </div>
      <p class="note">
        現在は街のページ作成に対応しています
      </p>
    </div>
  </section>
</template>

<style scoped>
.home {
  position: relative;
  isolation: isolate;
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  box-sizing: border-box;
  height: 100%;
  overflow: auto;
  padding: clamp(172px, 45dvh, 390px) max(20px, env(safe-area-inset-right)) max(26px, env(safe-area-inset-bottom)) max(20px, env(safe-area-inset-left));
  background: radial-gradient(ellipse at 60% 25%, #0c203d, var(--color-space) 70%);
}

.art,
.art::after,
.sky {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.art {
  z-index: -1;
}

.art::after {
  content: '';
  background: linear-gradient(180deg, transparent 29%, rgba(1, 3, 10, 0.78) 54%, var(--color-space) 95%);
}

.stage {
  position: absolute;
  inset: 8px 0 48%;
}

.mark {
  position: absolute;
  top: max(16px, env(safe-area-inset-top));
  left: max(20px, env(safe-area-inset-left));
  color: #d2def0;
}

.copy {
  max-width: 440px;
  width: 100%;
  margin-inline: auto;
}

.service {
  margin: 0 0 12px;
  color: #aacdff;
  font: 700 0.875rem var(--font-latin);
  letter-spacing: 0.2em;
  text-shadow: 0 0 18px #78aaff99;
}

h1 {
  margin: 0;
  color: #fff;
  font-family: 'Shippori Mincho', 'Hiragino Mincho ProN', 'Yu Mincho', serif;
  font-weight: 400;
  font-size: min(1.5625rem, 6.4vw);
  line-height: 1.62;
  letter-spacing: 0.1em;
  text-shadow: 0 0 18px #bed7ff55, 0 0 42px #78aaff40;
}

h1 span {
  display: block;
}

.description {
  margin: 14px 0 0;
  font-size: 1rem;
  line-height: 1.75;
  color: #dddfe6;
}

.actions {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin-top: 22px;
}

.actions button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  min-height: 56px;
  padding: 8px 20px;
  border-radius: 32px;
  font: 900 1rem var(--font-body);
  cursor: pointer;
  transition: background-color 0.25s ease, box-shadow 0.25s ease;
}

.actions button:focus-visible {
  outline: 2px solid #fff;
  outline-offset: 3px;
}

.primary {
  border: 1px solid transparent;
  background: var(--color-text);
  color: #06101e;
  box-shadow: 0 10px 40px #c8e1ff42;
}

.primary:hover {
  background: #fff;
  box-shadow: 0 12px 42px #c8e1ff66;
}

.secondary {
  border: 1px solid #96c8ffb3;
  background: #142f655e;
  color: #eaf4ff;
  box-shadow: 0 0 24px #5aa0ff3b, inset 0 0 18px #5aa0ff2e;
}

.secondary:hover {
  background: #284fa078;
}

.note {
  margin: 12px 0 0;
  color: #c0c4cf;
  font-size: 0.8125rem;
  text-align: center;
}

@media (min-width: 900px) and (min-height: 520px) {
  .home {
    justify-content: center;
    padding: 48px 7%;
  }

  .mark {
    left: 7%;
    top: 24px;
  }

  .art::after {
    background: linear-gradient(90deg, #01030aeb 0%, #01030ab8 33%, transparent 72%);
  }

  .stage {
    inset: 9% 0 4% 40%;
  }

  .copy {
    max-width: none;
    width: fit-content;
    margin: 0;
  }

  .service {
    letter-spacing: 0.28em;
    margin-bottom: 22px;
  }

  h1 {
    font-size: clamp(2rem, 3.1vw, 3rem);
    line-height: 1.58;
    letter-spacing: 0.12em;
  }

  .description {
    margin-top: 24px;
  }

  .actions {
    flex-direction: row;
    gap: 14px;
    margin-top: 38px;
  }

  .actions button {
    min-height: 62px;
    min-width: clamp(210px, 19vw, 250px);
  }

  .note {
    margin-top: 16px;
    text-align: left;
  }
}

@media (prefers-reduced-motion: reduce) {
  .actions button {
    transition: none;
  }
}
</style>
