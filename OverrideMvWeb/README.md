# OverrideMv Web

ブラウザだけで動くローカル MV メーカー（Vite + React + TypeScript + Tailwind CSS）。
`OverrideMvStudio` の `project.json` スキーマ／モーション計算式／`KeyframeEvaluator` を
TypeScript (`src/engine/renderer.ts`) に移植しており、デスクトップ版・CLI 版とデータ互換があります。

## 起動

```powershell
cd C:\Users\ibuki\OverrideMvWeb
npm install
npm run dev
```

表示された URL（既定 `http://127.0.0.1:5173/`）を Chrome / Edge で開きます。

### 本番ビルド（静的ファイル）

```powershell
npm run build
npm run preview     # または dist/ を任意の静的サーバーで配信
```

`dist/` に `index.html` / `assets/*` が生成され、そのまま静的ホスティングできます。
**MP4 書き出し（WebCodecs）は secure context が必要**なため、`localhost` / `127.0.0.1` / HTTPS で開いてください。

## 初回起動デモ

サイトを開くと、プレースホルダーのサンプルキャラクター（4 レイヤー：体・帽子・左右の腕）と
`keyframes`・`easeInOut`・歌詞エントリ・`motion_data` 相当の揺れが自動で読み込まれます。
**再生 (Space)** を押すと Web Audio API による簡易リズム音源と一緒に再生されます。
サンプル画像はすべて SVG データ URL をブラウザ内で生成しているため、外部通信・サーバーは不要です。

## 主な機能

| 機能 | 説明 |
|---|---|
| インタラクティブ Canvas プレビュー | ドラッグで選択レイヤーの `x`/`y` 移動、`Shift`+ドラッグで `pivotX`/`pivotY`、ホイールで `scale` |
| ガイド表示 | バウンディングボックス、回転軸（赤い十字）、センターライン、セーフティゾーン（90% / 80%） |
| キーフレーム | 「◆ キー追加 / 更新」または `K` で現在時刻の `x`/`y`/`scale`/`tilt` を確定。`キー削除`、`前キー`/`次キー`、タイムライン上の ◆ マーカー（クリックでジャンプ） |
| 補間モード | `linear`（等速）/ `easeInOut`（滑らか）。`keyframeEasing` として保存 |
| ローカル素材 | 画像（PNG/JPG/WebP）と音声（WAV/MP3 等）をファイル選択またはドラッグ＆ドロップで追加。選択素材の画像差し替えにも対応 |
| 音声 | デモ音源（Web Audio リズム）またはローカル音声ファイル。再生/停止/シーク同期、音量、ミュート |
| project.json 互換 | デスクトップ版の `project.json` をそのまま読込・保存可能（`assets` / `keyframes` / `keyframeEasing` / `lyrics.entries` / `follow` / `tilt` / `shiftX` / `pivotX` / `pivotY` 等） |
| ブラウザ内 MP4 書き出し | `mp4-muxer` + WebCodecs `VideoEncoder` で H.264 / MP4 を生成してダウンロード（サーバー不要） |
| デスクトップ版への案内 | ヘッダー右の「デスクトップ版 / CLI自動化版（4K・背景自動透過対応）」モーダル |

## ショートカット

| キー | 動作 |
|---|---|
| `Space` | 再生 / 一時停止 |
| `←` / `→` | 1 フレーム戻す / 進める |
| `Shift + ←` / `Shift + →` | 1 秒戻す / 進める |
| `K` | 現在時刻にキーフレームを追加 / 更新（位置確定） |
| ドラッグ | 選択レイヤーを移動（`x`, `y`） |
| `Shift` + ドラッグ | 回転軸を移動（`pivotX`, `pivotY`） |
| ホイール | 拡大率（`scale`）を変更 |

※ テキスト入力中は Space / 矢印 / K は入力欄に渡されます。

## デスクトップ版との互換性

- `project.json` は `OverrideMvStudio\automation\project.schema.json` と同一スキーマです。
- `src/engine/renderer.ts` は `Engine\Program.cs`（`RenderAssets` / `KeyframeEvaluator`）と
  `PreviewRenderer.cs` の計算式を移植しています：
  - `layout = min(width/1920, height/1080)`
  - `scale = asset.scale * layout`
  - `x` は水平中心、`y` は上端。`0..1` は画面割合、それ以外は 1080p 基準 px
  - キーフレーム：0 個 = 基本値、1 個 = 固定、2 個以上 = 前後を線形または `easeInOut`（smoothstep）補間
  - 腕の揺れ：`follow` / `tilt` / `shiftX` / `shiftY` / `pivotX` / `pivotY` / `direction`
  - ポーズ切替・表示/ソロ・複合レイヤー（`layers[]`、`flipX`、`offsetX/Y`）
- 画像はブラウザ内のファイル読込のみで、`sourceFile` はエクスポート時に `null` になります。
  再インポート時は同じ `name` の画像を追加してください。

### デスクトップ版 / CLI 自動化版（4K・背景自動透過対応）

Web 版は手軽な確認・簡易書き出し向けです。以下はデスクトップ版 / CLI を使ってください：

- 4K / 60fps の本番書き出し（yuv420p / H.264 High / 無音）
- 白背景画像の自動透過（`prep`）
- リファレンス動画からの上下動・ポーズ切替・歌詞切替の自動解析（`analyze`）
- `--json-progress` による NDJSON 進捗、部分レンダリング

CLI 例:

```powershell
cd C:\Users\ibuki\OverrideMvStudio
dotnet run --project Engine -- --project C:\path\to\project.json --step all --out C:\path\to\output.mp4
```

詳しくは `OverrideMvStudio\automation\README_AUTOMATION.md` と
`OverrideMvStudio\README.md` を参照してください。

## MP4 書き出しについて

- **Chrome / Edge の WebCodecs (`VideoEncoder`)** と `mp4-muxer` を使用し、ブラウザ内だけで
  H.264 / MP4 を生成します（サーバー送信なし）。
- 出力解像度は最大 **1920×1080** に自動フィットします（4K はデスクトップ版/CLI を使用）。
- 音声は含みません（無音 MP4）。
- WebCodecs 非対応ブラウザでは書き出しボタン実行時にエラーメッセージを表示します（プレビュー・project.json 入出力は利用可能）。
- 書き出し中は進捗が右パネルとフッターに表示され、完了すると `override_mv_web.mp4` がダウンロードされます。

## ファイル構成

```text
src/
  main.tsx, App.tsx, index.css
  engine/
    renderer.ts     # project.json 型定義、KeyframeEvaluator、モーションレンダラ（Engine 移植）
    exporter.ts     # mp4-muxer + WebCodecs VideoEncoder による MP4 書き出し
  demo/
    demo.ts         # デモ用 SVG キャラクター素材・project.json・motion_data 相当
```

- `npm run dev` … 開発サーバー
- `npm run build` … `tsc --noEmit && vite build`（型チェック + 本番ビルド）
- `npm run preview` … ビルド済み `dist/` の確認

## 注意点

- ブラウザの自動再生ポリシーにより、音声は最初のユーザー操作（再生ボタン / Space）後に鳴り始めます。
- `project.json` をインポートした場合、デモ用の揺れデータは適用されません（`motion_data` は Web 版に含まれないため）。
  キーフレーム・静止画レイヤーの動きはそのまま反映されます。
- 画像・音声はオブジェクト URL としてブラウザメモリ内にのみ存在します（サーバーへ送信されません）。ページを再読み込みすると再選択が必要です。
