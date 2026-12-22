#!/bin/bash
# ダウンロードのページと配布ファイルを、公開リポジトリ thepenguinno1-gif/aima-download に置く。
#   ・site/ をそのリポジトリの main に置き、GitHub Pages で公開する
#   ・dist/ の dmg と exe を、名前を版に依らない形にしてリリースに載せる（ページは「最新のリリース」を指す）
# 実行すると、ページと配布ファイルが誰でも見られる・落とせる状態になる。
#   bash app/scripts/publish-download.sh
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
REPO="thepenguinno1-gif/aima-download"
VER="$(node -p "require('$ROOT/app/package.json').version")"
WORK="$(mktemp -d)"

# 版に依らない名前にそろえる（ページのリンクと同じ名前）
cp "$ROOT/dist/aima-$VER-arm64.dmg" "$WORK/aima-mac-apple.dmg"
cp "$ROOT/dist/aima-$VER-x64.dmg" "$WORK/aima-mac-intel.dmg"
cp "$ROOT/dist/aima-setup-$VER-x64.exe" "$WORK/aima-windows-setup.exe"

# リポジトリがなければ作る（公開）
if ! gh repo view "$REPO" >/dev/null 2>&1; then
  gh repo create "$REPO" --public --description "あいま：AI の返事を待つ数分で、課題をひと区切り進めるアプリ（ダウンロード）"
fi

# ページを main に置く
git clone -q "https://github.com/$REPO.git" "$WORK/site" 2>/dev/null || { mkdir -p "$WORK/site"; git -C "$WORK/site" init -q -b main; git -C "$WORK/site" remote add origin "https://github.com/$REPO.git"; }
git -C "$WORK/site" checkout -q -B main
cp "$ROOT/site/index.html" "$ROOT/site/icon.png" "$WORK/site/"
git -C "$WORK/site" add -A
# 作者は、このリポジトリに設定した公開用のアドレス（noreply）にする。PC 全体の設定のアドレスを公開に出さない
NAME="$(git -C "$ROOT" config user.name || true)"
MAIL="$(git -C "$ROOT" config user.email || true)"
case "$MAIL" in
  *@users.noreply.github.com) ;;
  *) echo "このリポジトリの user.email が noreply のアドレスではありません。git config user.email で設定してから、やり直してください。" >&2; exit 1 ;;
esac
git -C "$WORK/site" -c user.name="${NAME:-aima}" -c user.email="$MAIL" commit -q -m "ダウンロードのページ（${VER}）" || true
git -C "$WORK/site" push -q -u origin main

# GitHub Pages を有効にする（すでに有効なら何もしない）
gh api "repos/$REPO/pages" >/dev/null 2>&1 || gh api -X POST "repos/$REPO/pages" -f "source[branch]=main" -f "source[path]=/" >/dev/null

# リリースを作る。同じ版があれば、ファイルを差し替える
if gh release view "v$VER" -R "$REPO" >/dev/null 2>&1; then
  gh release upload "v$VER" -R "$REPO" --clobber "$WORK"/aima-*
else
  gh release create "v$VER" -R "$REPO" --title "あいま $VER" --notes "Mac（Apple のチップ・Intel）と Windows 用。入れ方は https://thepenguinno1-gif.github.io/aima-download/ を見てください。" "$WORK"/aima-*
fi
rm -rf "$WORK"
echo "公開しました：https://thepenguinno1-gif.github.io/aima-download/"
