// WorldSource・PageSource の実装を選ぶ唯一の場所。API の URL があれば World API、なければモック

import type { ImpulseKey } from '#shared/domain/impulse'
import { TOWN_IMPULSE_KEYS, type TownImpulseKey } from '#shared/domain/page'
import { KANNAMI_IMPULSE_KEYS, type KannamiImpulseKey } from '#shared/domain/target'
import { createApiPageSource } from './apiPageSource'
import { createApiWorldSource } from './apiWorldSource'
import { createMockPageSource } from './mockPageSource'
import { createMockKannamiSource, createMockTownSource, createMockWorldSource } from './mockWorldSource'
import type { PageSource } from './pageSource'
import type { WorldSource } from './worldSource'

/** オリジナル版（世界） */
export function createWorldSource(apiBaseUrl: string): WorldSource<ImpulseKey> {
  return apiBaseUrl ? createApiWorldSource({ baseUrl: apiBaseUrl }) : createMockWorldSource()
}

/** 函南町版 */
export function createKannamiSource(apiBaseUrl: string): WorldSource<KannamiImpulseKey> {
  return apiBaseUrl
    ? createApiWorldSource({ baseUrl: apiBaseUrl, target: 'kannami', keys: KANNAMI_IMPULSE_KEYS })
    : createMockKannamiSource()
}

/** 街ページ（ページ ID ごと） */
export function createTownSource(apiBaseUrl: string, pageId: string): WorldSource<TownImpulseKey> {
  return apiBaseUrl
    ? createApiWorldSource({ baseUrl: apiBaseUrl, page: pageId, keys: TOWN_IMPULSE_KEYS })
    : createMockTownSource(pageId)
}

/** 街ページの作成と取得 */
export function createPageSource(apiBaseUrl: string): PageSource {
  return apiBaseUrl ? createApiPageSource({ baseUrl: apiBaseUrl }) : createMockPageSource()
}
