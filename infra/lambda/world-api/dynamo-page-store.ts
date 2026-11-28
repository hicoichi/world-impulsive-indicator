// DynamoDB による PageStore の実装。票と同じテーブルに置く
//
// | 種類                   | pk               | sk      | 属性                                                     |
// |------------------------|------------------|---------|----------------------------------------------------------|
// | ページ                 | PAGE#<ID>        | META    | name、town、rare、createdAt、status（TTL なし）           |
// | セッションの作成記録   | SESSION#<ID>     | PAGES   | createdAt（作成時刻の配列。ページ ID は持たない）、version、expiresAt |
//
// 運営がページを止めるときは status を suspended にする（infra/scripts/suspend-page.ts）

import { TransactionCanceledException } from '@aws-sdk/client-dynamodb'
import { GetCommand, QueryCommand, TransactWriteCommand, type DynamoDBDocumentClient } from '@aws-sdk/lib-dynamodb'
import { isTownType } from '../../../shared/domain/page'
import { sessionKey } from './dynamo-vote-store'
import type { CommitPageInput, CommitPageResult, PageRecord, PageStore } from './page-store'

export const PAGE_SORT_KEY = 'META'
export const SESSION_PAGES_SORT_KEY = 'PAGES'

export function pageKey(id: string): string {
  return `PAGE#${id}`
}

function toPageRecord(id: string, item: Record<string, unknown>): PageRecord | null {
  const { name, town, rare, createdAt, status } = item
  if (typeof name !== 'string' || !isTownType(town) || typeof rare !== 'boolean' || typeof createdAt !== 'number') return null
  return { id, name, town, rare, createdAt, status: status === 'suspended' ? 'suspended' : 'active' }
}

export function createDynamoPageStore(client: DynamoDBDocumentClient, tableName: string): PageStore {
  return {
    async getPage(id) {
      const response = await client.send(new GetCommand({ TableName: tableName, Key: { pk: pageKey(id), sk: PAGE_SORT_KEY } }))
      return response.Item ? toPageRecord(id, response.Item) : null
    },

    async getSessionPages(sid) {
      const response = await client.send(new QueryCommand({
        TableName: tableName,
        KeyConditionExpression: 'pk = :pk AND sk = :sk',
        ExpressionAttributeValues: { ':pk': sessionKey(sid), ':sk': SESSION_PAGES_SORT_KEY },
        ConsistentRead: true,
      }))
      const item = response.Items?.[0]
      if (!item) return { createdAt: [], version: 0 }
      const createdAt = Array.isArray(item.createdAt) ? item.createdAt.filter((at): at is number => typeof at === 'number') : []
      return { createdAt, version: typeof item.version === 'number' ? item.version : 0 }
    },

    async commitPage(input: CommitPageInput): Promise<CommitPageResult> {
      const isNew = input.expectedVersion === 0
      const { page } = input
      try {
        await client.send(new TransactWriteCommand({
          TransactItems: [
            {
              Put: {
                TableName: tableName,
                Item: { pk: pageKey(page.id), sk: PAGE_SORT_KEY, name: page.name, town: page.town, rare: page.rare, createdAt: page.createdAt, status: page.status },
                // 既存のページを上書きしない
                ConditionExpression: 'attribute_not_exists(pk)',
              },
            },
            {
              Put: {
                TableName: tableName,
                Item: { pk: sessionKey(input.sid), sk: SESSION_PAGES_SORT_KEY, createdAt: input.createdAt, version: input.expectedVersion + 1, expiresAt: input.sessionExpiresAt },
                ConditionExpression: isNew ? 'attribute_not_exists(pk)' : 'version = :version',
                ExpressionAttributeValues: isNew ? undefined : { ':version': input.expectedVersion },
              },
            },
          ],
        }))
        return 'committed'
      }
      catch (error) {
        if (!(error instanceof TransactionCanceledException)) throw error
        // 理由は TransactItems と同じ順に並ぶ
        const [pageReason, sessionReason] = error.CancellationReasons ?? []
        if (pageReason?.Code === 'ConditionalCheckFailed') return 'id_taken'
        if (sessionReason?.Code === 'ConditionalCheckFailed') return 'conflict'
        throw error
      }
    },
  }
}
