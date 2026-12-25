export function Notices({ done, error }: { done?: string; error?: string }) {
  return (
    <>
      {done && <p role="status" className="notice">{done}</p>}
      {error && <p role="alert" className="error">{error}</p>}
    </>
  );
}
