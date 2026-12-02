#!/usr/bin/env bash
# Packages tv-app/ into dist/ and rewrites repo.json so its hash and size always match the IPK.
set -euo pipefail
cd "$(dirname "$0")"

repo_raw="https://raw.githubusercontent.com/mr1b31r0/youtube4LG_WebOS/main"

rm -rf dist
mkdir dist
npx -y -p @webos-tools/cli@3.2.6 ares-package --no-minify tv-app -o dist

ipk="$(ls dist/*.ipk)"
version="$(jq -r .version tv-app/appinfo.json)"
cp tv-app/largeIcon.png dist/icon.png

jq --arg version "$version" \
   --arg url "$repo_raw/$ipk" \
   --arg icon "$repo_raw/dist/icon.png" \
   --arg sha "$(sha256sum "$ipk" | cut -d' ' -f1)" \
   --argjson size "$(stat -c%s "$ipk")" \
   '.packages[0].iconUri = $icon
    | .packages[0].manifest |= (.version = $version | .ipkUrl = $url | .iconUri = $icon
                                | .ipkSize = $size | .ipkHash.sha256 = $sha)' \
   repo.json > repo.json.tmp
mv repo.json.tmp repo.json

echo "built $ipk"
