import { Test, TestingModule } from '@nestjs/testing';
import { MembersController } from './members.controller';
import { MembersService } from './members.service';
import { MemberEngagementService } from './member-engagement.service';
import { AuditService } from '../audit/audit.service';
import { MemberRole } from './entities/member.entity';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';

const mockMember = () => ({
  id: '11111111-1111-1111-1111-111111111111',
  githubHandle: 'testuser',
  name: 'Test User',
  avatarUrl: 'https://example.com/avatar.png',
  bio: null,
  linkedinUrl: null,
  roles: [MemberRole.MEMBRO],
  joinedAt: new Date('2024-01-01'),
});

describe('MembersController', () => {
  let controller: MembersController;
  let membersService: Record<string, jest.Mock>;
  let auditService: Record<string, jest.Mock>;
  let engagementService: Record<string, jest.Mock>;

  beforeEach(async () => {
    membersService = {
      findAllActive: jest.fn(),
      findOne: jest.fn(),
      findMe: jest.fn(),
      findByHandle: jest.fn(),
      findDonors: jest.fn(),
      findMemberDonations: jest.fn(),
      findAll: jest.fn(),
      adminUpdate: jest.fn(),
      updateMeById: jest.fn(),
      getProfileVisibility: jest.fn(),
      updateProfileVisibility: jest.fn(),
    };

    auditService = {
      log: jest.fn().mockResolvedValue(undefined),
    };

    engagementService = { getByHandle: jest.fn() };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [MembersController],
      providers: [
        { provide: MembersService, useValue: membersService },
        { provide: MemberEngagementService, useValue: engagementService },
        { provide: AuditService, useValue: auditService },
      ],
    }).compile();

    controller = module.get<MembersController>(MembersController);
  });

  describe('findAll (GET /members)', () => {
    it('should return paginated active members with defaults', async () => {
      const expected = {
        data: [mockMember()],
        total: 1,
        page: 1,
        limit: 50,
        totalPages: 1,
      };
      membersService.findAllActive.mockResolvedValue(expected);

      const result = await controller.findAll({});

      expect(result).toEqual(expected);
      expect(membersService.findAllActive).toHaveBeenCalledWith(1, 50);
    });

    it('should forward page and limit query params to the service', async () => {
      membersService.findAllActive.mockResolvedValue({
        data: [],
        total: 0,
        page: 2,
        limit: 10,
        totalPages: 0,
      });

      await controller.findAll({ page: 2, limit: 10 });

      expect(membersService.findAllActive).toHaveBeenCalledWith(2, 10);
    });
  });

  describe('findDonors (GET /members/donors)', () => {
    it('should return donors list', async () => {
      const expected = {
        data: [],
        total: 0,
        page: 1,
        limit: 50,
        totalPages: 0,
      };
      membersService.findDonors.mockResolvedValue(expected);

      const result = await controller.findDonors({});

      expect(result).toEqual(expected);
      expect(membersService.findDonors).toHaveBeenCalledWith(1, 50);
    });
  });

  describe('getMe (GET /members/me)', () => {
    it('should return the authenticated member', async () => {
      const member = mockMember();
      membersService.findMe.mockResolvedValue(member);

      const result = await controller.getMe({
        user: {
          sub: member.id,
          githubId: '12345',
          handle: 'testuser',
          name: 'Test',
          email: 't@t.com',
          avatarUrl: '',
          roles: ['membro'],
        },
      });

      expect(result).toEqual(member);
      expect(membersService.findMe).toHaveBeenCalledWith(member.id);
    });
  });

  describe('updateMe (PUT /members/me)', () => {
    it('should update the member profile', async () => {
      const member = mockMember();
      membersService.updateMeById.mockResolvedValue({
        ...member,
        bio: 'New bio',
      });

      const result = await controller.updateMe(
        {
          user: {
            sub: member.id,
            githubId: '12345',
            handle: 'testuser',
            name: 'Test',
            email: 't@t.com',
            avatarUrl: '',
            roles: ['membro'],
          },
        },
        { bio: 'New bio' },
      );

      expect(result.bio).toBe('New bio');
      expect(membersService.updateMeById).toHaveBeenCalledWith(member.id, {
        bio: 'New bio',
      });
    });
  });

  describe('profile visibility (GET/PATCH /members/me/visibility)', () => {
    const req = {
      user: {
        sub: 'member-1',
        githubId: '12345',
        handle: 'testuser',
        name: 'Test',
        email: 't@t.com',
        avatarUrl: '',
        roles: ['membro'],
      },
    };

    it('returns the effective visibility', async () => {
      const response = { visibility: { bio: false }, fields: [] };
      membersService.getProfileVisibility.mockResolvedValue(response);

      await expect(controller.getProfileVisibility(req)).resolves.toBe(response);
      expect(membersService.getProfileVisibility).toHaveBeenCalledWith('member-1');
    });

    it('updates visibility and logs a governance audit', async () => {
      const response = { visibility: { bio: true }, fields: [] };
      membersService.updateProfileVisibility.mockResolvedValue(response);

      await expect(
        controller.updateProfileVisibility(req, { bio: true }),
      ).resolves.toBe(response);
      expect(membersService.updateProfileVisibility).toHaveBeenCalledWith(
        'member-1',
        { bio: true },
      );
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'member.visibility_updated',
          targetId: 'member-1',
        }),
      );
    });
  });

  describe('findByHandle (GET /members/by-handle/:handle)', () => {
    it('should return a member by handle', async () => {
      const member = mockMember();
      membersService.findByHandle.mockResolvedValue(member);

      const result = await controller.findByHandle('testuser');

      expect(result).toEqual(member);
    });

    it('should throw BadRequestException for invalid handle', async () => {
      await expect(controller.findByHandle('invalid handle!')).rejects.toThrow(
        BadRequestException,
      );
    });

    it('should throw NotFoundException when not found', async () => {
      membersService.findByHandle.mockResolvedValue(null);
      await expect(controller.findByHandle('nonexistent')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('findOne (GET /members/:id)', () => {
    it('should return a member by id', async () => {
      const member = mockMember();
      membersService.findOne.mockResolvedValue(member);

      const result = await controller.findOne(member.id);

      expect(result).toEqual(member);
    });

    it('should throw NotFoundException when not found', async () => {
      membersService.findOne.mockResolvedValue(null);
      await expect(controller.findOne('nonexistent-id')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('findMemberDonations (GET /members/:id/donations)', () => {
    it('should return donations for a member', async () => {
      const member = mockMember();
      membersService.findOne.mockResolvedValue(member);
      membersService.findMemberDonations.mockResolvedValue([]);

      const result = await controller.findMemberDonations(member.id);

      expect(result).toEqual([]);
    });

    it('should throw NotFoundException when member not found', async () => {
      membersService.findOne.mockResolvedValue(null);
      await expect(controller.findMemberDonations('bad-id')).rejects.toThrow(
        NotFoundException,
      );
    });
  });

  describe('findAllAdmin (GET /admin/members)', () => {
    it('should return all members including inactive', async () => {
      const members = [mockMember()];
      membersService.findAll.mockResolvedValue(members);

      const result = await controller.findAllAdmin();

      expect(result).toEqual(members);
    });
  });

  describe('adminUpdate (PATCH /admin/members/:id)', () => {
    const req = {
      user: {
        sub: 'admin-id',
        githubId: '99',
        handle: 'admin',
        name: 'Admin',
        email: 'a@a.com',
        avatarUrl: '',
        roles: ['admin'],
      },
    };

    it('should update role and log audit', async () => {
      const member = mockMember();
      membersService.adminUpdate.mockResolvedValue(member);

      await controller.adminUpdate(member.id, req, {
        roles: [MemberRole.ADMIN],
      });

      expect(membersService.adminUpdate).toHaveBeenCalledWith(member.id, {
        roles: [MemberRole.ADMIN],
      });
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'member.role_change' }),
      );
    });

    it('should log MEMBER_DEACTIVATE when isActive is false', async () => {
      membersService.adminUpdate.mockResolvedValue(mockMember());

      await controller.adminUpdate('some-id', req, { isActive: false });

      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'member.deactivate' }),
      );
    });

    it('should log MEMBER_ACTIVATE when isActive is true', async () => {
      membersService.adminUpdate.mockResolvedValue(mockMember());

      await controller.adminUpdate('some-id', req, { isActive: true });

      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'member.activate' }),
      );
    });

    it('should not log audit when no action applies', async () => {
      membersService.adminUpdate.mockResolvedValue(mockMember());

      await controller.adminUpdate('some-id', req, {});

      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('should forbid admin from modifying marketingEmailOptIn', async () => {
      await expect(
        controller.adminUpdate('some-id', req, {
          marketingEmailOptIn: true,
        } as any),
      ).rejects.toThrow('O consentimento promocional pertence exclusivamente ao titular');
      expect(membersService.adminUpdate).not.toHaveBeenCalled();
    });

    it('should reject self-demotion with 409 before saving or auditing', async () => {
      await expect(
        controller.adminUpdate(req.user.sub, req, {
          roles: [MemberRole.MEMBRO],
        }),
      ).rejects.toThrow(ConflictException);
      expect(membersService.adminUpdate).not.toHaveBeenCalled();
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('should reject self-deactivation with 409 before saving or auditing', async () => {
      await expect(
        controller.adminUpdate(req.user.sub, req, { isActive: false }),
      ).rejects.toThrow(ConflictException);
      expect(membersService.adminUpdate).not.toHaveBeenCalled();
      expect(auditService.log).not.toHaveBeenCalled();
    });

    it('should keep self-reactivation and updates to other members allowed', async () => {
      membersService.adminUpdate.mockResolvedValue(mockMember());

      await controller.adminUpdate(req.user.sub, req, { isActive: true });
      await controller.adminUpdate('other-id', req, { isActive: false });
      await controller.adminUpdate('other-id', req, {
        roles: [MemberRole.MEMBRO, MemberRole.ADMIN],
      });

      expect(membersService.adminUpdate).toHaveBeenCalledWith(req.user.sub, {
        isActive: true,
      });
      expect(membersService.adminUpdate).toHaveBeenCalledWith('other-id', {
        isActive: false,
      });
      expect(membersService.adminUpdate).toHaveBeenCalledWith('other-id', {
        roles: [MemberRole.MEMBRO, MemberRole.ADMIN],
      });
    });
  });

  describe('marketing consent (PATCH /members/me/marketing-consent)', () => {
    it('updates marketingEmailOptIn for the authenticated member and logs governance audit', async () => {
      const req = {
        user: {
          sub: 'member-1',
          githubId: '12345',
          handle: 'testuser',
          name: 'Test',
          email: 't@t.com',
          avatarUrl: '',
          roles: ['membro'],
        },
      };
      membersService.updateMarketingConsent = jest.fn().mockResolvedValue({
        marketingEmailOptIn: true,
        marketingSuppressed: false,
      });

      const result = await controller.updateMarketingConsent(req, {
        marketingEmailOptIn: true,
        confirmReactivation: true,
      });

      expect(result).toEqual({
        marketingEmailOptIn: true,
        marketingSuppressed: false,
      });
      expect(membersService.updateMarketingConsent).toHaveBeenCalledWith(
        'member-1',
        { marketingEmailOptIn: true, confirmReactivation: true },
      );
      expect(auditService.log).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'member.marketing_consent_updated',
          targetId: 'member-1',
        }),
      );
    });
  });
});

describe('MembersController engagement', () => {
  it('delegates the public handle to the engagement service', async () => {
    const membersService = {} as any;
    const auditService = {} as any;
    const engagement = { getByHandle: jest.fn().mockResolvedValue({ communities: [] }) };
    const controller = new MembersController(membersService, auditService, engagement as any);
    await controller.findEngagement('maria');
    expect(engagement.getByHandle).toHaveBeenCalledWith('maria');
  });
});
