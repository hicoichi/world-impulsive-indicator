// 街ページの保存先の境界。本番は DynamoDB（dynamo-page-store.ts）、テストはメモリ上の実装を使う

import type { PageInfo } from '../../../shared/domain/page'

/** 運営が停止したページは suspended（表示も投票もできない。MVP USM §6-5） */
export type PageStatus = 'active' | 'suspended'

export interface PageRecord extends PageInfo {
  /** 作成時刻（エポックミリ秒） */
  createdAt: number
  status: PageStatus
}

/** あるセッションが作ったページの作成時刻（大量作成の対策。ページ ID は持たない） */
export interface SessionPages {
  /** 作成時刻（エポックミリ秒）。ウィンドウ外のものは除いて保存する */
  createdAt: number[]
  /** 楽観的ロック用の版。記録がなければ 0 */
  version: number
}

export interface CommitPageInput {
  page: PageRecord
  sid: string
  /** 更新後の作成時刻の記録 */
  createdAt: number[]
  expectedVersion: number
  /** セッションの記録を TTL で消してよい時刻（エポック秒） */
  sessionExpiresAt: number
}

/** id_taken：同じ ID のページがすでにある。conflict：セッションの記録が同時に更新された */
export type CommitPageResult = 'committed' | 'id_taken' | 'conflict'

export interface PageStore {
  getPage(id: string): Promise<PageRecord | null>
  getSessionPages(sid: string): Promise<SessionPages>
  /** ページの作成と、セッションの作成記録の更新を1つのトランザクションで行う */
  commitPage(input: CommitPageInput): Promise<CommitPageResult>
}
