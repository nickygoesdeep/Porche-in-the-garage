const PATHS = {
  home: 'M3 9.5 10 3l7 6.5V17h-4.5v-4.5h-5V17H3z',
  jobs: 'M3.5 3.5h6v13h-6zM12.5 3.5h4v6h-4zM12.5 12.5h4v4h-4z',
  activity: 'M3 5.5h14M3 10h14M3 14.5h9',
  accounts: 'M4 4.5h12A1.5 1.5 0 0 1 17.5 6v8a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 14V6A1.5 1.5 0 0 1 4 4.5zM2.5 8.5h15',
  settings: 'M3 6.5h7.5M14.5 6.5H17M12.5 4.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM3 13.5h2.5M9.5 13.5H17M7.5 11.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  check: 'M4 10.5 8 14.5 16 6',
  warning: 'M10 3 2.5 16.5h15zM10 8v4M10 14.2v.1',
  note: 'M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM10 6v5M10 13.6v.2',
  clock: 'M10 2.5a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15zM10 6v4.2l2.8 1.8',
  next: 'M7.5 4l6 6-6 6',
  close: 'M5 5l10 10M15 5 5 15',
  back: 'M12.5 4l-6 6 6 6',
  offline: 'M3 3l14 14M5 9.5a7 7 0 0 1 3-1.8M12.5 8a7 7 0 0 1 2.5 1.5M7.5 12.3a3.6 3.6 0 0 1 5 0M10 15.5v.2',
  search: 'M9 3.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM13 13l4 4',
  down: 'M4.5 7.5l5.5 5.5 5.5-5.5',
  up: 'M4.5 12.5 10 7l5.5 5.5',
  plus: 'M10 4v12M4 10h12',
  minus: 'M4 10h12',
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
