import Button from "@/components/ui/Button";
import ErrorMessage from "@/components/ui/ErrorMessage";

interface LoadMoreReportsProps {
  hasMore: boolean;
  isLoading: boolean;
  hasError: boolean;
  onLoadMore: () => void;
}

// pide la página siguiente de un listado de reportes (#339)
export default function LoadMoreReports({ hasMore, isLoading, hasError, onLoadMore }: LoadMoreReportsProps) {
  if (!hasMore) return null;
  return (
    <div className="mt-6 flex flex-col items-center gap-3">
      {hasError && <ErrorMessage message="No se pudieron cargar más reportes. Intentá de nuevo." />}
      <Button variant="secondary" isLoading={isLoading} onClick={onLoadMore}>
        {isLoading ? "Cargando…" : "Cargar más"}
      </Button>
    </div>
  );
}
