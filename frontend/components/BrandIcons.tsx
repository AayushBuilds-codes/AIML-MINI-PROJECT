import React from "react";

export function DevSecOpsLogo({ className = "h-8 w-8" }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect width="36" height="36" rx="8" fill="#1D4ED8" />
      <path
        d="M18 6.5L8.5 10.5V17.5C8.5 23.2 12.55 28.4 18 29.8C23.45 28.4 27.5 23.2 27.5 17.5V10.5L18 6.5Z"
        stroke="#FFFFFF"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <path
        d="M14.5 18L17 20.5L22 15.5"
        stroke="#FFFFFF"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function VsCodeIcon({ className = "h-3.5 w-3.5" }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M17.5 2.2L9.2 9.8 4.4 6.2 2.5 7.2v9.6l1.9 1 4.8-3.6 8.3 7.6 4-1.7V3.9l-4-1.7zM17.5 7.1v9.8L12 12l5.5-4.9z"
        fill="#007ACC"
      />
    </svg>
  );
}
