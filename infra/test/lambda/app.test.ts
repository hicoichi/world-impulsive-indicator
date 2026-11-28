import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda'
import { VOTE_LIMIT } from '../../../shared/domain/vote'
import { createApiHandler, SESSION_TOKEN_HEADER, type ApiDeps } from '../../lambda/world-api/app'
import { renewSession, verifySession } from '../../lambda/world-api/session-token'
import { MemoryPageStore, sequenceRandom } from './memory-page-store'
import { MemoryVoteStore } from './memory-vote-store'

const KEY = 'k'.repeat(32)
const NOW = 1_800_000_000_000
const SID = 'AAAAAAAAAAAAAAAAAAAAAA'

function setup() {
  const store = new MemoryVoteStore()
  const pages = new MemoryPageStore()
  let now = NOW
  const deps: ApiDeps = {
    store,
    pages,
    now: () => now,
    windowMs: 12 * 60 * 60 * 1000,
    signingKey: async () => KEY,
    randomInt: sequenceRandom([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29]),
  }
  const advance = (ms: number) => {
    now += ms
  }
  return { store, pages, handler: createApiHandler(deps), advance }
}

function event(routeKey: string, options: { token?: string, body?: unknown, query?: Record<string, string>, path?: Record<string, string> } = {}): APIGatewayProxyEventV2 {
  return {
    routeKey,
    queryStringParameters: options.query,
    pathParameters: options.path,
    headers: options.token ? { [SESSION_TOKEN_HEADER]: options.token } : {},
    body: options.body === undefined ? undefined : typeof options.body === 'string' ? options.body : JSON.stringify(options.body),
    isBase64Encoded: false,
  } as unknown as APIGatewayProxyEventV2
}

function parse(response: APIGatewayProxyStructuredResultV2): Record<string, unknown> {
  return JSON.parse(response.body ?? '{}') as Record<string, unknown>
}

const token = renewSession(SID, NOW, KEY)

const EMPTY_REGIONS = { hokkaido: 0, tohoku: 0, kanto: 0, chubu: 0, kinki: 0, chugoku: 0, shikoku: 0, kyushu: 0, unknown: 0 }

describe('GET /v1/state', () => {
  test('衝動ごとの票数・寄与度・地域の分布を返し、5秒だけキャッシュさせる', async () => {
    const { handler } = setup()
    await handler(event('POST /v1/votes', { token, body: { impulse: 'festival', voteId: 'v1', region: 'kinki' } }))
    const response = await handler(event('GET /v1/state'))
    expect(response.statusCode).toBe(200)
    expect(response.headers?.['cache-control']).toBe('public, max-age=5')
    expect(parse(response)).toEqual({
      target: 'world',
      impulses: {
        ikki: { votes: 0, momentum: 0, regions: EMPTY_REGIONS },
        exodus: { votes: 0, momentum: 0, regions: EMPTY_REGIONS },
        festival: { votes: 1, momentum: 1, regions: { ...EMPTY_REGIONS, kinki: 1 } },
      },
    })
  })
})

describe('POST /v1/sessions', () => {
  test('有効なトークンと上限いっぱいの残り枠を返し、キャッシュさせない', async () => {
    const { handler } = setup()
    const response = await handler(event('POST /v1/sessions'))
    expect(response.statusCode).toBe(201)
    expect(response.headers?.['cache-control']).toBe('no-store')
    const body = parse(response)
    expect(verifySession(body.token, KEY, NOW)).not.toBeNull()
    expect(body.remaining).toEqual({ ikki: VOTE_LIMIT, exodus: VOTE_LIMIT, festival: VOTE_LIMIT })
  })
})

describe('GET /v1/sessions/me', () => {
  test('トークンがなければ 401', async () => {
    const { handler } = setup()
    expect((await handler(event('GET /v1/sessions/me'))).statusCode).toBe(401)
    expect((await handler(event('GET /v1/sessions/me', { token: 'forged.token' }))).statusCode).toBe(401)
  })

  test('残り枠と延長したトークンを返し、キャッシュさせない', async () => {
    const { handler } = setup()
    await handler(event('POST /v1/votes', { token, body: { impulse: 'ikki', voteId: 'v1' } }))
    const response = await handler(event('GET /v1/sessions/me', { token }))
    expect(response.statusCode).toBe(200)
    expect(response.headers?.['cache-control']).toBe('no-store')
    const body = parse(response)
    expect((body.remaining as Record<string, number>).ikki).toBe(VOTE_LIMIT - 1)
    expect(verifySession(body.token, KEY, NOW)?.sid).toBe(SID)
  })
})

