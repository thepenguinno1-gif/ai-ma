// Apple の Developer ID で署名し、公証（notarization）を受けた dmg を作る。
// こうして作った dmg は、ダウンロードした人の Mac で「Apple は検証できませんでした」が出ない。
//
// 前もって要るもの（docs/share.md の「確認画面をなくす」）
//   1. Apple Developer Program への登録（有料）
//   2. 「Developer ID Application」の証明書を、このMacのキーチェーンに入れる
//   3. 公証に使う App Store Connect の API キー。次の3つを環境変数に入れる
//        APPLE_API_KEY（.p8 ファイルの場所）、APPLE_API_KEY_ID、APPLE_API_ISSUER
//      （または APPLE_ID・APPLE_APP_SPECIFIC_PASSWORD・APPLE_TEAM_ID）
//
//   npm run dist:signed
const { execSync } = require('node:child_process')
const builder = require('electron-builder')
const pkg = require('../package.json')

const ids = (() => { try { return execSync('security find-identity -v -p codesigning', { encoding: 'utf8' }) } catch { return '' } })()
if (!/Developer ID Application/.test(ids)) {
  console.error('「Developer ID Application」の証明書が、このMacのキーチェーンに見つかりません。docs/share.md の「確認画面をなくす」を見てください。')
  process.exit(1)
}
const env = process.env
const hasKey = env.APPLE_API_KEY && env.APPLE_API_KEY_ID && env.APPLE_API_ISSUER
const hasId = env.APPLE_ID && env.APPLE_APP_SPECIFIC_PASSWORD && env.APPLE_TEAM_ID
if (!hasKey && !hasId) {
  console.error('公証に使う情報がありません。APPLE_API_KEY・APPLE_API_KEY_ID・APPLE_API_ISSUER を環境変数に入れてください。')
  process.exit(1)
}

const { identity, ...mac } = pkg.build.mac   // identity は外し、キーチェーンの Developer ID を自動で使う
builder.build({
  targets: builder.Platform.MAC.createTarget(['dmg'], builder.Arch.arm64, builder.Arch.x64),
  config: {
    ...pkg.build,
    mac: {
      ...mac,
      hardenedRuntime: true,
      gatekeeperAssess: false,
      entitlements: 'build/entitlements.mac.plist',
      entitlementsInherit: 'build/entitlements.mac.plist',
      notarize: true,
    },
  },
}).then(files => console.log('作りました：\n' + files.join('\n'))).catch(e => { console.error(e.message); process.exit(1) })
