# World API 設計

> 状態：**設計は確定し、バックエンドは実装済み・未デプロイ（2026-11-01）**。実装はこのリポジトリの `infra/` と `shared/domain/`。

## 1. 決定事項（2026-11-01）

- **集計は姉妹アプリと分ける。** このアプリの票は姉妹アプリの数値に混ざらず、逆も同じ。
- **姉妹アプリが使っている既存の API は据え置く**（ルート・応答・挙動・スタックを変えない）。
- **このアプリ専用の新しい API（以下 World API）を作る。** 位置情報の付与と寄与度の調整に対応した投票（POST）と集計の取得（GET）を持つ。
- **スタックごと分離する**（API Gateway・DynamoDB などを姉妹アプリと共有しない）。共有案との比較は §7。
- **World API はこのリポジトリで管理する**（当初は姉妹リポジトリに置く案だったが変更した）。

## 2. 構成

```
画面（このリポジトリ、GitHub Pages）
  → CloudFront → API Gateway HTTP API → Lambda（1関数） → DynamoDB（1テーブル）

姉妹アプリ：ImpulsiveMomentumBackend-<stage>（姉妹リポジトリ）… 一切変更しない
このアプリ：ImpulsiveWorldBackend-<stage>（このリポジトリ）
```

### コードの置き場所

| 場所 | 内容 |
|---|---|
| `infra/lib/world-backend-stack.ts` | スタック本体 |
| `infra/lib/api-settings.ts` | CORS、ルートごとの流量上限、テーブルの処理量の上限、キャッシュ秒数、署名鍵のパラメーター名 |
| `infra/lib/github-deploy-stack.ts` | GitHub Actions 用のデプロイロール（OIDC プロバイダーは姉妹リポジトリのものを参照） |
| `infra/lambda/world-api/` | ハンドラー・ルーティング・集計・DynamoDB の実装。`session-token.ts`・`buckets.ts` は姉妹リポジトリ（ad63920）からの複製 |
| `shared/domain/` | 画面と Lambda で共有する純粋ロジック：`impulse.ts`、`vote.ts`（上限・ウィンドウ）、`contribution.ts`（寄与度）、`region.ts`（地域） |

### 分離するもの

| 項目 | 姉妹アプリ | World API |
|---|---|---|
| スタック ID | `ImpulsiveMomentumBackend-<stage>` | `ImpulsiveWorldBackend-<stage>` |
| デプロイ用ロールのスタック | `ImpulsiveMomentumGithubDeploy`（OIDC プロバイダーも作る） | `ImpulsiveWorldGithubDeploy`（ロールだけ） |
| 署名鍵（SSM） | `/impulsive-momentum-indicator/<stage>/session-signing-key` | `/world-impulsive-indicator/<stage>/session-signing-key`（別の鍵。トークンを相互に使えなくし、投票上限も分ける） |
| localStorage のキー | `impulsive-momentum-indicator:session-token` | `world-impulsive-indicator:session-token` |
| タグ `Project` | `impulsive-momentum-indicator` | `world-impulsive-indicator` |
| 予算アラート | あり（アカウント全体） | 作らない |

- CORS：`https://hicoichi.github.io`（dev は `http://localhost:3000` も）。

## 3. エンドポイント

ルートには版を付ける（`/v1/...`）。既存 API と同じく、セッションは `X-Session-Token` ヘッダーの匿名トークン。

| ルート | 認証 | 内容 |
|---|---|---|
| `GET /v1/state` | なし | 衝動ごとの集計（有効投票数、寄与度の合計、地域ごとの分布）。CloudFront で数秒キャッシュ |
| `POST /v1/sessions` | なし | 匿名セッションの発行 |
| `GET /v1/sessions/me` | トークン | 残り投票枠 |
| `POST /v1/votes` | トークン | 投票（任意で地域コード付き） |

### `POST /v1/votes`

```jsonc
// 要求
{ "impulse": "festival", "voteId": "…", "region": "kanto" }   // region は省略可（位置情報を許可しなかった場合）

// 応答 200
{ "result": "accepted", "token": "…", "remaining": { "ikki": 100, "exodus": 100, "festival": 97 } }
// 上限 409 / トークン無効 401 / 不正な入力 400 は既存 API と同じ
```

- `region` は**クライアントで丸めた地域コード**だけを送る。緯度経度はサーバーに送らない（粒度は Q-06）。
- `region` は8地方のコード（`shared/domain/region.ts`）。省略または `null` なら `unknown` に集計する。それ以外の値（`unknown` の直接指定、都道府県、座標など）は 400。

