// World API（infra/）に接続する PageSource（docs/world-api-design.md §9）
//
// - 作成にはセッションのトークンが要る（大量作成の対策をセッションごとに数えるため）。なければ発行する
// - 作成した直後のページは、自分で取得し直さずに使えるよう覚えておく（CloudFront のキャッシュに古い「ない」が残らないように）

import { isPageId, isTownType, type PageInfo, type PageNameError } from '#shared/domain/page'
import { createBrowserTokenStorage, issueSession, readJson, SESSION_TOKEN_HEADER, type TokenStorage } from './apiWorldSource'
import type { CreatePageResult, PageSource } from './pageSource'

export interface ApiPageSourceOptions {
  baseUrl: string
  fetch?: typeof fetch
  storage?: TokenStorage
}

const NAME_ERRORS: readonly PageNameError[] = ['empty', 'too_long', 'invalid_character']

/** 応答のページの情報を検証する */
export function toPageInfo(value: unknown): PageInfo | null {
  if (typeof value !== 'object' || value === null) return null
  const { id, name, town, rare } = value as Record<string, unknown>
  if (!isPageId(id) || typeof name !== 'string' || !name || !isTownType(town) || typeof rare !== 'boolean') return null
  return { id, name, town, rare }
}

function nameErrorOf(code: unknown): PageNameError | null {
  if (typeof code !== 'string' || !code.startsWith('invalid_name:')) return null
  const error = code.slice('invalid_name:'.length)
  return NAME_ERRORS.find(e => e === error) ?? null
}

export function createApiPageSource(options: ApiPageSourceOptions): PageSource {
  const baseUrl = options.baseUrl.replace(/\/+$/, '')
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis)
  const storage = options.storage ?? createBrowserTokenStorage()
  const created = new Map<string, PageInfo>()

  function post(token: string, body: string): Promise<Response> {
    return doFetch(`${baseUrl}/v1/pages`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [SESSION_TOKEN_HEADER]: token },
      body,
    })
  }

  return {
    async fetchPage(id) {
      const known = created.get(id)
      if (known) return known
      if (!isPageId(id)) return null
      const response = await doFetch(`${baseUrl}/v1/pages/${id}`)
      if (response.status === 404) return null
      if (!response.ok) throw new Error(`ページを取得できなかった（HTTP ${response.status}）`)
      const page = toPageInfo((await readJson(response)).page)
      if (!page) throw new Error('ページの応答が不正')
      return page
    },

    async createPage(input): Promise<CreatePageResult> {
      const body = JSON.stringify({ name: input.name, town: input.town, rare: input.rare })
      let token = storage.get() ?? await issueSession(baseUrl, doFetch, storage)
      let response = await post(token, body)
      if (response.status === 401) {
        // 無効になったトークンは取り直して1回だけ送り直す
        storage.clear()
        token = await issueSession(baseUrl, doFetch, storage)
        response = await post(token, body)
      }
      const json = await readJson(response)
      if (typeof json.token === 'string' && json.token) storage.set(json.token)
      if (response.status === 429) return { status: 'limit' }
      const nameError = response.status === 400 ? nameErrorOf(json.error) : null
      if (nameError) return { status: 'invalid_name', error: nameError }
      const page = response.ok ? toPageInfo(json.page) : null
      if (!page) throw new Error(`ページを作れなかった（HTTP ${response.status}）`)
      created.set(page.id, page)
      return { status: 'created', page }
    },
  }
}
