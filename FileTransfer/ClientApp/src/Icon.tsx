const paths = {
  expand: 'M4 10V4h6m4 0h6v6m0 4v6h-6m-4 0H4v-6',
  text: 'M4 5h16M4 10h12M4 15h16M4 20h8',
  copy: 'M8 10q0-2 2-2h9q2 0 2 2v9q0 2-2 2h-9q-2 0-2-2zM4 16q-1 0-1-2V5q0-2 2-2h9q2 0 2 1',
  external: 'M14 3h7v7m0-7L10 14m-1-9H5q-2 0-2 2v12q0 2 2 2h12q2 0 2-2v-4',
  devices: 'M11 17H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v1M6 20h5m-2-3v3m7-11h4q2 0 2 2v8q0 2-2 2h-4q-2 0-2-2v-8q0-2 2-2Zm2 9h.01',
  key: 'M10 14a6 6 0 1 0-1.6-5.7L2 15v6h5v-3h3v-4Zm6-7h.01',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Zm13 0a3 3 0 1 1-6 0 3 3 0 1 1 6 0Z',
  hidden: 'm3 3 18 18M9 5.5a11 11 0 0 1 3-.5c6.5 0 10 7 10 7s-.8 1.6-2.4 3.3M6 7.1A19 19 0 0 0 2 12s3.5 7 10 7a10 10 0 0 0 4.7-1.1M9.8 9.8a3.1 3.1 0 0 0 4.4 4.4',
  link: 'M10 13.8a4.7 4.7 0 0 0 7 0l3.2-3.3a4.7 4.7 0 0 0-6.7-6.7L11.8 5.5M14 10.2a4.7 4.7 0 0 0-7 0l-3.2 3.3a4.7 4.7 0 0 0 6.7 6.7l1.7-1.7',
  help: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM9.1 9a3 3 0 1 1 4.7 2.5c-1.1.7-1.8 1.1-1.8 2.4M12 17.4h.01',
  sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0ZM12 2.5v2m0 15v2M2.5 12h2m15 0h2M5.3 5.3l1.4 1.4m10.6 10.6 1.4 1.4m0-13.4-1.4 1.4M6.7 17.3l-1.4 1.4',
  moon: 'M20.8 15.2A9.1 9.1 0 1 1 9 3.3a7.8 7.8 0 0 0 11.8 11.9Z',
  send: 'M21 3 2 10.4l8.4 3.1L13.6 22 21 3ZM10.4 13.5 21 3',
  inbox: 'M2 13l3-9h14l3 9v5q0 2-2 2H4q-2 0-2-2v-5Zm0 0h6l2 3h4l2-3h6',
  close: 'M6 6l12 12M6 18 18 6',
  down: 'm6 9 6 6 6-6',
  download: 'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
  install: 'M19 11v9q0 1-1 1H4q-1 0-1-1V6q0-1 1-1h7m6-3v6m-3-3h6',
  trash: 'M3.5 6H21M9 6V3h6v3m-9.8 0 1 14q.1 1 1.4 1h8.8q1.3 0 1.4-1l1-14M10 10v7m4-7v7',
  refresh: 'M20.5 10a8.6 8.6 0 1 0-.8 6M21 4v6h-6',
  check: 'm4 12 5 5L20 6',
  file: 'M5 5q0-2 2-2h7l5 5v11q0 2-2 2H7q-2 0-2-2V5Zm8-2v6h6M9 13h6m-6 4h4',
  files: 'M7 6h10q2 0 2 2v11q0 2-2 2H7q-2 0-2-2V8q0-2 2-2ZM8 3h10q3 0 3 3v10M9 11h6m-6 4h6',
  photo: 'M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2ZM4 18l5-5 3 3 5-6 4 5M10 8a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  warn: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 7v6m0 4h.01',
}

export function Icon({ name, size = 20 }: { name: keyof typeof paths; size?: number }) {
  return (
    <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[name]} />
    </svg>
  )
}
