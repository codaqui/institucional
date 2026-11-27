/**
 * Diálogo administrativo de designations — listagem paginada (por membro ou
 * por alvo) com revogação confirmada via ModalConfirm. Reutilizado no hub de
 * membros (/admin) e nas páginas de Diretorias e Comunidades. A autorização
 * efetiva é do backend (escopo admin, o mesmo da revogação); o diálogo trata
 * 404 (vínculo já removido por outro admin) e 409 (conflito) sem quebrar.
 */
import { useCallback, useEffect, useState } from "react";
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  MenuItem,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from "@mui/material";
import { useAuth } from "../../../../lib/use-auth";
import {
  extractErrorMessage,
  parseAuthJson,
} from "../../../../lib/auth-fetch-helpers";
import {
  rangeLabel,
  type PaginatedResponse,
} from "../../../../lib/pagination";
import { formatDesignationLabel } from "../../../../lib/use-designations";
import {
  ADMIN_DESIGNATIONS_PAGE_SIZE,
  buildDesignationsQuery,
  type AdminDesignation,
  type DesignationStatus,
} from "../../../../lib/admin-designations";
import PaginationControls from "../../ui/PaginationControls";
import ModalConfirm from "../ui/ModalConfirm";

const STATUS_LABEL: Record<DesignationStatus, string> = {
  active: "Ativa",
  pending: "Pendente",
  ended: "Encerrada",
  removed: "Removida",
};

const STATUS_COLOR: Record<
  DesignationStatus,
  "success" | "warning" | "default" | "error"
> = {
  active: "success",
  pending: "warning",
  ended: "default",
  removed: "error",
};

const STATUS_OPTIONS: Array<{ value: DesignationStatus | ""; label: string }> = [
  { value: "active", label: "Somente ativas" },
  { value: "", label: "Todas" },
  { value: "pending", label: "Pendentes" },
  { value: "ended", label: "Encerradas" },
  { value: "removed", label: "Removidas" },
];

interface DesignationsAdminDialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  memberId?: string;
  targetType?: AdminDesignation["targetType"];
  targetId?: string;
  /** Chamado após uma revogação concluída (ou um 404 recuperado). */
  onChanged?: () => void;
}

