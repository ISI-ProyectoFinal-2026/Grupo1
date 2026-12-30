import { api } from "./api";
import type {
  ReportDTO,
  InactivityWarningDTO,
  CreateReportInput,
  UpdateReportInput,
  ListReportsQuery,
  MatchDTO,
  MatchDecisionDTO,
  SimilarReportDTO,
  SimilarReportsQuery,
} from "@/types/report.types";
import type { CursorPage } from "@/types/pagination.types";

// más nuevos primero; el cursor pide la página siguiente (#339)
export async function listReports(filters?: ListReportsQuery, cursor?: string): Promise<CursorPage<ReportDTO>> {
  const { data } = await api.get<CursorPage<ReportDTO>>("/reports", {
    params: cursor ? { ...filters, cursor } : filters,
  });
  return data;
}

// reportes propios en cualquier estado (#225)
export async function listMyReports(cursor?: string): Promise<CursorPage<ReportDTO>> {
  const { data } = await api.get<CursorPage<ReportDTO>>("/reports/mine", {
    params: cursor ? { cursor } : undefined,
  });
  return data;
}

export async function getReport(id: number): Promise<ReportDTO> {
  const { data } = await api.get<ReportDTO>(`/reports/${id}`);
  return data;
}

export async function createReport(input: CreateReportInput): Promise<ReportDTO> {
  const { data } = await api.post<ReportDTO>("/reports", input);
  return data;
}

export async function updateReport(id: number, input: UpdateReportInput): Promise<ReportDTO> {
  const { data } = await api.put<ReportDTO>(`/reports/${id}`, input);
  return data;
}

export async function deleteReport(id: number): Promise<void> {
  await api.delete(`/reports/${id}`);
}

export async function closeReport(id: number): Promise<ReportDTO> {
  const { data } = await api.post<ReportDTO>(`/reports/${id}/close`);
  return data;
}

export async function keepReportActive(id: number): Promise<ReportDTO> {
  const { data } = await api.post<ReportDTO>(`/reports/${id}/keep-active`);
  return data;
}

export async function getInactivityWarning(id: number): Promise<InactivityWarningDTO> {
  const { data } = await api.get<InactivityWarningDTO>(`/reports/${id}/inactivity-warning`);
  return data;
}

export async function getMatches(id: number): Promise<MatchDTO[]> {
  const { data } = await api.get<MatchDTO[]>(`/reports/${id}/matches`);
  return data;
}

export async function confirmMatch(reportId: number, matchId: number): Promise<MatchDecisionDTO> {
  const { data } = await api.post<MatchDecisionDTO>(`/reports/${reportId}/matches/${matchId}/confirm`);
  return data;
}

export async function rejectMatch(reportId: number, matchId: number): Promise<MatchDecisionDTO> {
  const { data } = await api.post<MatchDecisionDTO>(`/reports/${reportId}/matches/${matchId}/reject`);
  return data;
}

export async function getFlyer(id: number): Promise<{ flyerUrl: string }> {
  const { data } = await api.get<{ flyerUrl: string }>(`/reports/${id}/flyer`);
  return data;
}

export async function uploadCustomFlyer(id: number, flyerUrl: string): Promise<ReportDTO> {
  const { data } = await api.put<ReportDTO>(`/reports/${id}/flyer/custom`, { flyerUrl });
  return data;
}

export async function findSimilarReports(input: SimilarReportsQuery): Promise<SimilarReportDTO[]> {
  const { data } = await api.post<SimilarReportDTO[]>("/reports/similar", input);
  return data;
}
