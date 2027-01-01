export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <>
      <p role="alert">{message}</p>
      <button type="button" data-testid="load-retry" onClick={onRetry}>
        Thử lại
      </button>
    </>
  );
}
