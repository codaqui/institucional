import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  BadRequestException,
  NotFoundException,
  ForbiddenException,
} from '@nestjs/common';
import { DataSource } from 'typeorm';
import { TransfersService } from './transfers.service';
import {
  AccountTransferRequest,
  TransferRequestStatus,
} from './entities/account-transfer-request.entity';
import { LedgerService } from '../ledger/ledger.service';

const uuid = (n: number) =>
  `${String(n).padStart(8, '0')}-0000-0000-0000-000000000000`;

const mockRequest = (overrides = {}): Partial<AccountTransferRequest> => ({
  id: uuid(1),
  requestedById: uuid(5),
  sourceAccountId: uuid(10),
  destinationAccountId: uuid(11),
  amount: 500,
  reason: 'Saldo insuficiente para reembolso',
  status: TransferRequestStatus.PENDING,
  reviewedById: null,
  reviewNote: null,
  reviewedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

/** Executa o callback do dataSource.transaction com o manager informado. */
const mockTx = <T>(ds: { transaction: jest.Mock }, manager: T) => {
  ds.transaction.mockImplementation(async (cb: (m: T) => Promise<unknown>) =>
    cb(manager),
  );
};

describe('TransfersService', () => {
  let service: TransfersService;
  let repo: Record<string, jest.Mock>;
  let ledgerService: Record<string, jest.Mock>;
  let dataSource: { transaction: jest.Mock };

  beforeEach(async () => {
    repo = {
      create: jest.fn((d) => ({ ...d })),
      save: jest.fn((e) => Promise.resolve({ ...e, id: e.id ?? uuid(99) })),
      findAndCount: jest.fn(),
      findOne: jest.fn(),
    };

    ledgerService = {
      recordTransaction: jest.fn().mockResolvedValue({}),
      getAccountBalance: jest.fn().mockResolvedValue(1000),
      lockAccounts: jest.fn().mockResolvedValue(undefined),
    };

    dataSource = {
      transaction: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        TransfersService,
        { provide: getRepositoryToken(AccountTransferRequest), useValue: repo },
        { provide: LedgerService, useValue: ledgerService },
        { provide: DataSource, useValue: dataSource },
      ],
    }).compile();

    service = module.get<TransfersService>(TransfersService);
  });

  // ─── createTransferRequest ────────────────────────────────────────────────

  describe('createTransferRequest', () => {
    it('should create a pending transfer request', async () => {
      const dto = {
        sourceAccountId: uuid(10),
        destinationAccountId: uuid(11),
        amount: 500,
        reason: 'Need funds',
      };

      await service.createTransferRequest(uuid(5), dto);

      expect(repo.create).toHaveBeenCalledWith(
        expect.objectContaining({
          requestedById: uuid(5),
          status: TransferRequestStatus.PENDING,
          amount: 500,
        }),
      );
      expect(repo.save).toHaveBeenCalled();
    });

    it('should throw when amount is zero or negative', async () => {
      await expect(
        service.createTransferRequest(uuid(5), {
          sourceAccountId: uuid(10),
          destinationAccountId: uuid(11),
          amount: 0,
          reason: 'test',
        }),
      ).rejects.toThrow(BadRequestException);

      await expect(
        service.createTransferRequest(uuid(5), {
          sourceAccountId: uuid(10),
          destinationAccountId: uuid(11),
          amount: -1,
          reason: 'test',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw when source equals destination', async () => {
      await expect(
        service.createTransferRequest(uuid(5), {
          sourceAccountId: uuid(10),
          destinationAccountId: uuid(10),
          amount: 100,
          reason: 'test',
        }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw when reason is empty', async () => {
      await expect(
        service.createTransferRequest(uuid(5), {
          sourceAccountId: uuid(10),
          destinationAccountId: uuid(11),
          amount: 100,
          reason: '   ',
        }),
      ).rejects.toThrow(BadRequestException);
    });
  });

  // ─── getAllRequests ────────────────────────────────────────────────────────

  describe('getAllRequests', () => {
    it('should return paginated results', async () => {
      const requests = [mockRequest()];
      repo.findAndCount.mockResolvedValue([requests, 1]);

      const result = await service.getAllRequests(1, 20);

      expect(result).toEqual({
        data: requests,
        total: 1,
        page: 1,
        totalPages: 1,
      });
    });
  });

  // ─── approveRequest ───────────────────────────────────────────────────────

  describe('approveRequest', () => {
    const mockAccounts = () => {
      const source = { id: uuid(10), name: 'Tesouro' };
      const dest = { id: uuid(11), name: 'Carteira' };
      return { source, dest };
    };

    it('should approve pending request with ledger transaction', async () => {
      const request = mockRequest();
      const { source, dest } = mockAccounts();
      const mockManager = {
        findOne: jest
          .fn()
          .mockResolvedValueOnce(request)
          .mockResolvedValueOnce(source)
          .mockResolvedValueOnce(dest),
        save: jest.fn().mockResolvedValue({
          ...request,
          status: TransferRequestStatus.APPROVED,
        }),
      };

      mockTx(dataSource, mockManager);

      const result = await service.approveRequest(uuid(1), uuid(9), {
        reviewNote: 'OK',
      });

      expect(ledgerService.recordTransaction).toHaveBeenCalledWith(
        uuid(10),
        uuid(11),
        500,
        expect.stringContaining('Transferência interna aprovada'),
        `transfer:${uuid(1)}`,
        undefined,
        mockManager,
      );
      expect(result.status).toBe(TransferRequestStatus.APPROVED);
    });

    it('should throw when request not found', async () => {
      const mockManager = { findOne: jest.fn().mockResolvedValue(null) };
      mockTx(dataSource, mockManager);

      await expect(
        service.approveRequest(uuid(1), uuid(9), {}),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw when request is not pending', async () => {
      const request = mockRequest({ status: TransferRequestStatus.APPROVED });
      const mockManager = { findOne: jest.fn().mockResolvedValue(request) };
      mockTx(dataSource, mockManager);

      await expect(
        service.approveRequest(uuid(1), uuid(9), {}),
      ).rejects.toThrow(BadRequestException);
    });

    it('should check balance with the caller manager and block overdraft', async () => {
      const request = mockRequest();
      const { source, dest } = mockAccounts();
      const mockManager = {
        findOne: jest
          .fn()
          .mockResolvedValueOnce(request)
          .mockResolvedValueOnce(source)
          .mockResolvedValueOnce(dest),
        save: jest.fn(),
      };
      mockTx(dataSource, mockManager);
      ledgerService.getAccountBalance.mockResolvedValue(100); // < 500

      await expect(
        service.approveRequest(uuid(1), uuid(9), {}),
      ).rejects.toThrow(ForbiddenException);

      expect(ledgerService.lockAccounts).toHaveBeenCalledWith(mockManager, [
        uuid(10),
        uuid(11),
      ]);
      expect(ledgerService.getAccountBalance).toHaveBeenCalledWith(
        uuid(10),
        mockManager,
      );
      expect(ledgerService.recordTransaction).not.toHaveBeenCalled();
      expect(mockManager.save).not.toHaveBeenCalled();
    });

    it('should keep comparisons working when amount arrives as numeric string', async () => {
      const request = mockRequest({ amount: '500.10' });
      const { source, dest } = mockAccounts();
      const mockManager = {
        findOne: jest
          .fn()
          .mockResolvedValueOnce(request)
          .mockResolvedValueOnce(source)
          .mockResolvedValueOnce(dest),
        save: jest.fn(),
      };
      mockTx(dataSource, mockManager);
      ledgerService.getAccountBalance.mockResolvedValue(100);

      const error: unknown = await service
        .approveRequest(uuid(1), uuid(9), {})
        .catch((e: unknown) => e);

      expect(error).toBeInstanceOf(ForbiddenException);
      expect(String((error as ForbiddenException)?.message ?? '')).toMatch(
        /R\$ 100\.00.*R\$ 500\.10/,
      );
    });

    it('should propagate save failure with ledger inside the same transaction', async () => {
      const request = mockRequest();
      const { source, dest } = mockAccounts();
      const mockManager = {
        findOne: jest
          .fn()
          .mockResolvedValueOnce(request)
          .mockResolvedValueOnce(source)
          .mockResolvedValueOnce(dest),
        save: jest.fn().mockRejectedValue(new Error('save failed')),
      };
      mockTx(dataSource, mockManager);

      await expect(
        service.approveRequest(uuid(1), uuid(9), {}),
      ).rejects.toThrow('save failed');
      // o ledger precisa ter recebido o MESMO manager para o rollback
      // da transação chamadora reverter o lançamento
      expect(ledgerService.recordTransaction).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
        undefined,
        mockManager,
      );
    });
  });

  // ─── rejectRequest ────────────────────────────────────────────────────────

  describe('rejectRequest', () => {
    it('should reject pending request with review note inside a transaction', async () => {
      const request = mockRequest();
      const mockManager = {
        findOne: jest.fn().mockResolvedValue(request),
        save: jest.fn().mockResolvedValue({
          ...request,
          status: TransferRequestStatus.REJECTED,
        }),
      };
      mockTx(dataSource, mockManager);

      await service.rejectRequest(uuid(1), uuid(9), {
        reviewNote: 'Insufficient justification',
      });

      expect(dataSource.transaction).toHaveBeenCalled();
      expect(mockManager.findOne).toHaveBeenCalledWith(
        AccountTransferRequest,
        expect.objectContaining({
          where: { id: uuid(1) },
          lock: { mode: 'pessimistic_write' },
        }),
      );
      expect(mockManager.save).toHaveBeenCalledWith(
        expect.objectContaining({
          status: TransferRequestStatus.REJECTED,
          reviewedById: uuid(9),
          reviewNote: 'Insufficient justification',
        }),
      );
    });

    it('should throw when request not found', async () => {
      const mockManager = { findOne: jest.fn().mockResolvedValue(null) };
      mockTx(dataSource, mockManager);

      await expect(
        service.rejectRequest(uuid(1), uuid(9), { reviewNote: 'No' }),
      ).rejects.toThrow(NotFoundException);
    });

    it('should throw when request is not pending', async () => {
      const mockManager = {
        findOne: jest
          .fn()
          .mockResolvedValue(
            mockRequest({ status: TransferRequestStatus.APPROVED }),
          ),
      };
      mockTx(dataSource, mockManager);

      await expect(
        service.rejectRequest(uuid(1), uuid(9), { reviewNote: 'No' }),
      ).rejects.toThrow(BadRequestException);
    });

    it('should throw when reviewNote is empty', async () => {
      const mockManager = {
        findOne: jest.fn().mockResolvedValue(mockRequest()),
      };
      mockTx(dataSource, mockManager);

      await expect(
        service.rejectRequest(uuid(1), uuid(9), { reviewNote: '  ' }),
      ).rejects.toThrow(BadRequestException);
    });
  });
});
