// World API の代わりに動く PageSource。API の URL を指定せずにビルドしたとき（開発サーバー・E2E）だけ使う。
// 作ったページは、再訪（URL を開き直す）を確かめられるよう、この端末の localStorage に保存する

import { createPageId, normalizePageName, PAGE_CREATE_LIMIT, type PageInfo } from '#shared/domain/page'
import { toPageInfo } from './apiPageSource'
import type { PageSource } from './pageSource'

export const MOCK_PAGES_STORAGE_KEY = 'world-impulsive-indicator:mock-pages'

function load(): Record<string, PageInfo> {
  try {
    const value: unknown = JSON.parse(globalThis.localStorage?.getItem(MOCK_PAGES_STORAGE_KEY) ?? '{}')
    if (typeof value !== 'object' || value === null) return {}
    const pages: Record<string, PageInfo> = {}
    for (const raw of Object.values(value)) {
      const page = toPageInfo(raw)
      if (page) pages[page.id] = page
    }
    return pages
  }
  catch {
    return {}
  }
}

function save(pages: Record<string, PageInfo>): void {
  try {
    globalThis.localStorage?.setItem(MOCK_PAGES_STORAGE_KEY, JSON.stringify(pages))
  }
  catch {
    // 保存できなくても、開いている間はメモリ上のページで続けられる
  }
}

export interface MockPageSourceOptions {
  /** 0 以上 n 未満の整数を返す乱数（テストで差し替える） */
  randomInt?: (n: number) => number
}

export function createMockPageSource(options: MockPageSourceOptions = {}): PageSource {
  const randomInt = options.randomInt ?? (n => Math.floor(Math.random() * n))
  const memory: Record<string, PageInfo> = load()
  // 大量作成の対策はサーバーが行う。モックでは開いている間に作った数だけ数える
  let createdHere = 0

  return {
    async fetchPage(id) {
      return memory[id] ?? load()[id] ?? null
    },
    async createPage(input) {
      const name = normalizePageName(input.name)
      if (!name.ok) return { status: 'invalid_name', error: name.error }
      if (createdHere >= PAGE_CREATE_LIMIT) return { status: 'limit' }
      let id = createPageId(randomInt)
      while (memory[id]) id = createPageId(randomInt)
      const page: PageInfo = { id, name: name.name, town: input.town, rare: input.rare }
      memory[id] = page
      createdHere++
      save({ ...load(), [id]: page })
      return { status: 'created', page }
    },
  }
}
