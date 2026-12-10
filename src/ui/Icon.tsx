import type { ReactNode } from 'react'

// Slate's icon set: 16 × 16 grid, 1.25 stroke, round caps and joins, soft corners, color from
// `currentColor` – the same rules as the user's Acme/Thenline icon set. Many shapes follow Lucide
// (lucide.dev, ISC license); `scaled` draws a 24-grid Lucide path on the 16 grid.

const FILL = { fill: 'currentColor', stroke: 'none' } as const
const scaled = (children: ReactNode) => <g transform="scale(0.6666667)" strokeWidth={1.875}>{children}</g>

const icons = {
  slate: <><rect x="1.75" y="1.75" width="12.5" height="12.5" rx="3.5" /><rect x="4.5" y="4.5" width="4.25" height="4.25" rx="1.25" {...FILL} /></>,
  chevron: <path d="m4 6.25 4 4 4-4" />,
  chevronRight: <path d="m6.25 4 4 4-4 4" />,
  check: <path d="m3 8.5 3.25 3.25L13 4.75" />,
  close: <path d="m4 4 8 8M12 4l-8 8" />,
  plus: <path d="M8 3v10M3 8h10" />,
  minus: <path d="M3 8h10" />,
  ellipsis: <g {...FILL}><circle cx="3.25" cy="8" r="1" /><circle cx="8" cy="8" r="1" /><circle cx="12.75" cy="8" r="1" /></g>,
  search: <><circle cx="7.25" cy="7.25" r="5" /><path d="m11 11 3.25 3.25" /></>,

  // Tools
  select: scaled(<path d="M4.04 4.69a.5.5 0 0 1 .65-.65l16 6.5a.5.5 0 0 1-.06.95l-6.13 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.12a.5.5 0 0 1-.95.07z" />),
  hand: scaled(<><path d="M18 11V6a2 2 0 0 0-4 0M14 10V4a2 2 0 0 0-4 0v2M10 10.5V6a2 2 0 0 0-4 0v8" />
    <path d="M18 8a2 2 0 1 1 4 0v6a8 8 0 0 1-8 8h-2c-2.8 0-4.5-.86-5.99-2.34l-3.6-3.6a2 2 0 0 1 2.83-2.82L7 15" /></>),
  frame: <path d="M5.25 1.75v12.5M10.75 1.75v12.5M1.75 5.25h12.5M1.75 10.75h12.5" />,
  areas: <><rect x="1.75" y="2.25" width="5.5" height="11.5" rx="1.5" /><rect x="8.75" y="2.25" width="5.5" height="5" rx="1.5" /><rect x="8.75" y="8.75" width="5.5" height="5" rx="1.5" /></>,
  rect: <rect x="2.5" y="2.5" width="11" height="11" rx="2.5" />,
  ellipse: <circle cx="8" cy="8" r="5.75" />,
  line: <path d="m3 13 10-10" />,
  arrow: <path d="m3 13 10-10M6.5 3H13v6.5" />,
  image: <><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="3" /><circle cx="5.75" cy="6" r="1.25" />
    <path d="m14.25 10.5-2.9-2.9a1.25 1.25 0 0 0-1.77 0L3.5 13.6" /></>,
  imagePlus: <><path d="M14.25 7.5v3.25a3 3 0 0 1-3 3h-6.5a3 3 0 0 1-3-3v-5.5a3 3 0 0 1 3-3H8.5" /><circle cx="5.75" cy="6.5" r="1.1" />
    <path d="m13.9 11.9-2.55-2.55a1.25 1.25 0 0 0-1.77 0L4 14.9M12 1.5v4.5M9.75 3.75h4.5" /></>,
  draw: <><path d="M10.47 3.27a1.6 1.6 0 0 1 2.26 2.26L5.47 12.79 2.5 13.5l.71-2.97z" /><path d="m9.2 4.54 2.26 2.26" /></>,
  highlight: scaled(<path d="m9 11-6 6v3h9l3-3M22 12l-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4" />),
  text: <path d="M3.25 4.75v-1.5h9.5v1.5M8 3.25v9.5M6.25 12.75h3.5" />,
  note: <><path d="M13.75 9.25v-5a2 2 0 0 0-2-2h-7.5a2 2 0 0 0-2 2v7.5a2 2 0 0 0 2 2h5" /><path d="M9.25 13.75v-2.5a2 2 0 0 1 2-2h2.5z" /></>,
  eraser: scaled(<path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21M22 21H7M5 11l9 9" />),
  group: <><path d="M2 5V4a2 2 0 0 1 2-2h1M11 2h1a2 2 0 0 1 2 2v1M14 11v1a2 2 0 0 1-2 2h-1M5 14H4a2 2 0 0 1-2-2v-1" />
    <rect x="5" y="5" width="6" height="6" rx="1.5" /></>,
  html: <path d="M5.5 4.5 2 8l3.5 3.5M10.5 4.5 14 8l-3.5 3.5" />,
  vector: scaled(<><path d="M15.7 21.3a1 1 0 0 1-1.4 0l-1.6-1.6a1 1 0 0 1 0-1.4l5.6-5.6a1 1 0 0 1 1.4 0l1.6 1.6a1 1 0 0 1 0 1.4z" />
    <path d="m18 13-1.4-6.9a1 1 0 0 0-.7-.8L3.2 2a1 1 0 0 0-1.2 1.2l3.3 12.7a1 1 0 0 0 .8.7L13 18M2.3 2.3l7.3 7.3" /><circle cx="11" cy="11" r="2" /></>),

  // Generation and brand
  sparkles: scaled(<><path d="M9.94 15.5A2 2 0 0 0 8.5 14.06l-6.13-1.58a.5.5 0 0 1 0-.96L8.5 9.94A2 2 0 0 0 9.94 8.5l1.58-6.14a.5.5 0 0 1 .96 0l1.58 6.14a2 2 0 0 0 1.44 1.44l6.14 1.58a.5.5 0 0 1 0 .96l-6.14 1.58a2 2 0 0 0-1.44 1.44l-1.58 6.14a.5.5 0 0 1-.96 0z" />
    <path d="M20 3v4M22 5h-4" /></>),
  prompt: <><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="3" /><path d="M4.75 6h6.5M4.75 8.5h6.5M4.75 11h3.5" /></>,
  palette: scaled(<><path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z" />
    <g {...FILL}><circle cx="13.5" cy="6.5" r="1.1" /><circle cx="17.5" cy="10.5" r="1.1" /><circle cx="6.5" cy="12.5" r="1.1" /><circle cx="8.5" cy="7.5" r="1.1" /></g></>),
  style: scaled(<><path d="m21.64 3.64-1.28-1.28a1.21 1.21 0 0 0-1.72 0L2.36 18.64a1.21 1.21 0 0 0 0 1.72l1.28 1.28a1.2 1.2 0 0 0 1.72 0L21.64 5.36a1.2 1.2 0 0 0 0-1.72" />
    <path d="m14 7 3 3M5 6v4M19 14v4M10 2v2M7 8H3M21 16h-4M11 3H9" /></>),
  type: <path d="M2.75 12.75 6.5 3.25h1l3.75 9.5M4.1 9.5h5.8M11.5 8.25a1.75 1.75 0 0 1 3.5 0v4.5M15 10.25h-1.9a1.25 1.25 0 0 0 0 2.5c1.1 0 1.9-.75 1.9-1.75" />,
  play: <path d="M4.75 3.3a.8.8 0 0 1 1.2-.7l7.1 4.7a.8.8 0 0 1 0 1.4l-7.1 4.7a.8.8 0 0 1-1.2-.7z" />,
  playFilled: <path {...FILL} d="M4.5 3.25a.9.9 0 0 1 1.37-.76l7.3 4.75a.9.9 0 0 1 0 1.52l-7.3 4.75a.9.9 0 0 1-1.37-.76z" />,
  stop: <rect x="4" y="4" width="8" height="8" rx="1.75" {...FILL} />,
  loader: <path d="M14.25 8a6.25 6.25 0 1 1-4.32-5.94" />,
  wire: <><circle cx="3.5" cy="12.5" r="1.75" /><circle cx="12.5" cy="3.5" r="1.75" /><path d="M5.25 12.5c3.5 0 2-9 5.5-9" /></>,
  square: <rect x="3" y="3" width="10" height="10" rx="2" />,
  landscape: <rect x="1.75" y="4" width="12.5" height="8" rx="2" />,
  portrait: <rect x="4" y="1.75" width="8" height="12.5" rx="2" />,

  // Panels and menus
  layers: <><path d="M9.12 2.93 13.66 5.2a.75.75 0 0 1 0 1.35L9.12 8.82a2.5 2.5 0 0 1-2.24 0L2.34 6.55a.75.75 0 0 1 0-1.35L6.88 2.93a2.5 2.5 0 0 1 2.24 0z" />
    <path d="m1.75 10.53 5.13 2.56a2.5 2.5 0 0 0 2.24 0l5.13-2.56" /></>,
  panelLeft: <><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="3" /><rect x="4" y="4.75" width="3" height="6.5" rx="1" {...FILL} /></>,
  panelRight: <><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="3" /><rect x="9" y="4.75" width="3" height="6.5" rx="1" {...FILL} /></>,
  inspect: <><rect x="1.75" y="2.25" width="12.5" height="11.5" rx="3" /><path d="M10 2.25v11.5" /></>,
  grid: <><rect x="2" y="2" width="4.5" height="4.5" rx="1.5" /><rect x="9.5" y="2" width="4.5" height="4.5" rx="1.5" />
    <rect x="2" y="9.5" width="4.5" height="4.5" rx="1.5" /><rect x="9.5" y="9.5" width="4.5" height="4.5" rx="1.5" /></>,
  page: <><path d="M9.75 1.75h-4a3 3 0 0 0-3 3v6.5a3 3 0 0 0 3 3h4.5a3 3 0 0 0 3-3v-6z" /><path d="M9.75 1.75v2a1.5 1.5 0 0 0 1.5 1.5h2" /></>,
  eye: <><path d="M2.04 8.21a.6.6 0 0 1 0-.42 6.45 6.45 0 0 1 11.93 0 .6.6 0 0 1 0 .42 6.45 6.45 0 0 1-11.93 0" /><circle cx="8" cy="8" r="1.8" /></>,
  eyeOff: <path d="M6.6 3.37a6.4 6.4 0 0 1 7.37 4.42.6.6 0 0 1 0 .42 6.5 6.5 0 0 1-1.03 1.73M9.27 9.32a1.8 1.8 0 0 1-2.6-2.6M11.6 11.6a6.45 6.45 0 0 1-9.57-3.39.6.6 0 0 1 0-.42 6.5 6.5 0 0 1 2.38-3.02M2 2l12 12" />,
  lock: <><rect x="2.75" y="7" width="10.5" height="7.25" rx="2.5" /><path d="M5 7V5a3 3 0 0 1 6 0v2" /></>,
  unlock: <><rect x="2.75" y="7" width="10.5" height="7.25" rx="2.5" /><path d="M5 7V5a3 3 0 0 1 5.85-.95" /></>,
  link: <><path d="M6.56 9.44a2.875 2.875 0 0 0 4.03 0l2.59-2.59a2.875 2.875 0 0 0-4.03-4.03l-.86.86" />
    <path d="M9.44 6.56a2.875 2.875 0 0 0-4.03 0L2.83 9.15a2.875 2.875 0 0 0 4.03 4.03l.86-.86" /></>,
  unlink: <><path d="m10.8 8.2 2.38-2.38a2.875 2.875 0 0 0-4.03-4.03L8.3 2.64M5.2 7.8 2.82 10.18a2.875 2.875 0 0 0 4.03 4.03l.85-.85" />
    <path d="M5 1.75v1.5M1.75 5h1.5M11 14.25v-1.5M14.25 11h-1.5" /></>,
  up: <path d="M8 13V3M4 7l4-4 4 4" />,
  down: <path d="M8 3v10M4 9l4 4 4-4" />,
  undo: <><path d="M5.75 2.5 2.75 5.5l3 3" /><path d="M2.75 5.5h6.5a3.75 3.75 0 0 1 0 7.5H6.5" /></>,
  redo: <><path d="m10.25 2.5 3 3-3 3" /><path d="M13.25 5.5h-6.5a3.75 3.75 0 0 0 0 7.5H9.5" /></>,
  sun: <><circle cx="8" cy="8" r="2.75" /><path d="M8 1.75V3M8 13v1.25M3.58 3.58l.88.88M11.54 11.54l.88.88M1.75 8H3M13 8h1.25M4.46 11.54l-.88.88M12.42 3.58l-.88.88" /></>,
  moon: <path d="M13.39 8.29a5.4 5.4 0 1 1-5.68-5.68c.24-.01.37.28.24.48a3.6 3.6 0 0 0 4.96 4.96c.21-.13.49 0 .48.24" />,
  export: <><path d="M8 2.25v7.5M5 6.75l3 3 3-3" /><path d="M13.75 10v.75a3 3 0 0 1-3 3h-5.5a3 3 0 0 1-3-3V10" /></>,
  upload: <><path d="M8 9.75v-7.5M5 5.25l3-3 3 3" /><path d="M13.75 10v.75a3 3 0 0 1-3 3h-5.5a3 3 0 0 1-3-3V10" /></>,
  keys: <><rect x="1.75" y="3.5" width="12.5" height="9" rx="2.5" /><path d="M4.75 6.5h.01M7.25 6.5h.01M9.75 6.5h.01M11.25 6.5h.01M5.5 9.5h5" /></>,
  copy: <><rect x="4.75" y="4.75" width="9.5" height="9.5" rx="2.5" /><path d="M2.2 10.18A2.5 2.5 0 0 1 1.75 8.75v-4.5a2.5 2.5 0 0 1 2.5-2.5h4.5a2.5 2.5 0 0 1 1.43.45" /></>,
  trash: <><path d="M2.25 4.25h11.5M6 4.25V3a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1v1.25" /><path d="m3.5 4.25.6 8a2 2 0 0 0 2 1.75h3.8a2 2 0 0 0 2-1.75l.6-8" /></>,
  refresh: <><path d="M13.75 8A5.75 5.75 0 1 1 8 2.25c1.6 0 3.15.65 4.3 1.75l1.45 1.5" /><path d="M13.75 2.5v3h-3" /></>,
  // Chains, lightbox and chat
  forward: <path d="M2.75 8h10.5M9 3.75 13.25 8 9 12.25" />,
  branch: <><circle cx="4" cy="3.75" r="1.5" /><circle cx="4" cy="12.25" r="1.5" /><circle cx="12" cy="6" r="1.5" />
    <path d="M4 5.25v5.5M12 7.5c0 2.5-2 3.25-4.25 3.5L5.5 11.5" /></>,
  expand: <path d="M9.75 2.25h4v4M6.25 13.75h-4v-4M13.75 2.25 9.25 6.75M2.25 13.75l4.5-4.5" />,
  send: <path d="M8 13.25V2.75M3.75 7 8 2.75 12.25 7" />,
  notepad: scaled(<><path d="M8 2v4M12 2v4M16 2v4" /><rect width="16" height="18" x="4" y="4" rx="2" /><path d="M8 10h6M8 14h8M8 18h5" /></>),
  paperclip: scaled(<path d="m16 6-8.414 8.586a2 2 0 0 0 2.829 2.829l8.414-8.586a4 4 0 1 0-5.657-5.657l-8.379 8.551a6 6 0 1 0 8.485 8.485l8.379-8.551" />),
  chat: <path d="M13.75 7.75c0 3-2.6 5.25-5.75 5.25-.9 0-1.75-.17-2.5-.5l-3.25.75.9-2.65A4.97 4.97 0 0 1 2.25 7.75C2.25 4.85 4.85 2.5 8 2.5s5.75 2.35 5.75 5.25Z" />,
  minimize: <path d="M9.75 2.25V6.25h4M14.25 1.75l-4.5 4.5M6.25 13.75V9.75h-4M1.75 14.25l4.5-4.5" />,
  share: <><path d="M8 9.5V2.25M5.25 5 8 2.25 10.75 5" /><path d="M5.25 7.5h-.5a2 2 0 0 0-2 2v2.25a2 2 0 0 0 2 2h6.5a2 2 0 0 0 2-2V9.5a2 2 0 0 0-2-2h-.5" /></>,
  help: <><circle cx="8" cy="8" r="6.25" /><path d="M6.1 6.15a2 2 0 0 1 3.85.7c0 1.3-1.95 1.95-1.95 1.95" /><circle cx="8" cy="11.25" r=".85" {...FILL} /></>,

  // Design panel
  alignLeft: <><path d="M2.5 2v12" /><rect x="5" y="4" width="8.5" height="3" rx="1" /><rect x="5" y="9" width="5" height="3" rx="1" /></>,
  alignCenter: <><path d="M8 2v2M8 7v2M8 12v2" /><rect x="3" y="4" width="10" height="3" rx="1" /><rect x="5" y="9" width="6" height="3" rx="1" /></>,
  alignRight: <><path d="M13.5 2v12" /><rect x="2.5" y="4" width="8.5" height="3" rx="1" /><rect x="6" y="9" width="5" height="3" rx="1" /></>,
  alignTop: <><path d="M2 2.5h12" /><rect x="4" y="5" width="3" height="8.5" rx="1" /><rect x="9" y="5" width="3" height="5" rx="1" /></>,
  alignMiddle: <><path d="M2 8h2M7 8h2M12 8h2" /><rect x="4" y="3" width="3" height="10" rx="1" /><rect x="9" y="5" width="3" height="6" rx="1" /></>,
  alignBottom: <><path d="M2 13.5h12" /><rect x="4" y="2.5" width="3" height="8.5" rx="1" /><rect x="9" y="6" width="3" height="5" rx="1" /></>,
  flipX: <path d="M8 2v1.5M8 6v1.5M8 10v1.5M8 14v0M2 4.5v7l3.5-3.5zM14 4.5v7L10.5 8z" />,
  flipY: <path d="M2 8h1.5M6 8h1.5M10 8h1.5M14 8h0M4.5 2h7L8 5.5zM4.5 14h7L8 10.5z" />,
  rotation: <><path d="M2.25 8A5.75 5.75 0 1 0 8 2.25c-1.6 0-3.15.65-4.3 1.75L2.25 5.5" /><path d="M2.25 2.5v3h3" /></>,
  radius: <path d="M2.75 13.25V8a5.25 5.25 0 0 1 5.25-5.25h5.25" />,
  effect: <><rect x="2.25" y="2.25" width="9" height="9" rx="2.25" /><path d="M13.75 5.5v6.25a2 2 0 0 1-2 2H5.5" /></>,
  opacity: <><circle cx="8" cy="8" r="5.75" /><path d="M8 2.25a5.75 5.75 0 0 1 0 11.5z" {...FILL} /></>,
  stroke: <><rect x="2.25" y="2.25" width="11.5" height="11.5" rx="3" /><rect x="5" y="5" width="6" height="6" rx="1.25" /></>,
  fill: <rect x="2.25" y="2.25" width="11.5" height="11.5" rx="3" {...FILL} />,
  // Checkerboard: transparent background.
  transparent: <><rect x="2.25" y="2.25" width="11.5" height="11.5" rx="3" /><path {...FILL} d="M2.25 5.25a3 3 0 0 1 3-3H8V8H2.25zM8 8h5.75v2.75a3 3 0 0 1-3 3H8z" /></>,
  pause: scaled(<><rect x="14" y="4" width="4" height="16" rx="1" /><rect x="6" y="4" width="4" height="16" rx="1" /></>),
  pin: scaled(<><path d="M12 17v5" /><path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V7a1 1 0 0 1 1-1 2 2 0 0 0 0-4H8a2 2 0 0 0 0 4 1 1 0 0 1 1 1z" /></>),
  // Lucide „history“: a clock with a counter-clockwise arrow.
  history: scaled(<><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l4 2" /></>),
  images: scaled(<><path d="M18 22H4a2 2 0 0 1-2-2V6" /><path d="m22 13-1.3-1.3a2.41 2.41 0 0 0-3.4 0L11 18" /><circle cx="12" cy="8" r="2" /><rect width="16" height="16" x="6" y="2" rx="2" /></>),
  scissors: scaled(<><circle cx="6" cy="6" r="3" /><path d="M8.12 8.12 12 12M20 4 8.12 15.88M14.8 14.8 20 20" /><circle cx="6" cy="18" r="3" /></>),
  // Lucide „brush-cleaning“: broom/brush for tidying an area or the board.
  brush: scaled(<><path d="m16 22-1-4" /><path d="M19 14a1 1 0 0 0 1-1v-1a2 2 0 0 0-2-2h-3a1 1 0 0 1-1-1V4a2 2 0 0 0-4 0v5a1 1 0 0 1-1 1H6a2 2 0 0 0-2 2v1a1 1 0 0 0 1 1" /><path d="M19 14H5l-1.973 6.767A1 1 0 0 0 4 22h16a1 1 0 0 0 .973-1.233z" /><path d="m8 22 1-4" /></>),
  'text-left': <path d="M2.75 4h10.5M2.75 8h6.5M2.75 12h8.5" />,
  'text-center': <path d="M2.75 4h10.5M4.75 8h6.5M3.75 12h8.5" />,
  'text-right': <path d="M2.75 4h10.5M6.75 8h6.5M4.75 12h8.5" />,
  // Lucide „sliders-horizontal“: compact options popover trigger.
  sliders: <><path d="M2.25 4.25h4.25M9.5 4.25h4.25M2.25 8h7.25M12.5 8h1.25M2.25 11.75h2.25M7.5 11.75h6.25" /><circle cx="8" cy="4.25" r="1.5" /><circle cx="11" cy="8" r="1.5" /><circle cx="6" cy="11.75" r="1.5" /></>,
  pipette: <><path d="m8.5 5 2.5 2.5" /><path d="M9.75 3.75 11 2.5a1.77 1.77 0 0 1 2.5 2.5l-1.25 1.25" /><path d="M10.25 6.25 4.5 12H3v-1.5l5.75-5.75" /></>,
} satisfies Record<string, ReactNode>

export type IconName = keyof typeof icons

export function Icon({ name, size = 16, className }: { name: IconName; size?: number; className?: string }) {
  return <svg aria-hidden="true" focusable="false" width={size} height={size} viewBox="0 0 16 16" fill="none"
    stroke="currentColor" strokeWidth="1.25" strokeLinecap="round" strokeLinejoin="round" className={className}>
    {icons[name]}
  </svg>
}

export function IconButton({ icon, label, active, onClick, disabled, size, className, shortcut }: {
  icon: IconName; label: string; active?: boolean; onClick: () => void; disabled?: boolean; size?: number
  className?: string; shortcut?: string
}) {
  return <button type="button" className={`slate-icon-button ${className ?? ''}`} aria-label={label}
    data-tooltip={shortcut ? `${label}  ${shortcut}` : label}
    aria-pressed={active} disabled={disabled} onClick={onClick}><Icon name={icon} size={size} /></button>
}

export function MenuButton({ icon, children, shortcut, onClick, checked, disabled, danger }: {
  icon?: IconName; children: ReactNode; shortcut?: string; onClick: () => void; checked?: boolean; disabled?: boolean
  danger?: boolean
}) {
  return <button type="button" className="slate-menu-item" onClick={onClick} disabled={disabled} data-danger={danger || undefined}
    aria-pressed={checked === undefined ? undefined : checked} role="menuitem">
    <span className="slate-menu-check">{checked && <Icon name="check" size={14} />}</span>
    {icon && <Icon name={icon} />}
    <span className="slate-menu-label">{children}</span>
    {shortcut && <kbd>{shortcut}</kbd>}
  </button>
}