describe('POST /v1/votes', () => {
  test('受け付けると 200 と残り枠を返す', async () => {
    const { handler } = setup()
    const response = await handler(event('POST /v1/votes', { token, body: { impulse: 'ikki', voteId: 'v1', region: 'kanto' } }))
    expect(response.statusCode).toBe(200)
    expect(response.headers?.['cache-control']).toBe('no-store')
    expect(parse(response)).toMatchObject({ result: 'accepted', remaining: { ikki: VOTE_LIMIT - 1 } })
  })

  test.each([
    ['省略', undefined],
    ['null', null],
  ])('地域が %s なら unknown に集計する', async (_, region) => {
    const { handler, store } = setup()
    await handler(event('POST /v1/votes', { token, body: { impulse: 'ikki', voteId: 'v1', region } }))
    const [bucket] = [...store.buckets.values()]
    expect(bucket?.regionUnits.unknown).toBe(1000)
  })

  test('再送は duplicate', async () => {
    const { handler } = setup()
    await handler(event('POST /v1/votes', { token, body: { impulse: 'ikki', voteId: 'v1' } }))
    const response = await handler(event('POST /v1/votes', { token, body: { impulse: 'ikki', voteId: 'v1' } }))
    expect(parse(response)).toMatchObject({ result: 'duplicate', remaining: { ikki: VOTE_LIMIT - 1 } })
  })

  test('上限に達すると 409', async () => {
    const { handler } = setup()
    for (let i = 0; i < VOTE_LIMIT; i++) await handler(event('POST /v1/votes', { token, body: { impulse: 'ikki', voteId: `v${i}` } }))
    const response = await handler(event('POST /v1/votes', { token, body: { impulse: 'ikki', voteId: 'over' } }))
    expect(response.statusCode).toBe(409)
    expect(parse(response)).toMatchObject({ error: 'limit', remaining: { ikki: 0 } })
  })

  test('トークンが不正なら 401', async () => {
    const { handler } = setup()
    const response = await handler(event('POST /v1/votes', { token: renewSession(SID, NOW, 'x'.repeat(32)), body: { impulse: 'ikki', voteId: 'v1' } }))
    expect(response.statusCode).toBe(401)
  })

  test.each([
    ['本文なし', undefined],
    ['JSON でない', 'not json'],
    ['存在しない衝動', { impulse: 'riot', voteId: 'v1' }],
    ['採用しない衝動（革命したい）', { impulse: 'revolution', voteId: 'v1' }],
    ['票 ID が不正', { impulse: 'ikki', voteId: 'a b' }],
    ['票 ID が長すぎる', { impulse: 'ikki', voteId: 'a'.repeat(65) }],
    ['存在しない地域', { impulse: 'ikki', voteId: 'v1', region: 'tokyo' }],
    ['地域に unknown を直接指定', { impulse: 'ikki', voteId: 'v1', region: 'unknown' }],
    ['地域が座標', { impulse: 'ikki', voteId: 'v1', region: { lat: 35.68, lng: 139.76 } }],
    ['本文が大きすぎる', { impulse: 'ikki', voteId: 'v1', pad: 'x'.repeat(2000) }],
  ])('入力が不正なら 400（%s）', async (_, body) => {
    const { handler, store } = setup()
    const response = await handler(event('POST /v1/votes', { token, body }))
    expect(response.statusCode).toBe(400)
    expect(store.buckets.size).toBe(0)
  })
})

