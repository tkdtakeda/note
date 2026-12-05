# 朝会ノート（モックアップ）

朝会の議事録を、**話題（不具合・連絡など）ごとに 1 ページ**で残すツールの試作です。
各ページは起票した日付に属し、未完のあいだは翌日以降の朝会にも「継続中」として出続けます。

使い方は 2 通りです。画面とコードは同じで、開き方によって保存先が自動で切り替わります。

| 開き方 | 保存先 | 共有 |
|---|---|---|
| `index.html` をダブルクリック（Edge でそのまま開く） | このブラウザの中（IndexedDB） | 同じ PC の別タブだけ |
| サーバー（`asa-note-server.exe`）を起動し、`http://<PCの名前>:8080/` を開く | サーバーの SQLite3 ＋ 画像フォルダ | 社内の全員とリアルタイム |
設計の共通ルールは [`基本設計r2.md`](基本設計r2.md) に従っています。

## 3 分で使う

1. 初回は左下の **［サンプル］** が開きます。［すべてのパターンを読み込む］で、動きを確かめられます。
2. 右上の **［話題を追加］**（`Alt+N`）で話題のページを作り、本文に **メモ・表・スライド・画像** のブロックを貼ります。
3. 朝会で共有したら、右の **スレッド** にコメントを書き、必要なら **宿題**（担当・期限）を付けます。
4. 片付いたら **［クローズする］**。宿題がすべて完了すると、クローズを案内します。
5. 試し終わったら［サンプル］→［サンプル ○ 件を消す］で、**サンプルだけ** を消せます（自分のデータは残ります。直後なら［元に戻す］で戻せます）。

## サーバー版（Rust ＋ SQLite3）

### 起動する

```bash
asa-note-server.exe
```

```bash
asa-note-server.exe --port 8080 --data D:\asa-note-data
```

- 画面（HTML・CSS・JS）は exe の中に入っているので、**exe 1 つを置くだけ** で動きます。
- 起動すると、ほかの人が開く URL（`http://<PCの名前>:8080/`）を表示します。`Ctrl+C` で止まります。
- 初回は Windows の「ファイアウォールで許可」が出ます。**プライベート（社内）ネットワーク** を許可してください。
- 操作する人は、今は右上で名前を選ぶだけです（パスワードなし）。

### 保存されるもの

```
data/                       （--data で場所を変えられます。既定は exe と同じフォルダ）
  asa-note.sqlite3          話題・コメント・宿題・出席・メンバー（＋ -wal / -shm）
  assets/                   画像・スライドの画像（1 枚 1 ファイル）
  assets/.trash/            消した画像（7 日後に自動で削除。［元に戻す］で戻ります）
```

**バックアップ**：サーバーを止めてから `data` フォルダごとコピーしてください（`.sqlite3` と `-wal` は必ず一緒に）。

### 検索（コメント日・投稿日）

| 用語 | 意味 | 項目 |
|---|---|---|
| コメント日 | どの朝会の発言として記録したか | `comment.date` |
| 投稿日 | 実際に書き込んだ日時 | `comment.createdAt` |

- 左の［検索］（`Ctrl+K`）→［コメント］で、ことば・**日付の基準（コメント日／投稿日）**・期間・書いた人で絞り込み、**新しい順／古い順** に並べ替えます。2 つの日付がずれているコメントには「朝会のあとで書き足したコメントです」と出ます。
- スレッドの見出しの **［コメント日順］［投稿日順］** で、スレッドの区切り方も切り替えられます。
- サーバーでは SQLite3 の全文検索（FTS5・trigram）で探します。2 文字以下は部分一致（LIKE）です。全角半角・カタカナひらがな・大文字小文字の違いは無視します（画面側と同じ正規化）。

### 同時編集

- 書き込みはブロック（話題・コメント・宿題…）単位で `version` を比べます。ほかの人が先に保存していたら、**最新の内容に置き換えて** 通知します（後勝ちで黙って上書きはしません）。
- 接続が切れると上部に「再接続中…」と出し、つながり直したら差分を取り込みます。

### API

| メソッド | パス | 内容 |
|---|---|---|
| GET | `/api/health` | 動作確認 |
| GET | `/api/snapshot` | 全データ |
| POST | `/api/ops` | 変更（`{clientId, ops}` → `{applied, conflicts}`）。全員に WebSocket で配信 |
| GET | `/api/comments/search` | `q, field(meeting/posted), from, to, posted_from, posted_to, sort(asc/desc), author, topic, limit, offset` |
| GET | `/api/assets/:name` | 画像 |
| GET | `/api/ws` | WebSocket（変更・接続中の人） |

### 作り直す（開発する人向け）

```bash
cd server && cargo build --release
```

