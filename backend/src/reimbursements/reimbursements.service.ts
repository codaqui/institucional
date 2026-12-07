import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource, In } from 'typeorm';
import {
  ReimbursementRequest,
  ReimbursementStatus,
} from './entities/reimbursement-request.entity';
import { LedgerService } from '../ledger/ledger.service';
import { Account, AccountType } from '../ledger/entities/account.entity';
import { toCents, formatReais, hasMoreThanTwoDecimals } from '../common/money';
import { isPixKey, PIX_KEY_MESSAGE } from '../common/pix-key';
import { CreateReimbursementDto } from './dto/create-reimbursement.dto';
import { ApproveReimbursementDto } from './dto/approve-reimbursement.dto';
import { RejectReimbursementDto } from './dto/reject-reimbursement.dto';

export { CreateReimbursementDto } from './dto/create-reimbursement.dto';
export { ApproveReimbursementDto } from './dto/approve-reimbursement.dto';
export { RejectReimbursementDto } from './dto/reject-reimbursement.dto';

const REIMBURSEMENTS_ACCOUNT_KEY = 'reembolsos-pagos';

@Injectable()
export class ReimbursementsService {
  constructor(
    @InjectRepository(ReimbursementRequest)
    private readonly repo: Repository<ReimbursementRequest>,
    private readonly ledgerService: LedgerService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  /** Membro cria uma solicitação de reembolso */
  async createRequest(
    memberId: string,
    dto: CreateReimbursementDto,
  ): Promise<ReimbursementRequest> {
    if (!dto.receiptUrl?.trim()) {
      throw new BadRequestException(
        'O comprovante (receiptUrl) é obrigatório.',
      );
    }
    if (dto.amount <= 0) {
      throw new BadRequestException('O valor deve ser maior que zero.');
    }
    if (hasMoreThanTwoDecimals(dto.amount)) {
      throw new BadRequestException(
        'O valor deve ter no máximo duas casas decimais.',
      );
    }
    if (!isPixKey(dto.pixKey)) {
      throw new BadRequestException(PIX_KEY_MESSAGE);
    }

    const request = this.repo.create({
      memberId,
      accountId: dto.accountId,
      amount: dto.amount,
      description: dto.description,
      receiptUrl: dto.receiptUrl,
      pixKey: dto.pixKey.trim(),
      status: ReimbursementStatus.PENDING,
      eventId: dto.eventId ?? null,
      externalActivationId: dto.externalActivationId ?? null,
      eventMetadata: dto.eventMetadata ?? null,
    });

    const saved = await this.repo.save(request);
    // A chave PIX só sai pela fila de revisão; a resposta da criação não a repete.
    delete (saved as Partial<ReimbursementRequest>).pixKey;
    return saved;
  }

  /**
   * Cria uma solicitação de reembolso vinculada a um evento, com permissão
   * pré-validada pelo EventsService (organizer/staff/owner). Reutiliza o mesmo
   * fluxo de aprovação do finance-analyzer/admin.
   */
  async createEventReimbursement(
    memberId: string,
    dto: CreateReimbursementDto,
  ): Promise<ReimbursementRequest> {
    if (!dto.eventId && !dto.externalActivationId) {
      throw new BadRequestException(
        'Reembolso de evento requer eventId ou externalActivationId.',
      );
    }
    return this.createRequest(memberId, dto);
  }

  /** Membro vê suas próprias solicitações */
  getMyRequests(memberId: string): Promise<ReimbursementRequest[]> {
    return this.repo.find({
      where: { memberId },
      order: { createdAt: 'DESC' },
    });
  }

  /**
   * Finance-analyzer / Admin vê todas as solicitações. É a única leitura da
   * chave PIX: quem revisa precisa dela para devolver o valor.
   */
  async getAllRequests(
    page = 1,
    limit = 20,
  ): Promise<{
    data: ReimbursementRequest[];
    total: number;
    page: number;
    totalPages: number;
  }> {
    const [data, total] = await this.repo.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    // pixKey é `select: false`: precisa ser pedida pelo nome, numa consulta à parte.
    const keys = data.length
      ? await this.repo.find({
          select: { id: true, pixKey: true },
          where: { id: In(data.map((request) => request.id)) },
          loadEagerRelations: false,
        })
      : [];
    const pixKeyById = new Map(keys.map((row) => [row.id, row.pixKey]));
    for (const request of data) {
      request.pixKey = pixKeyById.get(request.id) ?? null;
    }
    return { data, total, page, totalPages: Math.ceil(total / limit) };
  }

  /**
   * Finance-analyzer / Admin aprova uma solicitação.
   *
   * Validações:
   *   - Solicitação deve estar pending
   *   - internalReceiptUrl é obrigatório (cópia do comprovante no Drive)
   *   - Saldo da conta deve ser suficiente (bloqueia se insuficiente)
   *
   * Lock da solicitação e das contas, checagem de saldo em centavos,
   * lançamento no ledger e atualização de status acontecem na MESMA
   * transação — aprovações concorrentes sobre o mesmo saldo são serializadas
   * pelos locks de conta e nenhum lançamento sobrevive a um rollback.
   *
   * Ao aprovar: cria tx no ledger (conta solicitada → "Reembolsos Pagos")
   * O aprovador é responsável por copiar o comprovante para:
   *   https://drive.google.com/drive/folders/1z8wP1XzfuTZs8Qp40mVm74UPBbHUWQUY
   */
  async approveRequest(
    id: string,
    reviewerId: string,
    dto: ApproveReimbursementDto,
    reviewerRoles?: string[],
  ): Promise<ReimbursementRequest> {
    // Validações que não dependem de estado DB: fail-fast antes de abrir transação
    if (!dto.internalReceiptUrl?.trim()) {
      throw new BadRequestException(
        'O link interno do comprovante (internalReceiptUrl) é obrigatório para aprovar. ' +
          'Copie o comprovante para a pasta do Drive e cole o link aqui.',
      );
    }

    return await this.dataSource.transaction(async (manager) => {
      // FOR UPDATE não pode ser combinado com LEFT JOIN (PostgreSQL restringe).
      // As relações têm eager:true na entidade, o que gera LEFT JOINs automáticos.
      // loadEagerRelations: false desabilita o eager só para esta query de lock.
      const request = await manager.findOne(ReimbursementRequest, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
        loadEagerRelations: false,
      });

      if (!request) throw new NotFoundException('Solicitação não encontrada.');

      // Carrega account separadamente (sem lock — somente leitura)
      const account = request.accountId
        ? await manager.findOne(Account, { where: { id: request.accountId } })
        : null;
      request.account = account!;

      if (request.status !== ReimbursementStatus.PENDING) {
        throw new BadRequestException(
          `Solicitação já foi ${request.status === ReimbursementStatus.APPROVED ? 'aprovada' : 'rejeitada'}.`,
        );
      }

      // Impedir self-approval — nenhum usuário pode aprovar seu próprio reembolso
      if (request.memberId === reviewerId) {
        throw new ForbiddenException(
          'Você não pode aprovar seu próprio reembolso. Peça para outro aprovador revisar.',
        );
      }

      // Conta destino: "Reembolsos Pagos" (criada automaticamente se não existir)
      const reimbursementsAccount =
        await this.ledgerService.getOrCreateCommunityAccount(
          REIMBURSEMENTS_ACCOUNT_KEY,
          'Reembolsos Pagos',
          AccountType.EXPENSE,
          manager,
        );

      // Serializa aprovações sobre a mesma conta e estabiliza o saldo lido
      // abaixo (livre de TOCTOU).
      await this.ledgerService.lockAccounts(manager, [
        request.accountId,
        reimbursementsAccount.id,
      ]);

      // Verificar saldo suficiente dentro da transação, após os locks
      const balance = await this.ledgerService.getAccountBalance(
        request.accountId,
        manager,
      );
      if (toCents(balance) < toCents(Number(request.amount))) {
        throw new ForbiddenException(
          `Saldo insuficiente na conta "${request.account?.name ?? request.accountId}". ` +
            `Disponível: R$ ${formatReais(balance)}, necessário: R$ ${formatReais(request.amount)}. ` +
            `Abra uma solicitação de transferência para o Admin.`,
        );
      }

      // Cria transação no ledger: débito da carteira → crédito em Reembolsos Pagos
      // Usa timestamp para permitir re-aprovação após reversão (referenceId é unique)
      const ts = Date.now();
      let eventMetadata: Record<string, unknown> | undefined;
      if (request.eventId || request.externalActivationId) {
        eventMetadata = {
          reimbursementId: request.id,
          ...(request.eventId && { eventId: request.eventId }),
          ...(request.externalActivationId && {
            externalActivationId: request.externalActivationId,
          }),
        };
      }
      await this.ledgerService.recordTransaction(
        request.accountId,
        reimbursementsAccount.id,
        Number(request.amount),
        `Reembolso aprovado: ${request.description}`,
        `reimbursement:${request.id}:${ts}`,
        eventMetadata,
        manager,
      );

      request.status = ReimbursementStatus.APPROVED;
      request.reviewedById = reviewerId;
      request.internalReceiptUrl = dto.internalReceiptUrl;
      request.reviewNote = dto.reviewNote ?? null;
      request.reviewedAt = new Date();

      return manager.save(request);
    });
  }

