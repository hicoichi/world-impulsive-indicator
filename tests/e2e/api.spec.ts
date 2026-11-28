import { expect, test, type Page, type Route } from '@playwright/test'

// World API に接続する版（NUXT_PUBLIC_API_BASE_URL を指定して書き出した成果物）を、通信をスタブして確かめる。
// E2E_API_BASE_URL に、書き出し時と同じ URL を指定したときだけ動く
const API = process.env.E2E_API_BASE_URL ?? ''
test.skip(!API, 'E2E_API_BASE_URL を指定したときだけ動かす')

const regions = { hokkaido: 0, tohoku: 0, kanto: 3, chubu: 0, kinki: 1, chugoku: 0, shikoku: 0, kyushu: 0, unknown: 0 }
const FULL = { ikki: 100, exodus: 100, festival: 100 }

function json(route: Route, status: number, body: unknown) {
  return route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) })
}

async function stubApi(page: Page) {
  const votes: unknown[] = []
  let ikki = 41
  let remaining = { ...FULL }
  let pageRemaining = { settle: 100, ikki: 100, pack: 100 }
  const pages: unknown[] = []
  await page.route(`${API}/**`, async (route) => {
    const req = route.request()
    const url = new URL(req.url())
    const path = url.pathname
    // 街ページは ?page= を付けて呼ぶ（docs/world-api-design.md §9）
    const town = url.searchParams.get('page') === 'abcdefgh'
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, x-session-token', 'access-control-allow-methods': 'GET, POST, OPTIONS' } })
    if (path === '/v1/pages' && req.method() === 'POST') {
      pages.push({ body: req.postDataJSON(), token: req.headers()['x-session-token'] })
      return json(route, 201, { page: { id: 'abcdefgh', name: '函南町', town: 'b', rare: true }, token: 'token-1' })
    }
    if (path === '/v1/pages/abcdefgh') return json(route, 200, { page: { id: 'abcdefgh', name: '函南町', town: 'b', rare: true } })
    if (path.startsWith('/v1/pages/')) return json(route, 404, { error: 'page_not_found' })
    if (path === '/v1/state' && town) {
      return json(route, 200, { page: 'abcdefgh', impulses: { settle: { votes: 30, momentum: 12 }, ikki: { votes: 9, momentum: 3 }, pack: { votes: 2, momentum: 2 } } })
    }
    if (path === '/v1/state') {
      return json(route, 200, { impulses: { ikki: { votes: ikki, momentum: 4, regions }, exodus: { votes: 7, momentum: 4, regions }, festival: { votes: 0, momentum: 0, regions } } })
    }
    if (path === '/v1/sessions') return json(route, 201, { token: 'token-1', remaining: town ? pageRemaining : remaining })
    if (path === '/v1/sessions/me') return json(route, 200, { token: 'token-1', remaining: town ? pageRemaining : remaining })
    if (path === '/v1/votes') {
      const body: unknown = req.postDataJSON()
      votes.push({ body, token: req.headers()['x-session-token'] })
      if (typeof body === 'object' && body !== null && 'page' in body) {
        pageRemaining = { ...pageRemaining, settle: pageRemaining.settle - 1 }
        return json(route, 200, { result: 'accepted', token: 'token-1', remaining: pageRemaining })
      }
      ikki += 1
      remaining = { ...remaining, ikki: remaining.ikki - 1 }
      return json(route, 200, { result: 'accepted', token: 'token-1', remaining })
    }
    return json(route, 404, { error: 'not_found' })
  })
  return Object.assign(votes, { pages })
}

