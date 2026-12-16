# Развёртывание «Передай»

[Локальная разработка](../README.md#разработка) · [План развития](../docs/roadmap.md)

## Сборка для Debian

Из корня репозитория на компьютере с .NET SDK 10 и Node.js выполни:

```powershell
dotnet publish FileTransfer/FileTransfer.csproj -c Release -r linux-x64 --self-contained true -o FileTransfer/publish/linux-x64
```

`dotnet publish` установит зависимости React по lock-файлу, проверит TypeScript и поместит готовый интерфейс в `wwwroot` внутри публикации. На Debian достаточно распаковать готовую сборку. Локальные ключи и файлы из `data/` и `uploads/` исключены.

## Запуск службы

На сервере положи сборку в `~/.local/lib/bunker/`, а [bunker.service](deploy/bunker.service) — в `~/.config/systemd/user/`. При обновлении существующей установки останови службу перед заменой сборки.

```bash
chmod u+x ~/.local/lib/bunker/FileTransfer
systemctl --user daemon-reload
systemctl --user enable bunker.service
systemctl --user restart bunker.service
sudo loginctl enable-linger "$USER"
```

Данные находятся отдельно в `~/.local/share/bunker/`. Там лежат ключ подключения, учётные данные устройств и полученные файлы. Сохраняй этот каталог между обновлениями.

## Доступ с телефона

Служба слушает `http://127.0.0.1:5070`. Направь на этот адрес Tailscale Funnel и используй выданное HTTPS-имя для обоих устройств. [Документация Tailscale Funnel](https://tailscale.com/docs/features/tailscale-funnel)

Обычная установка Tailscale на Linux:

```bash
sudo tailscale funnel --bg http://127.0.0.1:5070
```

Если Tailscale запущен пользовательской службой с отдельным сокетом, укажи этот сокет. Для существующей установки проекта:

```bash
~/.local/bin/tailscale --socket="$XDG_RUNTIME_DIR/bunker-tailscaled.sock" funnel --bg http://127.0.0.1:5070
```

Ключ для подключения устройств можно прочитать на сервере командой `cat ~/.local/share/bunker/pairing-key.txt`. Используй один ключ и разные имена устройств.