describe('評価対象（target）', () => {
  test('GET /v1/state?target=kannami は函南町版の衝動だけを返し、地域の分布を含めない', async () => {
    const { handler } = setup()
    await handler(event('POST /v1/votes', { token, body: { target: 'kannami', impulse: 'settle', voteId: 'v1' } }))
    const response = await handler(event('GET /v1/state', { query: { target: 'kannami' } }))
    expect(response.statusCode).toBe(200)
    expect(response.headers?.['cache-control']).toBe('public, max-age=5')
    expect(parse(response)).toEqual({
      target: 'kannami',
      impulses: {
        ikki: { votes: 0, momentum: 0 },
        pack: { votes: 0, momentum: 0 },
        settle: { votes: 1, momentum: 1 },
      },
    })
  })

  test('target=world の明示は省略と同じ', async () => {
    const { handler } = setup()
    const omitted = await handler(event('GET /v1/state'))
    const explicit = await handler(event('GET /v1/state', { query: { target: 'world' } }))
    expect(parse(explicit)).toEqual(parse(omitted))
  })

  test('函南町版の投票はオリジナル版の集計に入らない', async () => {
    const { handler } = setup()
    await handler(event('POST /v1/votes', { token, body: { target: 'kannami', impulse: 'ikki', voteId: 'v1' } }))
    const world = parse(await handler(event('GET /v1/state')))
    expect((world.impulses as Record<string, { votes: number }>).ikki?.votes).toBe(0)
  })

  test('残り枠は対象の衝動ごとに返す', async () => {
    const { handler } = setup()
    const created = parse(await handler(event('POST /v1/sessions', { query: { target: 'kannami' } })))
    expect(created.remaining).toEqual({ settle: VOTE_LIMIT, ikki: VOTE_LIMIT, pack: VOTE_LIMIT })
    const voted = parse(await handler(event('POST /v1/votes', { token, body: { target: 'kannami', impulse: 'pack', voteId: 'v1' } })))
    expect(voted).toMatchObject({ result: 'accepted', remaining: { settle: VOTE_LIMIT, ikki: VOTE_LIMIT, pack: VOTE_LIMIT - 1 } })
    const me = parse(await handler(event('GET /v1/sessions/me', { token, query: { target: 'kannami' } })))
    expect(me.remaining).toEqual({ settle: VOTE_LIMIT, ikki: VOTE_LIMIT, pack: VOTE_LIMIT - 1 })
    const meWorld = parse(await handler(event('GET /v1/sessions/me', { token })))
    expect(meWorld.remaining).toEqual({ ikki: VOTE_LIMIT, exodus: VOTE_LIMIT, festival: VOTE_LIMIT })
  })

  test('函南町版は地域が null なら受け付ける', async () => {
    const { handler } = setup()
    const response = await handler(event('POST /v1/votes', { token, body: { target: 'kannami', impulse: 'settle', voteId: 'v1', region: null } }))
    expect(response.statusCode).toBe(200)
  })

  test.each([
    ['GET /v1/state', undefined],
    ['POST /v1/sessions', undefined],
    ['GET /v1/sessions/me', token],
  ])('知らない対象は 400（%s）', async (routeKey, sessionToken) => {
    const { handler } = setup()
    const response = await handler(event(routeKey, { token: sessionToken, query: { target: 'tokyo' } }))
    expect(response.statusCode).toBe(400)
  })

  test.each([
    ['知らない対象', { target: 'tokyo', impulse: 'ikki', voteId: 'v1' }],
    ['対象が文字列でない', { target: 1, impulse: 'ikki', voteId: 'v1' }],
    ['函南町版にない衝動', { target: 'kannami', impulse: 'festival', voteId: 'v1' }],
    ['オリジナル版にない衝動', { target: 'world', impulse: 'settle', voteId: 'v1' }],
    ['函南町版に地域を送る', { target: 'kannami', impulse: 'settle', voteId: 'v1', region: 'kanto' }],
    ['函南町版に unknown を送る', { target: 'kannami', impulse: 'settle', voteId: 'v1', region: 'unknown' }],
  ])('投票の入力が不正なら 400（%s）', async (_, body) => {
    const { handler, store } = setup()
    const response = await handler(event('POST /v1/votes', { token, body }))
    expect(response.statusCode).toBe(400)
    expect(store.buckets.size).toBe(0)
  })
})

