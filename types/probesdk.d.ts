// @zoom/probesdk ships no TypeScript types; treat as untyped (POC).
// 実 API: new Prober() → requestMediaDevicePermission / requestMediaDevices /
//          startToDiagnose(jsUrl, wasmUrl, config, statsCb) / stopToDiagnose / cleanup
declare module '@zoom/probesdk';
