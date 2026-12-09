const PATHS: Record<string, string> = {
  terminal: 'M4 17l6-6-6-6 M12 19h8',
  chart: 'M18 20V10 M12 20V4 M6 20v-6',
  activity: 'M22 12h-4l-3 9L9 3l-3 9H2',
  layers: 'M12 2 2 7l10 5 10-5-10-5z M2 17l10 5 10-5 M2 12l10 5 10-5',
  gauge: 'M12 14l4-4 M3.34 19a10 10 0 1 1 17.32 0',
  sliders: 'M4 21v-7 M4 10V3 M12 21v-9 M12 8V3 M20 21v-5 M20 12V3 M1 14h6 M9 8h6 M17 16h6',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4.3-4.3',
  play: 'M6 4l14 8-14 8V4z',
  stop: 'M6 6h12v12H6z',
  trash: 'M3 6h18 M8 6V4h8v2 M19 6l-1 14H6L5 6 M10 11v6 M14 11v6',
  download: 'M12 3v12 M7 10l5 5 5-5 M4 21h16',
  upload: 'M12 21V9 M7 14l5-5 5 5 M4 3h16',
  copy: 'M9 9h11v11H9z M5 15H4V4h11v1',
  refresh: 'M21 12a9 9 0 1 1-3-6.7 M21 3v6h-6',
  x: 'M18 6 6 18 M6 6l12 12',
  check: 'M20 6 9 17l-5-5',
  right: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6',
  plus: 'M12 5v14 M5 12h14',
  code: 'M16 18l6-6-6-6 M8 6l-6 6 6 6',
  shield: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z',
  alert: 'M12 9v4 M12 17h.01 M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  zap: 'M13 2 3 14h9l-1 8 10-12h-9l1-8z',
  clock: 'M12 6v6l4 2 M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z',
  sidebar: 'M3 3h18v18H3z M9 3v18',
  globe: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z M2 12h20 M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20z',
  phone: 'M7 2h10v20H7z M11 18h2',
  send: 'M22 2 11 13 M22 2l-7 20-4-9-9-4 20-7z',
  wand: 'M15 4V2 M15 16v-2 M8 9h2 M20 9h2 M17.8 11.8 19 13 M15 9h0 M17.8 6.2 19 5 M3 21l9-9 M12.2 6.2 11 5',
  pause: 'M6 4h4v16H6z M14 4h4v16h-4z',
  columns: 'M3 3h18v18H3z M9 3v18 M15 3v18',
  eye: 'M2 12s4-8 10-8 10 8 10 8-4 8-10 8S2 12 2 12z M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};

interface Props {
  name: keyof typeof PATHS | string;
  size?: number;
  fill?: boolean;
}

export const Icon = ({ name, size = 16, fill = false }: Props) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={fill ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {(PATHS[name] ?? '').split(' M').map((d, i) => (
      <path key={i} d={i === 0 ? d : `M${d}`} />
    ))}
  </svg>
);
