"use client";

export function AuroraBackdrop() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#060913]">
      {/* Top atmospheric Aura Borealis band (subtle & architectural) */}
      <div
        className="absolute -top-40 left-1/2 h-[420px] w-[1100px] -translate-x-1/2 rounded-full blur-[130px] opacity-40"
        style={{
          background:
            "radial-gradient(ellipse at 35% 50%, rgba(20,184,166,0.36) 0%, rgba(14,165,233,0.22) 45%, rgba(124,58,237,0.18) 72%, rgba(6,9,19,0) 100%)",
        }}
      />
      <div
        className="absolute top-0 right-0 left-0 h-px aura-horizon-line opacity-60"
      />
    </div>
  );
}