export default function DesignationsAdminDialog({
  open,
  onClose,
  title,
  memberId,
  targetType,
  targetId,
  onChanged,
}: DesignationsAdminDialogProps): React.JSX.Element {
  const { authFetch } = useAuth();

  const [rows, setRows] = useState<AdminDesignation[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<DesignationStatus | "">(
    "active",
  );
  const [loading, setLoading] = useState(false);
  const [listError, setListError] = useState("");
  const [notice, setNotice] = useState<{
    severity: "success" | "info";
    message: string;
  } | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<AdminDesignation | null>(
    null,
  );
  const [revokeLoading, setRevokeLoading] = useState(false);
  const [revokeError, setRevokeError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setListError("");
    try {
      const res = await authFetch(
        buildDesignationsQuery(
          { memberId, targetType, targetId, status: statusFilter },
          page,
        ),
      );
      const result = await parseAuthJson<PaginatedResponse<AdminDesignation>>(
        res,
        setListError,
      );
      if (!result) return;
      setRows(Array.isArray(result.data) ? result.data : []);
      setTotal(result.total ?? 0);
      setTotalPages(result.totalPages ?? 0);
    } catch {
      setListError("Não foi possível carregar as designations.");
    } finally {
      setLoading(false);
    }
  }, [authFetch, memberId, targetType, targetId, statusFilter, page]);

  useEffect(() => {
    if (!open) return;
    setPage(1);
    setStatusFilter("active");
    setNotice(null);
    setRevokeTarget(null);
    setRevokeError("");
  }, [open, memberId, targetId, targetType]);

  useEffect(() => {
    if (!open) return;
    void load();
  }, [open, load]);

  const confirmRevoke = async () => {
    if (!revokeTarget) return;
    setRevokeLoading(true);
    setRevokeError("");
    try {
      const res = await authFetch(`/designations/${revokeTarget.id}/revoke`, {
        method: "POST",
      });
      if (res.status === 404) {
        setNotice({
          severity: "info",
          message:
            "Esta designation já foi removida por outro administrador. A listagem foi atualizada.",
        });
      } else if (!res.ok) {
        setRevokeError(
          await extractErrorMessage(
            res,
            "Não foi possível revogar a designation.",
          ),
        );
        return;
      } else {
        setNotice({
          severity: "success",
          message:
            "Designation revogada. As roles derivadas foram recalculadas.",
        });
      }
      setRevokeTarget(null);
      await load();
      onChanged?.();
    } catch {
      setRevokeError(
        "Falha de rede ao revogar a designation. Verifique sua conexão e tente novamente.",
      );
    } finally {
      setRevokeLoading(false);
    }
  };

  return (
    <>
      <Dialog
        open={open}
        onClose={() => !revokeLoading && onClose()}
        fullWidth
        maxWidth="md"
      >
        <DialogTitle sx={{ fontWeight: 700 }}>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 1 }}>
            <TextField
              label="Status"
              select
              size="small"
              sx={{ maxWidth: 220 }}
              value={statusFilter}
              onChange={(event) => {
                setPage(1);
                setStatusFilter(
                  event.target.value as DesignationStatus | "",
                );
              }}
            >
              {STATUS_OPTIONS.map((option) => (
                <MenuItem key={option.label} value={option.value}>
                  {option.label}
                </MenuItem>
              ))}
            </TextField>

            {notice && (
              <Alert
                severity={notice.severity}
                onClose={() => setNotice(null)}
              >
                {notice.message}
              </Alert>
            )}
            {listError && <Alert severity="error">{listError}</Alert>}

            {loading ? (
              <Box sx={{ display: "flex", justifyContent: "center", py: 4 }}>
                <CircularProgress size={28} />
              </Box>
            ) : rows.length === 0 ? (
              <Typography
                color="text.secondary"
                sx={{ textAlign: "center", py: 4 }}
              >
                Nenhuma designation encontrada para o filtro atual.
              </Typography>
            ) : (
              <>
                <Table size="small" aria-label="Designations listadas">
                  <TableHead>
                    <TableRow>
                      <TableCell>Função</TableCell>
                      <TableCell>Membro</TableCell>
                      <TableCell>Status</TableCell>
                      <TableCell>Concedida em</TableCell>
                      <TableCell align="right">Ações</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {rows.map((designation) => (
                      <TableRow key={designation.id}>
                        <TableCell>
                          <Typography variant="body2" sx={{ fontWeight: 600 }}>
                            {formatDesignationLabel(designation)}
                          </Typography>
                        </TableCell>
                        <TableCell>
                          <Typography variant="body2">
                            @{designation.memberHandle ?? designation.memberId}
                          </Typography>
                          {designation.memberName && (
                            <Typography variant="caption" color="text.secondary">
                              {designation.memberName}
                            </Typography>
                          )}
                        </TableCell>
                        <TableCell>
                          <Chip
                            label={STATUS_LABEL[designation.status]}
                            color={STATUS_COLOR[designation.status]}
                            size="small"
                            variant="outlined"
                          />
                        </TableCell>
                        <TableCell>
                          <Typography variant="caption" color="text.secondary">
                            {new Date(designation.createdAt).toLocaleDateString(
                              "pt-BR",
                            )}
                          </Typography>
                        </TableCell>
                        <TableCell align="right">
                          {designation.status === "active" && (
                            <Button
                              size="small"
                              color="error"
                              onClick={() => {
                                setRevokeError("");
                                setRevokeTarget(designation);
                              }}
                            >
                              Revogar
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ textAlign: "center" }}
                >
                  {rangeLabel(page, ADMIN_DESIGNATIONS_PAGE_SIZE, total)}
                </Typography>
                <Box sx={{ display: "flex", justifyContent: "center" }}>
                  <PaginationControls
                    page={page}
                    totalPages={totalPages}
                    onChange={setPage}
                    itemLabel="designations"
                  />
                </Box>
              </>
            )}
          </Stack>
        </DialogContent>
      </Dialog>

      <ModalConfirm
        open={revokeTarget !== null}
        onClose={() => !revokeLoading && setRevokeTarget(null)}
        title="Revogar designation?"
        description={
          revokeTarget && (
            <Typography variant="body2" color="text.secondary">
              {formatDesignationLabel(revokeTarget)} — @
              {revokeTarget.memberHandle ?? revokeTarget.memberId}. O membro
              perde o vínculo imediatamente e as roles derivadas são
              recalculadas.
            </Typography>
          )
        }
        variant="error"
        confirmLabel="Revogar"
        loading={revokeLoading}
        error={revokeError}
        onConfirm={() => void confirmRevoke()}
      />
    </>
  );
}
