# Follow Codex для macOS

**Следить за Codex** — расширение VS Code, которое показывает правки локального Codex по строкам и выводит его пояснения рядом с кодом. Показ можно поставить на паузу, чтобы вернуться к строке или целому блоку.

Например, Codex меняет функцию в одном файле и обновляет её тест в другом. Follow Codex по очереди покажет обе правки, чтобы вы могли проследить, как изменение в коде связано с изменением в тесте.

**Автор проекта** — [Dmitry (@netsh3r)](https://github.com/netsh3r).

[Скачать установщик для macOS](https://github.com/netsh3r/Follow-Codex-macOS/releases/latest)

*English: Follow Codex replays local Codex edits in VS Code on macOS, with controls to pause and inspect changes line by line.*

## Установка

Понадобятся VS Code 1.100 или новее и локальный Codex. Поддерживаются Mac с Apple Silicon и Intel.

1. Откройте скачанный DMG и запустите **«Установить Follow Codex.command»**.
2. Перезапустите VS Code, откройте доверенную локальную папку и начните новый чат Codex в этой же папке.
3. Для проверки попросите Codex сделать небольшую правку через `apply_patch` и пояснить, что изменилось.

Если macOS блокирует неподписанный скрипт, откройте палитру команд VS Code (⇧⌘P) и выберите **Extensions: Install from VSIX…**. VSIX и инструкция по настройке пояснений лежат в папке **«Ручная установка»** внутри образа.

## Как это работает

Расширение читает записи `apply_patch` в локальных журналах Codex (`~/.codex/sessions` или `$CODEX_HOME/sessions`, если задан `CODEX_HOME`). Оно сопоставляет правку с сохранённым файлом в открытом проекте и воспроизводит изменение в редакторе. Пояснения появляются, когда Codex передаёт их по [правилам из комплекта](installer/Notes.md).

## Сборка из исходников

Нужен Mac с Git. Скрипт использует системные утилиты macOS.

```bash
git clone https://github.com/netsh3r/Follow-Codex-macOS.git
cd Follow-Codex-macOS
bash ./scripts/build-macos.sh
```

Файлы появятся в `dist/`. `Follow-Codex-7.3.4-macOS.vsix` можно установить через VS Code, а `Follow-Codex-7.3.4-macOS.dmg` содержит установщик и инструкцию для передачи другому пользователю.

## Обратная связь

Сообщить об ошибке или предложить улучшение можно в [GitHub Issues](https://github.com/netsh3r/Follow-Codex-macOS/issues).

## Лицензия

[MIT](LICENSE) © 2026 Dmitry (netsh3r).
