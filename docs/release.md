# Обновление существующего bunker

Выполняй только по запросу на публикацию. Работай из корня репозитория в PowerShell 7.4+ на основном ноутбуке. Первичная установка описана в [руководстве Debian](../FileTransfer/README.md).

## 1. Проверка и публикация

Сверь ветку, адрес origin и состав изменений. В main добавляй только файлы задачи. Прерывай последовательность при ошибке команды. Если менялся интерфейс, перед публикацией проверь отправку и входящие в двух браузерных сессиях с отдельным тестовым хранилищем.

```powershell
git status -sb
git remote -v
git fetch origin main
git log --oneline HEAD..origin/main
npm.cmd --prefix FileTransfer/ClientApp ci
npm.cmd --prefix FileTransfer/ClientApp run build
dotnet build FileTransfer -o .artifacts/test-api
node --test tests/transfers.test.mjs
```

Если origin/main ушла вперёд, сначала согласуй изменения и повтори проверки. После выборочного `git add` выполни следующие команды, указав описание текущей задачи.

```powershell
git diff --cached --stat
git diff --cached --check
git commit -m "Описание изменений"
git push origin main
```

## 2. Обновление сервера

Готовая команда с фактическими параметрами хранится локально в `.artifacts/bunker-release.md`. Общая форма команды приведена ниже.

```powershell
./scripts/deploy.ps1 -Target 'user@host' -IdentityFile 'path/to/key' -PublicUrl 'https://host.example.org'
```

- [deploy.ps1](../scripts/deploy.ps1) сверяет HEAD с GitHub и собирает linux-x64 из `git archive` в отдельной папке. Это позволяет не трогать запущенный в VS Code проект. Нужны Git, OpenSSH с известным ключом хоста, tar, curl, .NET 10 и Node.js 24.
- [activate-release.sh](../scripts/activate-release.sh) проверяет текущую сборку, путь данных и SHA-256 архива. На Debian нужны bash, Python 3, flock, wget, tar и systemd. Тестовые регистрации, отправка и чтение сообщений выполняются во временном хранилище на loopback.
- Перед заменой `~/.local/lib/bunker` служба кратко останавливается. Скрипт архивирует `~/.local/share/bunker` и сверяет архив. После запуска проверяет интерфейс, API и хеши всех исходных файлов хранилища. При ошибке переключения автоматически возвращает прежнюю сборку.
- Затем с ноутбука проверяется HTML по HTTPS через Funnel. Если сбой произошёл только здесь, проверь `systemctl --user is-active bunker.service bunker-tailscale.service`, локальный HTTP и Funnel. Действующая сборка при сетевой ошибке остаётся запущенной.

## 3. Откат

Сохрани пути из вывода релиза. Резервная копия данных остаётся на сервере в закрытой папке `~/.local/state/peredai/releases/<id>/`. Она содержит секреты. При обычном откате приложения оставь рабочее хранилище на месте, иначе можно потерять новые передачи. При необходимости на сервере под владельцем службы подставь точный путь из строки `Previous release retained` и выполни блок.

```bash
(
  set -eu
  cd ~/.local/lib
  previous=bunker-before-YYYYMMDDTHHMMSSZ
  test -x "$previous/FileTransfer"
  rejected="bunker-rejected-$(date -u +%Y%m%dT%H%M%SZ)"
  test ! -e "$rejected"
  systemctl --user stop bunker.service
  mv -T bunker "$rejected" || { systemctl --user start bunker.service; exit 1; }
  mv -T "$previous" bunker || { mv -T "$rejected" bunker; systemctl --user start bunker.service; exit 1; }
  systemctl --user start bunker.service
  systemctl --user is-active bunker.service
)
```

После отката проверь страницу через Funnel и вход со старой регистрацией. При изменении схемы данных заранее проверь совместимость старой сборки.
