import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { InjectRepository, InjectDataSource } from '@nestjs/typeorm';
import { Repository, DataSource } from 'typeorm';
import {
  AccountTransferRequest,
  TransferRequestStatus,
} from './entities/account-transfer-request.entity';
import { LedgerService } from '../ledger/ledger.service';
import { Account } from '../ledger/entities/account.entity';
import { toCents, formatReais, hasMoreThanTwoDecimals } from '../common/money';
import { CreateTransferRequestDto } from './dto/create-transfer-request.dto';
import { ReviewTransferRequestDto } from './dto/review-transfer-request.dto';

export { CreateTransferRequestDto } from './dto/create-transfer-request.dto';
export { ReviewTransferRequestDto } from './dto/review-transfer-request.dto';

@Injectable()
export class TransfersService {
  constructor(
    @InjectRepository(AccountTransferRequest)
    private readonly repo: Repository<AccountTransferRequest>,
    private readonly ledgerService: LedgerService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  /** Finance-analyzer cria pedido de transferência entre contas */
  async createTransferRequest(
    requestedById: string,
    dto: CreateTransferRequestDto,
  ): Promise<AccountTransferRequest> {
    if (dto.amount <= 0) {
      throw new BadRequestException('O valor deve ser maior que zero.');
    }
    if (hasMoreThanTwoDecimals(dto.amount)) {
      throw new BadRequestException(
        'O valor deve ter no máximo duas casas decimais.',
      );
    }
    if (dto.sourceAccountId === dto.destinationAccountId) {
      throw new BadRequestException(
        'Contas de origem e destino devem ser diferentes.',
      );
    }
    if (!dto.reason?.trim()) {
      throw new BadRequestException('A justificativa é obrigatória.');
    }

    const request = this.repo.create({
      requestedById,
      sourceAccountId: dto.sourceAccountId,
      destinationAccountId: dto.destinationAccountId,
      amount: dto.amount,
      reason: dto.reason,
      status: TransferRequestStatus.PENDING,
    });

    return this.repo.save(request);
  }

  /** Finance-analyzer / Admin lista todos os pedidos */
  async getAllRequests(
    page = 1,
    limit = 20,
  ): Promise<{
    data: AccountTransferRequest[];
    total: number;
    page: number;
    totalPages: number;
  }> {
    const [data, total] = await this.repo.findAndCount({
      order: { createdAt: 'DESC' },
      skip: (page - 1) * limit,
      take: limit,
    });
    return { data, total, page, totalPages: Math.ceil(total / limit) };
  }

  /**
   * Admin aprova a transferência: cria tx no ledger (source → destination).
   *
   * Lock da solicitação e das contas, checagem de saldo em centavos, lançamento
   * no ledger e atualização de status acontecem na MESMA transação — nenhum
   * lançamento sobrevive a um rollback e aprovações concorrentes no mesmo
   * saldo são serializadas pelos locks de conta.
   */
  async approveRequest(
    id: string,
    adminId: string,
    dto: ReviewTransferRequestDto,
  ): Promise<AccountTransferRequest> {
    return await this.dataSource.transaction(async (manager) => {
      // FOR UPDATE não pode ser combinado com LEFT JOIN (PostgreSQL restringe).
      // As relações têm eager:true na entidade, o que gera LEFT JOINs automáticos.
      // loadEagerRelations: false desabilita o eager só para esta query de lock.
      const request = await manager.findOne(AccountTransferRequest, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
        loadEagerRelations: false,
      });

      if (!request) throw new NotFoundException('Solicitação não encontrada.');

      if (request.status !== TransferRequestStatus.PENDING) {
        throw new BadRequestException('Solicitação não está pendente.');
      }

      const source = await manager.findOne(Account, {
        where: { id: request.sourceAccountId },
      });
      const destination = await manager.findOne(Account, {
        where: { id: request.destinationAccountId },
      });
      if (!source || !destination) {
        throw new BadRequestException('Contas de origem/destino inválidas.');
      }

      // Serializa aprovações sobre o mesmo par de contas e estabiliza o saldo
      // lido abaixo (livre de TOCTOU). Lock em ordem determinística evita
      // deadlock com transferências na direção oposta.
      await this.ledgerService.lockAccounts(manager, [
        source.id,
        destination.id,
      ]);

      const balanceCents = toCents(
        await this.ledgerService.getAccountBalance(source.id, manager),
      );
      const amountCents = toCents(Number(request.amount));
      if (balanceCents < amountCents) {
        throw new ForbiddenException(
          `Saldo insuficiente na conta "${source.name}". ` +
            `Disponível: R$ ${formatReais(balanceCents / 100)}, ` +
            `necessário: R$ ${formatReais(request.amount)}.`,
        );
      }

      await this.ledgerService.recordTransaction(
        request.sourceAccountId,
        request.destinationAccountId,
        Number(request.amount),
        `Transferência interna aprovada: ${request.reason}`,
        `transfer:${request.id}`,
        undefined,
        manager,
      );

      request.status = TransferRequestStatus.APPROVED;
      request.reviewedById = adminId;
      request.reviewNote = dto.reviewNote ?? null;
      request.reviewedAt = new Date();

      return manager.save(request);
    });
  }

  /**
   * Admin rejeita o pedido de transferência.
   *
   * O lock da linha na transação impede a corrida com approve: quem chegar
   * segundo vê o status já atualizado e falha com 400.
   */
  async rejectRequest(
    id: string,
    adminId: string,
    dto: ReviewTransferRequestDto,
  ): Promise<AccountTransferRequest> {
    return await this.dataSource.transaction(async (manager) => {
      const request = await manager.findOne(AccountTransferRequest, {
        where: { id },
        lock: { mode: 'pessimistic_write' },
        loadEagerRelations: false,
      });

      if (!request) throw new NotFoundException('Solicitação não encontrada.');

      if (request.status !== TransferRequestStatus.PENDING) {
        throw new BadRequestException('Solicitação não está pendente.');
      }

      if (!dto.reviewNote?.trim()) {
        throw new BadRequestException('A nota de rejeição é obrigatória.');
      }

      request.status = TransferRequestStatus.REJECTED;
      request.reviewedById = adminId;
      request.reviewNote = dto.reviewNote;
      request.reviewedAt = new Date();

      return manager.save(request);
    });
  }
}
