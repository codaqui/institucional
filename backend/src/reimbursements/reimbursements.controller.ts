import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  UseGuards,
  Req,
  ParseUUIDPipe,
} from '@nestjs/common';
import {
  ApiTags,
  ApiOperation,
  ApiBearerAuth,
  ApiResponse,
} from '@nestjs/swagger';
import { ReimbursementsService } from './reimbursements.service';
import { CreateReimbursementDto } from './dto/create-reimbursement.dto';
import { ApproveReimbursementDto } from './dto/approve-reimbursement.dto';
import { RejectReimbursementDto } from './dto/reject-reimbursement.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { AuditService } from '../audit/audit.service';
import { AuditAction } from '../audit/entities/audit-log.entity';

@ApiTags('Reimbursements')
@Controller('reimbursements')
export class ReimbursementsController {
  constructor(
    private readonly service: ReimbursementsService,
    private readonly auditService: AuditService,
  ) {}

  // ── Público ─────────────────────────────────────────────────────────────────

  /**
   * Retorna dados públicos de um reembolso para exibição no portal de transparência.
   * Não expõe dados sensíveis (apenas handle do solicitante, comprovantes públicos, e aprovador).
   */
  @Get('public/:id')
  @ApiOperation({
    summary: 'Info pública de reembolso (para transparência)',
    description: 'Retorna dados sanitizados para exibição no portal público.',
  })
  @ApiResponse({ status: 200, description: 'Dados públicos do reembolso.' })
  @ApiResponse({ status: 404, description: 'Reembolso não encontrado.' })
  async getPublicInfo(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getPublicInfo(id);
  }

  // ── Membro ────────────────────────────────────────────────────────────────

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  @ApiOperation({
    summary: '🔒 Solicitar reembolso',
    description:
      'Membro cria uma solicitação de reembolso. ' +
      '`receiptUrl` é obrigatório (URL pública do comprovante, ex: Google Drive público). ' +
      '`pixKey` é obrigatória (e-mail, telefone, CPF, CNPJ ou chave aleatória) e não volta na resposta: ' +
      'só `GET /reimbursements` a devolve.',
  })
  @ApiResponse({ status: 201, description: 'Solicitação criada.' })
  @ApiResponse({
    status: 400,
    description: 'Dados inválidos, receiptUrl ausente ou pixKey inválida.',
  })
  createRequest(
    @Req() req: { user: JwtPayload },
    @Body() dto: CreateReimbursementDto,
  ) {
    return this.service.createRequest(req.user.sub, dto);
  }

  @Get('my')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  @ApiOperation({ summary: '🔒 Minhas solicitações de reembolso' })
  getMyRequests(@Req() req: { user: JwtPayload }) {
    return this.service.getMyRequests(req.user.sub);
  }

  // ── Finance-Analyzer / Admin ──────────────────────────────────────────────

  @Get()
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('finance-analyzer', 'admin')
  @ApiBearerAuth('jwt')
  @ApiOperation({
    summary: '🔒 Listar todas as solicitações [finance-analyzer | admin]',
    description:
      'Única rota que devolve `pixKey` (nula nas solicitações anteriores ao campo).',
  })
  getAllRequests(@Query('page') page?: number, @Query('limit') limit?: number) {
    return this.service.getAllRequests(page ?? 1, limit ?? 20);
  }

  @Patch(':id/approve')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('finance-analyzer', 'admin')
  @ApiBearerAuth('jwt')
  @ApiOperation({
    summary: '🔒 Aprovar reembolso [finance-analyzer | admin]',
    description:
      'Aprova a solicitação. O aprovador é responsável por copiar o comprovante para ' +
      'https://drive.google.com/drive/folders/1z8wP1XzfuTZs8Qp40mVm74UPBbHUWQUY ' +
      'e informar o link interno em `internalReceiptUrl`.\n\n' +
      'Retorna 403 se o saldo da carteira for insuficiente — abrir AccountTransferRequest nesse caso.',
  })
  @ApiResponse({
    status: 200,
    description: 'Aprovado — transação criada no ledger.',
  })
  @ApiResponse({
    status: 400,
    description: 'internalReceiptUrl ausente ou solicitação já revisada.',
  })
  @ApiResponse({ status: 403, description: 'Saldo insuficiente na carteira.' })
  async approveRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: { user: JwtPayload },
    @Body() dto: ApproveReimbursementDto,
  ) {
    const result = await this.service.approveRequest(
      id,
      req.user.sub,
      dto,
      req.user.roles,
    );

    void this.auditService.log({
      action: AuditAction.REIMBURSEMENT_APPROVED,
      actorId: req.user.sub,
      actorHandle: req.user.handle,
      targetId: id,
      targetType: 'reimbursement',
      details: { amount: result.amount, description: result.description },
    });

    return result;
  }

  @Patch(':id/revert')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth('jwt')
  @ApiOperation({
    summary: '🔒 Reverter aprovação de reembolso [admin]',
    description:
      'Desfaz a aprovação: cria estorno no ledger e retorna o status para PENDING, ' +
      'permitindo reavaliação.',
  })
  @ApiResponse({
    status: 200,
    description:
      'Aprovação revertida — estorno criado, status volta a PENDING.',
  })
  @ApiResponse({
    status: 400,
    description: 'Solicitação não está aprovada.',
  })
  async revertApproval(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: { user: JwtPayload },
  ) {
    const result = await this.service.revertApproval(id);

    void this.auditService.log({
      action: AuditAction.REIMBURSEMENT_REVERTED,
      actorId: req.user.sub,
      actorHandle: req.user.handle,
      targetId: id,
      targetType: 'reimbursement',
      details: { amount: result.amount, description: result.description },
    });

    return result;
  }

  @Delete(':id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('admin')
  @ApiBearerAuth('jwt')
  @ApiOperation({
    summary: '🔒 Excluir reembolso (com estorno se aprovado) [admin]',
    description:
      'Remove a solicitação. Se já aprovada, cria transação de estorno no ledger.',
  })
  @ApiResponse({ status: 200, description: 'Excluído.' })
  async deleteRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: { user: JwtPayload },
  ) {
    await this.service.deleteRequest(id);

    void this.auditService.log({
      action: AuditAction.REIMBURSEMENT_DELETED,
      actorId: req.user.sub,
      actorHandle: req.user.handle,
      targetId: id,
      targetType: 'reimbursement',
      details: { action: 'deleted' },
    });

    return { deleted: true };
  }

  @Patch(':id/reject')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('finance-analyzer', 'admin')
  @ApiBearerAuth('jwt')
  @ApiOperation({ summary: '🔒 Rejeitar reembolso [finance-analyzer | admin]' })
  @ApiResponse({ status: 200, description: 'Rejeitado.' })
  @ApiResponse({
    status: 400,
    description: 'reviewNote ausente ou solicitação já revisada.',
  })
  async rejectRequest(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: { user: JwtPayload },
    @Body() dto: RejectReimbursementDto,
  ) {
    const result = await this.service.rejectRequest(id, req.user.sub, dto);

    void this.auditService.log({
      action: AuditAction.REIMBURSEMENT_REJECTED,
      actorId: req.user.sub,
      actorHandle: req.user.handle,
      targetId: id,
      targetType: 'reimbursement',
      details: { reviewNote: dto.reviewNote },
    });

    return result;
  }
}
