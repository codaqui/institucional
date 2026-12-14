import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import { Member } from '../../members/entities/member.entity';
import { Account } from '../../ledger/entities/account.entity';

export enum ReimbursementStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
}

/**
 * Solicitação de reembolso criada por um membro.
 *
 * Fluxo:
 *   1. Membro cria → status=pending, receiptUrl obrigatório (URL pública do comprovante)
 *      e pixKey obrigatória (para onde devolver o valor)
 *   2. Finance-analyzer / admin revisa:
 *      - APPROVED: verifica saldo da conta → cria tx no ledger
 *                  internalReceiptUrl obrigatório (cópia no Drive: 1z8wP1XzfuTZs8Qp40mVm74UPBbHUWQUY)
 *      - REJECTED: nota de rejeição obrigatória
 *   3. Saldo insuficiente → finance-analyzer abre AccountTransferRequest para o admin
 */
@Entity('reimbursement_requests')
export class ReimbursementRequest {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  // ── Solicitante ───────────────────────────────────────────────────────────
  @ManyToOne(() => Member, { eager: true })
  @JoinColumn({ name: 'memberId' })
  member: Member;

  @Column()
  memberId: string;

  // ── Conta a ser debitada ──────────────────────────────────────────────────
  @ManyToOne(() => Account, { eager: true })
  @JoinColumn({ name: 'accountId' })
  account: Account;

  @Column()
  accountId: string;

  // ── Valores e descrição ───────────────────────────────────────────────────
  /** Valor em reais com centavos (ex: 75.50 = R$ 75,50) */
  @Column({
    type: 'numeric',
    precision: 10,
    scale: 2,
    transformer: {
      to: (value: number) => value,
      from: Number,
    },
  })
  amount: number;

  @Column({ type: 'text' })
  description: string;

  // ── Comprovantes ──────────────────────────────────────────────────────────
  /** URL pública do comprovante original enviado pelo membro */
  @Column({ type: 'varchar' })
  receiptUrl: string;

  /**
   * URL interna do comprovante copiado pelo aprovador para o Google Drive.
   * Pasta: https://drive.google.com/drive/folders/1z8wP1XzfuTZs8Qp40mVm74UPBbHUWQUY
   * Preenchido apenas na aprovação.
   */
  @Column({ type: 'varchar', nullable: true })
  internalReceiptUrl: string | null;

  // ── Pagamento ─────────────────────────────────────────────────────────────
  /**
   * Chave PIX informada pelo solicitante para a devolução. Dado sensível:
   * `select: false` a deixa fora de toda consulta padrão (lista do membro,
   * respostas de revisão, exportação); só a fila de revisão a busca, em
   * `ReimbursementsService.getAllRequests`. Nula nas solicitações anteriores
   * ao campo.
   */
  @Column({ type: 'varchar', length: 77, nullable: true, select: false })
  pixKey: string | null;

  // ── Revisão ───────────────────────────────────────────────────────────────
  @Column({
    type: 'enum',
    enum: ReimbursementStatus,
    default: ReimbursementStatus.PENDING,
  })
  status: ReimbursementStatus;

  @ManyToOne(() => Member, { nullable: true, eager: true })
  @JoinColumn({ name: 'reviewedById' })
  reviewedBy: Member | null;

  @Column({ nullable: true })
  reviewedById: string | null;

  /** Nota do aprovador (obrigatória na rejeição, opcional na aprovação) */
  @Column({ type: 'text', nullable: true })
  reviewNote: string | null;

  @Column({ type: 'timestamp', nullable: true })
  reviewedAt: Date | null;

  // ── Vínculo com evento (extensão para despesas de evento) ─────────────────
  @Column({ type: 'varchar', nullable: true })
  eventId: string | null;

  @Column({ type: 'varchar', nullable: true })
  externalActivationId: string | null;

  @Column({ type: 'text', nullable: true })
  eventMetadata: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
