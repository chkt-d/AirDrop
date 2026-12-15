const byId = id => document.getElementById(id);
const status = byId('status');
const pairing = byId('pairing');
const workspace = byId('workspace');
const pairForm = byId('pair-form');
const sendForm = byId('send-form');
const recipient = byId('recipient');
const send = byId('send');
const inbox = byId('inbox');
const install = byId('install');
let session;
let sending = false;
let refreshing = false;
let renderedInbox;
let renderedDevices;
let installPrompt;

function message(text, error = false) {
  status.textContent = text;
  status.classList.toggle('error', error);
}

async function api(path, body) {
  const response = await fetch(path, body ? { method: 'POST', body } : {});
  if (response.status === 401) {
    session = null;
    await loadSession();
    throw new Error('Подключи этот браузер, чтобы продолжить.');
  }
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    if (response.status === 413) throw new Error('Файл превышает допустимый размер.');
    throw new Error(result?.message ?? 'Сервер не смог выполнить запрос. Попробуй ещё раз.');
  }
  return response.status === 204 ? null : response.json();
}

function protectedForm(form) {
  const body = new FormData(form);
  body.set(session.token.name, session.token.value);
  return body;
}

async function loadSession() {
  session = await api('/api/session');
  const registered = Boolean(session.device);
  pairing.hidden = registered;
  workspace.hidden = !registered;
  byId('device-label').hidden = !registered;
  byId('device-label').textContent = session.device?.name ?? '';
  if (registered) await refresh();
}

async function refresh() {
  if (refreshing || !session?.device) return;
  refreshing = true;
  try {
    const [devices, files] = await Promise.all([api('/api/devices'), api('/api/inbox')]);
    const devicesSnapshot = JSON.stringify(devices);
    if (devicesSnapshot !== renderedDevices) {
      const selected = recipient.value;
      recipient.replaceChildren(new Option('Выбери устройство', ''));
      for (const device of devices) recipient.add(new Option(device.name, device.id));
      if (devices.some(device => device.id === selected)) recipient.value = selected;
      renderedDevices = devicesSnapshot;
    }
    recipient.disabled = devices.length === 0;
    send.disabled = sending || devices.length === 0;
    byId('send-note').textContent = devices.length
      ? ''
      : 'Открой этот сайт на другом устройстве и подключи его тем же ключом.';
    renderInbox(files);
  } finally {
    refreshing = false;
  }
}

function renderInbox(files) {
  const snapshot = JSON.stringify(files);
  if (snapshot === renderedInbox) return;
  renderedInbox = snapshot;
  byId('empty').hidden = files.length > 0;
  inbox.replaceChildren();
  for (const file of files) {
    const row = document.createElement('li');
    const name = document.createElement('strong');
    name.textContent = file.name;
    const details = document.createElement('span');
    details.className = 'details';
    const size = file.size < 1024 * 1024
      ? `${Math.max(1, Math.round(file.size / 1024))} КиБ`
      : `${(file.size / (1024 * 1024)).toLocaleString('ru', { maximumFractionDigits: 1 })} МиБ`;
    details.textContent = `От ${file.senderName} · ${size} · ${new Date(file.sentAt).toLocaleString('ru')}`;
    const actions = document.createElement('div');
    actions.className = 'file-actions';
    const download = document.createElement('a');
    download.className = 'download';
    download.href = `/api/transfers/${file.id}`;
    download.textContent = 'Скачать';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'secondary';
    remove.textContent = 'Удалить';
    remove.addEventListener('click', async () => {
      if (!window.confirm(`Удалить «${file.name}» с сервера?`)) return;
      remove.disabled = true;
      try {
        const body = protectedForm();
        body.set('confirm', 'delete');
        await api(`/api/transfers/${file.id}/delete`, body);
        message('Файл удалён.');
        await refresh();
      } catch (error) {
        message(error.message, true);
        remove.disabled = false;
      }
    });
    actions.append(download, remove);
    row.append(name, details, actions);
    inbox.append(row);
  }
}

pairForm.addEventListener('submit', async event => {
  event.preventDefault();
  const button = pairForm.querySelector('button');
  button.disabled = true;
  try {
    await api('/api/devices', protectedForm(pairForm));
    pairForm.reset();
    await loadSession();
    message('Устройство подключено.');
  } catch (error) {
    message(error.message, true);
  } finally {
    button.disabled = false;
  }
});

sendForm.addEventListener('submit', async event => {
  event.preventDefault();
  const file = byId('file').files[0];
  if (!file || file.size === 0 || file.size > 25 * 1024 * 1024) {
    message('Выбери непустой файл до 25 МиБ.', true);
    return;
  }
  sending = true;
  send.disabled = true;
  message('Отправляем файл…');
  try {
    const target = recipient.selectedOptions[0].textContent;
    await api('/api/transfers', protectedForm(sendForm));
    byId('file').value = '';
    message(`Файл отправлен на «${target}».`);
  } catch (error) {
    message(error.message, true);
  } finally {
    sending = false;
    send.disabled = recipient.disabled;
  }
});

byId('refresh').addEventListener('click', () => refresh().catch(error => message(error.message, true)));
setInterval(() => {
  if (!document.hidden) refresh().catch(() => {});
}, 5000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) refresh().catch(() => {});
});

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
  install.hidden = false;
});
install.addEventListener('click', async () => {
  if (installPrompt) await installPrompt.prompt();
  installPrompt = null;
  install.hidden = true;
});

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

loadSession().then(() => message('')).catch(error => message(error.message, true));
