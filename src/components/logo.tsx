/** Kashflow mark: a "K" whose upper arm becomes a rising flow arrow. */
export function LogoMark({ size = 30 }: { size?: number }) {
  // Every instance defines the same gradient, so a shared id is safe.
  const id = 'kashflow-logo-gradient';
  return (
    <svg
      className="logo-mark"
      width={size}
      height={size}
      viewBox="0 0 32 32"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#23885f" />
          <stop offset="1" stopColor="#0f4a34" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="9" fill={`url(#${id})`} />
      <g fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M10.5 8.5v15" stroke="#fff" strokeWidth="3.2" />
        <path d="M11.2 17.3 21.4 9.6" stroke="#fff" strokeWidth="3.2" />
        <path d="M16.9 9.2h4.9v4.9" stroke="#fff" strokeWidth="2.6" />
        <path d="m14.9 15.4 7.1 8.1" stroke="#9fe0b8" strokeWidth="3.2" />
      </g>
    </svg>
  );
}
export function Logo({ size = 30 }: { size?: number }) {
  return (
    <span className="logo">
      <LogoMark size={size} />
      <span className="logo-word">Kashflow</span>
    </span>
  );
}
