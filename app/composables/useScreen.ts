// いまの画面（トップ・作成・街ページ）。URL のハッシュと同期する（app/domain/screen.ts）。
// 履歴は増やさずにハッシュを書き換える（モックどおり。戻る操作は画面内のボタンで行う）

import { onBeforeUnmount, onMounted, readonly, ref } from 'vue'
import { hashOfScreen, screenOfHash, type Screen } from '../domain/screen'

export function useScreen() {
  const screen = ref<Screen>({ name: 'top' })
  /** 画面を作り直すための番号（同じページを開き直したときに、初めて開いたときと同じにする） */
  const visit = ref(0)

  function writeHash(next: Screen): void {
    const hash = hashOfScreen(next)
    if (location.hash === hash) return
    try {
      history.replaceState(history.state, '', hash || `${location.pathname}${location.search}`)
    }
    catch {
      // 書き換えられない環境でも、画面の切替は続ける
    }
  }

  function go(next: Screen): void {
    screen.value = next
    visit.value++
    writeHash(next)
  }

  function onHashChange(): void {
    const next = screenOfHash(location.hash)
    if (next.name === 'page' && screen.value.name === 'page' && screen.value.id === next.id) return
    screen.value = next
    visit.value++
  }

  // 共有 URL で開いたときは、その街ページから始める
  onMounted(() => {
    screen.value = screenOfHash(location.hash)
    window.addEventListener('hashchange', onHashChange)
  })
  onBeforeUnmount(() => window.removeEventListener('hashchange', onHashChange))

  return { screen: readonly(screen), visit: readonly(visit), go }
}
