import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Param,
  Body,
  Query,
  UseGuards,
  Req,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
  ParseUUIDPipe,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { MembersService } from './members.service';
import { MemberEngagementService } from './member-engagement.service';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtPayload } from '../auth/jwt.strategy';
import { MemberRole } from './entities/member.entity';
import { UpdateMemberDto } from './dto/update-member.dto';
import { FindMembersBatchDto } from './dto/find-members-batch.dto';
import { GetMembersQueryDto } from './dto/get-members-query.dto';
import { UpdateProfileVisibilityDto } from './dto/update-profile-visibility.dto';
import { UpdateMarketingConsentDto } from './dto/update-marketing-consent.dto';
import { PaginatedMembersResultDto } from './dto/paginated-members-result.dto';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';

@ApiTags('Members')
@Controller()
export class MembersController {
  constructor(
    private readonly membersService: MembersService,
    private readonly auditService: AuditService,
    private readonly engagementService: MemberEngagementService,
  ) {}

  // ── Público ──────────────────────────────────────────────────────────────
  // IMPORTANTE: rotas estáticas (/me, /admin/*) DEVEM vir antes de /:id
  // para evitar que o parâmetro dinâmico capture strings literais.

  @Get('members')
  @ApiOperation({
    summary: 'Lista de membros ativos (paginada)',
    description:
      'Retorna os membros ativos da Associação Codaqui em ordem de entrada ' +
      '(joinedAt ASC). Endpoint público — usado pelo diretório de membros do site.',
  })
  @ApiResponse({
    status: 200,
    description: 'Resultado paginado de membros.',
    type: PaginatedMembersResultDto,
  })
  @ApiResponse({ status: 400, description: 'Parâmetros de paginação inválidos.' })
  findAll(@Query() query: GetMembersQueryDto) {
    return this.membersService.findAllActive(query.page ?? 1, query.limit ?? 50);
  }

  @Post('members/batch')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async findBatch(@Body() dto: FindMembersBatchDto) {
    const handles = dto.handles ?? [];
    const data = await this.membersService.findByHandles(handles);
    return { data };
  }

  @Get('members/donors')
  @ApiOperation({
    summary: 'Lista de doadores (paginada)',
    description:
      'Retorna os membros que fizeram pelo menos uma doação, ordenados por ' +
      'total doado (DESC). Endpoint público.',
  })
  @ApiResponse({
    status: 200,
    description: 'Resultado paginado de doadores.',
    type: PaginatedMembersResultDto,
  })
  @ApiResponse({ status: 400, description: 'Parâmetros de paginação inválidos.' })
  findDonors(@Query() query: GetMembersQueryDto) {
    return this.membersService.findDonors(query.page ?? 1, query.limit ?? 50);
  }

  // ── Membro logado ─────────────────────────────────────────────────────────
  // Declarado ANTES de GET /members/:id para não ser capturado pelo parâmetro.

  @Get('members/me')
  @UseGuards(JwtAuthGuard)
  getMe(@Req() req: { user: JwtPayload }) {
    // sub é agora o UUID da tabela members (desde a refatoração do JWT)
    return this.membersService.findMe(req.user.sub);
  }

  @Put('members/me')
  @UseGuards(JwtAuthGuard)
  updateMe(@Req() req: { user: JwtPayload }, @Body() body: UpdateMemberDto) {
    return this.membersService.updateMeById(req.user.sub, body);
  }

  @Get('members/me/visibility')
  @UseGuards(JwtAuthGuard)
  getProfileVisibility(@Req() req: { user: JwtPayload }) {
    return this.membersService.getProfileVisibility(req.user.sub);
  }

  @Patch('members/me/visibility')
  @UseGuards(JwtAuthGuard)
  async updateProfileVisibility(
    @Req() req: { user: JwtPayload },
    @Body() body: UpdateProfileVisibilityDto,
  ) {
    const result = await this.membersService.updateProfileVisibility(
      req.user.sub,
      body,
    );
    void this.auditService.log({
      action: AuditAction.MEMBER_VISIBILITY_UPDATED,
      actorId: req.user.sub,
      actorHandle: req.user.handle,
      targetId: req.user.sub,
      targetType: 'member',
      details: body,
    });
    return result;
  }

