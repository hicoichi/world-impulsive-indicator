// 街ページの作成と取得の境界（MVP USM US-05・US-07）。World API（apiPageSource.ts）とモック（mockPageSource.ts）の実装がある。
// どちらを使うかは createWorldSource.ts だけで決める

import type { PageInfo, PageNameError, TownType } from '#shared/domain/page'

export interface CreatePageInput {
  name: string
  town: TownType
  rare: boolean
}

/**
 * 作成の結果。limit は短い時間に作りすぎたとき（サーバーの大量作成の対策）、
 * invalid_name は名前の誤り（画面の検証をすり抜けたとき）
 */
export type CreatePageResult
  = | { status: 'created', page: PageInfo }
    | { status: 'limit' }
    | { status: 'invalid_name', error: PageNameError }

export interface PageSource {
  /** ページの情報。ない・停止中なら null。通信に失敗したら例外を投げる */
  fetchPage(id: string): Promise<PageInfo | null>
  /** ページを作る。通信に失敗したら例外を投げる */
  createPage(input: CreatePageInput): Promise<CreatePageResult>
}
