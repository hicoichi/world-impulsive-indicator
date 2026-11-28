import { expect, test, type Page } from '@playwright/test'

// 街ページの作成 MVP（docs/world-impulsive-indicator-mvp-usm.md）と、トップのレア演出の設定。
// API の URL なしで書き出した版（モックの WorldSource・PageSource）を確かめる

const TOWN_NAMES = ['骨を埋めたい', '一揆したい', '荷物をまとめたい']
const TOWN_OVERLINES = ['01 — PUT DOWN ROOTS', '02 — UPRISING', '03 — PACK UP']

test.skip(!!process.env.E2E_API_BASE_URL, 'API 接続版のビルドでは api.spec.ts だけを動かす')

/** 表示中の画面（トップの画面は隠している間も残るため、見えている層に絞る） */
function screen(page: Page) {
  return page.locator('.layer:visible')
}

function activePanel(page: Page) {
  return screen(page).locator('.panel:not([data-clone])[aria-hidden="false"]')
}

async function expectActive(page: Page, name: string) {
  await expect(activePanel(page).locator('.name')).toHaveText(name)
  await expect(screen(page).locator('.dot[aria-current="true"]')).toHaveAttribute('aria-label', `${name} へ移動`)
}

async function count(page: Page): Promise<number> {
  const text = await activePanel(page).locator('.count').textContent()
  return Number((text ?? '').replace(/,/g, ''))
}

/** 入場の演出（拡大から戻る）が終わるまで待つ */
async function settled(page: Page, screen: string) {
  const layer = page.locator(`.layer[data-screen="${screen}"]`)
  await expect(layer).toBeVisible()
  await layer.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)))
}

async function toCreate(page: Page) {
  await page.getByRole('button', { name: '街のページを作る' }).click()
  await settled(page, 'create')
  await expect(page.getByRole('heading', { name: '新しいページを作る' })).toBeVisible()
}

/** ページを作って、その街ページに入る。ページ ID を返す */
async function createPage(page: Page, name: string, options: { town?: string, rare?: boolean } = {}): Promise<string> {
  await toCreate(page)
  await page.getByLabel('ページ名').fill(name)
  if (options.town) await page.getByRole('radio', { name: new RegExp(options.town) }).click()
  if (options.rare === false) await page.getByRole('radio', { name: 'OFF' }).click()
  await page.getByRole('button', { name: 'ページを作る' }).click()
  await settled(page, 'page')
  await expectActive(page, TOWN_NAMES[0]!)
  const match = /#\/p\/([a-z2-9]{8})$/.exec(page.url())
  expect(match).not.toBeNull()
  return match?.[1] ?? ''
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
})

test('トップに確定した文言と2つの導線が表示され、地球から戻れる', async ({ page }) => {
  await expect(page.getByText('WORLD IMPULSIVE INDICATOR', { exact: true })).toBeVisible()
  await expect(page.getByRole('heading', { level: 1 }).locator('span')).toHaveText([
    '応援したいものがある',
    '変わってほしいものがある',
  ])
  await expect(page.getByText('作品や街など関心のあるものに気持ちを向けるページを作ろう。', { exact: true })).toBeVisible()
  await expect(page.getByText('現在は街のページ作成に対応しています', { exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '街のページを作る' })).toBeInViewport({ ratio: 1 })
  const earth = page.getByRole('button', { name: '地球の衝動を体験する' })
  await expect(earth).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: /に投票する/ })).toHaveCount(0)
  await earth.click()
  await settled(page, 'earth')
  await expectActive(page, '一揆したい')
  await page.getByRole('button', { name: 'トップへ戻る' }).click()
  await settled(page, 'top')
  await expect(earth).toBeVisible()
})

async function toEarth(page: Page) {
  await page.getByRole('button', { name: '地球の衝動を体験する' }).click()
  await settled(page, 'earth')
}

test.describe('地球の画面', () => {
  test.beforeEach(async ({ page }) => {
    await toEarth(page)
  })
  test('函南町版への切替はなく、ページ作成の入口がある', async ({ page }) => {
    await expect(page.getByRole('button', { name: /函南町/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: '新しいページを作る' })).toBeVisible()
    await expect(page.getByRole('button', { name: '現在地の地方を反映する' })).toBeVisible()
  })

  test('レア演出の設定：初期値は ON。OFF にすると再読み込み後も OFF', async ({ page }) => {
    await page.getByRole('button', { name: '設定', exact: true }).click()
    const rare = page.getByRole('switch', { name: 'レア演出' })
    await expect(rare).toHaveAttribute('aria-checked', 'true')
    await rare.click()
    await expect(rare).toHaveAttribute('aria-checked', 'false')
    await page.keyboard.press('Escape')
    await page.reload()
    await expectActive(page, '一揆したい')
    await page.getByRole('button', { name: '設定', exact: true }).click()
    await expect(page.getByRole('switch', { name: 'レア演出' })).toHaveAttribute('aria-checked', 'false')
  })
})

