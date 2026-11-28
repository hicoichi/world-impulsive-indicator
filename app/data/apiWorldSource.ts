// World API（infra/）に接続する WorldSource（docs/world-api-design.md §3、§8）
//
// - セッションは署名付きの匿名トークンで、localStorage に保存する。最初の投票のときに発行する。
//   トークンは評価対象をまたいで共通（上限はサーバーが対象ごとに数える）
// - 上限の判定はサーバーが行い、ここでは結果を返すだけ
// - オリジナル版（world）は対象を付けずに呼ぶ（対象を足す前と同じ URL・本文。CloudFront のキャッシュも共通）
// - 街ページは target の代わりに page（ページ ID）を付ける（docs/world-api-design.md §9）

import { IMPULSE_KEYS, type ImpulseKey } from '#shared/domain/impulse'
import { recordOf } from '#shared/domain/record'
import { pageScope } from '#shared/domain/page'
import { DEFAULT_TARGET, scopeDefinition, type TargetKey } from '#shared/domain/target'
import { parseTargetState } from '#shared/domain/worldState'
import type { Remaining, SubmitResult, WorldSource } from './worldSource'

export const SESSION_TOKEN_HEADER = 'x-session-token'

/** 姉妹アプリと分ける（docs/world-api-design.md §2） */
export const TOKEN_STORAGE_KEY = 'world-impulsive-indicator:session-token'

export interface TokenStorage {
  get(): string | null
  set(token: string): void
  clear(): void
}

/** localStorage が使えない環境（プライベートモードなど）では、メモリ上だけで持つ */
export function createBrowserTokenStorage(): TokenStorage {
  let memory: string | null = null
  return {
    get() {
      try {
        return globalThis.localStorage?.getItem(TOKEN_STORAGE_KEY) ?? memory
      }
      catch {
        return memory
      }
    },
    set(token) {
      memory = token
      try {
        globalThis.localStorage?.setItem(TOKEN_STORAGE_KEY, token)
      }
      catch {
        // 保存できなくても、メモリ上のトークンで続けられる
      }
    },
    clear() {
      memory = null
      try {
        globalThis.localStorage?.removeItem(TOKEN_STORAGE_KEY)
      }
      catch {
        // 消せなくても、次に 401 が返れば取り直す
      }
    },
  }
}

export interface ApiWorldSourceOptions<K extends string = ImpulseKey> {
  /** CloudFront の URL（例：https://xxxx.cloudfront.net） */
  baseUrl: string
  /** 評価対象。省略時はオリジナル版 */
  target?: TargetKey
  /** 街ページの ID。指定したら target は使わない */
  page?: string
  /** その対象の衝動のキー。省略時はオリジナル版の衝動 */
  keys?: readonly K[]
  fetch?: typeof fetch
  storage?: TokenStorage
}

function toRemaining<K extends string>(value: unknown, keys: readonly K[]): Remaining<K> | null {
  if (typeof value !== 'object' || value === null) return null
  const record: Record<string, unknown> = { ...value }
  if (!keys.every(key => typeof record[key] === 'number')) return null
  return recordOf(keys, (key) => {
    const n = record[key]
    return typeof n === 'number' ? Math.max(0, n) : 0
  })
}

export async function readJson(response: Response): Promise<Record<string, unknown>> {
  try {
    const value: unknown = await response.json()
    return typeof value === 'object' && value !== null ? { ...value } : {}
  }
  catch {
    return {}
  }
}

/** 匿名セッションを発行してトークンを保存する。query はその対象・ページの残り枠を受け取るためのもの */
export async function issueSession(baseUrl: string, doFetch: typeof fetch, storage: TokenStorage, query = ''): Promise<string> {
  const response = await doFetch(`${baseUrl}/v1/sessions${query}`, { method: 'POST' })
  if (!response.ok) throw new Error(`セッションを発行できなかった（HTTP ${response.status}）`)
  const body = await readJson(response)
  if (typeof body.token !== 'string' || !body.token) throw new Error('セッションの応答が不正')
  storage.set(body.token)
  return body.token
}

export function createApiWorldSource(options: ApiWorldSourceOptions<ImpulseKey>): WorldSource<ImpulseKey>
export function createApiWorldSource<K extends string>(options: ApiWorldSourceOptions<K> & ({ target: TargetKey } | { page: string }) & { keys: readonly K[] }): WorldSource<K>
export function createApiWorldSource(options: ApiWorldSourceOptions<string>): WorldSource<string> {
  const keys: readonly string[] = options.keys ?? IMPULSE_KEYS
  const target = options.target ?? DEFAULT_TARGET
  const page = options.page
  const { usesRegion } = scopeDefinition(page ? pageScope(page) : target)
  // オリジナル版は対象を付けない（今までと同じ URL・本文にする）
  const query = page ? `?page=${encodeURIComponent(page)}` : target === DEFAULT_TARGET ? '' : `?target=${target}`
  const baseUrl = options.baseUrl.replace(/\/+$/, '')
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis)
  const storage = options.storage ?? createBrowserTokenStorage()

  function applyToken(value: unknown): void {
    if (typeof value === 'string' && value) storage.set(value)
  }

  const createSession = () => issueSession(baseUrl, doFetch, storage, query)

  function postVote(token: string, impulse: string, voteId: string, region: string | null): Promise<Response> {
    // 地方は使うときだけ付ける。緯度経度は送らない（docs/world-api-design.md Q-06b）。
    // 位置情報を使わない対象には、地方を渡されても送らない（サーバーも 400 で拒否する。§8.4）
    const body: Record<string, string> = { impulse, voteId }
    if (page) body.page = page
    else if (target !== DEFAULT_TARGET) body.target = target
    if (region && usesRegion) body.region = region
    return doFetch(`${baseUrl}/v1/votes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [SESSION_TOKEN_HEADER]: token },
      body: JSON.stringify(body),
    })
  }

  return {
    async fetchState() {
      // ブラウザのキャッシュは使わない（CloudFront の数秒のキャッシュだけにする）
      const response = await doFetch(`${baseUrl}/v1/state${query}`, { cache: 'no-store' })
      if (!response.ok) throw new Error(`集計を取得できなかった（HTTP ${response.status}）`)
      const state = parseTargetState(await readJson(response), keys, usesRegion)
      if (!state) throw new Error('集計の応答が不正')
      return state
    },

    async fetchRemaining() {
      const token = storage.get()
      if (!token) return null
      const response = await doFetch(`${baseUrl}/v1/sessions/me${query}`, { headers: { [SESSION_TOKEN_HEADER]: token } })
      if (response.status === 401) {
        storage.clear()
        return null
      }
      if (!response.ok) throw new Error(`残り枠を取得できなかった（HTTP ${response.status}）`)
      const body = await readJson(response)
      applyToken(body.token)
      return toRemaining(body.remaining, keys)
    },

    async submitVote(impulse, voteId, region): Promise<SubmitResult<string>> {
      let token = storage.get() ?? await createSession()
      let response = await postVote(token, impulse, voteId, region)
      if (response.status === 401) {
        // 期限切れ・鍵の入れ替えなどで無効になったトークンは取り直して1回だけ送り直す
        storage.clear()
        token = await createSession()
        response = await postVote(token, impulse, voteId, region)
      }
      const body = await readJson(response)
      applyToken(body.token)
      const remaining = toRemaining(body.remaining, keys)
      if (response.status === 409 && remaining) return { status: 'limit', remaining }
      if (!response.ok || !remaining) throw new Error(`投票できなかった（HTTP ${response.status}）`)
      return { status: body.result === 'duplicate' ? 'duplicate' : 'accepted', remaining }
    },
  }
}
