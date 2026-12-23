import { useEffect, useLayoutEffect, useState } from 'react'
import { Icon } from './Icon'

type Theme = 'light' | 'dark'

const storageKey = 'peredai-theme'
const systemTheme = window.matchMedia('(prefers-color-scheme: dark)')

function readPreference(): Theme | null {
  try {
    const stored = localStorage.getItem(storageKey)
    if (stored === 'light' || stored === 'dark') return stored
  } catch {
    // The theme can still be changed for the current page.
  }
  return null
}

export function ThemeButton() {
  const [preference, setPreference] = useState(readPreference)
  const [systemDark, setSystemDark] = useState(() => systemTheme.matches)
  const theme = preference ?? (systemDark ? 'dark' : 'light')
  const dark = theme === 'dark'

  useEffect(() => {
    const syncSystem = () => setSystemDark(systemTheme.matches)
    const syncPreference = (event: StorageEvent) => {
      if (event.key === storageKey || event.key === null) setPreference(readPreference())
    }
    systemTheme.addEventListener('change', syncSystem)
    window.addEventListener('storage', syncPreference)
    syncSystem()
    return () => {
      systemTheme.removeEventListener('change', syncSystem)
      window.removeEventListener('storage', syncPreference)
    }
  }, [])

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme
    const meta = document.querySelector<HTMLMetaElement>('meta[name=theme-color]')
    if (meta) meta.content = dark ? '#0c111c' : '#eef5ff'
  }, [theme, dark])

  function toggle() {
    const next = dark ? 'light' : 'dark'
    setPreference(next)
    try { localStorage.setItem(storageKey, next) } catch {
      // The state above still controls the current page.
    }
  }

  return (
    <button className="theme-toggle" type="button" aria-label="Тёмная тема" aria-pressed={dark}
      title={dark ? 'Включить светлую тему' : 'Включить тёмную тему'} onClick={toggle}>
      <Icon name={dark ? 'moon' : 'sun'} size={21} />
    </button>
  )
}
