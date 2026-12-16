#!/usr/bin/env bash
set -euo pipefail
umask 077
unset PYTHONOPTIMIZE

deploy_dir=$(pwd -P)
exec 9>"$HOME/.local/lib/.bunker-deploy.lock"
flock -n 9 || { echo 'Another release is in progress.' >&2; exit 1; }
library=$HOME/.local/lib
live=$library/bunker
storage=$HOME/.local/share/bunker
service=bunker.service
release_time=$(date -u +%Y%m%dT%H%M%SZ)
previous=$library/bunker-before-$release_time
candidate=$(mktemp -d "$library/.peredai-stage.XXXXXXXX")
snapshot=$deploy_dir/data-before-$release_time.sha256
data_backup=$deploy_dir/data-before-$release_time.tar.gz
smoke_store=$(mktemp -d "$deploy_dir/smoke.XXXXXXXX")
smoke_pid=
switching=0

cleanup() {
    result=$?
    trap - EXIT
    if [[ -n "$smoke_pid" ]]; then
        kill "$smoke_pid" 2>/dev/null || true
        wait "$smoke_pid" 2>/dev/null || true
    fi
    if (( result != 0 && switching == 1 )); then
        systemctl --user stop "$service" || true
        if [[ -d "$previous" && -d "$live" ]]; then
            mv -T -- "$live" "$library/bunker-rejected-$release_time"
        fi
        if [[ -d "$previous" && ! -e "$live" ]]; then
            mv -T -- "$previous" "$live"
        fi
        systemctl --user start "$service"
        echo 'Previous release restarted.' >&2
    fi
    exit "$result"
}
trap cleanup EXIT

test -d "$live"
test ! -L "$live"
test ! -e "$previous"
test "$(systemctl --user show -p WorkingDirectory --value "$service")" = "$live"
systemctl --user show -p Environment --value "$service" | tr ' ' '\n' | grep -Fxq "StoragePath=$storage"
test "$(realpath "$storage")" = "$storage"
test -d "$storage/transfers"
test -d "$storage/antiforgery-keys"
test ! -e "$live/data"
test ! -e "$live/uploads"
test -s "$live/wwwroot/index.html"
test "$(sha256sum "$live/wwwroot/index.html" | cut -d' ' -f1)" = "$1"
test -s "$storage/pairing-key.txt"
test -s "$storage/devices.json"
systemctl --user is-active --quiet "$service"
sha256sum -c peredai-linux-x64.sha256
tar -xzf peredai-linux-x64.tar.gz -C "$candidate"
chmod u+x "$candidate/FileTransfer"
test -f "$candidate/wwwroot/index.html"
test ! -e "$candidate/ClientApp"
test ! -e "$candidate/data"
test ! -e "$candidate/uploads"

verify_site() {
    python3 - "$1" "$2/wwwroot" <<'PYTHON'
import json
import re
import sys
import urllib.error
from urllib.request import urlopen

from pathlib import Path
origin = sys.argv[1]
root = Path(sys.argv[2])

def fetch(path):
    with urlopen(origin + path, timeout=4) as response:
        return response.read()

html = fetch("/").decode("utf-8")
name = "\u041f\u0435\u0440\u0435\u0434\u0430\u0439"
assert f"<title>{name}</title>" in html
assert html.encode('utf-8') == (root / 'index.html').read_bytes()
assert re.search(r'<script[^>]+src="/assets/[^"]+\.js"', html)
assert re.search(r'href="/assets/[^"]+\.css"', html)
for asset in root.rglob('*'):
    if asset.is_file() and asset.suffix in {'.js', '.css', '.webp', '.svg', '.png', '.woff2'}:
        assert fetch('/' + asset.relative_to(root).as_posix()) == asset.read_bytes(), asset.name
assert 'token' in json.loads(fetch('/api/session'))
manifest = json.loads(fetch("/manifest.webmanifest"))
assert manifest["name"] == name and manifest["id"] == "/" and manifest["display"] == "standalone"
try:
    fetch("/api/inbox")
except urllib.error.HTTPError as error:
    assert error.code == 401
else:
    raise AssertionError("Inbox unexpectedly accessible without a device registration")
PYTHON
}

