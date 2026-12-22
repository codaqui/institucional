import { Body, Controller, Delete, Get, HttpCode, Param, ParseArrayPipe, ParseIntPipe, ParseUUIDPipe, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../auth/guards/optional-jwt-auth.guard';
import { TurnstileAction } from '../common/turnstile/turnstile-action.decorator';
import type { JwtPayload } from '../auth/jwt.strategy';
import { AvailabilityExceptionDto, AvailabilityRuleDto, AssignMenteeDto, CancelSessionDto, ConfirmSessionDto, ListMentorsQueryDto, ListMySessionsQueryDto, ListSessionsQueryDto, MemberOptionsQueryDto, MentorApplicationDto, RateSessionDto, ReserveSlotDto, UpdateMentorAdminDto, UpdateMentorProfileDto, UpdateSessionMeetLinkDto } from './dto/mentorship.dto';
import { AvailabilityService } from './availability.service';
import { AvailabilityExceptionsService } from './availability-exceptions.service';
import { GuestTurnstileGuard } from './guest-turnstile.guard';
import { MentorshipService } from './mentorship.service';
import { SessionsService } from './sessions.service';

@ApiTags('Mentorship')
@Controller('mentorship')
export class MentorshipController {
  constructor(
    private readonly mentorship: MentorshipService,
    private readonly availability: AvailabilityService,
    private readonly sessions: SessionsService,
    private readonly availabilityExceptions: AvailabilityExceptionsService,
  ) {}

  @Get('public')
  listPublic() {
    return this.mentorship.listPublic();
  }

  @Get('insights')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  listInsights(@Req() req: { user: JwtPayload }) {
    return this.mentorship.listInsights(req.user);
  }

  @Get('publication-status')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  getPublicationStatus(@Req() req: { user: JwtPayload }) {
    return this.mentorship.getPublicationStatus(req.user);
  }

  @Get('capabilities')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  getCapabilities(@Req() req: { user: JwtPayload }) {
    return this.mentorship.getCapabilities(req.user);
  }

  @Put('availability/:weekday')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  replaceAvailability(
    @Param('weekday', ParseIntPipe) weekday: number,
    @Body(new ParseArrayPipe({
      items: AvailabilityRuleDto,
      whitelist: true,
      forbidNonWhitelisted: true,
    })) rules: AvailabilityRuleDto[],
    @Req() req: { user: JwtPayload },
  ) {
    return this.availability.replaceAvailability(weekday, rules, req.user);
  }

  @Get('availability/mine')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  listMyAvailability(@Req() req: { user: JwtPayload }) {
    return this.availability.listMyAvailability(req.user);
  }

  // Indisponibilidades pontuais: só o próprio mentor lê e grava. A rota
  // pública abaixo devolve apenas os horários livres, sem exceção nem motivo.
  @Get('availability/exceptions/mine')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  listMyAvailabilityExceptions(@Req() req: { user: JwtPayload }) {
    return this.availabilityExceptions.listMine(req.user);
  }

  @Post('availability/exceptions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  createAvailabilityException(
    @Body() dto: AvailabilityExceptionDto,
    @Req() req: { user: JwtPayload },
  ) {
    return this.availabilityExceptions.create(dto, req.user);
  }

  @Put('availability/exceptions/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  updateAvailabilityException(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AvailabilityExceptionDto,
    @Req() req: { user: JwtPayload },
  ) {
    return this.availabilityExceptions.update(id, dto, req.user);
  }

  @Delete('availability/exceptions/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  @HttpCode(204)
  removeAvailabilityException(
    @Param('id', ParseUUIDPipe) id: string,
    @Req() req: { user: JwtPayload },
  ) {
    return this.availabilityExceptions.remove(id, req.user);
  }

  @Get('availability')
  listAvailability(@Query('mentorId') mentorId: string, @Query('from') from?: string) {
    return this.availability.listAvailability(mentorId, from ? new Date(from) : new Date());
  }

  @Post('sessions')
  @UseGuards(OptionalJwtAuthGuard, GuestTurnstileGuard)
  @TurnstileAction('mentorship_request')
  reserveSlot(@Body() dto: ReserveSlotDto, @Req() req: { user?: JwtPayload }) {
    return this.availability.reserveSlot(dto, req.user ?? undefined);
  }

  @Get('sessions/admin')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  listAdminSessions(@Query() query: ListSessionsQueryDto, @Req() req: { user: JwtPayload }) {
    return this.sessions.listForAdmin(req.user, query.page, query.limit);
  }

  @Get('sessions')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  listMentorSessions(@Req() req: { user: JwtPayload }) {
    return this.sessions.listForMentor(req.user);
  }

  @Get('sessions/mine')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  listMySessions(@Query() query: ListMySessionsQueryDto, @Req() req: { user: JwtPayload }) {
    return this.sessions.listForMentee(req.user, query);
  }

  @Get('sessions/mine/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  getMySession(@Param('id', ParseUUIDPipe) id: string, @Req() req: { user: JwtPayload }) {
    return this.sessions.getForMentee(id, req.user);
  }

  @Post('sessions/mine/:id/cancel')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  cancelMySession(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelSessionDto,
    @Req() req: { user: JwtPayload },
  ) {
    return this.sessions.cancelByMentee(id, dto.reason, req.user);
  }

  @Post('sessions/mine/:id/rating')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  rateMySession(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RateSessionDto,
    @Req() req: { user: JwtPayload },
  ) {
    return this.sessions.rateByMentee(id, dto.rating, dto.feedback, req.user);
  }

  @Get('member-options')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  searchMemberOptions(@Query() query: MemberOptionsQueryDto) {
    return this.mentorship.searchMemberOptions(query.search);
  }

  @Post('sessions/:id/mentee')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  assignMentee(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AssignMenteeDto,
    @Req() req: { user: JwtPayload },
  ) {
    return this.sessions.assignMentee(id, dto.memberId, req.user);
  }

  @Get('sessions/:token')
  getSession(@Param('token') token: string) {
    return this.sessions.getByToken(token);
  }

  @Post('sessions/:id/confirm')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  confirmSession(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmSessionDto,
    @Req() req: { user: JwtPayload },
  ) {
    return this.sessions.confirm(id, dto?.meetLink, req.user);
  }

  @Patch('sessions/:id/meet-link')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  updateSessionMeetLink(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateSessionMeetLinkDto,
    @Req() req: { user: JwtPayload },
  ) {
    return this.sessions.updateMeetLink(id, dto.meetLink, req.user);
  }

  @Post('sessions/:id/complete')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  completeSession(@Param('id', ParseUUIDPipe) id: string, @Req() req: { user: JwtPayload }) {
    return this.sessions.complete(id, req.user);
  }

  @Post('sessions/:id/no-show')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  noShowSession(@Param('id', ParseUUIDPipe) id: string, @Req() req: { user: JwtPayload }) {
    return this.sessions.noShow(id, req.user);
  }

  @Post('sessions/:id/cancel')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  cancelById(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CancelSessionDto,
    @Req() req: { user: JwtPayload },
  ) {
    return this.sessions.cancel(id, dto.reason, req.user);
  }

  @Post('sessions/by-token/:token/cancel')
  cancelByToken(@Param('token') token: string, @Body() dto: CancelSessionDto) {
    return this.sessions.cancelByToken(token, dto.reason);
  }

  @Post('sessions/:token/rating')
  rate(@Param('token') token: string, @Body() dto: RateSessionDto) {
    return this.sessions.rate(token, dto.rating, dto.feedback);
  }

  @Post('applications')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  apply(@Body() dto: MentorApplicationDto, @Req() req: { user: JwtPayload }) {
    return this.mentorship.apply(dto, req.user);
  }

  @Get('applications/my')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  listMyApplications(@Req() req: { user: JwtPayload }) {
    return this.mentorship.listMyApplications(req.user);
  }

  @Get('applications')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  listApplications(@Req() req: { user: JwtPayload }) {
    return this.mentorship.listApplications(req.user);
  }

  @Post('applications/:id/confirm')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  confirmApplication(@Param('id', ParseUUIDPipe) id: string, @Req() req: { user: JwtPayload }) {
    return this.mentorship.confirmApplication(id, req.user);
  }

  @Get('admin/mentors')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  listMentors(@Query() query: ListMentorsQueryDto, @Req() req: { user: JwtPayload }) {
    return this.mentorship.listMentors(req.user, query.page, query.limit);
  }

  @Patch('admin/mentors/:id')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  updateMentor(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateMentorAdminDto,
    @Req() req: { user: JwtPayload },
  ) {
    return this.mentorship.updateMentor(id, dto, req.user);
  }

  @Get('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  getProfile(@Req() req: { user: JwtPayload }) {
    return this.mentorship.getProfile(req.user);
  }

  @Patch('profile')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('jwt')
  updateProfile(@Body() dto: UpdateMentorProfileDto, @Req() req: { user: JwtPayload }) {
    return this.mentorship.updateProfile(dto, req.user);
  }
}
