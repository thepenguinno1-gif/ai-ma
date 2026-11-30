// すべてのテストをまとめて流す（cd steps && node test.mjs）。
// テストは、受け持つグループごとのフォルダにある。自分のフォルダのテストだけを流すときは node --test steps/<フォルダ>/test.mjs
import './core/test.mjs'
import './decompose/test.mjs'
import './optimize/test.mjs'
import './wait/test.mjs'
import './test-log.mjs'
