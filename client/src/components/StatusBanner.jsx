export default function StatusBanner({ status, error, onRetry }) {
  if (status === "loading") {
    return (
      <div className="banner banner-loading" role="status" aria-live="polite">
        <span className="spinner" aria-hidden="true" />
        <span>Reading your notes and building the study set… this can take up to ~20s.</span>
      </div>
    );
  }

  if (status === "error" && error) {
    return (
      <div className="banner banner-error" role="alert">
        <span className="banner-icon" aria-hidden="true">⚠</span>
        <div className="banner-body">
          <p>{error.message}</p>
          {error.retryable && (
            <button type="button" className="btn btn-sm" onClick={onRetry}>
              Try again
            </button>
          )}
        </div>
      </div>
    );
  }

  return null;
}
