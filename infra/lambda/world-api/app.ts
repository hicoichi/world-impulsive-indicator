// World API のルーティングと入出力の検証。AWS には依存せず、テストから直接呼べる
//
// | ルート                 | 認証               | 内容                                          |
// |------------------------|--------------------|-----------------------------------------------|
// | GET /v1/state          | なし               | 衝動ごとの集計状態（CloudFront で数秒キャッシュ） |
// | POST /v1/sessions      | なし               | 匿名セッションの発行                           |
// | GET /v1/sessions/me    | X-Session-Token    | 残り投票枠。トークンを延長して返す              |
// | POST /v1/votes         | X-Session-Token    | 投票（地域は任意）。トークンを延長して返す       |
// | POST /v1/pages         | X-Session-Token    | 街ページの作成。トークンを延長して返す           |
// | GET /v1/pages/{id}     | なし               | 街ページの情報（CloudFront で1分キャッシュ）     |
//
// 評価対象（target）は GET ではクエリ `?target=`、投票では本文の `target` で受け取る。
// 省略時はオリジナル版（world）で、対象を足す前と同じ応答になる（docs/world-api-design.md §8.4）。
// 街ページは `target` の代わりに `page`（ページ ID）で受け取る。両方は指定できない（§9）。

import type { APIGatewayProxyEventV2, APIGatewayProxyStructuredResultV2 } from 'aws-lambda'
import { isRegionKey, UNKNOWN_REGION, type RegionBucket } from '../../../shared/domain/region'
import { isPageId, isTownType, normalizePageName, pageScope } from '../../../shared/domain/page'
import { createScopeImpulseRecord, DEFAULT_TARGET, isImpulseOfScope, isTargetKey, scopeDefinition, type TargetKey, type VoteScope } from '../../../shared/domain/target'
import { VOTE_LIMIT } from '../../../shared/domain/vote'
import { createSessionId, renewSession, verifySession } from './session-token'
import { createPage, getActivePage, toPageInfo, type CreatePageInput, type PageServiceDeps } from './page-service'
import { castVote, getRemaining, getState, type VoteServiceDeps } from './vote-service'

export const SESSION_TOKEN_HEADER = 'x-session-token'

/** 集計状態をキャッシュしてよい秒数（ブラウザと CloudFront） */
export const STATE_MAX_AGE_SECONDS = 5

/** ページの情報をキャッシュしてよい秒数。運営が止めたページは、最大この秒数だけ見え続ける */
export const PAGE_MAX_AGE_SECONDS = 60

/** リクエスト本文の上限 */
const MAX_BODY_BYTES = 1024

/** 票 ID：英数字・ハイフン・アンダースコア、64 文字まで */
const VOTE_ID_PATTERN = /^[\w-]{1,64}$/

export interface ApiDeps extends VoteServiceDeps, PageServiceDeps {
  /** 署名用の鍵。必要になったときだけ取得する */
  signingKey: () => Promise<string>
}

type Response = APIGatewayProxyStructuredResultV2

interface VoteBody {
  scope: VoteScope
  impulse: string
  voteId: string
  /** 位置情報を使わない対象では null */
  region: RegionBucket | null
}

function json(statusCode: number, body: unknown, cacheControl = 'no-store'): Response {
  return {
    statusCode,
    headers: { 'content-type': 'application/json', 'cache-control': cacheControl },
    body: JSON.stringify(body),
  }
}

function error(statusCode: number, code: string): Response {
  return json(statusCode, { error: code })
}

/** 対象は省略なら既定（world）。知らない対象は undefined（拒否） */
function parseTarget(value: unknown): TargetKey | undefined {
  if (value === undefined || value === null) return DEFAULT_TARGET
  return isTargetKey(value) ? value : undefined
}

/**
 * 地域は省略（または null）なら「不明」に集計する。知らないコードは拒否する（undefined）。
 * 位置情報を使わない対象では地域を受け取らない（null）。値が送られてきたら拒否する
 */
function parseRegion(scope: VoteScope, value: unknown): RegionBucket | null | undefined {
  const absent = value === undefined || value === null
  if (!scopeDefinition(scope).usesRegion) return absent ? null : undefined
  if (absent) return UNKNOWN_REGION
  return isRegionKey(value) ? value : undefined
}

/**
 * 集計の範囲を決める。page があればそのページ（形式だけ検証。存在は resolveScope で確かめる）、
 * なければ target。両方あれば拒否する（undefined）
 */
function parseScope(target: unknown, page: unknown): VoteScope | undefined {
  if (page === undefined || page === null) return parseTarget(target)
  if (target !== undefined && target !== null) return undefined
  return isPageId(page) ? pageScope(page) : undefined
}

type ScopeResult = { ok: true, scope: VoteScope } | { ok: false, response: Response }

/** 範囲を決め、ページなら公開中であることを確かめる */
async function resolveScope(deps: ApiDeps, target: unknown, page: unknown): Promise<ScopeResult> {
  const scope = parseScope(target, page)
  if (!scope) return { ok: false, response: error(400, 'invalid_request') }
  if (typeof page === 'string' && !(await getActivePage(deps, page))) {
    return { ok: false, response: error(404, 'page_not_found') }
  }
  return { ok: true, scope }
}

function scopeOfQuery(event: APIGatewayProxyEventV2, deps: ApiDeps): Promise<ScopeResult> {
  return resolveScope(deps, event.queryStringParameters?.target, event.queryStringParameters?.page)
}

