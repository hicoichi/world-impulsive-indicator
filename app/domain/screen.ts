export type Screen = { name: 'top' } | { name: 'earth' } | { name: 'create' } | { name: 'page', id: string }

const PAGE_HASH = /^#\/p\/([^/?#]+)\/?$/

/** ハッシュから画面を決める。街ページの ID の形式はここでは確かめない（ないページは画面で「見つからない」にする） */
export function screenOfHash(hash: string): Screen {
  if (hash === '#/earth') return { name: 'earth' }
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
  if (screen.name === 'earth') return '#/earth'
  return screen.name === 'page' ? `#/p/${encodeURIComponent(screen.id)}` : ''
}

/** 共有する URL。base はアプリの場所（例：https://hicoichi.github.io/world-impulsive-indicator/） */
export function pageUrl(base: string, id: string): string {
  return `${base.replace(/#.*$/, '')}${hashOfScreen({ name: 'page', id })}`
}