Windows の PC でこれを実行すると `server\target\release\asa-note-server.exe` ができます。Linux からは `--target x86_64-pc-windows-gnu`（mingw が必要）で作れます。

## 画面の構成

| 位置 | 内容 | 初期状態 |
|---|---|---|
| 上部バー | 日付の移動（← → ・年月日の入力・今日）、接続中の人、保存状態、操作する人、**主要動作（話題を追加）** | 常に表示 |
| 左のアイコン列 | 日付（カレンダー）・検索・宿題・メンバー ┃ サンプル・表示・使い方 | — |
| 脇のパネル | アイコン列から開く設定・絞り込み | 閉じている |
| その日の話題 | 出席（欠席者だけを外す）、この日の話題、継続中の話題 | 開いている（閉じられる） |
| 話題ページ（メイン） | タイトル・種別・起票者・状態、ブロックの並び | 最大の面積 |
| 宿題・スレッド | 宿題（担当・期限・完了）と、日付ごとに区切ったコメント | 開いている（閉じられる） |

1366px 幅でパネルを開いたときは、本文の幅を確保するため、スレッドを一時的に細い帯にします（パネルを閉じると戻ります）。

## ブロック（本文に貼れるもの）

| ブロック | できること | 入れ方 |
|---|---|---|
| メモ | 文章・太字・箇条書き（`- ` で開始）・見出し・強調 | そのまま書く |
| 表 | Excel の範囲をそのまま表に。Tab で右・Enter で下（Excel と同じ）。列幅は内容に合わせて自動で決まり、見出しの右端をドラッグで変更 | `Ctrl+V`、Excel・CSV のドロップ・選択（**値のみ**） |
| スライド | 枠の中でページ送り（← → ・Home/End・ホイール）、一覧、全画面、右下のつまみで大きさ変更（縦横比は固定） | パワポを **PDF で保存** したもののドロップ・選択、またはスライド画像 |
| 画像 | 複数枚。カルーセル／並べて表示、クリックで拡大（ホイールで拡大・ドラッグで移動・← →） | `Ctrl+V`・ドロップ・選択 |

- ブロックの外で `Ctrl+V` しても、画像なら画像ブロック、Excel の範囲なら表ブロックとして追加されます。
- メモに Excel の範囲を貼ると、自動で表ブロックとして追加されます。
- `.pptx` をそのまま入れると、PDF で保存する手順を案内します（直接表示はサーバー版で対応予定）。

## ファイルの構成（役割ごとに分割・各 1,500 行以内）

```
index.html            画面の骨組みと読み込み順
css/tokens.css        色・余白・文字・密度のトークン（生の値はここだけ）
css/base.css          骨組み（100dvh・スクロールレス）と共通部品
css/content.css       一覧・話題ページ・ブロック・スレッド・パネルの中身
js/core/core.js       名前空間 MN・便利関数・EventBus・登録簿（register）
js/core/adapters.js   保存先（メモリ・IndexedDB・サーバー）。開き方で自動選択
js/core/store.js      Store（状態の一元管理・取り消し・競合の取り込み）
js/core/realtime.js   同期（別タブ：BroadcastChannel ／ サーバー：WebSocket）
js/core/search.js     コメント検索（ブラウザ内 ／ サーバー）
js/core/samples.js    サンプルデータ（パターン登録・読み込み・サンプルだけ消す）
js/ui/widgets.js      通知（元に戻す付き）・ポップオーバー・メンバー選択・日付欄・ファイルの受け取り
js/ui/shell.js        上部バー・アイコン列・脇のパネルの開け閉め・キーボード
js/ui/daylist.js      その日の話題一覧と出席
js/ui/topic.js        話題ページとブロックの枠（並べ替え・幅・大きさ・削除）
js/ui/thread.js       宿題とスレッド
js/ui/panels.js       脇のパネル（カレンダー・宿題・メンバー・サンプル・表示・使い方）
js/ui/search-panel.js 検索のパネル（コメント：コメント日／投稿日、話題）
js/blocks/*.js        ブロック 1 種類につき 1 ファイル
tests/e2e-check.js    ブラウザで実際に動かして確かめるスクリプト（本体とは別）
server/src/main.rs    起動・設定（--port / --data）
server/src/api.rs     REST と WebSocket
server/src/db.rs      SQLite3（保存・版の比較・コメントの索引と検索）
server/src/assets.rs  画像フォルダ（保存・ごみ箱・元に戻す）
server/src/hub.rs     配信と接続中の人
server/src/web.rs     exe に入れた画面の配信
server/src/normalize.rs 検索用の文字の正規化（画面側と同じ規則）
```

### 機能を足すとき（登録簿）

