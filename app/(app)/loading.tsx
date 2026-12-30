export default function Loading() {
  return (
    <div role="status" className="animate-pulse">
      <span className="sr-only">Loading…</span>
      <div className="mb-6 h-8 w-40 rounded-lg bg-raised" />
      <div className="card mb-4 h-28" />
      <div className="card h-80" />
    </div>
  );
}
