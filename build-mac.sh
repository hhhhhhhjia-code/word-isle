#!/bin/bash
# Build on a Mac with Xcode Command Line Tools. No network access required.
set -euo pipefail
cd "$(dirname "$0")"
out="${1:-$HOME/Applications}"
mkdir -p "$out"
target="$out/词屿公开版.app"
if [[ -e "$target" ]]; then
  echo "目标位置已有词屿公开版。请指定另一个输出文件夹。"
  exit 1
fi
temp="$(mktemp -d "${TMPDIR:-/tmp}/wordisle.XXXXXXXX")"
trap 'rm -rf "$temp"' EXIT
app="$temp/词屿公开版.app"
resources="$app/Contents/Resources"
mkdir -p "$app/Contents/MacOS" "$resources/web"
# Only ship public assets. User progress lives outside the application.
for name in index.html style.css mobile.css sync.js cloud.js exams.js spanish.js fsrs.js icons.js noto.woff2 mark.svg touch.png app-192.png app-512.png manifest.webmanifest LICENSE ECDICT.txt FSRS.txt Lucide.txt Noto.txt Oliva.txt Qwerty.txt; do
  cp "$name" "$resources/web/"
done
# Include only the reviewed Apache 2.0 license text, under its license name.
echo 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4  Mikigo.txt' | shasum -a 256 -c -
cp Mikigo.txt "$resources/web/Apache-2.0.txt"
sed 's/"Mikigo"/"Apache-2.0"/g' app.js > "$resources/web/app.js"
grep -q '"Apache-2.0"' "$resources/web/app.js"
cp WordIsle.icns "$resources/"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>WordIsle</string>
<key>CFBundleIdentifier</key><string>io.wordisle.mac.public</string>
<key>CFBundleName</key><string>词屿公开版</string>
<key>CFBundleDisplayName</key><string>词屿公开版</string>
<key>CFBundleDevelopmentRegion</key><string>zh_CN</string>
<key>CFBundleIconFile</key><string>WordIsle.icns</string>
<key>CFBundleShortVersionString</key><string>1.1.1</string>
<key>CFBundleVersion</key><string>3</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>NSPrincipalClass</key><string>NSApplication</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
plutil -lint "$app/Contents/Info.plist"
# Do not inherit module caches referenced through different spellings of a path.
unset CLANG_MODULE_CACHE_PATH SWIFT_MODULE_CACHE_PATH
cache="$(cd "$temp" && pwd -P)/swift-modules"
mkdir "$cache"
swiftc -module-cache-path "$cache" -swift-version 5 -target "$(uname -m)-apple-macosx14.0" -O WordIsle.swift -o "$app/Contents/MacOS/WordIsle"
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
ditto "$app" "$target"
echo "构建完成 $target"
