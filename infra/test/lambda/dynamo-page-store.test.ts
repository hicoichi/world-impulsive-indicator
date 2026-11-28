import { TransactionCanceledException } from '@aws-sdk/client-dynamodb'
import type { DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import { createDynamoPageStore } from '../../lambda/world-api/dynamo-page-store'
import type { CommitPageInput } from '../../lambda/world-api/page-store'

const INPUT: CommitPageInput = {
  page: { id: 'abcdefgh', name: '函南町', town: 'a', rare: true, createdAt: 1_800_000_000_000, status: 'active' },
  sid: 'AAAAAAAAAAAAAAAAAAAAAA',
  createdAt: [1_800_000_000_000],
  expectedVersion: 0,
  sessionExpiresAt: 2000,
}

function storeWith(send: jest.Mock) {
  return createDynamoPageStore({ send } as unknown as DynamoDBDocumentClient, 'Votes')
}

function canceled(codes: string[]) {
  return new TransactionCanceledException({ message: 'canceled', $metadata: {}, CancellationReasons: codes.map(Code => ({ Code })) })
}

describe('DynamoDB の PageStore', () => {
  test('ページは上書きせず、作成記録にはページ ID を持たない', async () => {
    const send = jest.fn().mockResolvedValue({})
    expect(await storeWith(send).commitPage(INPUT)).toBe('committed')
    const [page, session] = send.mock.calls[0][0].input.TransactItems
    expect(page.Put.Item).toEqual({ pk: 'PAGE#abcdefgh', sk: 'META', name: '函南町', town: 'a', rare: true, createdAt: 1_800_000_000_000, status: 'active' })
    expect(page.Put.Item.expiresAt).toBeUndefined()
    expect(page.Put.ConditionExpression).toBe('attribute_not_exists(pk)')
    expect(session.Put.Item).toEqual({ pk: 'SESSION#AAAAAAAAAAAAAAAAAAAAAA', sk: 'PAGES', createdAt: [1_800_000_000_000], version: 1, expiresAt: 2000 })
    expect(JSON.stringify(session.Put.Item)).not.toContain('abcdefgh')
  })

  test('2回目以降は版の一致を条件にする', async () => {
    const send = jest.fn().mockResolvedValue({})
    await storeWith(send).commitPage({ ...INPUT, expectedVersion: 2 })
    const session = send.mock.calls[0][0].input.TransactItems[1]
    expect(session.Put.ConditionExpression).toBe('version = :version')
    expect(session.Put.ExpressionAttributeValues).toEqual({ ':version': 2 })
  })

  test.each([
    [['ConditionalCheckFailed', 'None'], 'id_taken'],
    [['None', 'ConditionalCheckFailed'], 'conflict'],
  ])('取り消しの理由で、ID の重複と競合を分ける（%j）', async (codes, expected) => {
    const send = jest.fn().mockRejectedValue(canceled(codes))
    expect(await storeWith(send).commitPage(INPUT)).toBe(expected)
  })

  test('それ以外の失敗はそのまま投げる', async () => {
    const send = jest.fn().mockRejectedValue(canceled(['ThrottlingError']))
    await expect(storeWith(send).commitPage(INPUT)).rejects.toBeInstanceOf(TransactionCanceledException)
  })

  test('ページを読む。停止中は suspended、壊れた項目は null', async () => {
    const send = jest.fn()
      .mockResolvedValueOnce({ Item: { name: '函南町', town: 'b', rare: false, createdAt: 1, status: 'suspended' } })
      .mockResolvedValueOnce({ Item: { name: '函南町', town: 'x', rare: false, createdAt: 1 } })
      .mockResolvedValueOnce({})
    const store = storeWith(send)
    expect(await store.getPage('abcdefgh')).toEqual({ id: 'abcdefgh', name: '函南町', town: 'b', rare: false, createdAt: 1, status: 'suspended' })
    expect(await store.getPage('abcdefgh')).toBeNull()
    expect(await store.getPage('abcdefgh')).toBeNull()
    expect(send.mock.calls[0][0].input.Key).toEqual({ pk: 'PAGE#abcdefgh', sk: 'META' })
  })

  test('作成記録を読む。なければ空', async () => {
    const send = jest.fn()
      .mockResolvedValueOnce({ Items: [{ createdAt: [5, 'x', 7], version: 3 }] })
      .mockResolvedValueOnce({ Items: [] })
    const store = storeWith(send)
    expect(await store.getSessionPages('s')).toEqual({ createdAt: [5, 7], version: 3 })
    expect(await store.getSessionPages('s')).toEqual({ createdAt: [], version: 0 })
  })
})
