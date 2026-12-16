export function AetherMascot({ size = 84 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
    >
      <rect x="8" y="12" width="80" height="72" rx="22" fill="#0F766E" />
      <rect x="14" y="18" width="68" height="60" rx="18" fill="#14B8A6" />
      {/* Friendly eyes */}
      <rect x="33" y="38" width="8" height="14" rx="4" fill="#0B0F17" />
      <rect x="55" y="38" width="8" height="14" rx="4" fill="#0B0F17" />
      <circle cx="36" cy="42" r="2" fill="#FFFFFF" />
      <circle cx="58" cy="42" r="2" fill="#FFFFFF" />
      {/* Smile */}
      <path
        d="M41 58C43.5 61 52.5 61 55 58"
        stroke="#0B0F17"
        strokeWidth="3.2"
        strokeLinecap="round"
      />
      {/* Distributed Sparkle Node */}
      <circle cx="76" cy="20" r="9" fill="#0F172A" />
      <path
        d="M76 14V26M70 20H82"
        stroke="#2DD4BF"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
    </svg>
  );
}
