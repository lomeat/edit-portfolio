export function SoundIcon({ muted }: { muted: boolean }) {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
    <path d="M11 4 5.5 8H2v8h3.5L11 20V4Z" fill="currentColor" stroke="none" />
    {muted ? <path d="m16 9 6 6m0-6-6 6" /> : <>
      <path d="M15 8a6 6 0 0 1 0 8" />
      <path d="M18 5a10 10 0 0 1 0 14" />
    </>}
  </svg>;
}
