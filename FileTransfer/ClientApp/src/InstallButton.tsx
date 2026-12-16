import { useEffect, useState } from 'react'

interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>
}

export function InstallButton() {
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)

  useEffect(() => {
    function offerInstall(event: Event) {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }

    window.addEventListener('beforeinstallprompt', offerInstall)
    return () => window.removeEventListener('beforeinstallprompt', offerInstall)
  }, [])

  if (!installPrompt) return null

  return (
    <button id="install" className="secondary" type="button" onClick={() => {
      setInstallPrompt(null)
      void installPrompt.prompt().catch(() => {})
    }}>
      Установить
    </button>
  )
}
