interface BrandLogoProps {
  size?: number;
  className?: string;
}

export function BrandLogo({ size = 40, className = '' }: BrandLogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect
        x="4"
        y="4"
        width="120"
        height="120"
        rx="30"
        fill="#08090A"
        stroke="rgba(255,255,255,0.14)"
        strokeWidth="2.5"
      />
      <path d="M44 37V91" stroke="#2CE584" strokeWidth="11" strokeLinecap="round" />
      <path d="M49 66L82 37" stroke="#2CE584" strokeWidth="10.5" strokeLinecap="round" />
      <path d="M58 60L83 91" stroke="#2CE584" strokeWidth="10.5" strokeLinecap="round" />
      <circle cx="86" cy="63" r="5.5" fill="#6EF7AD" />
    </svg>
  );
}
