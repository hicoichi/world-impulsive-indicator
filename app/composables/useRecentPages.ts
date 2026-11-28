// この端末で作った・開いた街ページの履歴（app/domain/recentPages.ts）。
// localStorage が使えない環境（プライベートモードなど）では、開いている間だけ覚える

import { readonly, ref } from 'vue'
import type { PageInfo } from '#shared/domain/page'
import { addRecent, parseRecent, removeRecent, type RecentPage } from '../domain/recentPages'

export const RECENT_PAGES_STORAGE_KEY = 'world-impulsive-indicator:recent-pages'

export interface RecentPagesStorage {
  get(): string | null
  set(value: string): void
}

function browserStorage(): RecentPagesStorage {
  return {
    get() {
      try {
        return globalThis.localStorage?.getItem(RECENT_PAGES_STORAGE_KEY) ?? null
      }
      catch {
        return null
      }
    },
    set(value) {
      try {
        globalThis.localStorage?.setItem(RECENT_PAGES_STORAGE_KEY, value)
      }
      catch {
        // 保存できなくても、開いている間は覚えている
      }
    },
  }
}

export function useRecentPages(options: { storage?: RecentPagesStorage, now?: () => number } = {}) {
  const storage = options.storage ?? browserStorage()
  const now = options.now ?? Date.now
  const pages = ref<RecentPage[]>([])

  function save(next: RecentPage[]): void {
    pages.value = next
    storage.set(JSON.stringify(next))
  }

  /** 保存した履歴を読み直す（ブラウザでだけ呼ぶ） */
  function restore(): void {
    pages.value = parseRecent(storage.get())
  }

  /** 別のタブで足した分を取りこぼさないよう、読み直してから足す */
  function visit(page: PageInfo): void {
    save(addRecent(parseRecent(storage.get()), page, now()))
  }

  function remove(id: string): void {
    save(removeRecent(parseRecent(storage.get()), id))
  }

  return { pages: readonly(pages), restore, visit, remove }
}
