import React, { useId } from 'react';

interface AgentLogoProps {
  size?: number;
  className?: string;
}

export function AgentLogo({ size = 22, className = '' }: AgentLogoProps) {
  const uid = useId();
  const clipId = `agent-logo-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <clipPath id={clipId}>
          <rect x="2" y="2" width="24" height="24" rx="5" />
        </clipPath>
      </defs>
      <rect
        x="2"
        y="2"
        width="24"
        height="24"
        rx="5"
        fill="#111114"
        stroke="#27272a"
        strokeWidth="1.25"
      />
      <g clipPath={`url(#${clipId})`}>
        <path
          d="M14.8 9.5H11.5C10.1 9.5 9 10.6 9 12V16C9 17.4 10.1 18.5 11.5 18.5H17C18.1 18.5 19 17.6 19 16.5V14.2H14.5"
          stroke="#f4f4f5"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="18.8" cy="9.6" r="1.6" fill="#10b981" />
      </g>
    </svg>
  );
}

export default AgentLogo;
