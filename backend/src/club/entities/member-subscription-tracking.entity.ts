import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Status de cada assinatura pessoal (PF) na Stripe. Guarda quando o status
 * atual começou, para congelar os SortCoins só depois de mais de 3 dias em
 * `past_due` (ADR 002). Espelha `company_subscription_tracking`, mas por
 * assinatura: um membro pode ter mais de uma.
 */
@Entity('member_subscription_tracking')
@Index('IDX_member_subscription_tracking_memberId', ['memberId'])
@Index('IDX_member_subscription_tracking_status', ['status', 'statusChangedAt'])
export class MemberSubscriptionTracking {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  /** FK lógica para members.id, como em club_wallets. */
  @Column({ type: 'uuid' })
  memberId: string;

  @Column({ type: 'varchar', length: 255, unique: true })
  stripeSubscriptionId: string;

  /** Último status conhecido na Stripe (active, past_due, canceled...). */
  @Column({ type: 'varchar', length: 32 })
  status: string;

  /** Quando o status atual entrou em vigor. */
  @Column({ type: 'timestamptz' })
  statusChangedAt: Date;

  /** Quando os SortCoins foram congelados por past_due; null = não congelados. */
  @Column({ type: 'timestamptz', nullable: true })
  frozenAt: Date | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
