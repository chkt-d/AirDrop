import { useEffect, useState } from 'react'

type Effects = typeof import('./effects')

// Prefer the CSS material on iOS and desktop Safari, including iOS WebKit wrappers.
function prefersFrostedGlass() {
  return CSS.supports('-webkit-touch-callout', 'none') ||
    (/AppleWebKit/.test(navigator.userAgent) && !/Chrom(e|ium)\//.test(navigator.userAgent))
}

export function useRefraction(enabled = true) {
  const [effects, setEffects] = useState<Effects | null>(null)

  useEffect(() => {
    if (!enabled || prefersFrostedGlass() || !window.WebGL2RenderingContext) return
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    let active = true
    function update() {
      if (reduced.matches) {
        setEffects(null)
        return
      }
      import('./effects').then(module => {
        if (active && !reduced.matches) setEffects(module)
      }).catch(() => {
        // A missing graphics chunk must never block sending or switching tabs.
      })
    }
    update()
    reduced.addEventListener('change', update)
    return () => {
      active = false
      reduced.removeEventListener('change', update)
    }
  }, [enabled])

  return effects
}
