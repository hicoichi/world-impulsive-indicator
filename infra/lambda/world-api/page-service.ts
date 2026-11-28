// 街ページの作成と取得（MVP USM US-05）。名前の検証・ID の形式は shared/domain/page.ts を使う

import { createPageId, PAGE_CREATE_LIMIT, type PageInfo, type TownType } from '../../../shared/domain/page'
import type { PageRecord, PageStore } from './page-store'

/** ID の衝突・セッションの記録の競合のときにやり直す回数 */
const MAX_CREATE_ATTEMPTS = 5

export interface PageServiceDeps {
  pages: PageStore
  now: () => number
  windowMs: number
  /** 0 以上 n 未満の整数を返す乱数（ページ ID に使う） */
  randomInt: (n: number) => number
}

export interface CreatePageInput {
  /** 検証済みの名前 */
  name: string
  town: TownType
  rare: boolean
}

export type CreatePageResult = { status: 'created', page: PageInfo } | { status: 'limit' }

export class PageCreateConflictError extends Error {
  constructor() {
    super('ページの保存が競合し続けたため中断した')
  }
}

export function toPageInfo(record: PageRecord): PageInfo {
  return { id: record.id, name: record.name, town: record.town, rare: record.rare }
}

/** 公開中のページ。ない・停止中なら null */
export async function getActivePage(deps: Pick<PageServiceDeps, 'pages'>, id: string): Promise<PageRecord | null> {
  const page = await deps.pages.getPage(id)
  return page && page.status === 'active' ? page : null
}

export async function createPage(deps: PageServiceDeps, sid: string, input: CreatePageInput): Promise<CreatePageResult> {
  for (let attempt = 0; attempt < MAX_CREATE_ATTEMPTS; attempt++) {
    const session = await deps.pages.getSessionPages(sid)
    const now = deps.now()
    const active = session.createdAt.filter(at => now - at < deps.windowMs)
    if (active.length >= PAGE_CREATE_LIMIT) return { status: 'limit' }

    const page: PageRecord = { id: createPageId(deps.randomInt), ...input, createdAt: now, status: 'active' }
    const createdAt = [...active, now]
    const result = await deps.pages.commitPage({
      page,
      sid,
      createdAt,
      expectedVersion: session.version,
      sessionExpiresAt: Math.ceil((now + deps.windowMs) / 1000),
    })
    if (result === 'committed') return { status: 'created', page: toPageInfo(page) }
  }
  throw new PageCreateConflictError()
}