### `GET /v1/state`

```jsonc
{
  "impulses": {
    "festival": {
      "votes": 1234,          // 有効投票数（表示用の実数。USM：表示数値は有効投票数）
      "momentum": 812.5,      // 寄与度の合計（演出の強さに使う。Q-07）
      "regions": { "hokkaido": 0, "tohoku": 12.4, "kanto": 410.0, …, "kyushu": 30.2, "unknown": 182.0 }  // 地域ごとの寄与度。8地方＋unknown を常にすべて返す（地球上の演出の配置に使う。Q-06）
    },
    "ikki": { … }, "exodus": { … }
  }
}
```

## 4. 寄与度調整の考え方

USM：「投票回数と集計上の寄与度を分離し、エンターテインメント性と集計の信頼性を両立させる」。

- 投票回数の上限は100票/12時間/衝動（2026-11-01 に姉妹アプリと同じ10票から変更）。
- 1セッションの、ある衝動に対する**ウィンドウ内の n 票目の寄与度を w(n)** とし、n が増えるほど小さくする。
- 検討した案（**平方根を採用**。Q-07a）

| 案 | w(1)…w(10) | 1人の最大寄与 |
|---|---|---|
| 一律（現状と同じ） | 1, 1, …, 1 | 10 |
| 逓減 | 1, 0.5, 0.33, …（1/n） | 約 2.93 |
| **平方根（採用）** | √n − √(n−1) | 上限100票で √100 = 10（10票のときは約3.16） |
| 初票のみ重く | 1, 0.1, 0.1, … | 1.9 |

- 票ごとの寄与度は投票時に決まり、集計の枠に加算する（1/1000 単位の整数で保存。`shared/domain/contribution.ts`）。
- 古い票がウィンドウから外れると n が小さくなるため、次の票の寄与度は再び大きくなる。
- 12時間経過で票が外れると、その票の寄与度も外れる（既存の5分枠の仕組みを踏襲）。

## 5. データモデル（TTL あり）

| 種類 | pk | sk | 属性 |
|---|---|---|---|
| 集計の枠 | `COUNT#<衝動>` | `B#<枠の開始時刻>` | `votes`、`momentum`、`r_<地域>`（地域ごとの寄与度）、`expiresAt` |
| セッション | `SESSION#<ID>` | `IMPULSE#<衝動>` | `packed`（投票記録を1本の文字列に詰めたもの。**地域は持たない**）、`version`、`expiresAt` |

- 上限判定とセッション記録・集計の加算は、既存と同じく1つのトランザクションで行う。
- `packed` の形式（2026-11-01 から）：`票ID.投票時刻（エポック秒の36進数）` をカンマでつなぐ（`infra/lambda/world-api/packed-votes.ts`）。画面が作る票 ID は8文字。上限100票でも約 1.6KB に収まり、1票の書き込みは上限近くでも約4〜6単位（以前の票ごとのマップのリストでは約12単位）。古い形（`votes`）の項目も読める（12時間で TTL により消える）。
- 地域は集計の枠にだけ加算し、セッション（個人）とは結び付けて保存しない。個人の投票と地域を後から結び付けられない形にする。
- IP アドレス・トークン・地域をログに残さない。

## 6. 決定事項（2026-11-01、提案どおり確定）

| ID | 内容 | 決定 |
|---|---|---|
| Q-06a | 地域の粒度 | 8地方（北海道・東北・関東・中部・近畿・中国・四国・九州沖縄）。都道府県は人口の少ない県で個人が推定されやすい |
| Q-06b | 緯度経度 → 地域の変換場所 | クライアント（地方の境界の簡易データを同梱）。サーバーに座標を送らない |
| Q-06c | 地域ごとの値を画面に数値で出すか | 出さない。地球上の演出の配置・強さにだけ使う（USM 非対象「地域別の詳細な分析」） |
| Q-07a | 寄与度の関数 | 平方根（√n − √(n−1)）。1人の連打の影響を約3票分に抑えつつ、毎回少しずつ効く |
| Q-07b | 画面に出す数値は `votes`（有効投票数）か `momentum` か | `votes`（USM の集計方針どおり）。演出の強さは `momentum` から決める |
| Q-12 | 姉妹アプリの既存 API に、将来このアプリの機能を戻すか | 戻さない（据え置き） |
| Q-13 | 流量上限・DynamoDB の処理量の上限 | 既存と同じ値から始める。最悪の月額は既存と同程度が加わる |
| Q-14 | デプロイのワークフロー | このリポジトリの `.github/workflows/infra.yml` で World のスタックだけをデプロイする（管理場所の変更に伴い変更） |