test.describe('SCR-02 ページ作成', () => {
  test('空欄・空白だけでは作れない。名前・ビジュアル・レア演出の初期値', async ({ page }) => {
    await toCreate(page)
    const go = page.getByRole('button', { name: 'ページを作る' })
    await expect(go).toBeDisabled()
    await page.getByLabel('ページ名').fill('　  ')
    await expect(go).toBeDisabled()
    await page.getByLabel('ページ名').fill('船橋市')
    await expect(go).toBeEnabled()
    await expect(page.getByRole('radio', { name: /街タイプA/ })).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('radio', { name: 'ON' })).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByText('作成後に変更できません')).toBeVisible()
  })

  test('街のビジュアルを4種類から選べ、選択が分かる', async ({ page }) => {
    await toCreate(page)
    await expect(page.getByRole('radio', { name: /街タイプ/ })).toHaveCount(4)
    await page.getByRole('radio', { name: /街タイプC/ }).click()
    await expect(page.getByRole('radio', { name: /街タイプC/ })).toHaveAttribute('aria-checked', 'true')
    await expect(page.getByRole('radio', { name: /街タイプA/ })).toHaveAttribute('aria-checked', 'false')
    await expect(page.locator('.card.on .check')).toHaveCount(1)
  })

  test('もどるでトップへ戻る', async ({ page }) => {
    await toCreate(page)
    await page.getByRole('button', { name: 'トップへ戻る' }).click()
    await settled(page, 'top')
    await expect(page.getByRole('button', { name: '街のページを作る' })).toBeVisible()
  })

  test('プレビューとサムネイルが描かれ、エラーが出ない', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    await toCreate(page)
    for (const town of ['A', 'B', 'C', 'D']) await page.getByRole('radio', { name: new RegExp(`街タイプ${town}`) }).click()
    await expect.poll(() => page.locator('.layer[data-screen="create"] canvas').count()).toBe(5)
    // サムネイルはカードの枠いっぱいに描かれ、街が見えている（中身が空でない）
    const brightness = () => page.locator('.thumb canvas').evaluateAll(list => list.map((el) => {
      const c = el as HTMLCanvasElement
      const box = c.getBoundingClientRect()
      const frame = c.closest('.thumb')?.getBoundingClientRect()
      const x = c.getContext('2d')
      if (!x || !frame || c.width < 2 || Math.abs(box.width - frame.width) > 1 || Math.abs(box.height - frame.height) > 1) return 0
      const d = x.getImageData(0, 0, c.width, c.height).data
      let bright = 0
      for (let i = 0; i < d.length; i += 16) if ((d[i] ?? 0) + (d[i + 1] ?? 0) + (d[i + 2] ?? 0) > 200) bright++
      return bright
    }))
    await expect.poll(async () => (await brightness()).every(n => n > 50), { timeout: 10_000 }).toBe(true)
    await page.waitForTimeout(800)
    expect(errors).toEqual([])
  })

  test('PC では大きなプレビューが設定の欄のすぐ右から始まる', async ({ page }) => {
    test.skip((page.viewportSize()?.width ?? 0) < 900, 'PC の配置だけ')
    await toCreate(page)
    const panel = (await page.locator('form.panel').boundingBox())!
    const preview = (await page.locator('.layer[data-screen="create"] .preview canvas').boundingBox())!
    expect(Math.abs(preview.x - (panel.x + panel.width))).toBeLessThanOrEqual(1)
  })

  test('画面内に収まり、横スクロールバーが出ない', async ({ page }) => {
    await toCreate(page)
    const viewport = page.viewportSize()!
    for (const selector of ['.input', '.cards', '.seg', '.go']) {
      const box = (await page.locator(selector).boundingBox())!
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
  })
})