  /**
   * Finance-analyzer / Admin rejeita uma solicitação.
   *
   * O lock da linha na transação impede a corrida com approve: quem chegar
   * segundo vê o status já atualizado e falha com 400.
   */
  async rejectRequest(
    id: string,
    reviewerId: string,
    dto: RejectReimbursementDto,
  ): Promise<ReimbursementRequest> {
    return await this.dataSource.transaction(async (manager) => {
      const request = await manager.findOne(ReimbursementRequest, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
        loadEagerRelations: false,
      });

      if (!request) throw new NotFoundException('Solicitação não encontrada.');

      if (request.status !== ReimbursementStatus.PENDING) {
        throw new BadRequestException('Solicitação não está pendente.');
      }

      if (!dto.reviewNote?.trim()) {
        throw new BadRequestException('A nota de rejeição é obrigatória.');
      }

      request.status = ReimbursementStatus.REJECTED;
      request.reviewedById = reviewerId;
      request.reviewNote = dto.reviewNote;
      request.reviewedAt = new Date();

      return manager.save(request);
    });
  }

  /**
   * Reverte a aprovação de um reembolso: cria estorno no ledger
   * e retorna o status para PENDING, permitindo reavaliação.
   *
   * Estorno e mudança de status compartilham a mesma transação.
   */
  async revertApproval(id: string): Promise<ReimbursementRequest> {
    return await this.dataSource.transaction(async (manager) => {
      const request = await manager.findOne(ReimbursementRequest, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
        loadEagerRelations: false,
      });
      if (!request) throw new NotFoundException('Solicitação não encontrada.');

      if (request.status !== ReimbursementStatus.APPROVED) {
        throw new BadRequestException(
          'Apenas reembolsos aprovados podem ser revertidos.',
        );
      }

      const reimbursementsAccount =
        await this.ledgerService.getOrCreateCommunityAccount(
          REIMBURSEMENTS_ACCOUNT_KEY,
          'Reembolsos Pagos',
          AccountType.EXPENSE,
          manager,
        );

      const ts = Date.now();
      await this.ledgerService.recordTransaction(
        reimbursementsAccount.id,
        request.accountId,
        Number(request.amount),
        `Estorno de reembolso (reversão de aprovação): ${request.description}`,
        `reimbursement-reversal:${request.id}:${ts}`,
        undefined,
        manager,
      );

      request.status = ReimbursementStatus.PENDING;
      request.reviewedById = null;
      request.internalReceiptUrl = null;
      request.reviewNote = null;
      request.reviewedAt = null;

      return manager.save(request);
    });
  }

  /**
   * Exclui um reembolso. Se já aprovado, cria estorno no ledger.
   * Pendentes e rejeitados são simplesmente removidos.
   *
   * Lock da linha, estorno (quando aplicável) e remoção compartilham a MESMA
   * transação: um delete concorrente com approve não pode apagar um registro
   * aprovado sem estorno, nem reviver um reembolso excluído.
   */
  async deleteRequest(id: string): Promise<void> {
    await this.dataSource.transaction(async (manager) => {
      const request = await manager.findOne(ReimbursementRequest, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
        loadEagerRelations: false,
      });
      if (!request) throw new NotFoundException('Solicitação não encontrada.');

      if (request.status === ReimbursementStatus.APPROVED) {
        const reimbursementsAccount =
          await this.ledgerService.getOrCreateCommunityAccount(
            REIMBURSEMENTS_ACCOUNT_KEY,
            'Reembolsos Pagos',
            AccountType.EXPENSE,
            manager,
          );

        const ts = Date.now();
        await this.ledgerService.recordTransaction(
          reimbursementsAccount.id,
          request.accountId,
          Number(request.amount),
          `Estorno de reembolso: ${request.description}`,
          `reimbursement-deletion:${request.id}:${ts}`,
          undefined,
          manager,
        );
      }

      await manager.delete(ReimbursementRequest, id);
    });
  }

  /**
   * Dados públicos de um reembolso para exibição no portal de transparência.
   * EXPÕE: handle do solicitante, comprovantes (público + interno), handle do aprovador, nota.
   */
  async getPublicInfo(id: string) {
    const request = await this.repo.findOne({
      where: { id },
      relations: ['member', 'reviewedBy', 'account'],
    });
    if (!request) throw new NotFoundException('Reembolso não encontrado.');

    return {
      id: request.id,
      status: request.status,
      amount: request.amount,
      description: request.description,
      receiptUrl: request.receiptUrl,
      internalReceiptUrl: request.internalReceiptUrl,
      accountName: request.account?.name ?? null,
      requester: request.member
        ? {
            handle: request.member.githubHandle,
            name: request.member.name,
            avatarUrl: request.member.avatarUrl,
          }
        : null,
      approver: request.reviewedBy
        ? {
            handle: request.reviewedBy.githubHandle,
            name: request.reviewedBy.name,
            avatarUrl: request.reviewedBy.avatarUrl,
          }
        : null,
      reviewNote: request.reviewNote,
      reviewedAt: request.reviewedAt,
      createdAt: request.createdAt,
    };
  }
}
