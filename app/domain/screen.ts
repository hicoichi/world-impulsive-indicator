// 画面の切替（MVP USM §4：SCR-01 トップ・SCR-02 作成・SCR-03 街ページ）と、URL のハッシュとの対応。
// ページ遷移・リロードはしない。街ページだけは URL（#/p/<ページ ID>）で直接開ける（US-08）

export type Screen = { name: 'top' } | { name: 'create' } | { name: 'page', id: string }

const PAGE_HASH = /^#\/p\/([^/?#]+)\/?$/

/** ハッシュから画面を決める。街ページの ID の形式はここでは確かめない（ないページは画面で「見つからない」にする） */
export function screenOfHash(hash: string): Screen {
  const match = PAGE_HASH.exec(hash)
  const raw = match?.[1]
  if (!raw) return { name: 'top' }
  try {
    return { name: 'page', id: decodeURIComponent(raw) }
  }
  catch {
    return { name: 'page', id: raw }
  }
}

/** 画面のハッシュ。作成画面は URL に残さない（モックどおり） */
export function hashOfScreen(screen: Screen): string {
  return screen.name === 'page' ? `#/p/${encodeURIComponent(screen.id)}` : ''
}

/** 共有する URL。base はアプリの場所（例：https://hicoichi.github.io/world-impulsive-indicator/） */
export function pageUrl(base: string, id: string): string {
  return `${base.replace(/#.*$/, '')}${hashOfScreen({ name: 'page', id })}`
}
