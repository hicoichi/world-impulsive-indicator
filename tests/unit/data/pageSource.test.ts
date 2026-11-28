import { afterEach, describe, expect, test, vi } from 'vitest'
import { PAGE_CREATE_LIMIT } from '#shared/domain/page'
import { createApiPageSource, toPageInfo } from '../../../app/data/apiPageSource'
import type { TokenStorage } from '../../../app/data/apiWorldSource'
import { createMockPageSource, MOCK_PAGES_STORAGE_KEY } from '../../../app/data/mockPageSource'

const BASE = 'https://api.example.test'
const PAGE = { id: 'abcdefgh', name: '函南町', town: 'a', rare: true }
const INPUT = { name: '函南町', town: 'a', rare: true } as const

function memoryStorage(initial: string | null = null): TokenStorage & { value: string | null } {
  return {
    value: initial,
    get() {
      return this.value
    },
    set(token) {
      this.value = token
    },
    clear() {
      this.value = null
    },
  }
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function setup(handler: (url: string, init?: RequestInit) => Response, token: string | null = 'tok') {
  const calls: { url: string, init?: RequestInit }[] = []
  const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    calls.push({ url, init })
    return handler(url, init)
  })
  const storage = memoryStorage(token)
  return { source: createApiPageSource({ baseUrl: BASE, fetch: fetchMock, storage }), calls, storage }
}

describe('ページの情報の検証', () => {
  test.each([
    [PAGE, PAGE],
    [{ ...PAGE, id: 'short' }, null],
    [{ ...PAGE, town: 'e' }, null],
    [{ ...PAGE, rare: 'yes' }, null],
    [{ ...PAGE, name: '' }, null],
    [null, null],
  ])('%j', (value, expected) => {
    expect(toPageInfo(value)).toEqual(expected)
  })
})

describe('World API のページのクライアント', () => {
  test('ページを取得する。404 なら null、それ以外の失敗は例外', async () => {
    const ok = setup(() => json(200, { page: PAGE }))
    expect(await ok.source.fetchPage('abcdefgh')).toEqual(PAGE)
    expect(ok.calls[0]?.url).toBe('https://api.example.test/v1/pages/abcdefgh')
    expect(await setup(() => json(404, { error: 'page_not_found' })).source.fetchPage('abcdefgh')).toBeNull()
    await expect(setup(() => json(500, {})).source.fetchPage('abcdefgh')).rejects.toThrow()
  })

  test('形式の違う ID は通信せずに null', async () => {
    const { source, calls } = setup(() => json(200, { page: PAGE }))
    expect(await source.fetchPage('../v1/state')).toBeNull()
    expect(calls).toHaveLength(0)
  })

  test('作成はトークン付きで送り、作ったページは取得し直さない', async () => {
    const { source, calls, storage } = setup(() => json(201, { page: PAGE, token: 'renewed' }))
    expect(await source.createPage(INPUT)).toEqual({ status: 'created', page: PAGE })
    expect(calls[0]?.url).toBe('https://api.example.test/v1/pages')
    expect(new Headers(calls[0]?.init?.headers).get('x-session-token')).toBe('tok')
    expect(JSON.parse(String(calls[0]?.init?.body))).toEqual(INPUT)
    expect(storage.value).toBe('renewed')
    expect(await source.fetchPage('abcdefgh')).toEqual(PAGE)
    expect(calls).toHaveLength(1)
  })

  test('セッションがなければ発行してから作る', async () => {
    const { source, calls } = setup((url) => {
      if (url.endsWith('/v1/sessions')) return json(201, { token: 'new', remaining: {} })
      return json(201, { page: PAGE, token: 'new' })
    }, null)
    expect((await source.createPage(INPUT)).status).toBe('created')
    expect(calls.map(c => c.url)).toEqual(['https://api.example.test/v1/sessions', 'https://api.example.test/v1/pages'])
  })

  test('作りすぎ（429）と名前の誤り（400）を区別する', async () => {
    expect(await setup(() => json(429, { error: 'page_limit' })).source.createPage(INPUT)).toEqual({ status: 'limit' })
    expect(await setup(() => json(400, { error: 'invalid_name:too_long' })).source.createPage(INPUT)).toEqual({ status: 'invalid_name', error: 'too_long' })
    await expect(setup(() => json(400, { error: 'invalid_request' })).source.createPage(INPUT)).rejects.toThrow()
    await expect(setup(() => json(500, {})).source.createPage(INPUT)).rejects.toThrow()
  })
})

describe('モックのページ', () => {
  afterEach(() => localStorage.clear())

  test('作ったページを取得でき、開き直しても残る（この端末の中だけ）', async () => {
    const source = createMockPageSource({ randomInt: () => 0 })
    const created = await source.createPage({ name: '  船橋市 ', town: 'c', rare: false })
    expect(created).toEqual({ status: 'created', page: { id: 'aaaaaaaa', name: '船橋市', town: 'c', rare: false } })
    expect(localStorage.getItem(MOCK_PAGES_STORAGE_KEY)).toContain('aaaaaaaa')
    expect(await createMockPageSource().fetchPage('aaaaaaaa')).toEqual({ id: 'aaaaaaaa', name: '船橋市', town: 'c', rare: false })
    expect(await createMockPageSource().fetchPage('zzzzzzzz')).toBeNull()
  })

  test('同じ名前でも別のページになる', async () => {
    const source = createMockPageSource()
    const a = await source.createPage(INPUT)
    const b = await source.createPage(INPUT)
    expect(a.status === 'created' && b.status === 'created' && a.page.id !== b.page.id).toBe(true)
  })

  test('名前の誤り・作りすぎを返す', async () => {
    const source = createMockPageSource()
    expect(await source.createPage({ ...INPUT, name: '   ' })).toEqual({ status: 'invalid_name', error: 'empty' })
    for (let i = 0; i < PAGE_CREATE_LIMIT; i++) await source.createPage(INPUT)
    expect(await source.createPage(INPUT)).toEqual({ status: 'limit' })
  })
})