describe('街ページ', () => {
  const PAGE_BODY = { name: '  函南町  ', town: 'a', rare: true }

  async function createdPage(handler: ReturnType<typeof setup>['handler'], body: unknown = PAGE_BODY) {
    const response = await handler(event('POST /v1/pages', { token, body }))
    return { response, body: parse(response) }
  }

  test('POST /v1/pages は名前の前後の空白を除いて作り、ID とトークンを返す', async () => {
    const { handler } = setup()
    const { response, body } = await createdPage(handler)
    expect(response.statusCode).toBe(201)
    expect(response.headers?.['cache-control']).toBe('no-store')
    expect(body.page).toEqual({ id: expect.stringMatching(/^[a-z2-9]{8}$/), name: '函南町', town: 'a', rare: true })
    expect(verifySession(body.token, KEY, NOW)).not.toBeNull()
  })

  test('トークンがなければ作れない', async () => {
    const { handler } = setup()
    expect((await handler(event('POST /v1/pages', { body: PAGE_BODY }))).statusCode).toBe(401)
  })

  test('同じ名前でも別のページになり、集計が混ざらない', async () => {
    const { handler } = setup()
    const first = (await createdPage(handler)).body.page as { id: string }
    const second = (await createdPage(handler)).body.page as { id: string }
    expect(first.id).not.toBe(second.id)
    await handler(event('POST /v1/votes', { token, body: { page: first.id, impulse: 'settle', voteId: 'v1' } }))
    const a = parse(await handler(event('GET /v1/state', { query: { page: first.id } })))
    const b = parse(await handler(event('GET /v1/state', { query: { page: second.id } })))
    expect(a).toEqual({ page: first.id, impulses: { settle: { votes: 1, momentum: 1 }, ikki: { votes: 0, momentum: 0 }, pack: { votes: 0, momentum: 0 } } })
    expect((b.impulses as Record<string, { votes: number }>).settle?.votes).toBe(0)
  })

  test('ページの票は函南町版・オリジナル版の集計に入らない', async () => {
    const { handler } = setup()
    const page = (await createdPage(handler)).body.page as { id: string }
    await handler(event('POST /v1/votes', { token, body: { page: page.id, impulse: 'ikki', voteId: 'v1' } }))
    const kannami = parse(await handler(event('GET /v1/state', { query: { target: 'kannami' } })))
    const world = parse(await handler(event('GET /v1/state')))
    expect((kannami.impulses as Record<string, { votes: number }>).ikki?.votes).toBe(0)
    expect((world.impulses as Record<string, { votes: number }>).ikki?.votes).toBe(0)
  })

  test('残り枠はページの衝動ごと', async () => {
    const { handler } = setup()
    const page = (await createdPage(handler)).body.page as { id: string }
    const created = parse(await handler(event('POST /v1/sessions', { query: { page: page.id } })))
    expect(created.remaining).toEqual({ settle: VOTE_LIMIT, ikki: VOTE_LIMIT, pack: VOTE_LIMIT })
    await handler(event('POST /v1/votes', { token, body: { page: page.id, impulse: 'pack', voteId: 'v1' } }))
    const me = parse(await handler(event('GET /v1/sessions/me', { token, query: { page: page.id } })))
    expect(me.remaining).toEqual({ settle: VOTE_LIMIT, ikki: VOTE_LIMIT, pack: VOTE_LIMIT - 1 })
  })

  test('GET /v1/pages/{id} はページの情報を返し、1分キャッシュさせる', async () => {
    const { handler } = setup()
    const page = (await createdPage(handler, { name: '船橋市', town: 'c', rare: false })).body.page as { id: string }
    const response = await handler(event('GET /v1/pages/{id}', { path: { id: page.id } }))
    expect(response.statusCode).toBe(200)
    expect(response.headers?.['cache-control']).toBe('public, max-age=60')
    expect(parse(response)).toEqual({ page: { id: page.id, name: '船橋市', town: 'c', rare: false } })
  })

  test.each([
    ['存在しない ID', 'zzzzzzzz'],
    ['形式が違う ID', 'NOT-AN-ID'],
  ])('ページがなければ 404（%s）', async (_, id) => {
    const { handler } = setup()
    const response = await handler(event('GET /v1/pages/{id}', { path: { id } }))
    expect(response.statusCode).toBe(404)
    expect(parse(response)).toEqual({ error: 'page_not_found' })
  })

  test('運営が停止したページは表示も投票も集計の取得もできない', async () => {
    const { handler, pages, store } = setup()
    const page = (await createdPage(handler)).body.page as { id: string }
    const record = pages.pages.get(page.id)
    if (record) record.status = 'suspended'
    expect((await handler(event('GET /v1/pages/{id}', { path: { id: page.id } }))).statusCode).toBe(404)
    expect((await handler(event('GET /v1/state', { query: { page: page.id } }))).statusCode).toBe(404)
    expect((await handler(event('POST /v1/votes', { token, body: { page: page.id, impulse: 'ikki', voteId: 'v1' } }))).statusCode).toBe(404)
    expect(store.buckets.size).toBe(0)
  })

  test('存在しないページへの投票は 404 で、集計しない', async () => {
    const { handler, store } = setup()
    const response = await handler(event('POST /v1/votes', { token, body: { page: 'zzzzzzzz', impulse: 'ikki', voteId: 'v1' } }))
    expect(response.statusCode).toBe(404)
    expect(store.buckets.size).toBe(0)
  })

  test('1セッションで12時間に5ページまで。時間がたてば作れる', async () => {
    const { handler, advance } = setup()
    for (let i = 0; i < 5; i++) expect((await createdPage(handler)).response.statusCode).toBe(201)
    const over = await createdPage(handler)
    expect(over.response.statusCode).toBe(429)
    expect(over.body.error).toBe('page_limit')
    advance(12 * 60 * 60 * 1000)
    expect((await createdPage(handler)).response.statusCode).toBe(201)
  })

  test.each([
    ['空の名前', { name: '', town: 'a', rare: true }, 'invalid_name:empty'],
    ['空白だけの名前', { name: '　 ', town: 'a', rare: true }, 'invalid_name:empty'],
    ['25文字の名前', { name: 'あ'.repeat(25), town: 'a', rare: true }, 'invalid_name:too_long'],
    ['改行を含む名前', { name: '函南\n町', town: 'a', rare: true }, 'invalid_name:invalid_character'],
    ['知らない街タイプ', { name: '函南町', town: 'e', rare: true }, 'invalid_request'],
    ['レア演出が真偽値でない', { name: '函南町', town: 'a', rare: 'yes' }, 'invalid_request'],
    ['本文が配列', [], 'invalid_request'],
  ])('作成の入力が不正なら 400（%s）', async (_, body, code) => {
    const { handler, pages } = setup()
    const response = await handler(event('POST /v1/pages', { token, body }))
    expect(response.statusCode).toBe(400)
    expect(parse(response).error).toBe(code)
    expect(pages.pages.size).toBe(0)
  })

  test('24文字の名前は作れる', async () => {
    const { handler } = setup()
    expect((await createdPage(handler, { name: 'あ'.repeat(24), town: 'd', rare: true })).response.statusCode).toBe(201)
  })

  test.each([
    ['target と page の両方', { target: 'world', page: 'abcdefgh', impulse: 'ikki', voteId: 'v1' }],
    ['形式が違うページ ID', { page: 'ABC', impulse: 'ikki', voteId: 'v1' }],
  ])('投票の範囲が不正なら 400（%s）', async (_, body) => {
    const { handler } = setup()
    expect((await handler(event('POST /v1/votes', { token, body }))).statusCode).toBe(400)
  })

  test('ページにない衝動・地域は 400', async () => {
    const { handler } = setup()
    const page = (await createdPage(handler)).body.page as { id: string }
    expect((await handler(event('POST /v1/votes', { token, body: { page: page.id, impulse: 'festival', voteId: 'v1' } }))).statusCode).toBe(400)
    expect((await handler(event('POST /v1/votes', { token, body: { page: page.id, impulse: 'ikki', voteId: 'v1', region: 'kanto' } }))).statusCode).toBe(400)
  })
})

describe('その他', () => {
  test('存在しないルート・姉妹アプリの旧ルートは 404', async () => {
    const { handler } = setup()
    expect((await handler(event('DELETE /v1/votes'))).statusCode).toBe(404)
    expect((await handler(event('GET /counts'))).statusCode).toBe(404)
  })

  test('内部エラーは 500 で、詳細・トークン・地域を応答やログに含めない', async () => {
    const { handler, store } = setup()
    store.commitVote = async () => {
      throw new Error('secret detail')
    }
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const response = await handler(event('POST /v1/votes', { token, body: { impulse: 'ikki', voteId: 'v1', region: 'shikoku' } }))
    expect(response.statusCode).toBe(500)
    expect(response.body).not.toContain('secret detail')
    const logged = JSON.stringify(spy.mock.calls)
    expect(logged).not.toContain(token)
    expect(logged).not.toContain('shikoku')
    spy.mockRestore()
  })
})
