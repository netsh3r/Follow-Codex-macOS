#!/bin/bash
set -euo pipefail

if [[ "$(/usr/bin/uname -s)" != Darwin ]]; then
  printf 'Для сборки установщика нужна macOS.\n' >&2
  exit 1
fi

root="$(cd "$(/usr/bin/dirname "$0")/.." && pwd -P)"
version="$(/usr/bin/plutil -extract version raw -o - "$root/extension/package.json")"
if ! [[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || ! /usr/bin/grep -Fxq "version=$version" "$root/installer/Install.command"; then
  printf 'Проверьте, что версии в package.json и Install.command совпадают.\n' >&2
  exit 1
fi
package="Follow-Codex-$version-macOS"

build_dir="$(/usr/bin/mktemp -d "${TMPDIR:-/tmp}/follow-codex-build.XXXXXX")"
trap '/bin/rm -rf "$build_dir"' EXIT
vsix_dir="$build_dir/vsix"
image_dir="$build_dir/image"
manual_dir="$image_dir/Ручная установка"
/bin/mkdir -p "$vsix_dir/extension/media" "$vsix_dir/extension/vendor" "$manual_dir"

/usr/bin/install -m 644 "$root"/extension/*.js "$root/extension/package.json" "$vsix_dir/extension/"
/usr/bin/install -m 644 "$root/extension/media/history.css" "$root/extension/media/history.js" "$vsix_dir/extension/media/"
/usr/bin/install -m 644 "$root/extension/vendor/marked.cjs" "$vsix_dir/extension/vendor/"
/usr/bin/install -m 644 "$root/extension/vendor/LICENSE.marked" "$vsix_dir/extension/vendor/LICENSE.marked.txt"
/usr/bin/install -m 644 "$root/LICENSE" "$vsix_dir/extension/LICENSE.txt"
/usr/bin/install -m 644 "$root/packaging/[Content_Types].xml" "$vsix_dir/[Content_Types].xml"
/usr/bin/sed "s/@VERSION@/$version/g" "$root/packaging/extension.vsixmanifest.in" > "$vsix_dir/extension.vsixmanifest"
(
  cd "$vsix_dir"
  /usr/bin/zip -q -X -r "$build_dir/$package.vsix" '[Content_Types].xml' extension.vsixmanifest extension
)

/usr/bin/install -m 755 "$root/installer/Install.command" "$image_dir/Установить Follow Codex.command"
/usr/bin/install -m 644 "$root/installer/Инструкция.txt" "$image_dir/Инструкция.txt"
/usr/bin/install -m 644 "$root/LICENSE" "$image_dir/LICENSE.txt"
/usr/bin/install -m 644 "$build_dir/$package.vsix" "$root/installer/Notes.md" "$manual_dir/"
/usr/bin/hdiutil makehybrid -quiet -hfs -hfs-volume-name "Follow Codex $version" -o "$build_dir/uncompressed.dmg" "$image_dir"
/usr/bin/hdiutil convert "$build_dir/uncompressed.dmg" -quiet -format UDZO -o "$build_dir/$package.dmg"
/usr/bin/hdiutil verify -quiet "$build_dir/$package.dmg"

/bin/mkdir -p "$root/dist"
/usr/bin/install -m 644 "$build_dir/$package.vsix" "$build_dir/$package.dmg" "$root/dist/"
printf 'Готово.\n%s\n%s\n' "$root/dist/$package.vsix" "$root/dist/$package.dmg"