  @Patch('members/me/marketing-consent')
  @UseGuards(JwtAuthGuard)
  async updateMarketingConsent(
    @Req() req: { user: JwtPayload },
    @Body() body: UpdateMarketingConsentDto,
  ) {
    const result = await this.membersService.updateMarketingConsent(
      req.user.sub,
      body,
    );
    void this.auditService.log({
      action: AuditAction.MEMBER_MARKETING_CONSENT_UPDATED,
      actorId: req.user.sub,
      actorHandle: req.user.handle,
      targetId: req.user.sub,
      targetType: 'member',
      details: {
        marketingEmailOptIn: body.marketingEmailOptIn,
        confirmReactivation: Boolean(body.confirmReactivation),
      },
    });
    return result;
  }

  // ── Por ID (público) ──────────────────────────────────────────────────────
  // Deve vir DEPOIS de /members/me.

  private static readonly HANDLE_REGEX = /^[a-zA-Z0-9_-]+$/;

  @Get('members/by-handle/:handle/engagement')
  findEngagement(@Param('handle') handle: string) {
    return this.engagementService.getByHandle(handle);
  }

  @Get('members/by-handle/:handle')
  async findByHandle(@Param('handle') handle: string) {
    if (!MembersController.HANDLE_REGEX.test(handle)) {
      throw new BadRequestException('Handle inválido.');
    }
    const member = await this.membersService.findByHandle(handle);
    if (!member) throw new NotFoundException('Membro não encontrado.');
    return member;
  }

  @Get('members/:id')
  async findOne(@Param('id', ParseUUIDPipe) id: string) {
    const member = await this.membersService.findOne(id);
    if (!member) throw new NotFoundException('Membro não encontrado.');
    return member;
  }

  @Get('members/:id/donations')
  async findMemberDonations(@Param('id', ParseUUIDPipe) id: string) {
    const member = await this.membersService.findOne(id);
    if (!member) throw new NotFoundException('Membro não encontrado.');
    return this.membersService.findMemberDonations(id);
  }

  // ── Admin ─────────────────────────────────────────────────────────────────

  @Get('admin/members')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  findAllAdmin() {
    return this.membersService.findAll();
  }

  @Patch('admin/members/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  async adminUpdate(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: { user: JwtPayload },
    @Body()
    body: {
      roles?: MemberRole[];
      isActive?: boolean;
      name?: string;
      bio?: string;
      linkedinUrl?: string;
      marketingEmailOptIn?: boolean;
    },
  ) {
    if (body.marketingEmailOptIn !== undefined) {
      throw new ForbiddenException(
        'O consentimento promocional pertence exclusivamente ao titular e não pode ser alterado por administrador.',
      );
    }
    if (body.roles !== undefined) {
      const validRoles = new Set<string>(Object.values(MemberRole));
      if (
        !Array.isArray(body.roles) ||
        body.roles.length === 0 ||
        !body.roles.every((role) => validRoles.has(role))
      ) {
        throw new BadRequestException(
          `Roles inválidas. Valores aceitos: ${[...validRoles].join(', ')}.`,
        );
      }
    }

    // Autopreservação: um admin não pode remover a própria role de admin nem
    // desativar a própria conta pelo painel — precisa de outro administrador.
    // Avaliado antes de salvar/auditar; bootstrap admins não são afetados
    // (a role admin deles é restaurada a cada login OAuth).
    const isSelf = id === req.user.sub;
    if (
      isSelf &&
      body.roles !== undefined &&
      !body.roles.includes(MemberRole.ADMIN)
    ) {
      throw new ConflictException(
        'Você não pode remover a própria role de admin. Peça a outro administrador para realizar essa alteração.',
      );
    }
    if (isSelf && body.isActive === false) {
      throw new ConflictException(
        'Você não pode desativar a própria conta. Peça a outro administrador para realizar essa alteração.',
      );
    }

    const result = await this.membersService.adminUpdate(id, body);

    // Audit trail
    let action: AuditAction | null = null;
    if (body.roles) {
      action = AuditAction.ROLE_CHANGE;
    } else if (body.isActive === false) {
      action = AuditAction.MEMBER_DEACTIVATE;
    } else if (body.isActive === true) {
      action = AuditAction.MEMBER_ACTIVATE;
    }

    if (action) {
      void this.auditService.log({
        action,
        actorId: req.user.sub,
        actorHandle: req.user.handle,
        targetId: id,
        targetType: 'member',
        details: body,
      });
    }

    return result;
  }
}