test('API の集計数を表示し、投票を送る（地域は送らない）', async ({ page }) => {
  const votes = await stubApi(page)
  await page.goto('./#/earth')
  const panel = page.locator('.panel:not([data-clone])[aria-hidden="false"]')
  await expect(panel.locator('.count')).toHaveText('41')
  await panel.getByRole('button', { name: '一揆したい に投票する' }).click()
  await expect(panel.locator('.count')).toHaveText('42')
  await expect.poll(() => votes.length).toBe(1)
  expect(votes[0]).toMatchObject({ body: { impulse: 'ikki' }, token: 'token-1' })
  expect(Object.keys((votes[0] as { body: object }).body).sort()).toEqual(['impulse', 'voteId'])
  // セッショントークンは姉妹アプリと別のキーで保存する
  expect(await page.evaluate(() => localStorage.getItem('world-impulsive-indicator:session-token'))).toBe('token-1')
})

test.describe('位置情報を使う場合', () => {
  test.use({ geolocation: { latitude: 33.59, longitude: 130.4 }, permissions: ['geolocation'] })

  test('地方のコードだけを付けて投票を送る（緯度経度は送らない）', async ({ page }) => {
    const votes = await stubApi(page)
    await page.goto('./#/earth')
    await page.getByRole('button', { name: '現在地の地方を反映する' }).click()
    await expect(page.getByRole('button', { name: '現在地の地方を反映する' })).toHaveText('JAPAN · KYUSHU')
    const panel = page.locator('.panel:not([data-clone])[aria-hidden="false"]')
    await panel.getByRole('button', { name: '一揆したい に投票する' }).click()
    await expect.poll(() => votes.length).toBe(1)
    const body = (votes[0] as { body: Record<string, unknown> }).body
    expect(body).toMatchObject({ impulse: 'ikki', region: 'kyushu' })
    expect(Object.keys(body).sort()).toEqual(['impulse', 'region', 'voteId'])
    expect(JSON.stringify(body)).not.toMatch(/33\.5|130\.4/)
  })
})

test.describe('街ページ', () => {
  test.use({ geolocation: { latitude: 35.08, longitude: 138.95 }, permissions: ['geolocation'] })

  test('作成を送り、?page= の集計を表示し、page を付けて送る。位置情報を使っていても地方は送らない', async ({ page }) => {
    const votes = await stubApi(page)
    await page.goto('./#/earth')
    // オリジナル版で位置情報を使う設定にしてから、街ページを作る
    await page.getByRole('button', { name: '現在地の地方を反映する' }).click()
    await expect(page.getByRole('button', { name: '現在地の地方を反映する' })).toHaveText('JAPAN · CHUBU')
    await page.getByRole('button', { name: '新しいページを作る' }).click()
    await page.getByLabel('ページ名').fill('函南町')
    await page.getByRole('radio', { name: /街タイプB/ }).click()
    await page.getByRole('button', { name: 'ページを作る' }).click()
    await expect.poll(() => votes.pages.length).toBe(1)
    expect(votes.pages[0]).toMatchObject({ body: { name: '函南町', town: 'b', rare: true } })
    // トップの画面は隠している間も残るため、見えている層に絞る
    const panel = page.locator('.layer:visible .panel:not([data-clone])[aria-hidden="false"]')
    await expect(panel.locator('.name')).toHaveText('骨を埋めたい')
    await expect(panel.locator('.count')).toHaveText('30')
    await panel.getByRole('button', { name: '骨を埋めたい に投票する' }).click()
    await expect(panel.locator('.count')).toHaveText('31')
    await expect.poll(() => votes.length).toBe(1)
    const body = (votes[0] as { body: Record<string, unknown> }).body
    expect(body).toMatchObject({ impulse: 'settle', page: 'abcdefgh' })
    expect(Object.keys(body).sort()).toEqual(['impulse', 'page', 'voteId'])
  })

  test('共有 URL で開くと GET /v1/pages/{id} で取得する。ないページは「見つかりません」', async ({ page }) => {
    await stubApi(page)
    await page.goto('./#/p/abcdefgh')
    await expect(page.locator('.title h1')).toHaveText('函南町')
    await page.goto('./#/p/zzzzzzzz')
    await page.reload()
    await expect(page.getByRole('heading', { name: 'このページは見つかりません' })).toBeVisible()
  })
})
