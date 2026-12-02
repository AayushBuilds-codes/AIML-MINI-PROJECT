import React from "react";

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