## 7. スタック構成の比較（2026-11-01 検討）

API Gateway・DynamoDB を姉妹アプリと共有する案と比較し、分離を選んだ。

| 観点 | スタックごと分離（採用） | API Gateway・DynamoDB を共有 |
|---|---|---|
| 平常時のコスト | ほぼ 0（どのサービスも従量課金で固定費なし。リクエスト単価も同じ） | 同じ |
| 最悪の場合の合計 | 上限が2つ分。World 側の上限を下げれば調整できる | 1つ分に収まる（上限を共有） |
| 既存 API の据え置き | 既存スタックに差分が出ない | ルート・ステージ・CloudFront に差分が出る |
| 影響の分離 | 片方が上限に達しても、もう片方は動く | 片方の急増で、もう片方も制限される |
| 削除・作り直し | World 側だけ消せる | 既存からの切り離しが要る |
| 管理するリソース数 | 2倍 | 1つずつ |

- Lambda レイヤーは使わない。esbuild で1ファイルにまとめており、共通コードはソースの import で共有できるため。
- 1スタックの最悪月額（`POST /v1/votes` が毎秒10件で1か月続いた場合）の概算は約 $130（東京リージョン、記憶ベースの単価。確定には料金ページで要確認）。流量上限は姉妹アプリと同じ値から始めている（Q-13）。

## 8. 拡張：評価対象（target）の追加（2026-11-15 承認・実装済み・未デプロイ）

拡張 USM（`docs/user-story-map-extended.md`）Step 1 の函南町版のため、既存のデータモデル・API に「評価対象（target）」のキーを足す（2026-11-15 方針確定）。ToBe（任意の評価対象）でも、対象のキーが増えるだけで同じ仕組みを使える。

### 8.1 決定済み（2026-11-15）

- 別テーブル・別 API にせず、**キーに評価対象を足す**。
- **函南町版では位置情報を使わない。** 地域コードを受け取らず、集計にも地域を持たない。
- オリジナル版の既存データ・応答の形式は変えない（後方互換）。

### 8.2 評価対象と衝動の定義（`shared/domain/target.ts` を新設）

| target | 内容 | 衝動のキー（この順序） | 位置情報 |
|---|---|---|---|
| `world` | オリジナル版（省略時の既定） | `ikki`（一揆したい）、`exodus`（国外脱出したい）、`festival`（祭りたい） | 使う（8地方） |
| `kannami` | 函南町版（静岡県函南町に固定） | `ikki`（一揆したい）、`pack`（荷物をまとめたい）、`settle`（骨を埋めたい） | 使わない |

- 函南町版の衝動キー `settle`・`pack` は 2026-11-15 承認。函南町の `ikki` はキーの名前空間が target で分かれるため、オリジナル版の `ikki` と混ざらない。
- Step 1 では定義をコードに固定する。ToBe では DB に置く（ToBe で設計）。

### 8.3 データモデル

| 種類 | world（変更なし） | world 以外 |
|---|---|---|
| 集計の枠 pk | `COUNT#<衝動>` | `COUNT#<target>#<衝動>`（`r_<地域>` は持たない） |
| セッション sk | `IMPULSE#<衝動>` | `IMPULSE#<target>#<衝動>` |

- セッションの pk（`SESSION#<ID>`）とトークンは両モードで共通。上限は「target × 衝動」ごとに独立して数える（100票／12時間、寄与度 √n − √(n−1) は同じ）。
- world のキーを変えないので、既存のデータはそのまま使える。

### 8.4 エンドポイントの変更（項目の追加だけ）

| ルート | 変更 |
|---|---|
| `GET /v1/state` | クエリ `?target=` を追加。省略時は `world`（今と同じ応答）。応答に `target` を追加。`kannami` の各衝動は `regions` を持たない |
| `POST /v1/sessions` | クエリ `?target=` を追加。`remaining` はその target の衝動ごと（省略時は今と同じ） |
| `GET /v1/sessions/me` | 同上 |
| `POST /v1/votes` | 本文に `target` を追加（省略時は `world`）。`remaining` はその target の衝動ごと |

