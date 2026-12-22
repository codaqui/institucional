import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

export type UniversityActivityRelationType = 'partner' | 'host' | 'sponsor';

export const UNIVERSITY_ACTIVITY_RELATION_TYPES: readonly UniversityActivityRelationType[] =
  ['partner', 'host', 'sponsor'] as const;

@Entity('university_activity_links')
@Index(
  'UQ_university_activity_link',
  ['institutionId', 'sourceKey', 'eventId', 'relationType'],
  { unique: true },
)
@Index('IDX_university_activity_links_institution', ['institutionId'])
@Index('IDX_university_activity_links_community', ['communityId'])
@Index('IDX_university_activity_links_source_event', ['sourceKey', 'eventId'])
export class UniversityActivityLink {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  institutionId: string;

  @Column({ type: 'uuid', nullable: true })
  communityId: string | null;

  @Column({ type: 'varchar', length: 120 })
  sourceKey: string;

  @Column({ type: 'varchar', length: 160 })
  eventId: string;

  @Column({ type: 'varchar', length: 24, default: 'partner' })
  relationType: UniversityActivityRelationType;

  @Column({ type: 'uuid', nullable: true })
  createdById: string | null;

  @CreateDateColumn({ type: 'timestamptz' })
  createdAt: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updatedAt: Date;
}
