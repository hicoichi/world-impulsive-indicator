// テスト用のメモリ上の PageStore。DynamoDB と同じく、ID の重複と版の不一致を返す

import type { CommitPageInput, CommitPageResult, PageRecord, PageStore, SessionPages } from '../../lambda/world-api/page-store'

export class MemoryPageStore implements PageStore {
  readonly pages = new Map<string, PageRecord>()
  readonly sessions = new Map<string, SessionPages>()

  async getPage(id: string) {
    const page = this.pages.get(id)
    return page ? { ...page } : null
  }

  async getSessionPages(sid: string) {
    const stored = this.sessions.get(sid)
    return { createdAt: [...(stored?.createdAt ?? [])], version: stored?.version ?? 0 }
  }

  async commitPage(input: CommitPageInput): Promise<CommitPageResult> {
    if (this.pages.has(input.page.id)) return 'id_taken'
    if ((this.sessions.get(input.sid)?.version ?? 0) !== input.expectedVersion) return 'conflict'
    this.pages.set(input.page.id, { ...input.page })
    this.sessions.set(input.sid, { createdAt: [...input.createdAt], version: input.expectedVersion + 1 })
    return 'committed'
  }
}

/** 決まった順に値を返す乱数（ページ ID を予測できるようにする） */
export function sequenceRandom(values: number[]): (n: number) => number {
  let i = 0
  return n => (values[i++ % values.length] ?? 0) % n
}