port=$(python3 - <<'PYTHON'
import socket
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    print(sock.getsockname()[1])
PYTHON
)
(
    cd "$candidate"
    export StoragePath="$smoke_store"
    export DOTNET_SYSTEM_GLOBALIZATION_INVARIANT=1
    exec ./FileTransfer --urls "http://127.0.0.1:$port"
) > "$smoke_store/server.log" 2>&1 &
smoke_pid=$!
for attempt in {1..10}; do
    if wget -q --timeout=2 --tries=1 -O /dev/null "http://127.0.0.1:$port/"; then break; fi
    sleep 1
done
verify_site "http://127.0.0.1:$port" "$candidate"
python3 - "$port" "$smoke_store" <<'PYTHON'
import json, sys, http.cookiejar, uuid
from urllib.request import build_opener, HTTPCookieProcessor, Request
from pathlib import Path
origin = "http://127.0.0.1:" + sys.argv[1] + '/api/'
store = Path(sys.argv[2]).resolve()
assert store.parent == Path.cwd() and store.name.startswith('smoke.')
key = (store / 'pairing-key.txt').read_text().strip()

def post(client, route, **fields):
    token = json.load(client.open(origin + 'session', timeout=5))['token']
    fields[token['name']] = token['value']
    boundary = uuid.uuid4().hex
    data = ''.join(f'--{boundary}\r\nContent-Disposition: form-data; name="{k}"\r\n\r\n{v}\r\n' for k,v in fields.items())
    req = Request(origin + route, (data + '--' + boundary + '--\r\n').encode(), {'Content-Type': 'multipart/form-data; boundary=' + boundary})
    with client.open(req, timeout=5) as response:
        return response.status

def pair(name):
    client = build_opener(HTTPCookieProcessor(http.cookiejar.CookieJar()))
    assert post(client, 'devices', name=name, key=key) == 204
    return client

phone, laptop = pair('TestPhone'), pair('TestLaptop')
recipient = json.load(laptop.open(origin+'session', timeout=5))['device']['id']
messages = ['  Привет с телефона 📬\n\tcode  ', 'https://example.org/a?b=1&c=2#link', 'пример\n' * 100]
for text in messages:
    assert post(phone, 'transfers', recipientId=recipient, text=text) == 201
inbox = json.load(laptop.open(origin+'inbox', timeout=5))
assert len(inbox) == 3 and not json.load(phone.open(origin+'inbox', timeout=5))
for item in inbox:
    value = laptop.open(origin + 'transfers/' + item['id'], timeout=5).read().decode()
    messages.remove(value)
    assert value.startswith(item['message']['preview'])
    assert item['message']['truncated'] == (len(value) > 320)
assert not messages
print('Isolated API check passed on Debian: text, link, long note, UTF-8 bytes and inbox filtering.')
PYTHON
echo 'Candidate passed checks on bunker.'
kill "$smoke_pid"
wait "$smoke_pid" || true
smoke_pid=

switching=1
systemctl --user stop "$service"
(
    cd "$storage"
    find . -type f -print0 | LC_ALL=C sort -z | xargs -0 -r sha256sum > "$snapshot"
    tar -czf "$data_backup" .
    tar -dzf "$data_backup" . > /dev/null
    python3 - <<'PYTHON'
import json
from pathlib import Path
devices = json.loads(Path("devices.json").read_text())
assert len(devices) >= 1
files = list(Path("transfers").glob("*/metadata.json"))
assert all((meta.parent / "content").is_file() for meta in files)
print(f"Verified backup. Registered devices: {len(devices)}. Stored transfers: {len(files)}.")
PYTHON
)
mv -T -- "$live" "$previous"
mv -T -- "$candidate" "$live"
systemctl --user start "$service"
for attempt in {1..10}; do
    if wget -q --timeout=2 --tries=1 -O /dev/null http://127.0.0.1:5070/; then break; fi
    sleep 1
done
verify_site http://127.0.0.1:5070 "$live"
systemctl --user is-active --quiet "$service"
(
    cd "$storage"
    sha256sum --status -c "$snapshot"
    echo "Verified hashes for $(wc -l < "$snapshot") files."
)
switching=0
echo 'Existing registrations and files verified byte for byte.'
printf 'Previous release retained at %s\n' "$previous"
printf 'Private backup retained at %s\n' "$data_backup"
