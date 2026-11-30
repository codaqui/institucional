/**
 * Port de `src/pages/admin/index.tsx` (Docusaurus) — hub do painel admin:
 * listagem de membros (GET /admin/members), edição de dados (PATCH),
 * gestão de roles (PATCH com confirmação) e ativação/desativação (PATCH).
 * Finance analyzers não-admin veem apenas os atalhos dos módulos financeiros.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import MuiIslandProvider from "../../MuiIslandProvider";
import { useAuth } from "../../../../lib/use-auth";
import {
  parseAuthJson,
  extractErrorMessage,
} from "../../../../lib/auth-fetch-helpers";
import PageContainer from "../ui/PageContainer";
import DataTable from "../ui/DataTable";
import ModalConfirm from "../ui/ModalConfirm";
import AccountDeletionRequests from "./AccountDeletionRequests";
import DesignationsAdminDialog from "../designations/DesignationsAdminDialog";
import Alert from "@mui/material/Alert";
import Avatar from "@mui/material/Avatar";
import Box from "@mui/material/Box";
import Button from "@mui/material/Button";
import Card from "@mui/material/Card";
import CardActionArea from "@mui/material/CardActionArea";
import CardContent from "@mui/material/CardContent";
import Checkbox from "@mui/material/Checkbox";
import Chip from "@mui/material/Chip";
import CircularProgress from "@mui/material/CircularProgress";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import Grid from "@mui/material/Grid";
import IconButton from "@mui/material/IconButton";
import ListItemText from "@mui/material/ListItemText";
import MenuItem from "@mui/material/MenuItem";
import Select from "@mui/material/Select";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import ToggleButton from "@mui/material/ToggleButton";
import ToggleButtonGroup from "@mui/material/ToggleButtonGroup";
import Table from "@mui/material/Table";
import TableBody from "@mui/material/TableBody";
import TableCell from "@mui/material/TableCell";
import TableHead from "@mui/material/TableHead";
import TableRow from "@mui/material/TableRow";
import Tooltip from "@mui/material/Tooltip";
import Typography from "@mui/material/Typography";
import AccountBalanceWalletIcon from "@mui/icons-material/AccountBalanceWallet";
import AssignmentIndIcon from "@mui/icons-material/AssignmentInd";
import BusinessIcon from "@mui/icons-material/Business";
import CallReceivedIcon from "@mui/icons-material/CallReceived";
import EditIcon from "@mui/icons-material/Edit";
import EmojiEventsIcon from "@mui/icons-material/EmojiEvents";
import PaymentIcon from "@mui/icons-material/Payment";
import ReceiptLongIcon from "@mui/icons-material/ReceiptLong";
import StorefrontIcon from "@mui/icons-material/Storefront";
import TokenIcon from "@mui/icons-material/Token";

type Role =
  | "membro"
  | "finance-analyzer"
  | "admin"
  | "event_organizer"
  | "event_finance"
  | "event_host"
  | "event_checker";

interface Member {
  id: string;
  name: string;
  githubHandle: string;
  avatarUrl: string;
  roles: string[];
  isActive: boolean;
  joinedAt: string;
}

const ALL_ROLES: Role[] = [
  "membro",
  "finance-analyzer",
  "admin",
  "event_organizer",
  "event_finance",
  "event_host",
  "event_checker",
];
const PAGE_SIZE = 20;

const ROLE_LABEL: Record<Role, string> = {
  membro: "Membro",
  "finance-analyzer": "Finance Analyzer",
  admin: "Admin",
  event_organizer: "Organizador de eventos",
  event_finance: "Financeiro de eventos",
  event_host: "Anfitrião de evento",
  event_checker: "Credenciador",
};

const roleLabel = (role: string): string => ROLE_LABEL[role as Role] ?? role;

const roleChipColor = (role: string): "default" | "secondary" | "primary" => {
  if (role === "admin") return "primary";
  if (role === "finance-analyzer") return "secondary";
  return "default";
};

const activeToggleTooltip = (
  selfDeactivation: boolean,
  isActive: boolean,
): string => {
  if (selfDeactivation) {
    return "Você não pode desativar a própria conta. Peça a outro administrador para realizar essa alteração.";
  }
  return isActive ? "Desativar membro" : "Reativar membro";
};

const financeLinks = [
  { href: "/admin/lancamento", label: "Lançamento direto", description: "Registrar despesa ou receita pontual.", icon: <AccountBalanceWalletIcon color="primary" /> },
  { href: "/admin/lancamento?tab=transferencias", label: "Transferências", description: "Movimentar valores entre contas internas.", icon: <CallReceivedIcon color="primary" /> },
  { href: "/admin/reembolsos", label: "Reembolsos", description: "Aprovar, rejeitar e pagar reembolsos de membros.", icon: <ReceiptLongIcon color="primary" /> },
  { href: "/admin/fornecedores", label: "Fornecedores", description: "Cadastrar fornecedores e acompanhar saldo.", icon: <StorefrontIcon color="primary" /> },
  { href: "/admin/pagamentos", label: "Pagamentos", description: "Registrar pagamentos a fornecedores.", icon: <PaymentIcon color="primary" /> },
  { href: "/admin/recebimentos", label: "Recebimentos", description: "Registrar recebimentos de fornecedores.", icon: <CallReceivedIcon color="primary" /> },
  { href: "/admin/empresas", label: "Empresas PJ", description: "Gerenciar empresas do Clube Codaqui.", icon: <BusinessIcon color="primary" /> },
  { href: "/admin/carteiras", label: "VirtualCoins", description: "Histórico unificado de carteiras SortCoins.", icon: <TokenIcon color="primary" /> },
  { href: "/admin/sorteios", label: "Sorteios", description: "Gestão de sorteios do Clube Codaqui.", icon: <EmojiEventsIcon color="primary" /> },
];

function AdminHubInner(): React.JSX.Element {
  const { ready, isLoggedIn, isAdmin, isFinanceAnalyzer, authFetch, user, refreshUser } =
    useAuth();

  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedRoles, setSelectedRoles] = useState<Role[]>([]);
  const [page, setPage] = useState(1);

  // ── ModalConfirm state ────────────────────────────────────────────────────
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState("");

  // Confirmação de troca de roles
  const [roleTarget, setRoleTarget] = useState<{
    member: Member;
    nextRoles: Role[];
  } | null>(null);
  // Confirmação de toggle ativo/inativo
  const [activeTarget, setActiveTarget] = useState<Member | null>(null);
  // Designations do membro (listagem administrativa + revogação)
  const [designationsTarget, setDesignationsTarget] = useState<Member | null>(
    null,
  );
  // Edição de dados do membro
  const [editTarget, setEditTarget] = useState<Member | null>(null);
  const [editName, setEditName] = useState("");
  const [editBio, setEditBio] = useState("");
  const [editLinkedin, setEditLinkedin] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [editError, setEditError] = useState("");

  const fetchMembers = useCallback(async () => {
    if (!isAdmin) {
      setMembers([]);
      setLoading(false);
      setError("");
      return;
    }
    try {
      const res = await authFetch("/admin/members");
      const data = await parseAuthJson<Member[]>(res, setError);
      if (!data) {
        setLoading(false);
        return;
      }
      setMembers(data);
      setError("");
    } catch {
      setError("Não foi possível carregar os membros.");
    } finally {
      setLoading(false);
    }
  }, [authFetch, isAdmin]);

  useEffect(() => {
    const canAccess = isAdmin || isFinanceAnalyzer;
    if (!ready) return;
    if (!isLoggedIn || !canAccess) {
      window.location.replace("/");
      return;
    }
    fetchMembers();
  }, [ready, isLoggedIn, isAdmin, isFinanceAnalyzer, fetchMembers]);

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleConfirmRole = async () => {
    if (!roleTarget) return;
    setActionLoading(true);
    setActionError("");
    try {
      const res = await authFetch(`/admin/members/${roleTarget.member.id}`, {
        method: "PATCH",
        body: JSON.stringify({ roles: roleTarget.nextRoles }),
      });
      if (!res.ok) {
        setActionError(await extractErrorMessage(res, "Erro ao alterar roles."));
        return;
      }
      setRoleTarget(null);
      fetchMembers();
      void refreshUser();
    } catch {
      setActionError("Erro inesperado.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleConfirmActive = async () => {
    if (!activeTarget) return;
    setActionLoading(true);
    setActionError("");
    try {
      const res = await authFetch(`/admin/members/${activeTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !activeTarget.isActive }),
      });
      if (!res.ok) {
        setActionError(await extractErrorMessage(res, "Erro ao alterar status."));
        return;
      }
      setActiveTarget(null);
      fetchMembers();
      void refreshUser();
    } catch {
      setActionError("Erro inesperado.");
    } finally {
      setActionLoading(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!editTarget) return;
    setEditSaving(true);
    setEditError("");
    try {
      const body: Record<string, string> = {};
      if (editName.trim()) body.name = editName.trim();
      if (editBio.trim()) body.bio = editBio.trim();
      if (editLinkedin.trim()) body.linkedinUrl = editLinkedin.trim();
      const res = await authFetch(`/admin/members/${editTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        setEditError(await extractErrorMessage(res, "Erro ao salvar alterações."));
        return;
      }
      setEditTarget(null);
      fetchMembers();
    } catch {
      setEditError("Erro inesperado.");
    } finally {
      setEditSaving(false);
    }
  };

  // Autopreservação: desativar a própria conta exige outro admin (o backend
  // rejeita com 409); a reativação própria continua disponível para
  // recuperação de acesso.
  const isSelfDeactivation = (member: Member): boolean =>
    member.id === user?.sub && member.isActive;

  const canAccess = isAdmin || isFinanceAnalyzer;
  const filteredMembers = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    return members.filter((member) => {
      const matchesTerm =
        !term ||
        member.name.toLowerCase().includes(term) ||
        member.githubHandle.toLowerCase().includes(term) ||
        member.roles.some((r) => roleLabel(r).toLowerCase().includes(term));
      // every() em `selectedRoles` vazio é true — sem filtro de papel ativo.
      const matchesRoles = selectedRoles.every((r) => member.roles.includes(r));
      return matchesTerm && matchesRoles;
    });
  }, [members, searchTerm, selectedRoles]);
  const totalPages = Math.max(1, Math.ceil(filteredMembers.length / PAGE_SIZE));
  const pagedMembers = filteredMembers.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, selectedRoles]);

  if (!ready || !isLoggedIn || !canAccess) {
    return (
      <Box sx={{ display: "flex", justifyContent: "center", pt: 10 }}>
        <CircularProgress />
      </Box>
    );
  }

  let modalVariant: "error" | "warning" | "info" = "info";
  if (roleTarget?.nextRoles.includes("admin")) {
    modalVariant = "error";
  } else if (roleTarget?.nextRoles.includes("finance-analyzer")) {
    modalVariant = "warning";
  }

  let membersSection: React.JSX.Element;
  if (!isAdmin) {
    membersSection = (
      <Stack spacing={3}>
        <Alert severity="info" sx={{ mb: 1 }}>
          Seu perfil pode acessar os módulos financeiros do painel. A gestão de membros permanece restrita a administradores.
        </Alert>
        <Grid container spacing={2}>
          {financeLinks.map((link) => (
            <Grid key={link.href} size={{ xs: 12, sm: 6, md: 4 }}>
              <Card variant="outlined" sx={{ height: "100%" }}>
                <CardActionArea href={link.href} sx={{ height: "100%", p: 1 }}>
                  <CardContent>
                    <Box sx={{ display: "flex", alignItems: "center", gap: 1.5, mb: 1 }}>
                      {link.icon}
                      <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                        {link.label}
                      </Typography>
                    </Box>
                    <Typography variant="body2" color="text.secondary">
                      {link.description}
                    </Typography>
                  </CardContent>
                </CardActionArea>
              </Card>
            </Grid>
          ))}
        </Grid>
      </Stack>
    );
  } else if (loading) {
    membersSection = (
      <Box sx={{ display: "flex", justifyContent: "center", py: 6 }}>
        <CircularProgress />
      </Box>
    );
  } else {
    membersSection = (
      <>
        <Stack spacing={2} sx={{ mb: 2 }}>
          <TextField
            fullWidth
            size="small"
            placeholder="Buscar por nome, @github ou role"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
          />
          <Box>
            <Typography variant="caption" color="text.secondary" sx={{ display: "block", mb: 0.5 }}>
              Filtrar por permissão
            </Typography>
            <ToggleButtonGroup
              value={selectedRoles}
              onChange={(_, value) => setSelectedRoles(value)}
              size="small"
              color="primary"
              exclusive={false}
            >
              {ALL_ROLES.filter((r) => r !== "membro").map((r) => (
                <ToggleButton key={r} value={r} sx={{ textTransform: "none" }}>
                  {ROLE_LABEL[r]}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Box>
        </Stack>
        <DataTable
          page={page}
          totalPages={totalPages}
          onPageChange={setPage}
          table={(
            <Table size="small">
              <TableHead>
                <TableRow>
                  <TableCell>Membro</TableCell>
                  <TableCell>GitHub</TableCell>
                  <TableCell sx={{ minWidth: 220 }}>Roles</TableCell>
                  <TableCell>Desde</TableCell>
                  <TableCell align="center">Ativo</TableCell>
                  <TableCell align="center">Ações</TableCell>
                  <TableCell align="right" sx={{ minWidth: 200 }}>Alterar roles</TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {pagedMembers.map((m) => (
                  <TableRow key={m.id} sx={{ opacity: m.isActive ? 1 : 0.5 }}>
                    <TableCell>
                      <Box sx={{ display: "flex", alignItems: "center", gap: 1.5 }}>
                        <Avatar src={m.avatarUrl} alt={m.name} sx={{ width: 32, height: 32 }} />
                        <Typography variant="body2" sx={{ fontWeight: 600 }}>{m.name}</Typography>
                      </Box>
                    </TableCell>
                    <TableCell>
                      <Typography variant="body2" color="text.secondary">@{m.githubHandle}</Typography>
                    </TableCell>
                    <TableCell>
                      <Box sx={{ display: "flex", gap: 0.5, flexWrap: "wrap", maxWidth: 260 }}>
                        {m.roles.map((r) => (
                          <Chip
                            key={r}
                            label={roleLabel(r)}
                            size="small"
                            color={roleChipColor(r)}
                            variant="outlined"
                          />
                        ))}
                      </Box>
                    </TableCell>
                    <TableCell>
                      <Typography variant="caption" color="text.secondary">
                        {new Date(m.joinedAt).toLocaleDateString("pt-BR")}
                      </Typography>
                    </TableCell>
                    <TableCell align="center">
                      <Tooltip
                        title={activeToggleTooltip(
                          isSelfDeactivation(m),
                          m.isActive,
                        )}
                      >
                        {/* span mantém o tooltip acessível com o switch desabilitado */}
                        <span>
                          <Switch
                            checked={m.isActive}
                            onChange={() => {
                              if (isSelfDeactivation(m)) return;
                              setActiveTarget(m);
                              setActionError("");
                            }}
                            disabled={isSelfDeactivation(m)}
                            size="small"
                            color={m.isActive ? "success" : "default"}
                          />
                        </span>
                      </Tooltip>
                    </TableCell>
                    <TableCell align="center">
                      <Stack direction="row" spacing={0.5} sx={{ justifyContent: "center" }}>
                        <Tooltip title="Ver designações">
                          <IconButton
                            size="small"
                            aria-label={`designações de ${m.githubHandle}`}
                            onClick={() => setDesignationsTarget(m)}
                          >
                            <AssignmentIndIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                        <Tooltip title="Editar nome / bio / LinkedIn">
                          <IconButton
                            size="small"
                            aria-label="editar membro"
                            onClick={() => {
                              setEditTarget(m);
                              setEditName(m.name ?? "");
                              setEditBio("");
                              setEditLinkedin("");
                              setEditError("");
                            }}
                          >
                            <EditIcon fontSize="small" />
                          </IconButton>
                        </Tooltip>
                      </Stack>
                    </TableCell>
                    <TableCell align="right" sx={{ minWidth: 200 }}>
                      <Select
                        multiple
                        value={m.roles}
                        size="small"
                        variant="outlined"
                        aria-label="Alterar roles"
                        sx={{ fontSize: "0.8rem", minWidth: 180 }}
                        renderValue={(selected) =>
                          (selected as string[]).map((r) => roleLabel(r)).join(", ")
                        }
                        onChange={(e) => {
                          const raw = e.target.value;
                          const next = (typeof raw === "string" ? raw.split(",") : raw) as Role[];
                          const unchanged =
                            next.length === m.roles.length &&
                            next.every((r) => m.roles.includes(r));
                          if (!unchanged && next.length > 0) {
                            setRoleTarget({ member: m, nextRoles: next });
                            setActionError("");
                          }
                        }}
                      >
                        {ALL_ROLES.map((r) => (
                          <MenuItem key={r} value={r}>
                            <Checkbox checked={m.roles.includes(r)} size="small" />
                            <ListItemText primary={ROLE_LABEL[r]} />
                          </MenuItem>
                        ))}
                      </Select>
                    </TableCell>
                  </TableRow>
                ))}
                {pagedMembers.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={7} align="center" sx={{ py: 4, color: "text.secondary" }}>
                      Nenhum membro encontrado para o filtro atual.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        />
      </>
    );
  }

  return (
    <PageContainer>
      {/* ── Header ── */}
      <Box sx={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", mb: 2, flexWrap: "wrap", gap: 2 }}>
        <Box>
          <Typography component="h2" variant="h4" sx={{ fontWeight: 800 }}>
            Painel Administrativo
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Gerencie membros, roles e acesse os módulos financeiros.
          </Typography>
        </Box>
      </Box>

      {error && <Alert severity="error" sx={{ mb: 3 }}>{error}</Alert>}

      <Typography component="h3" variant="h6" sx={{ fontWeight: 700 }} gutterBottom>
        Membros ({filteredMembers.length})
      </Typography>

      {membersSection}

      {isAdmin && <AccountDeletionRequests members={members} />}

      {/* ── Modal: Alterar Roles ── */}
      <ModalConfirm
        open={!!roleTarget}
        onClose={() => setRoleTarget(null)}
        title={`Alterar roles de @${roleTarget?.member.githubHandle}?`}
        description={
          roleTarget && (
            <Stack spacing={2}>
              <Alert severity="info" sx={{ py: 0.5 }}>
                <strong>Role ≠ ownership:</strong> a role concede permissões globais no sistema.
                Para que um <code>event_organizer</code> edite eventos externos, ainda é necessário
                mapear o ownership em <strong>Eventos → Organizers</strong>.
              </Alert>
              {roleTarget.member.id === user?.sub &&
                roleTarget.member.roles.includes("admin") &&
                !roleTarget.nextRoles.includes("admin") && (
                  <Alert severity="error" sx={{ py: 0.5 }}>
                    Você não pode remover a própria role de admin. Peça a outro administrador
                    para realizar essa alteração.
                  </Alert>
                )}
              <Typography variant="body2">
                Roles atuais: <strong>{roleTarget.member.roles.map((r) => roleLabel(r)).join(", ")}</strong>
                {" → "}
                Novas roles: <strong>{roleTarget.nextRoles.map((r) => roleLabel(r)).join(", ")}</strong>
                {roleTarget.nextRoles.includes("finance-analyzer") && (
                  <> — concede acesso ao painel financeiro.</>
                )}
                {roleTarget.nextRoles.includes("admin") && (
                  <> — concede acesso administrativo total.</>
                )}
                {!roleTarget.nextRoles.includes("admin") &&
                  roleTarget.member.roles.includes("admin") && (
                  <> — remove o acesso administrativo.</>
                )}
              </Typography>
            </Stack>
          )
        }
        variant={modalVariant}
        confirmLabel="Alterar roles"
        confirmDisabled={
          !!roleTarget &&
          roleTarget.member.id === user?.sub &&
          roleTarget.member.roles.includes("admin") &&
          !roleTarget.nextRoles.includes("admin")
        }
        loading={actionLoading}
        error={actionError}
        onConfirm={handleConfirmRole}
      />

      {/* ── Modal: Ativar / Desativar ── */}
      <ModalConfirm
        open={!!activeTarget}
        onClose={() => setActiveTarget(null)}
        title={activeTarget?.isActive ? `Desativar @${activeTarget?.githubHandle}?` : `Reativar @${activeTarget?.githubHandle}?`}
        description={
          activeTarget?.isActive
            ? "O membro perderá acesso imediato à plataforma."
            : "O membro recuperará acesso à plataforma."
        }
        variant={activeTarget?.isActive ? "error" : "success"}
        confirmLabel={activeTarget?.isActive ? "Desativar" : "Reativar"}
        loading={actionLoading}
        error={actionError}
        onConfirm={handleConfirmActive}
      />

      {/* ── Dialog: Designations do membro (listagem + revogação) ── */}
      <DesignationsAdminDialog
        open={!!designationsTarget}
        onClose={() => setDesignationsTarget(null)}
        title={`Designações de @${designationsTarget?.githubHandle ?? ""}`}
        memberId={designationsTarget?.id}
        onChanged={() => {
          fetchMembers();
          void refreshUser();
        }}
      />

      {/* ── Dialog: Editar dados do membro ── */}
      <Dialog open={!!editTarget} onClose={() => setEditTarget(null)} maxWidth="sm" fullWidth>
        <DialogTitle>
          Editar dados de @{editTarget?.githubHandle}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ mt: 1 }}>
            <TextField
              label="Nome"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              size="small"
              fullWidth
              helperText="Deixe em branco para não alterar"
            />
            <TextField
              label="Bio"
              value={editBio}
              onChange={(e) => setEditBio(e.target.value)}
              size="small"
              fullWidth
              multiline
              minRows={2}
              helperText="Deixe em branco para não alterar"
            />
            <TextField
              label="LinkedIn URL"
              value={editLinkedin}
              onChange={(e) => setEditLinkedin(e.target.value)}
              size="small"
              fullWidth
              placeholder="https://linkedin.com/in/..."
              helperText="Deixe em branco para não alterar"
            />
            {editError && <Alert severity="error">{editError}</Alert>}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setEditTarget(null)} disabled={editSaving}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            onClick={handleSaveEdit}
            disabled={editSaving || (!editName.trim() && !editBio.trim() && !editLinkedin.trim())}
            startIcon={editSaving ? <CircularProgress size={14} /> : undefined}
          >
            Salvar
          </Button>
        </DialogActions>
      </Dialog>
    </PageContainer>
  );
}

export default function AdminHubApp(): React.JSX.Element {
  return (
    <MuiIslandProvider>
      <AdminHubInner />
    </MuiIslandProvider>
  );
}
