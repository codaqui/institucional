import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Indisponibilidade pontual do mentor (feriado, evento, compromisso). Vale
 * por cima das regras semanais, sem apagá-las, e só para reservas novas.
 */
@Entity('mentor_availability_exceptions')
@Index('IDX_mentor_availability_exceptions_mentor', ['mentorId', 'endDate'])
export class MentorAvailabilityException {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  mentorId: string;

  /** Primeiro e último dia bloqueados (YYYY-MM-DD), no fuso da exceção. */
  @Column({ type: 'date' })
  startDate: string;

  @Column({ type: 'date' })
  endDate: string;

  /** Os dois nulos bloqueiam o dia inteiro; preenchidos, só essa janela em cada dia. */
  @Column({ type: 'varchar', length: 5, nullable: true })
  startTime: string | null;

  @Column({ type: 'varchar', length: 5, nullable: true })
  endTime: string | null;

  @Column({ type: 'varchar', length: 64, default: 'America/Sao_Paulo' })
  timeZone: string;

  /** Anotação do próprio mentor. Nunca sai em rota pública. */
  @Column({ type: 'varchar', length: 200, nullable: true })
  reason: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
