export default function Loading() {
  return (
    <div role="status" className="animate-pulse">
      <span className="sr-only">Loading…</span>
      <div className="mb-6 h-8 w-40 rounded-md bg-raised" />
      <div className="card mb-6 h-80" />
      {[0, 1, 2].map((i) => (
        <div key={i} className="flex h-16 items-center gap-3 border-b"><div className="h-4 w-48 rounded bg-raised" /></div>
      ))}
    </div>
  );
}
