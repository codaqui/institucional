import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDate, IsEmail, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsTimeZone, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateIf } from 'class-validator';

export class MentorApplicationDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  areas: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  focus?: string;
}

export class UpdateMentorProfileDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  areas: string[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  focus?: string;
}

const WEEKLY_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

export class AvailabilityRuleDto {
  @IsString()
  @Matches(WEEKLY_TIME_PATTERN)
  startTime: string;

  @IsString()
  @Matches(WEEKLY_TIME_PATTERN)
  endTime: string;

  @IsOptional()
  @IsString()
  @IsTimeZone()
  timeZone?: string;
}

const EXCEPTION_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Indisponibilidade pontual do mentor: um dia ou um intervalo, inteiro ou em parte. */
export class AvailabilityExceptionDto {
  @Matches(EXCEPTION_DATE_PATTERN)
  @IsISO8601({ strict: true })
  startDate: string;

  /** Sem `endDate`, a exceção vale só para `startDate`. */
  @IsOptional()
  @Matches(EXCEPTION_DATE_PATTERN)
  @IsISO8601({ strict: true })
  endDate?: string | null;

  /** `startTime` e `endTime` juntos bloqueiam só essa janela; sem os dois, o dia inteiro. */
  @IsOptional()
  @IsString()
  @Matches(WEEKLY_TIME_PATTERN)
  startTime?: string | null;

  @IsOptional()
  @IsString()
  @Matches(WEEKLY_TIME_PATTERN)
  endTime?: string | null;

  @IsOptional()
  @IsString()
  @IsTimeZone()
  timeZone?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  reason?: string | null;
}

export class ReserveSlotDto {
  @IsUUID()
  mentorId: string;

  @IsISO8601()
  scheduledAt: string;

  @Type(() => Number)
  @IsInt()
  @Min(15)
  @Max(240)
  durationMin: number;

  @IsString()
  @MaxLength(160)
  menteeName: string;

  @IsEmail()
  menteeEmail: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(40, { each: true })
  topicTags: string[];

  @IsOptional()
  @Type(() => Date)
  @IsDate()
  guestConsentAt?: Date;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  turnstileToken?: string;
}

export class ConfirmSessionDto {
  @ValidateIf((dto: ConfirmSessionDto) => dto.meetLink !== undefined)
  @IsString()
  @MaxLength(2000)
  meetLink?: string;
}

export class UpdateSessionMeetLinkDto {
  @IsString()
  @MaxLength(2000)
  meetLink: string;
}

export class CancelSessionDto {
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

export class RateSessionDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(5)
  rating: number;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  feedback?: string;
}

export class ListSessionsQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page = 1;

  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 50;
}

export class ListMySessionsQueryDto extends ListSessionsQueryDto {
  limit = 10;

  @IsIn(['upcoming', 'history'])
  period: 'upcoming' | 'history' = 'upcoming';
}

export class ListMentorsQueryDto extends ListSessionsQueryDto {}

export class UpdateMentorAdminDto extends UpdateMentorProfileDto {
  @IsUUID()
  memberId: string;

  @IsBoolean()
  active: boolean;
}


export class MemberOptionsQueryDto {
  @IsOptional()
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class AssignMenteeDto {
  @IsUUID()
  memberId: string;
}
