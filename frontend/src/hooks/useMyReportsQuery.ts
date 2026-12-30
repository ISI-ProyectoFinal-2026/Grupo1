import { useInfiniteQuery } from '@tanstack/react-query'
import { listMyReports } from '@/services/reports.service'

// bajo el prefijo ['reports']: editar o eliminar ya lo invalida
export const myReportsQueryKey = ['reports', 'mine'] as const

export function useMyReportsQuery() {
  return useInfiniteQuery({
    queryKey: myReportsQueryKey,
    queryFn: ({ pageParam }) => listMyReports(pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    select: (data) => data.pages.flatMap((page) => page.items),
  })
}
