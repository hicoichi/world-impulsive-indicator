// ユーザーが作る街ページ（MVP USM US-02〜US-07）。画面と Lambda の両方が使う
//
// ページは作成後に変更できない（名前・街タイプ・レア演出。MVP USM §6）。
// 集計・上限はページ × 衝動ごとに独立し、同名のページとも混ざらない（ページ ID で分ける）。

/** 街ページの衝動の種類と順序（MVP USM US-06、モック KnSwipe：骨を埋めたい → 一揆したい → 荷物をまとめたい） */
export const TOWN_IMPULSE_KEYS = ['settle', 'ikki', 'pack'] as const

export type TownImpulseKey = (typeof TOWN_IMPULSE_KEYS)[number]

export const TOWN_IMPULSE_LABELS: Record<TownImpulseKey, string> = {
  settle: '骨を埋めたい',
  ikki: '一揆したい',
  pack: '荷物をまとめたい',
}

/** 街のビジュアル（汎用テンプレート）。表示順もこの順（MVP USM US-03） */
export const TOWN_TYPES = ['a', 'b', 'c', 'd'] as const

export type TownType = (typeof TOWN_TYPES)[number]

export function isTownType(value: unknown): value is TownType {
  return typeof value === 'string' && (TOWN_TYPES as readonly string[]).includes(value)
}

/** ページ名の最大文字数（2026-11-28 決定。モックの24文字） */
export const PAGE_NAME_MAX_LENGTH = 24

/** 1セッションがウィンドウ（VOTE_WINDOW_MS と同じ12時間）内に作れるページ数（2026-11-28 決定） */
export const PAGE_CREATE_LIMIT = 5

/** 制御文字（改行・タブを含む）と、書式を変える不可視の文字（双方向の上書きなど） */
const FORBIDDEN_CHARACTERS = /[\p{Cc}\p{Cf}\u2028\u2029]/u

export type PageNameError = 'empty' | 'too_long' | 'invalid_character'

export type PageNameResult = { ok: true, name: string } | { ok: false, error: PageNameError }

/** 文字数は見た目の文字（コードポイント）で数える。絵文字の結合などは厳密に扱わない */
export function pageNameLength(name: string): number {
  return Array.from(name).length
}

/**
 * ページ名を検証して整える。前後の空白を除き、1〜24文字、制御文字なし。
 * 同名のページは作れる（名前を一意のキーにしない。MVP USM US-02）
 */
export function normalizePageName(raw: unknown): PageNameResult {
  if (typeof raw !== 'string') return { ok: false, error: 'empty' }
  const name = raw.normalize('NFC').trim()
  if (name.length === 0) return { ok: false, error: 'empty' }
  if (FORBIDDEN_CHARACTERS.test(name)) return { ok: false, error: 'invalid_character' }
  if (pageNameLength(name) > PAGE_NAME_MAX_LENGTH) return { ok: false, error: 'too_long' }
  return { ok: true, name }
}

/** ページ ID に使う文字。読み間違えやすい字（0・1・i・l・o）を除く */
export const PAGE_ID_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

export const PAGE_ID_LENGTH = 8

const PAGE_ID_PATTERN = new RegExp(`^[${PAGE_ID_ALPHABET}]{${PAGE_ID_LENGTH}}$`)

export function isPageId(value: unknown): value is string {
  return typeof value === 'string' && PAGE_ID_PATTERN.test(value)
}

/** 乱数（0 以上 n 未満の整数を返す関数）からページ ID を作る。乱数は注入する（テストのため） */
export function createPageId(randomInt: (n: number) => number): string {
  let id = ''
  for (let i = 0; i < PAGE_ID_LENGTH; i++) id += PAGE_ID_ALPHABET[randomInt(PAGE_ID_ALPHABET.length)]
  return id
}

/** 公開するページの情報（API の応答と画面で使う） */
export interface PageInfo {
  id: string
  name: string
  town: TownType
  /** レア演出を起こすか（作成時に固定） */
  rare: boolean
}

/** 集計・上限の範囲としてのページ。保存のキーにもそのまま使う（docs/world-api-design.md §9） */
export type PageScope = `P#${string}`

export function pageScope(id: string): PageScope {
  return `P#${id}`
}

export function isPageScope(value: string): value is PageScope {
  return value.startsWith('P#')
}