/** 応答に入れる範囲の名前（後方互換のため、固定の対象は target、ページは page） */
function scopeField(scope: VoteScope, page: unknown): Record<string, string> {
  return typeof page === 'string' ? { page } : { target: scope }
}

function readBody(event: APIGatewayProxyEventV2): Record<string, unknown> | null {
  if (!event.body) return null
  const raw = event.isBase64Encoded ? Buffer.from(event.body, 'base64').toString('utf8') : event.body
  if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) return null
  try {
    const value: unknown = JSON.parse(raw)
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
    return value as Record<string, unknown>
  }
  catch {
    return null
  }
}

/** 本文の衝動・票 ID・地域を検証する。範囲（scope）は先に決めておく */
function parseVoteBody(scope: VoteScope, value: Record<string, unknown>): VoteBody | null {
  const { impulse, voteId, region } = value
  if (!isImpulseOfScope(scope, impulse) || typeof voteId !== 'string' || !VOTE_ID_PATTERN.test(voteId)) return null
  const parsedRegion = parseRegion(scope, region)
  if (parsedRegion === undefined) return null
  return { scope, impulse, voteId, region: parsedRegion }
}

type PageBodyResult = { ok: true, body: CreatePageInput } | { ok: false, code: string }

/** ページ作成の本文。名前の誤りは理由を返す（画面で項目の近くに出すため） */
function parsePageBody(value: Record<string, unknown> | null): PageBodyResult {
  if (!value) return { ok: false, code: 'invalid_request' }
  const { town, rare } = value
  if (!isTownType(town) || typeof rare !== 'boolean') return { ok: false, code: 'invalid_request' }
  const name = normalizePageName(value.name)
  if (!name.ok) return { ok: false, code: `invalid_name:${name.error}` }
  return { ok: true, body: { name: name.name, town, rare } }
}

async function authenticate(event: APIGatewayProxyEventV2, deps: ApiDeps): Promise<{ sid: string, key: string } | null> {
  const key = await deps.signingKey()
  const claims = verifySession(event.headers[SESSION_TOKEN_HEADER], key, deps.now())
  return claims ? { sid: claims.sid, key } : null
}

async function route(event: APIGatewayProxyEventV2, deps: ApiDeps): Promise<Response> {
  switch (event.routeKey) {
    case 'GET /v1/state': {
      const resolved = await scopeOfQuery(event, deps)
      if (!resolved.ok) return resolved.response
      const impulses = await getState(deps, resolved.scope)
      return json(200, { ...scopeField(resolved.scope, event.queryStringParameters?.page), impulses }, `public, max-age=${STATE_MAX_AGE_SECONDS}`)
    }
    case 'POST /v1/sessions': {
      const resolved = await scopeOfQuery(event, deps)
      if (!resolved.ok) return resolved.response
      const key = await deps.signingKey()
      const sid = createSessionId()
      // 新しいセッションには記録がないため、残り枠は読まずに上限いっぱいで返す
      const remaining = createScopeImpulseRecord(resolved.scope, () => VOTE_LIMIT)
      return json(201, { token: renewSession(sid, deps.now(), key), remaining })
    }
    case 'GET /v1/sessions/me': {
      const resolved = await scopeOfQuery(event, deps)
      if (!resolved.ok) return resolved.response
      const session = await authenticate(event, deps)
      if (!session) return error(401, 'invalid_session')
      const remaining = await getRemaining(deps, session.sid, resolved.scope)
      return json(200, { token: renewSession(session.sid, deps.now(), session.key), remaining })
    }
    case 'POST /v1/votes': {
      const session = await authenticate(event, deps)
      if (!session) return error(401, 'invalid_session')
      const raw = readBody(event)
      if (!raw) return error(400, 'invalid_request')
      const resolved = await resolveScope(deps, raw.target, raw.page)
      if (!resolved.ok) return resolved.response
      const body = parseVoteBody(resolved.scope, raw)
      if (!body) return error(400, 'invalid_request')
      const result = await castVote(deps, session.sid, body.scope, body.impulse, body.voteId, body.region)
      const token = renewSession(session.sid, deps.now(), session.key)
      if (result.status === 'limit') {
        return json(409, { error: 'limit', token, remaining: result.remaining })
      }
      return json(200, { result: result.status, token, remaining: result.remaining })
    }
    case 'POST /v1/pages': {
      const session = await authenticate(event, deps)
      if (!session) return error(401, 'invalid_session')
      const parsed = parsePageBody(readBody(event))
      if (!parsed.ok) return error(400, parsed.code)
      const result = await createPage(deps, session.sid, parsed.body)
      const token = renewSession(session.sid, deps.now(), session.key)
      if (result.status === 'limit') return json(429, { error: 'page_limit', token })
      return json(201, { page: result.page, token })
    }
    case 'GET /v1/pages/{id}': {
      const id = event.pathParameters?.id
      if (!isPageId(id)) return error(404, 'page_not_found')
      const page = await getActivePage(deps, id)
      if (!page) return error(404, 'page_not_found')
      return json(200, { page: toPageInfo(page) }, `public, max-age=${PAGE_MAX_AGE_SECONDS}`)
    }
    default:
      return error(404, 'not_found')
  }
}

export function createApiHandler(deps: ApiDeps) {
  return async (event: APIGatewayProxyEventV2): Promise<Response> => {
    try {
      return await route(event, deps)
    }
    catch (cause) {
      // トークン・リクエスト本文（地域を含む）はログに残さない
      console.error('API の処理に失敗した', { routeKey: event.routeKey, error: cause instanceof Error ? cause.message : String(cause) })
      return error(500, 'internal_error')
    }
  }
}
