const PATHS = {
  home: 'M3 9.5 10 3l7 6.5V17h-4.5v-4.5h-5V17H3z',
  jobs: 'M3 5h14M3 10h14M3 15h8',
  activity: 'M6 17V3M6 3 3 6M6 3l3 3M14 3v14M14 17l-3-3M14 17l3-3',
  accounts: 'M3 8 10 3l7 5zM5 8v6M8.3 8v6M11.7 8v6M15 8v6M3 16.5h14',
  settings:
    'M10 7.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6zM10 2v2.4M10 15.6V18M2 10h2.4M15.6 10H18M4.3 4.3 6 6M14 14l1.7 1.7M4.3 15.7 6 14M14 6l1.7-1.7',
  check: 'M4 10.5 8 14.5 16 6',
  warning: 'M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM10 6v5M10 13.6v.2',
  clock: 'M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM10 6v4.2l2.8 1.8',
  next: 'M7.5 4l6 6-6 6',
  close: 'M5 5l10 10M15 5 5 15',
  back: 'M12.5 4l-6 6 6 6',
  offline: 'M3 3l14 14M5 9.5a7 7 0 0 1 3-1.8M12.5 8a7 7 0 0 1 2.5 1.5M7.5 12.3a3.6 3.6 0 0 1 5 0M10 15.5v.2',
}

export type IconName = keyof typeof PATHS

/** Decoration: the words beside it always say the same. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}
