#!/bin/sh
# Puts the fence in one folder for the browser's container: its scripts, and nft with its own libraries, because Steel's image has no firewall tool.
set -eu
cd "$(dirname "$0")"
D=${1:?bundle.sh <folder>}
mkdir -p "$D/lib"
cp start.sh chrome.sh patch.mjs "$D/"
cp "$(command -v nft)" "$D/nft"
ldd "$D/nft" | awk '$2 == "=>" { print $3 }' | sort -u | while read -r lib; do cp -L "$lib" "$D/lib/"; done
cp -L /lib/ld-musl-*.so.1 "$D/lib/ld.so"
chmod -R a+rX,go-w "$D"
chmod 755 "$D/start.sh" "$D/chrome.sh"
"$D/lib/ld.so" --library-path "$D/lib" --list "$D/nft"
