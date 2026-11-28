// この端末で作った・開いた街ページの履歴（2026-11-28 決定。docs/frontend-plan.md §6.6）。
// サーバーには送らず、端末の localStorage にだけ置く。サービス内の一覧・検索ではない（MVP USM §7）

import { isPageId, isTownType, type PageInfo, type TownType } from '#shared/domain/page'

/** 覚えておくページの数。古いものから忘れる */
export const RECENT_PAGES_LIMIT = 20

export interface RecentPage {
  id: string
  name: string
  town: TownType
  /** 最後に開いた時刻（エポックミリ秒） */
  at: number
}

/** 開いたページを先頭に足す。同じページは1つにまとめる */
export function addRecent(list: readonly RecentPage[], page: PageInfo, at: number): RecentPage[] {
  const entry: RecentPage = { id: page.id, name: page.name, town: page.town, at }
  return [entry, ...list.filter(p => p.id !== page.id)].slice(0, RECENT_PAGES_LIMIT)
}

export function removeRecent(list: readonly RecentPage[], id: string): RecentPage[] {
  return list.filter(p => p.id !== id)
}

/** 保存した文字列を読む。壊れた項目は捨てる */
export function parseRecent(raw: string | null): RecentPage[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    const list: RecentPage[] = []
    for (const item of value) {
      if (typeof item !== 'object' || item === null) continue
      const { id, name, town, at } = item as Record<string, unknown>
      if (!isPageId(id) || typeof name !== 'string' || !name || !isTownType(town) || typeof at !== 'number') continue
      if (list.some(p => p.id === id)) continue
      list.push({ id, name, town, at })
    }
    return list.slice(0, RECENT_PAGES_LIMIT)
  }
  catch {
    return []
  }
}
