export default function AdminLoading() {
  return (
    <div className="admin-app admin-loading" aria-label="Loading admin page" aria-busy="true">
      <aside className="admin-sidebar" aria-hidden="true">
        <div className="admin-loading-brand" />
        <div className="admin-loading-nav">
          {Array.from({ length: 7 }, (_, index) => <div className="admin-loading-bar" key={index} />)}
        </div>
      </aside>
      <main className="admin-main">
        <div className="admin-content">
          <div className="admin-loading-title" />
          <div className="admin-loading-description" />
          <div className="admin-loading-panel" />
          <span className="sr-only">Loading admin page…</span>
        </div>
      </main>
    </div>
  );
}
