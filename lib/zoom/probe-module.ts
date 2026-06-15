// @zoom/probesdk の既知バグ回避ヘルパ。
//
// prober.js は Emscripten グルーで、クラシック <script> のトップレベルに
//   var Module = typeof Module != "undefined" ? Module : {};
// を持つ。global var は window の configurable:false プロパティになる。
//
// 一方 SDK 本体（index.esm.js の _load）は strict mode で
//   if (window.Module) delete window.Module;
// を実行する。非設定可能プロパティの delete は strict mode で TypeError を投げるため、
// 2回目以降の startToDiagnose で
//   TypeError: Cannot delete property 'Module' of #<Window>
// が発生する。
//
// configurable へ戻すことは不可能だが、値は writable なので undefined に落とせる。
// そうすると SDK 側の `if (window.Module)` が false になり、問題の delete 分岐自体が
// スキップされる。startToDiagnose 呼び出し前にこれを実行しておくこと。
type ModuleHost = { Module?: unknown };

export function clearStaleProbeModule(target: ModuleHost = window as unknown as ModuleHost): void {
  try {
    if (target.Module) {
      target.Module = undefined;
    }
  } catch {
    /* 値の代入すら拒否される環境では何もできない（理論上到達しない） */
  }
}
