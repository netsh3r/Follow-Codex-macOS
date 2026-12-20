#!/bin/bash
set -euo pipefail
umask 077

extension_id=local-dmitr.follow-codex
version=7.4.3

find_vscode() {
  local dir cli
  for dir in /Applications "$HOME/Applications"; do
    cli="$dir/Visual Studio Code.app/Contents/Resources/app/bin/code"
    if [[ -x "$cli" ]]; then printf '%s\n' "$cli"; return; fi
  done
  command -v code
}

installed_current() {
  "$1" --list-extensions --show-versions |
    /usr/bin/awk -F@ -v id="$extension_id" -v minimum="$version" '
      BEGIN { split(minimum, want, ".") }
      tolower($1) == id {
        split($2, have, ".")
        for (i = 1; i <= 3 && have[i]+0 == want[i]+0; i++) {}
        if (i == 4 || have[i]+0 > want[i]+0) found = 1
      }
      END { exit !found }'
}

read_rule_section() {
  /usr/bin/awk -v heading="$2" '
    found && /^## / { exit }
    $0 == heading { found = 1 }
    found
  ' "$1"
}

add_notes() {
  local rules="$1" notes="$2" file="$1/AGENTS.md" backup extra part
  /bin/mkdir -p "$rules" || return 1
  if /usr/bin/grep -q '[^[:space:]]' "$rules/AGENTS.override.md" 2>/dev/null; then
    file="$rules/AGENTS.override.md"
  fi
  if [[ -f "$file" ]] && /usr/bin/grep -Fq '@codex-note' "$file" && /usr/bin/grep -Fq '@codex-detail' "$file"; then
    extra=''
    if ! /usr/bin/grep -Fq '@codex-technical' "$file"; then
      extra="$(read_rule_section "$notes" '## Технический разбор Follow Codex')" || return 1
      [[ -n "$extra" ]] || return 1
    fi
    if ! /usr/bin/grep -Fq '@codex-goal' "$file"; then
      part="$(read_rule_section "$notes" '## Цель и Markdown в пояснениях Follow Codex')" || return 1
      [[ -n "$part" ]] || return 1
      if [[ -n "$extra" ]]; then extra+=$'\n\n'; fi
      extra+="$part"
    fi
    [[ -n "$extra" ]] || return 0
  else
    extra="$(/bin/cat "$notes")" || return 1
  fi
  if [[ -f "$file" ]]; then
    backup="$(/usr/bin/mktemp "$file.before-follow-codex.XXXXXX")" || return 1
    /bin/cat "$file" > "$backup" || return 1
    printf 'Копия прежних правил: %s\n' "$backup"
  fi
  {
    if [[ -s "$file" ]]; then printf '\n\n'; fi
    printf '%s\n' "$extra"
  } >> "$file"
}

install_bundle() {
  local bundle="$1" rules="$2" cli="$3" files="$1/Ручная установка"
  local vsix="$files/Follow-Codex-$version-macOS.vsix" notes="$files/Notes.md"
  if [[ ! -r "$vsix" || ! -r "$notes" ]]; then
    printf 'Откройте образ Follow Codex и запустите установщик прямо из него.\n' >&2
    return 1
  fi
  if ! installed_current "$cli"; then
    "$cli" --install-extension "$vsix" || return 1
    installed_current "$cli" || { printf 'VS Code не подтвердил установку версии %s.\n' "$version" >&2; return 1; }
  fi
  add_notes "$rules" "$notes" || return 1
  printf 'Готово. Перезапустите VS Code и начните новый чат Codex в папке проекта.\n'
}

main() {
  local cli bundle
  [[ "$EUID" != 0 ]] || { printf 'Запустите установку от своего пользователя, без sudo.\n' >&2; return 1; }
  cli="$(find_vscode)" && [[ -x "$cli" ]] || { printf 'Установите Visual Studio Code 1.100 или новее и повторите запуск.\n' >&2; return 1; }
  bundle="$(cd "$(/usr/bin/dirname "$0")" && pwd -P)" || return 1
  install_bundle "$bundle" "${CODEX_HOME:-$HOME/.codex}" "$cli"
}

if [[ "${BASH_SOURCE[0]}" == "$0" ]]; then main; fi
