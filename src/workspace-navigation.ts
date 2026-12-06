function menu(label: string, buttons: string) {
  return `<details class="toolbar-menu"><summary>${label} ▾</summary><div popover="manual">${buttons}</div></details>`;
}

export function workspaceToolbar(atStart: boolean, hasRecent: boolean, canUndo: boolean, canRedo: boolean) {
  const files = menu("ファイル", `
    <button id="start-diva">DIVAフォルダから新しい解析を始める…</button>
    <button id="load">保存した解析を開く…</button>
    ${hasRecent ? '<button id="recent-projects">最近の解析から再開…</button>' : ""}
    ${atStart ? "" : '<hr><button id="save-as">別名で保存…</button><button id="new-analysis">解析を閉じる</button>'}`);
  const inputs = menu(atStart ? "その他の取り込み" : "データを追加", `
    ${atStart ? "" : '<button id="folder">DIVAフォルダを取り込む…</button>'}
    <button id="import">FCSファイルを取り込む…</button>
    <button id="diva">DIVA XMLを指定して取り込む…</button>
    <hr><button id="demo">${atStart ? "デモデータで試す" : "デモサンプルを追加"}</button>`);
  const output = menu("出力", `
    <button id="pdf">Worksheet PDF</button><button id="report">全サンプル report</button>
    <button id="csv" title="全サンプル・全分画の統計をCSVで出力">統計 CSV</button>`);
  return `<nav class="toolbar" aria-label="解析メニュー">${files}${inputs}${atStart ? "" : `
    <button id="save" title="現在の解析を保存">保存</button><span class="divider"></span>
    <button id="undo" ${canUndo ? "" : "disabled"} title="Ctrl+Z">↶ 戻す</button>
    <button id="redo" ${canRedo ? "" : "disabled"} title="Ctrl+Y">↷ やり直す</button>
    <span class="spacer"></span><button id="batch" title="個別ゲートの階層を他サンプルへコピー">ゲート階層コピー</button>
    ${output}<button id="toggle-properties" title="軸・補正・分画の詳細設定">解析設定</button>`}</nav>`;
}

export function startScreen(recentCount: number, recentRows: string) {
  const hasRecent = recentCount > 0;
  const first = `<button id="home-diva" class="start-choice ${hasRecent ? "" : "preferred"}">
    <strong>DIVAフォルダを開く</strong><small>測定データを取り込み、新しい解析を作成</small></button>`;
  const resume = `<button id="home-load" class="start-choice ${hasRecent ? "preferred" : ""}">
    <strong>保存した解析を開く</strong><small>前回保存した解析ファイル（.json）から再開</small></button>`;
  return `<section class="start-screen" aria-labelledby="start-heading"><div class="start-content">
    <h1 id="start-heading">解析を始める・再開する</h1>
    <div class="start-choices">${hasRecent ? resume + first : first + resume}</div>
    ${hasRecent ? `<section class="recent-analyses"><div class="recent-heading"><h2>最近の解析</h2>
      ${recentCount > 3 ? '<button id="home-recent-all">すべて表示</button>' : ""}</div>${recentRows}</section>` : ""}
    </div></section>`;
}
