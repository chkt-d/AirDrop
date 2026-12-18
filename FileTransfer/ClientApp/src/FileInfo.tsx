import { useState, type ReactNode } from 'react'
import { Icon } from './Icon'

const number = new Intl.NumberFormat('ru', { maximumFractionDigits: 1 })
const images = /\.(avif|bmp|gif|heic|heif|jpe?g|png|svg|tiff?|webp)$/i

export function formatSize(bytes: number) {
  if (bytes < 1024) return `${bytes} Б`
  if (bytes < 1024 * 1024) return `${number.format(bytes / 1024)} КиБ`
  if (bytes >= 1024 * 1024 * 1024) return `${number.format(bytes / (1024 * 1024 * 1024))} ГиБ`
  return `${number.format(bytes / (1024 * 1024))} МиБ`
}

type FileProps = { name: string; size: number; children?: ReactNode }

export function FileInfo({ name, size, children }: FileProps) {
  const picture = images.test(name)
  return (
    <>
      <span className={picture ? 'file-icon photo' : 'file-icon'}>
        <Icon name={picture ? 'photo' : 'file'} size={23} />
      </span>
      <div className="file-info">
        <FileName key={name} name={name} />
        <div className="details"><span>{formatSize(size)}</span>{children}</div>
      </div>
    </>
  )
}

function FileName({ name }: { name: string }) {
  const [expanded, setExpanded] = useState(false)
  const characters = Array.from(name)
  if (characters.length <= 42) return <strong dir="auto">{name}</strong>

  const shortName = characters.slice(0, 26).join('') + '…' + characters.slice(-12).join('')
  return (
    <button className="file-name" type="button" aria-expanded={expanded} title={name}
      onClick={() => setExpanded(!expanded)}>
      <strong dir="auto">{expanded ? name : shortName}</strong>
    </button>
  )
}
