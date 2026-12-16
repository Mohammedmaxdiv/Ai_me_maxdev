import type { LocalModelFamily, ProviderId } from '@/src/types';

export function AetherLogoMark({ size = 28, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="aether-mark-bg" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0F766E" />
          <stop offset="55%" stopColor="#0D9488" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="56" height="56" rx="16" fill="url(#aether-mark-bg)" />
      <path
        d="M32 14L47 45H39.5L36.3 38H27.7L24.5 45H17L32 14ZM32 23.8L29.5 32.2H34.5L32 23.8Z"
        fill="#FFFFFF"
      />
      <circle cx="32" cy="14" r="3.2" fill="#5EEAD4" />
      <circle cx="18.5" cy="44.5" r="2.8" fill="#99F6E4" />
      <circle cx="45.5" cy="44.5" r="2.8" fill="#99F6E4" />
    </svg>
  );
}

export function HuggingFaceLogo({ size = 24, className = '' }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      fill="none"
      className={`shrink-0 ${className}`}
      aria-hidden="true"
    >
      <circle cx="20" cy="20" r="17" fill="#FFCA28" stroke="#D97706" strokeWidth="1.6" />
      <circle cx="14.2" cy="16" r="2.1" fill="#1E293B" />
      <circle cx="25.8" cy="16" r="2.1" fill="#1E293B" />
      <path
        d="M14 22.5C15.4 25.4 17.5 26.8 20 26.8C22.5 26.8 24.6 25.4 26 22.5"
        stroke="#1E293B"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path
        d="M9.5 23.5C11.5 23.5 13 25 13 27.5M30.5 23.5C28.5 23.5 27 25 27 27.5"
        stroke="#B45309"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="10.2" cy="19.8" r="2" fill="#FB923C" fillOpacity="0.65" />
      <circle cx="29.8" cy="19.8" r="2" fill="#FB923C" fillOpacity="0.65" />
    </svg>
  );
}

export function ModelFamilyLogo({
  family,
  size = 26,
}: {
  family: LocalModelFamily | string;
  size?: number;
}) {
  if (family === 'Gemma') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" className="shrink-0" aria-hidden="true">
        <rect x="2" y="2" width="32" height="32" rx="10" fill="#EFF6FF" stroke="#BFDBFE" />
        <path d="M18 7L27 15.5L18 29L9 15.5L18 7Z" fill="#2563EB" />
        <path d="M18 7L27 15.5H18V7Z" fill="#60A5FA" />
        <path d="M18 15.5H27L18 29V15.5Z" fill="#1D4ED8" />
      </svg>
    );
  }
  if (family === 'Qwen3.5') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" className="shrink-0" aria-hidden="true">
        <rect x="2" y="2" width="32" height="32" rx="10" fill="#F5F3FF" stroke="#DDD6FE" />
        <polygon points="18,7 27.5,12.5 27.5,23.5 18,29 8.5,23.5 8.5,12.5" fill="#7C3AED" />
        <path
          d="M18 11.5L19.9 16.1L24.5 18L19.9 19.9L18 24.5L16.1 19.9L11.5 18L16.1 16.1L18 11.5Z"
          fill="#FFFFFF"
        />
      </svg>
    );
  }
  if (family === 'LFM2.5') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" className="shrink-0" aria-hidden="true">
        <rect x="2" y="2" width="32" height="32" rx="10" fill="#ECFEFF" stroke="#A5F3FC" />
        <path
          d="M9 19.5C11.5 13 15 13 18 18C21 23 24.5 23 27 16.5"
          stroke="#0891B2"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
        <circle cx="11.5" cy="12" r="2.2" fill="#06B6D4" />
        <circle cx="24.5" cy="24" r="2.2" fill="#0D9488" />
      </svg>
    );
  }
  if (family === 'Llama') {
    return (
      <svg width={size} height={size} viewBox="0 0 36 36" fill="none" className="shrink-0" aria-hidden="true">
        <rect x="2" y="2" width="32" height="32" rx="10" fill="#FFFBEB" stroke="#FDE68A" />
        <path
          d="M11 22C11 16.5 13.8 13.5 16.5 16C18.2 17.6 19.2 21 21 21C23.5 21 25 18.8 25 16.5C25 14 23 12.2 20.8 12.2C18.6 12.2 17.5 14 16 17.2C14.8 19.8 13.5 22 11 22Z"
          stroke="#D97706"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="23.5" cy="24.5" r="2" fill="#F59E0B" />
      </svg>
    );
  }
  // Local GGUF Device Chip Logo
  return (
    <svg width={size} height={size} viewBox="0 0 36 36" fill="none" className="shrink-0" aria-hidden="true">
      <rect x="2" y="2" width="32" height="32" rx="10" fill="#F0FDFA" stroke="#99F6E4" />
      <rect x="11" y="11" width="14" height="14" rx="3.5" fill="#0F766E" />
      <rect x="14.5" y="14.5" width="7" height="7" rx="1.5" fill="#CCFBF1" />
      <path
        d="M15 7.5V11M21 7.5V11M15 25V28.5M21 25V28.5M7.5 15H11M7.5 21H11M25 15H28.5M25 21H28.5"
        stroke="#0D9488"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function ProviderLogo({ providerId, size = 20 }: { providerId: ProviderId; size?: number }) {
  if (providerId === 'gemini') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
        <defs>
          <linearGradient id="gem-star" x1="3" y1="3" x2="21" y2="21" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#3B82F6" />
            <stop offset="100%" stopColor="#0D9488" />
          </linearGradient>
        </defs>
        <path
          d="M12 2C12.8 7.6 16.4 11.2 22 12C16.4 12.8 12.8 16.4 12 22C11.2 16.4 7.6 12.8 2 12C7.6 11.2 11.2 7.6 12 2Z"
          fill="url(#gem-star)"
        />
      </svg>
    );
  }
  if (providerId === 'grok') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" className="shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="9.5" stroke="#334155" strokeWidth="2" />
        <path d="M7.5 16.5L16.5 7.5" stroke="#0F172A" strokeWidth="2.2" strokeLinecap="round" />
        <path d="M9.5 8.5L15.5 14.5" stroke="#64748B" strokeWidth="1.8" strokeLinecap="round" />
      </svg>
    );
  }
  return <ModelFamilyLogo family="Local" size={size} />;
}
