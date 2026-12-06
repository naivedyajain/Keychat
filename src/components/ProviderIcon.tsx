import type { KeyProviderId } from '../types';

export function KeyChatLogoMark({ size = 32 }: { size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-xl bg-[#4338CA] text-white shadow-xs"
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg
        width={Math.round(size * 0.56)}
        height={Math.round(size * 0.56)}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle cx="8" cy="12" r="4" />
        <path d="M12 12h9" />
        <path d="M18 12v3" />
        <path d="M21 12v2" />
      </svg>
    </span>
  );
}

export function ProviderIcon({
  providerId,
  size = 18,
  className = '',
}: {
  providerId: KeyProviderId;
  size?: number;
  className?: string;
}) {
  switch (providerId) {
    case 'anthropic':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          className={className}
          aria-hidden="true"
        >
          <path
            d="M14.8 5h2.7l4.3 14h-2.8l-4.2-14ZM6.5 5h2.9l4.4 14h-2.8l-.9-3.1H5.8L4.9 19H2.2L6.5 5Zm2.8 8.6L8 9.1l-1.4 4.5h2.7Z"
            fill="currentColor"
          />
        </svg>
      );
    case 'openai':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="3.2" />
          <path d="M12 3.5a4.5 4.5 0 0 1 4.2 2.9l2.4 1.4a4.5 4.5 0 0 1 .4 7.5l-1.5 2.6a4.5 4.5 0 0 1-7.4.6l-2.7-1.5a4.5 4.5 0 0 1-.4-7.5l1.5-2.6A4.5 4.5 0 0 1 12 3.5Z" />
        </svg>
      );
    case 'gemini':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="currentColor"
          className={className}
          aria-hidden="true"
        >
          <path d="M12 2.5c1.1 5.1 4.4 8.4 9.5 9.5-5.1 1.1-8.4 4.4-9.5 9.5-1.1-5.1-4.4-8.4-9.5-9.5 5.1-1.1 8.4-4.4 9.5-9.5Z" />
        </svg>
      );
    case 'xai':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="currentColor"
          className={className}
          aria-hidden="true"
        >
          <path d="M4.2 4h3.5l5 6.9L17.9 4h2.5l-6.4 8.5L20.5 20h-3.6l-5.3-7.3L5.9 20H3.4l6.8-8.9L4.2 4Z" />
        </svg>
      );
    case 'tavily':
      return (
        <svg
          width={size}
          height={size}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={className}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M3.6 9h16.8M3.6 15h16.8" />
          <path d="M12 3a13.5 13.5 0 0 1 0 18 13.5 13.5 0 0 1 0-18Z" />
        </svg>
      );
  }
}
