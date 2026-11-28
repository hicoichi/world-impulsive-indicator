import { describe, expect, test } from 'vitest'
import { addRecent, parseRecent, RECENT_PAGES_LIMIT, removeRecent, type RecentPage } from '../../../app/domain/recentPages'
import { useRecentPages } from '../../../app/composables/useRecentPages'

const page = (id: string, name = id) => ({ id, name, town: 'a' as const, rare: true })

describe('この端末の街ページの履歴', () => {
  test('開いたページを先頭に足し、同じページは1つにまとめる', () => {
    let list: RecentPage[] = []
    list = addRecent(list, page('aaaaaaaa'), 1)
    list = addRecent(list, page('bbbbbbbb'), 2)
    list = addRecent(list, page('aaaaaaaa', '改名'), 3)
    expect(list.map(p => [p.id, p.name, p.at])).toEqual([['aaaaaaaa', '改名', 3], ['bbbbbbbb', 'bbbbbbbb', 2]])
  })

  test(`${RECENT_PAGES_LIMIT} 件を超えたら古いものから忘れる`, () => {
    let list: RecentPage[] = []
    for (let i = 0; i < RECENT_PAGES_LIMIT + 3; i++) list = addRecent(list, page(`aaaaaa${'abcdefghjkmnpqrstuvwxyz'[i]}a`), i)
    expect(list).toHaveLength(RECENT_PAGES_LIMIT)
    expect(list[0]?.at).toBe(RECENT_PAGES_LIMIT + 2)
  })

  test('消せる', () => {
    const list = addRecent(addRecent([], page('aaaaaaaa'), 1), page('bbbbbbbb'), 2)
    expect(removeRecent(list, 'aaaaaaaa').map(p => p.id)).toEqual(['bbbbbbbb'])
  })

  test('壊れた保存データは捨てる', () => {
    expect(parseRecent(null)).toEqual([])
    expect(parseRecent('{')).toEqual([])
    expect(parseRecent('{}')).toEqual([])
    const raw = JSON.stringify([{ id: 'aaaaaaaa', name: '札幌市', town: 'b', at: 1 }, { id: 'NG', name: 'x', town: 'a', at: 1 }, { id: 'bbbbbbbb', name: '', town: 'a', at: 1 }, { id: 'aaaaaaaa', name: '重複', town: 'a', at: 2 }])
    expect(parseRecent(raw)).toEqual([{ id: 'aaaaaaaa', name: '札幌市', town: 'b', at: 1 }])
  })

  test('保存し、読み直せる', () => {
    let saved: string | null = null
    const storage = {
      get: () => saved,
      set: (v: string) => {
        saved = v
      },
    }
    const recent = useRecentPages({ storage, now: () => 10 })
    recent.visit(page('aaaaaaaa', '横浜市'))
    const again = useRecentPages({ storage })
    again.restore()
    expect(again.pages.value).toEqual([{ id: 'aaaaaaaa', name: '横浜市', town: 'a', at: 10 }])
    again.remove('aaaaaaaa')
    expect(again.pages.value).toEqual([])
  })
})
