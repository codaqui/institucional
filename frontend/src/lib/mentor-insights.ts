import type { MentorInsights } from "../data/mentors";

// O snapshot público expõe noShowRate = noShow / (completed + noShow), sem o
// contador bruto de ausências — logo noShow > 0 ⟺ noShowRate > 0. Sem sessões
// concluídas e sem ausências não há base de cálculo: retorna null em vez de
// exibir um comparecimento inventado.
export function mentorAttendanceRate(insights: MentorInsights): number | null {
  if (insights.completed <= 0 && insights.noShowRate <= 0) return null;
  return (1 - insights.noShowRate) * 100;
}
