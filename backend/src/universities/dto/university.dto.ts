import { PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUrl, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { UNIVERSITY_ACTIVITY_RELATION_TYPES, type UniversityActivityRelationType } from '../entities/university-activity-link.entity';

export class CreateCityDto {
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name: string;

  @IsString()
  @Matches(/^[A-Za-z]{2}$/)
  uf: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateCityDto extends PartialType(CreateCityDto) {}

export class CreateUniversityInstitutionDto {
  @IsString()
  @MinLength(2)
  @MaxLength(160)
  name: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  @MaxLength(80)
  slug?: string;

  @IsOptional()
  @IsUrl({ protocols: ['https'], require_tld: false })
  website?: string;

  @IsOptional()
  @IsEmail()
  contactEmail?: string;

  @IsUUID()
  cityId: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateUniversityInstitutionDto extends PartialType(CreateUniversityInstitutionDto) {}

export class AmbassadorApplicationDto {
  @IsString()
  @MinLength(10)
  @MaxLength(2000)
  applicationNotes: string;
}

export class ConfirmAmbassadorDto {
  @IsOptional()
  @IsISO8601()
  validUntil?: string;
}

export class CreateUniversityActivityLinkDto {
  @IsUUID()
  institutionId: string;

  @IsUUID()
  communityId: string;

  @IsString()
  @Matches(/^[a-z0-9-]+:[a-z0-9-]+$/)
  @MaxLength(120)
  sourceKey: string;

  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1)
  @MaxLength(160)
  eventId: string;

  @IsIn(UNIVERSITY_ACTIVITY_RELATION_TYPES)
  relationType: UniversityActivityRelationType;
}

export class ListUniversityActivityLinksQueryDto {
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 25;

  @IsOptional()
  @IsUUID()
  institutionId?: string;

  @IsOptional()
  @IsUUID()
  communityId?: string;

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9-]+:[a-z0-9-]+$/)
  @MaxLength(120)
  sourceKey?: string;
}
