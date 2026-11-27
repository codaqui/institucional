// Tipos e helpers da consulta administrativa de designations
// (GET /designations — escopo admin, mesmo da revogação). Usados pelo
// DesignationsAdminDialog e pelos fluxos de substituição de responsável.

import type { Designation, TargetType } from "./use-designations";

export type DesignationStatus = "pending" | "active" | "ended" | "removed";

export interface AdminDesignation {
  id: string;
  memberId: string;
  memberHandle: string | null;
  memberName: string | null;
  targetType: TargetType;
  targetId: string | null;
  targetKey: string | null;
  designation: Designation;
  status: DesignationStatus;
  appointedById: string;
  confirmedById: string | null;
  confirmedAt: string | null;
  endedAt: string | null;
  createdAt: string;
}

export interface DesignationsFilter {
  memberId?: string;
  targetType?: TargetType;
  targetId?: string;
  designation?: Designation;
  status?: DesignationStatus | "";
}

export const ADMIN_DESIGNATIONS_PAGE_SIZE = 20;

/** Caminho da consulta administrativa — path-only (authFetch prefixa a URL). */
export function buildDesignationsQuery(
  filter: DesignationsFilter,
  page: number,
): string {
  const params = new URLSearchParams({
    page: String(page),
    limit: String(ADMIN_DESIGNATIONS_PAGE_SIZE),
  });
  if (filter.memberId) params.set("memberId", filter.memberId);
  if (filter.targetType) params.set("targetType", filter.targetType);
  if (filter.targetId) params.set("targetId", filter.targetId);
  if (filter.designation) params.set("designation", filter.designation);
  if (filter.status) params.set("status", filter.status);
  return `/designations?${params.toString()}`;
}