| 足すもの | 登録先 | 例 |
|---|---|---|
| ブロックの種類 | `MN.registries.blocks.register({ id, label, icon, resize, create, render, text })` | `js/blocks/memo.js` |
| 脇のパネル | `MN.registries.panels.register({ id, label, icon, order, group, render })` | `js/ui/panels.js` |
| 話題の種別 | `MN.registries.categories.register({ id, label, icon })` | `js/core/core.js` |
| サンプルのパターン | `MN.registries.samples.register({ id, label, description, build })` | `js/core/samples.js` |
| 使い方の章 | `MN.registries.help.register({ id, title, body })` | `js/ui/panels.js` |

既存のコードは変えずに、新しいファイルを作って `index.html` に 1 行足すだけで追加できます。

## データの形（サーバー版を見越した設計）

すべてのデータに `id`・`createdAt`・`createdBy`・`updatedAt`・`updatedBy`・`version` を持たせています。

| 集まり | 主な項目 |
|---|---|
| `members` | `name`, `active`（朝会の対象か）, `order`, `colorIndex` |
| `topics` | `date`（起票日）, `title`, `categoryId`, `ownerId`, `status`（`open`/`closed`）, `closedDate`, `blocks[]` |
| `blocks`（topic の中） | `type`, `span`（`full`/`half`）, `size`, `title`, `data` |
| `comments` | `topicId`, `date`（コメント日：どの朝会の発言か）, `createdAt`（投稿日時）, `authorId`, `kind`（`comment`/`event`）, `text`, `assetIds[]` |
| `homeworks` | `topicId`, `text`, `assigneeId`, `due`, `done`, `doneDate`, `createdDate` |
| `attendance` | `id = date`, `absentIds[]`（欠席者だけを記録） |
| `assets` | `mime`, `name`, `dataUrl`（ブラウザ版）／ `url`, `size`（サーバー版：画像はフォルダに保存） |

「継続中」の判定：その日より前に起票し、`status = open`（またはその日以降にクローズ）の話題。

### これからの拡張の方針

| 層 | 今 | 次の段階 |
|---|---|---|
| 保存先 | `IdbAdapter` ／ `ServerAdapter`（SQLite3） | 別の DB にするときは `init / loadAll / bulk / searchComments` を実装したアダプタを足す |
| 同期 | BroadcastChannel ／ WebSocket | — |
| 同時編集 | ブロック単位で `version` を比べ、競合は最新に置き換えて通知 | メモは CRDT（Yjs など）で文字単位に統合 |
| 操作する人 | 名前を選ぶだけ | Windows ログイン（社内 AD）などに置き換え |
| パワポ | PDF を pdf.js で画像化 | サーバー側で `.pptx` を画像化（LibreOffice など）。表示側のブロックはそのまま |
| Excel | 値のみ（SheetJS） | 書式・数式の再現をサーバー版で検討 |
| 画像 | ブラウザ版：data URL を IndexedDB ／ サーバー版：`data/assets` に 1 ファイルずつ | — |

## 外部ライブラリ（CDN・改ざん検知 SRI 付き）

| ライブラリ | 用途 | 読み込むとき |
|---|---|---|
| Font Awesome 6.5.1 | アイコン | 起動時 |
| pdf.js 3.11.174 | PDF → スライド画像 | PDF を入れたときだけ |
| SheetJS 0.18.5 | Excel ファイル → 表 | `.xlsx` を入れたときだけ |

ネットにつながらないときも、主な機能は動きます。アイコンが読めないときは文字ラベルで操作でき、PDF・Excel ファイルの取り込みだけが理由を表示して止まります。

## キーボード

| キー | 動作 |
|---|---|
| `Alt+N` | 話題を追加 |
| `Ctrl+K` | 検索 |
| `Alt+←` / `Alt+→` / `Alt+Home` | 前の日／次の日／今日（土日を飛ばす設定あり） |
| `↑` `↓`（一覧で） | 話題の切り替え |
| `Ctrl+Enter` | コメントの送信、宿題をすぐ追加 |
| `Esc` | パネル・ポップオーバー・拡大表示を閉じる |

## 動作の確かめ方

```bash
node tests/e2e-check.js
```

Playwright が必要です（ブラウザ版）。サンプルの読み込み → 話題・宿題・コメントの入力 → 拡大表示 → 各パネル → 出席 → サンプルだけを消す、の順に動かし、`tests/out/` にスクリーンショットを保存します。

## 割り切っていること

- ブラウザ版の保存はそのブラウザの中だけです。共有するときはサーバー版を使ってください（ブラウザ版のデータをサーバーへ移す機能は今はありません）。
- サーバー版にログインはありません（名前を選ぶだけ）。社内ネットワークの中だけで使ってください。
- 同じブロックを同時に書き換えたときは、後から保存した側に「最新に置き換えた」と通知します（文字単位の統合はしません）。
- 表は値だけを扱います（セルの色・数式は扱いません）。
- 出力（PDF・印刷・メール本文）は対象外です。