- 知らない target、その target にない衝動は 400。
- **位置情報を使わない target に `region` を送ったら 400**（`null`・省略はよい）。画面の不具合で位置が送られても保存しない。
- CloudFront の `StateCachePolicy` のキャッシュキーにクエリ文字列 `target` を含める（今は `none()`）。他のクエリはキャッシュキーに含めない。
- 流量上限は今のルートごとの値を両モードで共有する。ルート・上限を増やさないので、最悪の月額は変わらない。

## 9. 拡張：ユーザーが作る街ページ（2026-11-28 承認・実装）

MVP USM（`docs/world-impulsive-indicator-mvp-usm.md`）の「登録なしで街の感情表明ページを作り、URL で共有する」ため、§8 の評価対象の仕組みを、ユーザーが作るページに広げる。

### 9.1 決定事項（2026-11-28）

- ページの作成・取得のルートを足し、集計・投票のルートに `page`（ページ ID）を足す（`target` と同時には使えない）。
- 衝動は全ページ共通で `settle`（骨を埋めたい）→ `ikki`（一揆したい）→ `pack`（荷物をまとめたい）（`shared/domain/page.ts`）。**位置情報は使わない**。
- 上限（100票／12時間／衝動）・寄与度（√n − √(n−1)）・ウィンドウは今と同じ。ページ × 衝動ごとに独立して数える。
- ページ名：前後の空白を除いて 1〜24 文字。制御文字・書式文字は不可。**同名のページも作れる**（名前を一意のキーにしない）。
- 大量作成の対策：1セッションあたり12時間に5ページまで。`POST /v1/pages` の流量上限は毎秒1件・瞬間3件。
- 作成後は名前・街タイプ・レア演出を変えられない。編集・管理の API は作らない（作成者の認証もない）。
- 運営の停止：`status` を `suspended` にする（`infra/scripts/suspend-page.ts`）。停止中のページは「見つからない」と同じに扱い、投票・集計の取得もできない。
- 函南町版（`target=kannami`）の API とデータは残す（画面のタブは撤去。票は12時間で自然に消える）。

### 9.2 エンドポイント

| ルート | 認証 | 内容 |
|---|---|---|
| `POST /v1/pages` | トークン | 本文 `{ name, town: "a"〜"d", rare: boolean }` → 201 `{ page: { id, name, town, rare }, token }`。名前の誤りは 400 `invalid_name:<empty|too_long|invalid_character>`、作りすぎは 429 `page_limit` |
| `GET /v1/pages/{id}` | なし | 200 `{ page }`。ない・停止中・形式の違う ID は 404 `page_not_found`。CloudFront で60秒キャッシュ |
| `GET /v1/state?page=<id>` | なし | 応答は `{ page, impulses }`（各衝動は `regions` を持たない）。ないページは 404 |
| `POST /v1/sessions?page=<id>`・`GET /v1/sessions/me?page=<id>` | §3 と同じ | `remaining` はそのページの衝動ごと |
| `POST /v1/votes` | トークン | 本文に `page` を足す（`target` と同時は 400）。`region` を送ったら 400。ないページは 404 |

- ページ ID は8文字（読み間違えやすい 0・1・i・l・o を除く英小文字と数字）。作成時に条件付き書き込みで重複させない。
- CloudFront：`StateCachePolicy` のキャッシュキーに `page` を足す。`/v1/pages/*` は `PageCachePolicy`（60秒）。`POST /v1/pages` はこのパスに当たらず、キャッシュしない。

### 9.3 データモデル

| 種類 | pk | sk | 属性 |
|---|---|---|---|
| ページ | `PAGE#<ID>` | `META` | `name`、`town`、`rare`、`createdAt`、`status`（TTL なし） |
| セッションの作成記録 | `SESSION#<ID>` | `PAGES` | `createdAt`（作成時刻の配列。**ページ ID は持たない**）、`version`、`expiresAt` |
| 集計の枠 | `COUNT#P#<ID>#<衝動>` | `B#<枠の開始時刻>` | §5 と同じ（`r_<地域>` は持たない） |
| セッションの投票記録 | `SESSION#<ID>` | `IMPULSE#P#<ID>#<衝動>` | §5 と同じ |

- 集計・上限の範囲は `VoteScope`（`shared/domain/target.ts`）：固定の対象（`world`・`kannami`）か、ページ（`P#<ID>`）。保存のキーにもこの文字列を使う。world・kannami のキーは変わらない。
- ページの作成とセッションの作成記録の更新は、1つのトランザクションで行う。
- Lambda に `dynamodb:GetItem` を足す（ページの読み取り）。
- 投票・集計の取得のたびにページを1回読む（停止中のページを弾くため）。
