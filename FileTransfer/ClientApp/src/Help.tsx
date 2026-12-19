import { useEffect, useId, useState, type ReactNode } from 'react'
import { Icon } from './Icon'
import { GlassButton } from './liquid-glass/glass-button'

interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>
}

export function InstallButton() {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null)
  useEffect(() => {
    function offerInstall(event: Event) {
      event.preventDefault()
      setPrompt(event as InstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', offerInstall)
    return () => window.removeEventListener('beforeinstallprompt', offerInstall)
  }, [])

  if (!prompt) return null
  return (
    <button className="install" type="button" aria-label="Установить приложение" onClick={() => {
      setPrompt(null)
      void prompt.prompt().catch(() => {})
    }}>
      <Icon name="install" /><span>Установить</span>
    </button>
  )
}

function showDialog(node: HTMLDialogElement | null) {
  if (!node) return
  node.showModal()
  node.querySelector('h2')?.focus({ preventScroll: true })
}

type DialogProps = { title: string; children: ReactNode; onClose: () => void; className?: string }

export function Dialog({ title, children, onClose, className }: DialogProps) {
  const titleId = useId()
  return (
    <dialog ref={showDialog} aria-labelledby={titleId} className={className} onClose={onClose}>
      <div className="dialog-heading">
        <h2 id={titleId} tabIndex={-1}>{title}</h2>
        <form method="dialog">
          <GlassButton type="submit" className="dialog-close" material="tinted" pull={false} aria-label="Закрыть">
            <Icon name="close" size={22} />
          </GlassButton>
        </form>
      </div>
      {children}
    </dialog>
  )
}

export function Help({ topic, onClose, onShortcut }: {
  topic: 'key' | 'guide'; onClose: () => void; onShortcut?: () => void
}) {
  const guide = topic === 'guide'
  return (
    <Dialog title={guide ? 'Как пользоваться' : 'Где взять ключ?'} onClose={onClose}>
      {guide && (
        <>
          <p>Открой «Передай» на обоих устройствах. Дай каждому своё имя и введи один и тот же ключ подключения.</p>
          <p>Выбери получателя. Добавь один или несколько файлов размером до 1 ГиБ каждый, либо нажми «Текст или ссылка» и вставь до 10 000 символов. Нажми кнопку отправки.</p>
          <p>На другом устройстве открой «Входящие». Нажми на текст, чтобы прочитать его целиком, или на ссылку, чтобы перейти по ней. Значок двух листов копирует содержимое.</p>
          <p>Файлы, отправленные вместе, появятся во входящих пачкой. Открой её, чтобы скачать выбранные файлы по отдельности или всю пачку ZIP-архивом.</p>
          <p>Файлы и сообщения остаются на сервере до удаления.</p>
          <h3>Как установить на iPhone</h3>
          <p>В Safari открой меню «Поделиться» и выбери «На экран Домой».</p>
          {onShortcut && <p><button className="link" type="button" onClick={onShortcut}>Настроить отправку через «Поделиться»</button></p>}
          <h3>Где взять ключ?</h3>
        </>
      )}
      <p>Попроси ключ у владельца сервера. Если ты сам настроил «Передай», открой файл <code>pairing-key.txt</code> в папке данных сервера.</p>
      {!guide && <p>Для нового устройства выбери другое имя. Если имя уже занято, прежний браузер потеряет доступ к этой регистрации.</p>}
    </Dialog>
  )
}
