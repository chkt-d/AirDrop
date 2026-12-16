// Only link standalone web addresses. No markup parsing or remote preview requests.
export function webLink(text: string): URL | null {
  const address = text.trim()
  if (!/^https?:\/\/[^\s\\]+$/i.test(address)) return null
  try {
    const url = new URL(address)
    return url.username || url.password ? null : url
  } catch {
    return null
  }
}
