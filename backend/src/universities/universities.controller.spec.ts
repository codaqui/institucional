import { BadRequestException, ValidationPipe } from '@nestjs/common';
import { GUARDS_METADATA, HTTP_CODE_METADATA } from '@nestjs/common/constants';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { CreateUniversityActivityLinkDto, ListUniversityActivityLinksQueryDto } from './dto/university.dto';
import { UniversitiesController } from './universities.controller';
import type { JwtPayload } from '../auth/jwt.strategy';

const actor = { sub: 'admin-1', handle: 'admin', roles: ['admin'] } as JwtPayload;
const pipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

describe('UniversitiesController', () => {
  it('delegates city and institution mutations to the service', async () => {
    const service = {
      createCity: jest.fn().mockResolvedValue({ id: 'city-1' }),
      updateCity: jest.fn().mockResolvedValue({ id: 'city-1' }),
      createInstitution: jest.fn().mockResolvedValue({ id: 'ies-1' }),
      updateInstitution: jest.fn().mockResolvedValue({ id: 'ies-1' }),
    };
    const controller = new UniversitiesController(service as any);

    await controller.createCity({ name: 'Maringá', uf: 'PR' }, { user: actor });
    await controller.updateCity('city-1', { uf: 'SP' }, { user: actor });
    await controller.createInstitution({ name: 'IES Exemplo', cityId: 'city-1' }, { user: actor });
    await controller.updateInstitution('ies-1', { cityId: 'city-2' }, { user: actor });

    expect(service.createCity).toHaveBeenCalledWith({ name: 'Maringá', uf: 'PR' }, actor);
    expect(service.updateCity).toHaveBeenCalledWith('city-1', { uf: 'SP' }, actor);
    expect(service.createInstitution).toHaveBeenCalledWith({ name: 'IES Exemplo', cityId: 'city-1' }, actor);
    expect(service.updateInstitution).toHaveBeenCalledWith('ies-1', { cityId: 'city-2' }, actor);
  });

  it('delegates ambassador application operations', async () => {
    const service = {
      applyAmbassador: jest.fn().mockResolvedValue({ id: 'application-1' }),
      listApplications: jest.fn().mockResolvedValue([]),
      listMyApplications: jest.fn().mockResolvedValue([]),
      rejectApplication: jest.fn().mockResolvedValue({ id: 'application-1' }),
      confirmApplication: jest.fn().mockResolvedValue({ id: 'application-1' }),
    };
    const controller = new UniversitiesController(service as any);

    await controller.applyAmbassador('ies-1', { applicationNotes: 'Motivação' }, { user: actor });
    await controller.listApplications({ user: actor });
    await controller.listMyApplications({ user: actor });
    await controller.rejectApplication('application-1', { user: actor });
    await controller.confirmApplication('application-1', {}, { user: actor });

    expect(service.applyAmbassador).toHaveBeenCalledWith('ies-1', { applicationNotes: 'Motivação' }, actor);
    expect(service.listApplications).toHaveBeenCalledWith(actor);
    expect(service.listMyApplications).toHaveBeenCalledWith(actor);
    expect(service.rejectApplication).toHaveBeenCalledWith('application-1', actor);
    expect(service.confirmApplication).toHaveBeenCalledWith('application-1', {}, actor);
  });

  it('delegates activity link operations with JwtAuthGuard and @HttpCode(204) on delete', async () => {
    const service = {
      getActivityOptions: jest.fn().mockResolvedValue({ communities: [], internalEvents: [] }),
      listActivityLinks: jest.fn().mockResolvedValue({ data: [], total: 0, page: 1, totalPages: 0, limit: 25 }),
      createActivityLink: jest.fn().mockResolvedValue({ id: 'link-1' }),
      removeActivityLink: jest.fn().mockResolvedValue(undefined),
    };
    const controller = new UniversitiesController(service as any);
    const createDto: CreateUniversityActivityLinkDto = {
      institutionId: '11111111-1111-4111-8111-111111111111',
      communityId: '22222222-2222-4222-8222-222222222222',
      sourceKey: 'meetup:devparana',
      eventId: '226163759',
      relationType: 'partner',
    };
    const queryDto: ListUniversityActivityLinksQueryDto = { page: 2, limit: 10 };

    await controller.getActivityOptions({ user: actor });
    await controller.listActivityLinks(queryDto, { user: actor });
    await controller.createActivityLink(createDto, { user: actor });
    await controller.removeActivityLink('33333333-3333-4333-8333-333333333333', { user: actor });

    expect(service.getActivityOptions).toHaveBeenCalledWith(actor);
    expect(service.listActivityLinks).toHaveBeenCalledWith(queryDto, actor);
    expect(service.createActivityLink).toHaveBeenCalledWith(createDto, actor);
    expect(service.removeActivityLink).toHaveBeenCalledWith('33333333-3333-4333-8333-333333333333', actor);

    for (const method of [
      UniversitiesController.prototype.getActivityOptions,
      UniversitiesController.prototype.listActivityLinks,
      UniversitiesController.prototype.createActivityLink,
      UniversitiesController.prototype.removeActivityLink,
    ]) {
      expect(Reflect.getMetadata(GUARDS_METADATA, method)).toEqual([JwtAuthGuard]);
    }
    expect(
      Reflect.getMetadata(HTTP_CODE_METADATA, UniversitiesController.prototype.removeActivityLink),
    ).toBe(204);
  });

  it('validates CreateUniversityActivityLinkDto and ListUniversityActivityLinksQueryDto', async () => {
    const validBase = {
      institutionId: '11111111-1111-4111-8111-111111111111',
      communityId: '22222222-2222-4222-8222-222222222222',
      sourceKey: 'meetup:devparana',
      eventId: '  226163759  ',
      relationType: 'host',
    };

    const parsed = await pipe.transform(validBase, {
      type: 'body',
      metatype: CreateUniversityActivityLinkDto,
    });
    expect(parsed.eventId).toBe('226163759');

    await expect(
      pipe.transform(
        { ...validBase, sourceKey: 'internal:codaqui', eventId: '33333333-3333-4333-8333-333333333333', relationType: 'sponsor' },
        { type: 'body', metatype: CreateUniversityActivityLinkDto },
      ),
    ).resolves.toBeDefined();

    for (const invalid of [
      { ...validBase, sourceKey: 'meetup' },
      { ...validBase, sourceKey: 'Meetup:devparana' },
      { ...validBase, sourceKey: 'meetup:dev_parana' },
      { ...validBase, sourceKey: 'meetup:a:b' },
      { ...validBase, eventId: '   ' },
      { ...validBase, eventId: '' },
      { ...validBase, relationType: 'organizer' },
      { ...validBase, communityId: 'not-a-uuid' },
      { ...validBase, institutionId: 'not-a-uuid' },
    ]) {
      await expect(
        pipe.transform(invalid, { type: 'body', metatype: CreateUniversityActivityLinkDto }),
      ).rejects.toThrow(BadRequestException);
    }

    const parsedQuery = await pipe.transform(
      { page: '2', limit: '50', sourceKey: 'meetup:devparana' },
      { type: 'query', metatype: ListUniversityActivityLinksQueryDto },
    );
    expect(parsedQuery).toMatchObject({ page: 2, limit: 50, sourceKey: 'meetup:devparana' });
  });
});
