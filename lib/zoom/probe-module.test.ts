import { describe, it, expect } from 'vitest';
import { clearStaleProbeModule } from './probe-module';

// @zoom/probesdk の _load() が踏むパターンを再現する。
// prober.js は `var Module` をクラシックスクリプトの global var として宣言するため、
// window.Module は configurable:false になる。SDK は strict mode で
// `if (window.Module) delete window.Module` を実行し、2回目の load で TypeError を投げる。
function defineNonConfigurableModule(target: Record<string, unknown>) {
  Object.defineProperty(target, 'Module', {
    value: {},
    writable: true, // var グローバルと同じ: 書き換え可・削除不可
    enumerable: true,
    configurable: false,
  });
}

// SDK の _load() 内の問題コードと等価（strict mode）。
function sdkLoadGuard(target: Record<string, unknown>) {
  'use strict';
  if (target.Module) {
    delete target.Module; // 非設定可能だと TypeError を投げる
  }
}

describe('clearStaleProbeModule', () => {
  it('reproduces the SDK bug: strict-mode delete of a non-configurable Module throws', () => {
    const win: Record<string, unknown> = {};
    defineNonConfigurableModule(win);
    expect(() => sdkLoadGuard(win)).toThrow(/Cannot delete property 'Module'/);
  });

  it('clears the value so the SDK skips its faulty delete branch (no throw)', () => {
    const win: Record<string, unknown> = {};
    defineNonConfigurableModule(win);

    clearStaleProbeModule(win);

    // 値が falsy になり、SDK の `if (window.Module)` が false → delete スキップ
    expect(win.Module).toBeUndefined();
    expect(() => sdkLoadGuard(win)).not.toThrow();
  });

  it('is a no-op when Module is absent', () => {
    const win: Record<string, unknown> = {};
    expect(() => clearStaleProbeModule(win)).not.toThrow();
    expect(() => sdkLoadGuard(win)).not.toThrow();
  });
});