test.describe('SCR-03 感情表明ページ', () => {
  test('作成すると、その街ページへ移り、3つの衝動がこの順に並ぶ', async ({ page }) => {
    await createPage(page, '  函南町  ', { town: '街タイプD' })
    await expect(page.locator('.title h1')).toHaveText('函南町')
    await expect(page.getByText('ページができました')).toBeVisible()
    await expect(screen(page).locator('.dot')).toHaveCount(3)
    for (const [index, name] of TOWN_NAMES.entries()) {
      await expect(screen(page).locator('.dot').nth(index)).toHaveAttribute('aria-label', `${name} へ移動`)
    }
    await expect(activePanel(page).locator('.overline')).toHaveText(TOWN_OVERLINES[0]!)
    await expect(activePanel(page).locator('.count')).toHaveText('0')
    // 閲覧者にレア演出の切替は出さない
    await expect(page.getByRole('button', { name: '設定', exact: true })).toHaveCount(0)
  })

  test('キーボードで切り替わり、ループする', async ({ page }) => {
    await createPage(page, '横浜市')
    await page.locator('.layer[data-screen="page"] [aria-roledescription="カルーセル"]').focus()
    await page.keyboard.press('ArrowRight')
    await expectActive(page, TOWN_NAMES[1]!)
    await page.keyboard.press('ArrowRight')
    await expectActive(page, TOWN_NAMES[2]!)
    await page.keyboard.press('ArrowRight')
    await expectActive(page, TOWN_NAMES[0]!)
  })

  test('投票は +1 され、同じ名前の別のページ・オリジナル版の集計と混ざらない', async ({ page }) => {
    await toEarth(page)
    await expect(activePanel(page).locator('.count')).not.toHaveText('—')
    const world = await count(page)
    await page.getByRole('button', { name: 'トップへ戻る' }).click()
    await settled(page, 'top')
    await createPage(page, '渋谷区')
    await activePanel(page).getByRole('button', { name: '骨を埋めたい に投票する' }).evaluate((el) => {
      for (let i = 0; i < 3; i++) (el as HTMLButtonElement).click()
    })
    await expect.poll(() => count(page)).toBe(3)
    await page.getByRole('button', { name: 'トップページへ戻る' }).click()
    await settled(page, 'top')
    await createPage(page, '渋谷区')
    await expect(activePanel(page).locator('.count')).toHaveText('0')
    await page.getByRole('button', { name: 'トップページへ戻る' }).click()
    await settled(page, 'top')
    await toEarth(page)
    await expect.poll(() => count(page)).toBe(world)
  })

  test('共有：URL をコピーでき、成功を知らせる', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write'])
    const id = await createPage(page, '船橋市')
    await page.getByRole('button', { name: 'このページを共有' }).click()
    const url = page.getByRole('textbox', { name: 'ページのURL' })
    await expect(url).toHaveValue(new RegExp(`#/p/${id}$`))
    await page.getByRole('button', { name: 'コピー', exact: true }).click()
    await expect(page.getByRole('button', { name: 'コピー済み' })).toBeVisible()
    await expect(page.getByText('URLをコピーしました')).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(url).toBeHidden()
  })

  test('共有 URL を開くと、そのページへ直接入り、トップへ戻れる', async ({ page }) => {
    const id = await createPage(page, '函南町', { town: '街タイプB', rare: false })
    await page.goto(`./#/p/${id}`)
    await page.reload()
    await settled(page, 'page')
    await expect(page.locator('.title h1')).toHaveText('函南町')
    await expectActive(page, TOWN_NAMES[0]!)
    await page.getByRole('button', { name: 'トップページへ戻る' }).click()
    await settled(page, 'top')
    expect(page.url()).not.toContain('#/p/')
  })

  test('地球の画面の「最近のページ」から、作ったページ・開いたページへ戻れる。消せる', async ({ page }) => {
    await expect(page.getByRole('button', { name: /最近のページ/ })).toHaveCount(0)
    const first = await createPage(page, '札幌市')
    await page.getByRole('button', { name: 'トップページへ戻る' }).click()
    await settled(page, 'top')
    await createPage(page, '横浜市', { town: '街タイプC' })
    await page.getByRole('button', { name: 'トップページへ戻る' }).click()
    await settled(page, 'top')
    await toEarth(page)
    await page.getByRole('button', { name: /最近のページ/ }).click()
    const dialog = page.getByRole('dialog', { name: 'この端末で開いたページ' })
    await expect(dialog.locator('.name')).toHaveText(['横浜市', '札幌市'])
    // 再読み込みしても覚えている
    await page.reload()
    await expectActive(page, '一揆したい')
    await page.getByRole('button', { name: /最近のページ/ }).click()
    await dialog.getByRole('button', { name: /^札幌市 街タイプ/ }).click()
    await settled(page, 'page')
    await expect(page.locator('.title h1')).toHaveText('札幌市')
    expect(page.url()).toContain(`#/p/${first}`)
    await page.getByRole('button', { name: 'トップページへ戻る' }).click()
    await settled(page, 'top')
    await toEarth(page)
    await page.getByRole('button', { name: /最近のページ/ }).click()
    await dialog.getByRole('button', { name: '横浜市 を履歴から消す' }).click()
    await expect(dialog.locator('.name')).toHaveText(['札幌市'])
  })

  test('「最近のページ」の入口はヘッダーと重ならず、画面内に収まる', async ({ page }) => {
    await createPage(page, '渋谷区')
    await page.getByRole('button', { name: 'トップページへ戻る' }).click()
    await settled(page, 'top')
    await toEarth(page)
    const entry = (await page.getByRole('button', { name: /最近のページ/ }).boundingBox())!
    const viewport = page.viewportSize()!
    expect(entry.x + entry.width).toBeLessThanOrEqual(viewport.width)
    for (const name of ['トップへ戻る', '新しいページを作る', '設定']) {
      const other = (await page.getByRole('button', { name, exact: true }).boundingBox())!
      const overlap = entry.x < other.x + other.width && other.x < entry.x + entry.width && entry.y < other.y + other.height && other.y < entry.y + entry.height
      expect(overlap).toBe(false)
    }
  })

  test('存在しないページは説明とトップへの帰り道を出す', async ({ page }) => {
    await page.goto('./#/p/zzzzzzzz')
    await page.reload()
    await expect(page.getByRole('heading', { name: 'このページは見つかりません' })).toBeVisible()
    await page.getByRole('button', { name: 'トップへ戻る' }).click()
    await settled(page, 'top')
    await expect(page.getByRole('button', { name: '街のページを作る' })).toBeVisible()
  })

  test('レア演出 OFF のページでも投票でき、レアの演出（揺れ）は起きない', async ({ page }) => {
    await createPage(page, '熱海市', { rare: false })
    await activePanel(page).getByRole('button', { name: '骨を埋めたい に投票する' }).evaluate((el) => {
      for (let i = 0; i < 30; i++) (el as HTMLButtonElement).click()
    })
    await expect.poll(() => count(page)).toBe(30)
    await expect(activePanel(page).locator('.scene.shakeA, .scene.shakeB')).toHaveCount(0)
  })

  test('街の舞台が描かれ、投票の演出でエラーが出ない', async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', e => errors.push(e.message))
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') errors.push(m.text())
    })
    await createPage(page, '大阪市', { town: '街タイプC' })
    await expect.poll(() => activePanel(page).locator('canvas').evaluate((el) => {
      const c = el as HTMLCanvasElement
      const x = c.getContext('2d')
      if (!x || c.width < 2) return 0
      const d = x.getImageData(0, 0, c.width, c.height).data
      let bright = 0
      for (let i = 0; i < d.length; i += 4 * 7) if ((d[i] ?? 0) + (d[i + 1] ?? 0) + (d[i + 2] ?? 0) > 400) bright++
      return bright
    }), { timeout: 15_000 }).toBeGreaterThan(50)
    for (const name of TOWN_NAMES) {
      await screen(page).getByRole('button', { name: `${name} へ移動` }).click()
      await expectActive(page, name)
      const button = activePanel(page).getByRole('button', { name: `${name} に投票する` })
      for (let i = 0; i < 5; i++) await button.click()
    }
    await page.waitForTimeout(1500)
    expect(errors.filter(e => !e.includes('fonts.g'))).toEqual([])
  })

  test('主要な要素が画面内に収まり、横スクロールバーが出ない', async ({ page }) => {
    await createPage(page, 'とても長い名前の街のページを作ってみる')
    const viewport = page.viewportSize()!
    for (const selector of ['.name', '.count', 'button.vote']) {
      const box = (await activePanel(page).locator(selector).boundingBox())!
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height)
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(viewport.width)
    }
    const share = (await page.getByRole('button', { name: 'このページを共有' }).boundingBox())!
    expect(share.x + share.width).toBeLessThanOrEqual(viewport.width)
    expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false)
  })
})
