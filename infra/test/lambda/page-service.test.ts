import { createPage, PageCreateConflictError, type PageServiceDeps } from '../../lambda/world-api/page-service'
import { MemoryPageStore, sequenceRandom } from './memory-page-store'

const NOW = 1_800_000_000_000
const INPUT = { name: '函南町', town: 'a', rare: true } as const

function setup(random: (n: number) => number = sequenceRandom([3])) {
  const pages = new MemoryPageStore()
  const deps: PageServiceDeps = { pages, now: () => NOW, windowMs: 12 * 60 * 60 * 1000, randomInt: random }
  return { pages, deps }
}

describe('createPage', () => {
  test('ID が既存のページと重なったら、別の ID で作り直す', async () => {
    // 1つ目は全部 'd'、2つ目は 'd' が重なった後に 'e'
    const { pages, deps } = setup(sequenceRandom([3, 3, 3, 3, 3, 3, 3, 3, 4, 4, 4, 4, 4, 4, 4, 4]))
    const first = await createPage(deps, 's1', INPUT)
    const second = await createPage(deps, 's2', INPUT)
    expect(first).toEqual({ status: 'created', page: { id: 'dddddddd', ...INPUT } })
    expect(second).toEqual({ status: 'created', page: { id: 'eeeeeeee', ...INPUT } })
    expect(pages.pages.get('dddddddd')?.status).toBe('active')
  })

  test('作成記録にページ ID を残さない（時刻だけ）', async () => {
    const { pages, deps } = setup()
    await createPage(deps, 's1', INPUT)
    expect(pages.sessions.get('s1')).toEqual({ createdAt: [NOW], version: 1 })
  })

  test('保存が競合し続けたら中断する', async () => {
    const { pages, deps } = setup()
    pages.commitPage = async () => 'conflict'
    await expect(createPage(deps, 's1', INPUT)).rejects.toBeInstanceOf(PageCreateConflictError)
  })
})
