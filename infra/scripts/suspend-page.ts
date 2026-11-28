// 運営が不適切な街ページを止める・戻す（MVP USM §6-5）。一般ユーザー向けの管理画面は作らない。
// AWS のリソース（DynamoDB の項目）を変える操作なので、実行のたびに承認を得る（.claude/rules/infra.md）。
//
//   npx tsx scripts/suspend-page.ts <テーブル名> <ページ ID>            # 停止する
//   npx tsx scripts/suspend-page.ts <テーブル名> <ページ ID> --restore  # 戻す
//
// 止めたページは、GET /v1/pages/{id} のキャッシュ（60秒）が切れた後に「見つからない」になり、投票もできなくなる。
// ページの項目・集計は消さない（誤って止めたときに戻せるように）。

import { DynamoDBClient } from '@aws-sdk/client-dynamodb'
import { DynamoDBDocumentClient, UpdateCommand } from '@aws-sdk/lib-dynamodb'
import { isPageId } from '../../shared/domain/page'
import { PAGE_SORT_KEY, pageKey } from '../lambda/world-api/dynamo-page-store'

async function main(): Promise<void> {
  const [tableName, id, flag] = process.argv.slice(2)
  if (!tableName || !isPageId(id) || (flag !== undefined && flag !== '--restore')) {
    console.error('使い方：npx tsx scripts/suspend-page.ts <テーブル名> <ページ ID> [--restore]')
    process.exit(1)
  }
  const status = flag === '--restore' ? 'active' : 'suspended'
  const client = DynamoDBDocumentClient.from(new DynamoDBClient({}))
  await client.send(new UpdateCommand({
    TableName: tableName,
    Key: { pk: pageKey(id), sk: PAGE_SORT_KEY },
    UpdateExpression: 'SET #status = :status',
    // ないページを作らない
    ConditionExpression: 'attribute_exists(pk)',
    ExpressionAttributeNames: { '#status': 'status' },
    ExpressionAttributeValues: { ':status': status },
  }))
  console.log(`ページ ${id} を ${status} にした`)
}

void main()
