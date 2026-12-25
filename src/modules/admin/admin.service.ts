import bcrypt from 'bcrypt';
import { prisma } from '../../config/database';
import { AppError } from '../../middleware/error.middleware';
import { KycStatus, UserStatus, NotificationType, Prisma, TransferStatus, TransactionType, TransactionCategory, LoanStatus, LoanPaymentStatus, DisputeStatus, InsuranceStatus, CardStatus, LoanType, GoalStatus, CryptoOrderStatus, DepositStatus, DepositMethod } from '@prisma/client';
import { mailService } from '../../shared/services/mail.service';
import { Decimal } from '@prisma/client/runtime/library';
import { getPagination, buildPaginationMeta } from '../../shared/utils/pagination';
import { ErrorCodes } from '../../shared/utils/api-response';
import { generateTransactionReference } from '../../shared/utils/transaction-ref';
import { ratesService } from '../rates/rates.service';
import { notifyAdmin } from '../../shared/utils/notify-admin';
import { getCurrencySymbol } from '../../shared/constants/currencies';
import { env } from '../../config/env';

interface UserFilters {
  page?: number;
  limit?: number;
  search?: string;
  status?: string;
}

interface AuditFilters {
  page?: number;
  limit?: number;
  userId?: string;
  action?: string;
}

export class AdminService {
  async getUsers(filters: UserFilters) {
    const { page = 1, limit = 20, search, status } = filters;
    const { skip, take } = getPagination({ page, limit });

    const where: Prisma.UserWhereInput = {
      ...(status ? { status: status as UserStatus } : {}),
      ...(search
        ? {
            OR: [
              { firstName: { contains: search, mode: 'insensitive' } },
              { lastName: { contains: search, mode: 'insensitive' } },
              { email: { contains: search, mode: 'insensitive' } },
              { phone: { contains: search } },
            ],
          }
        : {}),
    };

    const [users, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take,
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
          status: true,
          tier: true,
          kycStatus: true,
          createdAt: true,
          _count: { select: { accounts: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.user.count({ where }),
    ]);

    return { users, meta: buildPaginationMeta(total, page, limit) };
  }

  async getUser(id: string) {
    const user = await prisma.user.findUnique({
      where: { id },
      include: {
        accounts: {
          select: { id: true, accountNumber: true, type: true, balance: true, currency: true, isDefault: true },
        },
        profile: true,
        _count: { select: { accounts: true, loans: true, disputes: true } },
      },
    });
    if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    const { passwordHash: _pw, twoFactorSecret: _2fa, ...safeUser } = user;
    return safeUser;
  }

  async suspendUser(id: string) {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    if (user.status === UserStatus.SUSPENDED) throw new AppError('User is already suspended', 400, ErrorCodes.CONFLICT);
    const updated = await prisma.user.update({ where: { id }, data: { status: UserStatus.SUSPENDED }, select: { id: true, email: true, status: true } });
    await prisma.notification.create({ data: { userId: id, type: NotificationType.SYSTEM, title: 'Account suspended', body: 'Your account has been suspended. Please contact support for assistance.' } }).catch(() => {});
    mailService.sendAccountSuspended(user.email).catch(() => {});
    return updated;
  }

  async activateUser(id: string) {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    const updated = await prisma.user.update({ where: { id }, data: { status: UserStatus.ACTIVE }, select: { id: true, email: true, status: true } });
    await prisma.notification.create({ data: { userId: id, type: NotificationType.SYSTEM, title: 'Account reactivated', body: 'Your account has been reactivated. Welcome back!' } }).catch(() => {});
    mailService.sendAccountReactivated(user.email).catch(() => {});
    return updated;
  }

  async approveKyc(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    if (user.kycStatus !== KycStatus.PENDING) throw new AppError('KYC is not pending', 400, ErrorCodes.CONFLICT);

    await prisma.user.update({ where: { id: userId }, data: { kycStatus: KycStatus.VERIFIED } });
    await prisma.notification.create({
      data: { userId, type: NotificationType.SYSTEM, title: 'KYC Approved', body: 'Your identity has been verified. You now have full access.' },
    });
    mailService.sendKycStatusUpdate(user.email, 'VERIFIED').catch(() => {});
    return { userId, kycStatus: KycStatus.VERIFIED };
  }

  async rejectKyc(userId: string, reason: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    if (user.kycStatus !== KycStatus.PENDING) throw new AppError('KYC is not pending', 400, ErrorCodes.CONFLICT);

    await prisma.user.update({ where: { id: userId }, data: { kycStatus: KycStatus.REJECTED } });
    await prisma.notification.create({
      data: { userId, type: NotificationType.SYSTEM, title: 'KYC Rejected', body: `Verification rejected. Reason: ${reason}. Please resubmit.` },
    });
    mailService.sendKycStatusUpdate(user.email, 'REJECTED', reason).catch(() => {});
    return { userId, kycStatus: KycStatus.REJECTED, reason };
  }

  async getAuditLogs(filters: AuditFilters) {
    const { page = 1, limit = 20, userId, action } = filters;
    const { skip, take } = getPagination({ page, limit });

    const where: Prisma.AuditLogWhereInput = {
      ...(userId ? { userId } : {}),
      ...(action ? { action: { contains: action, mode: 'insensitive' } } : {}),
    };

    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where, skip, take,
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.auditLog.count({ where }),
    ]);

    return { logs, meta: buildPaginationMeta(total, page, limit) };
  }

  async getStats() {
    const [totalUsers, activeUsers, totalAccounts, transactionStats, totalTransfers] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { status: UserStatus.ACTIVE } }),
      prisma.account.count(),
      prisma.transaction.aggregate({ _count: { id: true }, _sum: { amount: true } }),
      prisma.transfer.count(),
    ]);

    return {
      totalUsers,
      activeUsers,
      totalAccounts,
      totalTransactions: transactionStats._count.id,
      totalTransactionVolume: transactionStats._sum.amount?.toNumber() ?? 0,
      totalTransfers,
    };
  }

  async getTransfers(filters: { page?: number; limit?: number; status?: string; type?: string }) {
    const { page = 1, limit = 20, status, type } = filters;
    const { skip, take } = getPagination({ page, limit });

    const where: Prisma.TransferWhereInput = {};
    if (status) where.status = status as TransferStatus;
    if (type) where.type = type as any;

    const [transfers, total] = await Promise.all([
      prisma.transfer.findMany({
        where,
        skip,
        take,
        include: {
          fromAccount: {
            include: {
              user: { select: { id: true, firstName: true, lastName: true, email: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.transfer.count({ where }),
    ]);

    return { transfers, meta: buildPaginationMeta(total, page, limit) };
  }

  async approveTransfer(id: string) {
    const transfer = await prisma.transfer.findUnique({
      where: { id },
      include: { fromAccount: { include: { user: { select: { id: true, email: true } } } } },
    });
    if (!transfer) throw new AppError('Transfer not found', 404, ErrorCodes.NOT_FOUND);
    if (transfer.status !== TransferStatus.PENDING) throw new AppError('Transfer is not pending', 400, ErrorCodes.CONFLICT);

    await prisma.$transaction(async (tx) => {
      await tx.transfer.update({ where: { id }, data: { status: TransferStatus.COMPLETED, executedAt: new Date() } });
      if (transfer.fromTransactionId) {
        await tx.transaction.update({ where: { id: transfer.fromTransactionId }, data: { status: 'COMPLETED' } });
      }
    });

    const userId = transfer.fromAccount.user.id;
    const amount = Number(transfer.amount).toFixed(2);
    await prisma.notification.create({
      data: {
        userId,
        type: 'TRANSFER',
        title: 'Transfer approved',
        body: `Your transfer of ${getCurrencySymbol(transfer.currency)}${amount} has been processed and sent successfully.`,
      },
    });

    mailService.sendTransferApproved(transfer.fromAccount.user.email, {
      amount,
      currency: transfer.currency,
    }).catch(() => {});

    return prisma.transfer.findUnique({ where: { id } });
  }

  async rejectTransfer(id: string, reason?: string) {
    const transfer = await prisma.transfer.findUnique({
      where: { id },
      include: { fromAccount: { include: { user: { select: { id: true, email: true } } } } },
    });
    if (!transfer) throw new AppError('Transfer not found', 404, ErrorCodes.NOT_FOUND);
    if (transfer.status !== TransferStatus.PENDING) throw new AppError('Transfer is not pending', 400, ErrorCodes.CONFLICT);

    const transferFee = transfer.transferFee ?? new Decimal(0);
    const fxFee = transfer.fxFee ?? new Decimal(0);
    const refundAmount = transfer.amount.plus(transferFee).plus(fxFee);

    await prisma.$transaction(async (tx) => {
      const account = await tx.account.findUnique({ where: { id: transfer.fromAccountId } });
      if (!account) return;

      await tx.account.update({
        where: { id: transfer.fromAccountId },
        data: {
          balance: account.balance.plus(refundAmount),
          availableBalance: account.availableBalance.plus(refundAmount),
        },
      });

      await tx.transaction.create({
        data: {
          reference: generateTransactionReference(),
          accountId: transfer.fromAccountId,
          type: TransactionType.CREDIT,
          category: TransactionCategory.REFUND,
          amount: refundAmount,
          currency: transfer.currency,
          balanceBefore: account.balance,
          balanceAfter: account.balance.plus(refundAmount),
          description: `Transfer reversed: ${reason || 'Rejected by bank'}`,
          status: 'COMPLETED',
          valueDate: new Date(),
        },
      });

      if (transfer.fromTransactionId) {
        await tx.transaction.update({ where: { id: transfer.fromTransactionId }, data: { status: 'FAILED' } });
      }

      await tx.transfer.update({ where: { id }, data: { status: TransferStatus.FAILED } });
    });

    const userId = transfer.fromAccount.user.id;
    const amount = Number(transfer.amount).toFixed(2);
    await prisma.notification.create({
      data: {
        userId,
        type: 'TRANSFER',
        title: 'Transfer rejected',
        body: `Your transfer of ${getCurrencySymbol(transfer.currency)}${amount} was rejected${reason ? ': ' + reason : ''}. Funds have been returned to your account.`,
      },
    });

    mailService.sendTransferRejected(transfer.fromAccount.user.email, {
      amount,
      currency: transfer.currency,
      reason,
    }).catch(() => {});

    return prisma.transfer.findUnique({ where: { id } });
  }

  async revertTransferToPending(id: string, reason: string) {
    const transfer = await prisma.transfer.findUnique({
      where: { id },
      include: { fromAccount: { include: { user: { select: { id: true, email: true } } } } },
    });
    if (!transfer) throw new AppError('Transfer not found', 404, ErrorCodes.NOT_FOUND);
    if (transfer.status === TransferStatus.PENDING) throw new AppError('Transfer is already pending', 400, ErrorCodes.CONFLICT);

    await prisma.$transaction(async (tx) => {
      await tx.transfer.update({ where: { id }, data: { status: TransferStatus.PENDING, executedAt: null } });
      if (transfer.fromTransactionId) {
        await tx.transaction.update({ where: { id: transfer.fromTransactionId }, data: { status: 'PENDING' } });
      }
    });

    const userId = transfer.fromAccount.user.id;
    const amount = Number(transfer.amount).toFixed(2);
    await prisma.notification.create({
      data: {
        userId,
        type: 'TRANSFER',
        title: 'Transfer under review',
        body: `Your transfer of ${getCurrencySymbol(transfer.currency)}${amount} has been placed back under review: ${reason}`,
      },
    });

    mailService.sendTransferRevertedToPending(transfer.fromAccount.user.email, {
      amount,
      currency: transfer.currency,
      reason,
    }).catch(() => {});

    return prisma.transfer.findUnique({ where: { id } });
  }

  async reverseTransfer(id: string, reason?: string) {
    const transfer = await prisma.transfer.findUnique({
      where: { id },
      include: { fromAccount: { include: { user: { select: { id: true, email: true } } } } },
    });
    if (!transfer) throw new AppError('Transfer not found', 404, ErrorCodes.NOT_FOUND);
    if (transfer.status !== TransferStatus.COMPLETED) throw new AppError('Only completed transfers can be reversed', 400, ErrorCodes.CONFLICT);

    const transferFee = transfer.transferFee ?? new Decimal(0);
    const fxFee = transfer.fxFee ?? new Decimal(0);
    const refundAmount = transfer.amount.plus(transferFee).plus(fxFee);

    await prisma.$transaction(async (tx) => {
      const account = await tx.account.findUnique({ where: { id: transfer.fromAccountId } });
      if (!account) return;
      await tx.account.update({
        where: { id: transfer.fromAccountId },
        data: {
          balance: account.balance.plus(refundAmount),
          availableBalance: account.availableBalance.plus(refundAmount),
        },
      });
      await tx.transaction.create({
        data: {
          reference: generateTransactionReference(),
          accountId: transfer.fromAccountId,
          type: TransactionType.CREDIT,
          category: TransactionCategory.REFUND,
          amount: refundAmount,
          currency: transfer.currency,
          balanceBefore: account.balance,
          balanceAfter: account.balance.plus(refundAmount),
          description: `Transfer reversed: ${reason || 'Reversed by bank'}`,
          status: 'COMPLETED',
          valueDate: new Date(),
        },
      });
      if (transfer.fromTransactionId) {
        await tx.transaction.update({ where: { id: transfer.fromTransactionId }, data: { status: 'FAILED' } });
      }
      await tx.transfer.update({ where: { id }, data: { status: TransferStatus.FAILED } });
    });

    const userId = transfer.fromAccount.user.id;
    const amount = Number(transfer.amount).toFixed(2);
    await prisma.notification.create({
      data: {
        userId,
        type: 'TRANSFER',
        title: 'Transfer reversed',
        body: `Your transfer of ${getCurrencySymbol(transfer.currency)}${amount} has been reversed${reason ? ': ' + reason : ''}. Funds have been returned to your account.`,
      },
    });

    mailService.sendTransferReversed(transfer.fromAccount.user.email, {
      amount,
      currency: transfer.currency,
      reason,
    }).catch(() => {});

    return prisma.transfer.findUnique({ where: { id } });
  }

  // ── Loans ────────────────────────────────────────────────────────────────────

  async getLoans(status?: string) {
    const where = status ? { status: status as LoanStatus } : {};
    return prisma.loan.findMany({
      where,
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async approveLoan(id: string) {
    const loan = await prisma.loan.findUnique({ where: { id }, include: { user: true } });
    if (!loan) throw new AppError('Loan not found', 404, ErrorCodes.NOT_FOUND);
    if (loan.status !== LoanStatus.PENDING && loan.status !== LoanStatus.UNDER_REVIEW) throw new AppError('Loan must be in PENDING or UNDER_REVIEW status to approve', 400, ErrorCodes.CONFLICT);

    // Find disbursement account: use stored accountId or fall back to user's default account
    const account = loan.accountId
      ? await prisma.account.findFirst({ where: { id: loan.accountId, userId: loan.userId } })
      : await prisma.account.findFirst({ where: { userId: loan.userId, isDefault: true } });

    if (!account) throw new AppError('No eligible account found for disbursement', 400, ErrorCodes.NOT_FOUND);

    const principal = loan.principalAmount.toNumber();
    const annualRate = loan.interestRate.toNumber();
    const r = annualRate / 12;
    const n = loan.termMonths;
    const monthly = loan.monthlyPayment.toNumber();
    let balance = principal;
    const payments = [];
    for (let i = 1; i <= n; i++) {
      const interest = Math.round(balance * r * 100) / 100;
      const principal_portion = Math.round((monthly - interest) * 100) / 100;
      balance = Math.round((balance - principal_portion) * 100) / 100;
      const date = new Date();
      date.setMonth(date.getMonth() + i);
      payments.push({ loanId: id, amount: monthly, principalPortion: principal_portion, interestPortion: interest, paymentDate: date, status: LoanPaymentStatus.SCHEDULED });
    }

    const reference = generateTransactionReference();
    const balanceBefore = account.balance.toNumber();
    const balanceAfter = balanceBefore + principal;

    await prisma.$transaction([
      prisma.loan.update({ where: { id }, data: { status: LoanStatus.ACTIVE, disbursedAt: new Date(), accountId: account.id } }),
      prisma.loanPayment.createMany({ data: payments }),
      // Credit the disbursement account
      prisma.account.update({
        where: { id: account.id },
        data: { balance: { increment: principal }, availableBalance: { increment: principal } },
      }),
      prisma.transaction.create({
        data: {
          accountId: account.id,
          type: TransactionType.CREDIT,
          category: TransactionCategory.LOAN_PAYMENT,
          amount: principal,
          currency: account.currency,
          balanceBefore,
          balanceAfter,
          description: `${loan.type.charAt(0) + loan.type.slice(1).toLowerCase()} loan disbursement`,
          reference,
          status: 'COMPLETED',
        },
      }),
      prisma.notification.create({
        data: {
          userId: loan.userId,
          type: NotificationType.LOAN,
          title: 'Loan Disbursed',
          body: `Your ${loan.type.toLowerCase()} loan of ${getCurrencySymbol(loan.currency ?? 'GBP')}${principal.toLocaleString()} has been approved and credited to your ${account.type.replace('_', ' ').toLowerCase()} account ending ${account.accountNumber.slice(-4)}.`,
        },
      }),
    ]);

    mailService.sendLoanDecision(loan.user.email, {
      approved: true,
      loanType: loan.type,
      amount: principal,
    }).catch(() => {});

    return prisma.loan.findUnique({ where: { id } });
  }

  async revertLoanToPending(id: string, reason: string) {
    const loan = await prisma.loan.findUnique({
      where: { id },
      include: { user: { select: { id: true, firstName: true, email: true } } },
    });
    if (!loan) throw new AppError('Loan not found', 404, ErrorCodes.NOT_FOUND);
    if (loan.status === LoanStatus.PENDING) throw new AppError('Loan is already pending', 400, ErrorCodes.CONFLICT);
    if (loan.status === LoanStatus.ACTIVE) throw new AppError('Cannot revert an active (disbursed) loan', 400, ErrorCodes.CONFLICT);
    if (loan.status === LoanStatus.REJECTED || loan.status === LoanStatus.WITHDRAWN) {
      throw new AppError('Cannot revert a rejected or withdrawn loan', 400, ErrorCodes.CONFLICT);
    }

    await prisma.loan.update({ where: { id }, data: { status: LoanStatus.PENDING, acknowledgedAt: null } });

    await prisma.notification.create({
      data: {
        userId: loan.user.id,
        type: NotificationType.LOAN as any,
        title: 'Loan application update',
        body: `Your loan application has been returned to pending review: ${reason}`,
      },
    });

    mailService.sendLoanRevertedToPending(loan.user.email, {
      firstName: loan.user.firstName,
      loanType: loan.type,
      amount: Number(loan.principalAmount).toFixed(2),
      referenceNumber: loan.referenceNumber ?? id,
      reason,
    }).catch(() => {});

    return { id, status: LoanStatus.PENDING };
  }

  async moveLoanToUnderReview(id: string) {
    const loan = await prisma.loan.findUnique({
      where: { id },
      include: { user: { select: { id: true, firstName: true, email: true } } },
    });
    if (!loan) throw new AppError('Loan not found', 404, ErrorCodes.NOT_FOUND);
    if (loan.status === LoanStatus.UNDER_REVIEW) throw new AppError('Loan is already under review', 400, ErrorCodes.CONFLICT);
    if (loan.status === LoanStatus.ACTIVE || loan.status === LoanStatus.REJECTED || loan.status === LoanStatus.WITHDRAWN) {
      throw new AppError('Cannot move this loan to under review', 400, ErrorCodes.CONFLICT);
    }

    await prisma.loan.update({ where: { id }, data: { status: LoanStatus.UNDER_REVIEW } });

    await prisma.notification.create({
      data: {
        userId: loan.user.id,
        type: NotificationType.LOAN as any,
        title: 'Loan application under review',
        body: `Your loan application is now being reviewed by our team. We will be in touch shortly.`,
      },
    });

    return { id, status: LoanStatus.UNDER_REVIEW };
  }

  async rejectLoan(id: string, reason?: string) {
    const loan = await prisma.loan.findUnique({ where: { id }, include: { user: true } });
    if (!loan) throw new AppError('Loan not found', 404, ErrorCodes.NOT_FOUND);
    if (loan.status !== LoanStatus.PENDING && loan.status !== LoanStatus.UNDER_REVIEW) throw new AppError('Loan must be in PENDING or UNDER_REVIEW status to reject', 400, ErrorCodes.CONFLICT);

    await prisma.$transaction([
      prisma.loan.update({ where: { id }, data: { status: LoanStatus.REJECTED } }),
      prisma.notification.create({ data: { userId: loan.userId, type: NotificationType.LOAN as any, title: 'Loan Application Rejected', body: `Your loan application was not approved${reason ? ': ' + reason : ''}. Please contact support for more information.` } }),
    ]);

    mailService.sendLoanDecision(loan.user.email, {
      approved: false,
      loanType: loan.type,
      reason,
    }).catch(() => {});

    return { id, status: LoanStatus.REJECTED, reason };
  }

  async acknowledgeLoan(id: string) {
    const loan = await prisma.loan.findUnique({
      where: { id },
      include: { user: { select: { id: true, firstName: true, email: true } } },
    });
    if (!loan) throw new AppError('Loan not found', 404, ErrorCodes.NOT_FOUND);
    if (loan.status !== LoanStatus.PENDING) throw new AppError('Loan is not in PENDING status', 400, ErrorCodes.CONFLICT);

    await prisma.loan.update({ where: { id }, data: { status: LoanStatus.ACKNOWLEDGED, acknowledgedAt: new Date() } });

    const userId = loan.user.id;
    const amount = Number(loan.principalAmount).toFixed(2);
    const loanType = loan.type.charAt(0) + loan.type.slice(1).toLowerCase();

    await prisma.notification.create({
      data: {
        userId,
        type: 'LOAN' as any,
        title: 'Application Acknowledged — Action Required',
        body: `Your ${loanType} loan application has been acknowledged. Please log in and complete your application to proceed.`,
      },
    });

    mailService.sendLoanAcknowledged(loan.user.email, {
      firstName: loan.user.firstName,
      loanType: loan.type,
      amount,
      referenceNumber: loan.referenceNumber ?? id,
    }).catch(() => {});

    return { id, status: LoanStatus.ACKNOWLEDGED };
  }

  async requestMoreInfo(id: string, message: string) {
    const loan = await prisma.loan.findUnique({
      where: { id },
      include: { user: { select: { id: true, firstName: true, email: true } } },
    });
    if (!loan) throw new AppError('Loan not found', 404, ErrorCodes.NOT_FOUND);
    if (loan.status !== LoanStatus.UNDER_REVIEW) throw new AppError('Loan must be UNDER_REVIEW', 400, ErrorCodes.CONFLICT);

    await prisma.loan.update({
      where: { id },
      data: { status: LoanStatus.ACKNOWLEDGED, applicationStep: 5 },
    });

    await prisma.notification.create({
      data: {
        userId: loan.user.id,
        type: 'LOAN' as any,
        title: 'Additional Information Required',
        body: `Your loan application (Ref: ${loan.referenceNumber ?? id}) requires additional information. Please log in to complete your application.`,
      },
    });

    mailService.sendRequestMoreInfo(loan.user.email, {
      firstName: loan.user.firstName,
      loanType: loan.type,
      referenceNumber: loan.referenceNumber ?? id,
      message,
    }).catch(() => {});

    return { id, status: LoanStatus.ACKNOWLEDGED };
  }

  // ── Disputes ─────────────────────────────────────────────────────────────────

  async getDisputes(status?: string) {
    const where = status ? { status: status as DisputeStatus } : {};
    return prisma.dispute.findMany({
      where,
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async reviewDispute(id: string) {
    const dispute = await prisma.dispute.findUnique({ where: { id } });
    if (!dispute) throw new AppError('Dispute not found', 404, ErrorCodes.NOT_FOUND);
    if (dispute.status !== DisputeStatus.OPEN)
      throw new AppError('Only open disputes can be moved to review', 400, ErrorCodes.VAL_001);

    await prisma.dispute.update({ where: { id }, data: { status: DisputeStatus.UNDER_REVIEW } });
    await prisma.notification.create({
      data: { userId: dispute.userId, type: NotificationType.SYSTEM, title: 'Dispute Under Review', body: `Your dispute "${dispute.subject}" is now under review. We'll notify you once a decision has been reached.` },
    });
    return { id, status: DisputeStatus.UNDER_REVIEW };
  }

  async resolveDispute(id: string, resolution: string) {
    const dispute = await prisma.dispute.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
    if (!dispute) throw new AppError('Dispute not found', 404, ErrorCodes.NOT_FOUND);

    await prisma.dispute.update({ where: { id }, data: { status: DisputeStatus.RESOLVED, resolution, resolvedAt: new Date() } });
    await prisma.notification.create({
      data: { userId: dispute.userId, type: NotificationType.SYSTEM, title: 'Dispute Resolved', body: `Your dispute "${dispute.subject}" has been resolved. ${resolution}` },
    });
    mailService.sendDisputeOutcome(dispute.user.email, { resolved: true, subject: dispute.subject, resolution }).catch(() => {});
    return { id, status: DisputeStatus.RESOLVED, resolution };
  }

  async rejectDispute(id: string, reason: string) {
    const dispute = await prisma.dispute.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
    if (!dispute) throw new AppError('Dispute not found', 404, ErrorCodes.NOT_FOUND);

    await prisma.dispute.update({ where: { id }, data: { status: DisputeStatus.REJECTED, resolution: reason, resolvedAt: new Date() } });
    await prisma.notification.create({
      data: { userId: dispute.userId, type: NotificationType.SYSTEM, title: 'Dispute Rejected', body: `Your dispute "${dispute.subject}" has been reviewed and could not be upheld. ${reason}` },
    });
    mailService.sendDisputeOutcome(dispute.user.email, { resolved: false, subject: dispute.subject, resolution: reason }).catch(() => {});
    return { id, status: DisputeStatus.REJECTED, reason };
  }

  // ── Insurance ────────────────────────────────────────────────────────────────

  async getInsuranceQuotes(status?: string) {
    const where = status ? { status: status as InsuranceStatus } : {};
    return prisma.insuranceQuote.findMany({
      where,
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async processInsuranceQuote(id: string, status: string, premium?: number, notes?: string) {
    const quote = await prisma.insuranceQuote.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
    if (!quote) throw new AppError('Insurance quote not found', 404, ErrorCodes.NOT_FOUND);

    const data: Prisma.InsuranceQuoteUpdateInput = { status: status as InsuranceStatus };
    if (premium !== undefined) data.premium = premium;
    if (notes !== undefined) data.notes = notes;

    const updated = await prisma.insuranceQuote.update({ where: { id }, data });

    const title = status === 'ACCEPTED' ? 'Insurance Quote Accepted'
      : status === 'DECLINED' ? 'Insurance Quote Declined'
      : 'Insurance Quote Updated';
    const body = status === 'ACCEPTED'
      ? `Your ${quote.type.toLowerCase()} insurance quote has been accepted at ${getCurrencySymbol('GBP')}${Number(premium ?? quote.premium).toFixed(2)}/month.`
      : status === 'DECLINED'
      ? `Your ${quote.type.toLowerCase()} insurance quote could not be processed at this time.`
      : `Your insurance quote status has been updated.`;

    await prisma.notification.create({ data: { userId: quote.userId, type: NotificationType.SYSTEM, title, body } });

    if (status === 'ACCEPTED' || status === 'DECLINED') {
      mailService.sendInsuranceDecision(quote.user.email, {
        accepted: status === 'ACCEPTED',
        insuranceType: quote.type,
        premium: status === 'ACCEPTED' ? Number(premium ?? quote.premium) : undefined,
        notes: status === 'DECLINED' ? (notes ?? undefined) : undefined,
      }).catch(() => {});
    }

    return updated;
  }

  // ── Cards ────────────────────────────────────────────────────────────────────

  async getAdminCards(filters: { status?: string; page?: number; limit?: number }) {
    const { status, page = 1, limit = 20 } = filters;
    const { skip, take } = getPagination({ page, limit });
    const where: Prisma.CardWhereInput = status ? { status: status as CardStatus } : {};

    const [cards, total] = await Promise.all([
      prisma.card.findMany({
        where, skip, take,
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
          account: { select: { accountNumber: true, type: true, currency: true } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.card.count({ where }),
    ]);

    return { cards, meta: buildPaginationMeta(total, page, limit) };
  }

  async blockCard(id: string) {
    const card = await prisma.card.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
    if (!card) throw new AppError('Card not found', 404, ErrorCodes.NOT_FOUND);
    if (card.status === CardStatus.BLOCKED) throw new AppError('Card is already blocked', 400, ErrorCodes.CONFLICT);
    const updated = await prisma.card.update({ where: { id }, data: { status: CardStatus.BLOCKED } });
    const last4 = card.maskedPan.slice(-4);
    await prisma.notification.create({ data: { userId: card.userId, type: NotificationType.SYSTEM, title: 'Card Blocked', body: `Your card ending ${last4} has been blocked. Please contact support if this was unexpected.` } });
    mailService.sendCardBlocked(card.user.email, last4).catch(() => {});
    return updated;
  }

  async unblockCard(id: string) {
    const card = await prisma.card.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
    if (!card) throw new AppError('Card not found', 404, ErrorCodes.NOT_FOUND);
    if (card.status === CardStatus.CANCELLED || card.status === CardStatus.EXPIRED) {
      throw new AppError('Cannot unblock a cancelled or expired card', 400, ErrorCodes.CONFLICT);
    }
    const updated = await prisma.card.update({ where: { id }, data: { status: CardStatus.ACTIVE } });
    const last4 = card.maskedPan.slice(-4);
    await prisma.notification.create({ data: { userId: card.userId, type: NotificationType.SYSTEM, title: 'Card Unblocked', body: `Your card ending ${last4} has been unblocked and is ready to use.` } });
    mailService.sendCardUnblocked(card.user.email, last4).catch(() => {});
    return updated;
  }

  async updateCardStatus(id: string, status: 'PROCESSING' | 'SHIPPED' | 'ACTIVE') {
    const card = await prisma.card.findUnique({ where: { id }, include: { user: { select: { email: true } } } });
    if (!card) throw new AppError('Card not found', 404, ErrorCodes.NOT_FOUND);

    const validTransitions: Record<string, string[]> = {
      PENDING:    ['PROCESSING'],
      PROCESSING: ['SHIPPED'],
      SHIPPED:    ['ACTIVE'],
    };
    const allowed = validTransitions[card.status];
    if (!allowed || !allowed.includes(status)) {
      throw new AppError(`Cannot transition card from ${card.status} to ${status}`, 400, ErrorCodes.CONFLICT);
    }

    const updated = await prisma.card.update({ where: { id }, data: { status: status as CardStatus } });
    const last4 = card.maskedPan.slice(-4);

    const notifMessages: Record<string, string> = {
      PROCESSING: `Your card ending ${last4} is being prepared and will be dispatched soon.`,
      SHIPPED:    `Your card ending ${last4} has been shipped and is on its way to you.`,
      ACTIVE:     `Your card ending ${last4} is now active and ready to use.`,
    };

    await prisma.notification.create({
      data: { userId: card.userId, type: NotificationType.SYSTEM, title: 'Card Update', body: notifMessages[status] },
    });

    if (status === 'PROCESSING') mailService.sendCardProcessing(card.user.email, last4).catch(() => {});
    if (status === 'SHIPPED')    mailService.sendCardShipped(card.user.email, last4).catch(() => {});
    if (status === 'ACTIVE')     mailService.sendCardActivated(card.user.email, last4).catch(() => {});

    return updated;
  }

  // ── Transactions ─────────────────────────────────────────────────────────────

  async getAdminTransactions(filters: { page?: number; limit?: number; status?: string; type?: string }) {
    const { page = 1, limit = 30, status, type } = filters;
    const { skip, take } = getPagination({ page, limit });

    const where: Prisma.TransactionWhereInput = {};
    if (status) where.status = status as any;
    if (type) where.type = type as TransactionType;

    const [transactions, total] = await Promise.all([
      prisma.transaction.findMany({
        where, skip, take,
        include: {
          account: { include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.transaction.count({ where }),
    ]);

    return { transactions, meta: buildPaginationMeta(total, page, limit) };
  }

  // ── Exchange Rates ───────────────────────────────────────────────────────────

  async getAdminRates() {
    return prisma.exchangeRate.findMany({ orderBy: { quoteCurrency: 'asc' } });
  }

  async refreshAdminRates() {
    await ratesService.refreshRates();
    return prisma.exchangeRate.findMany({ orderBy: { quoteCurrency: 'asc' } });
  }

  // ── Investments ──────────────────────────────────────────────────────────────

  async getAdminInvestments() {
    return prisma.portfolio.findMany({
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
        holdings: { orderBy: { createdAt: 'desc' } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ── Savings Goals ─────────────────────────────────────────────────────────────

  async getAdminGoals(status?: string) {
    const where: Prisma.SavingsGoalWhereInput = status ? { status: status as GoalStatus } : {};
    return prisma.savingsGoal.findMany({
      where,
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ── Loans with type filter ───────────────────────────────────────────────────

  async getLoansByType(status?: string, type?: string) {
    const where: Prisma.LoanWhereInput = {};
    if (status) where.status = status as LoanStatus;
    if (type) where.type = type as LoanType;
    return prisma.loan.findMany({
      where,
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  // ── User tier management ──────────────────────────────────────────────────────

  async changeUserTier(id: string, tier: string) {
    const validTiers = ['STANDARD', 'PREMIUM', 'PRIVATE', 'BUSINESS'];
    if (!validTiers.includes(tier)) throw new AppError(`Invalid tier: ${tier}`, 400, ErrorCodes.CONFLICT);
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    const updated = await prisma.user.update({ where: { id }, data: { tier: tier as any }, select: { id: true, email: true, tier: true } });
    await prisma.notification.create({
      data: { userId: id, type: NotificationType.SYSTEM, title: 'Account Tier Updated', body: `Your account has been upgraded to ${tier.charAt(0) + tier.slice(1).toLowerCase()} tier. Enjoy your new benefits.` },
    });
    return updated;
  }

  // ── User deletion ─────────────────────────────────────────────────────────────

  async deleteUser(id: string) {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    if (user.role === 'ADMIN') throw new AppError('Cannot delete admin accounts', 403, ErrorCodes.FORBIDDEN);

    await prisma.$transaction(async (tx) => {
      // Nullify audit logs (userId is optional — keep logs but detach from deleted user)
      await tx.auditLog.updateMany({ where: { userId: id }, data: { userId: null } });

      // Delete support messages sent by this user (no cascade on senderId)
      await tx.supportMessage.deleteMany({ where: { senderId: id } });

      // Get user's account IDs to handle Transfer FK constraints
      const accounts = await tx.account.findMany({ where: { userId: id }, select: { id: true } });
      const accountIds = accounts.map((a) => a.id);

      if (accountIds.length > 0) {
        // Delete outgoing transfers (no cascade from Account on Transfer)
        await tx.transfer.deleteMany({ where: { fromAccountId: { in: accountIds } } });
        // Nullify incoming transfer references (toAccountId is optional)
        await tx.transfer.updateMany({ where: { toAccountId: { in: accountIds } }, data: { toAccountId: null } });
      }

      // Nullify beneficiary references on transfers before beneficiaries cascade-delete
      const beneficiaries = await tx.beneficiary.findMany({ where: { userId: id }, select: { id: true } });
      const beneficiaryIds = beneficiaries.map((b) => b.id);
      if (beneficiaryIds.length > 0) {
        await tx.transfer.updateMany({ where: { toBeneficiaryId: { in: beneficiaryIds } }, data: { toBeneficiaryId: null } });
      }

      // Delete the user — cascades Profile, Account, Card, Beneficiary, Portfolio,
      // Loan, SavingsGoal, Notification, Device, RefreshToken, OtpCode,
      // Dispute, SupportTicket, InsuranceQuote, StandingOrder, DirectDebit, CryptoOrder
      await tx.user.delete({ where: { id } });
    });

    return { id, deleted: true };
  }

  // ── Reset account lockout ─────────────────────────────────────────────────────

  async resetLockout(id: string) {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    await prisma.user.update({ where: { id }, data: { failedLoginAttempts: 0, lockedUntil: null } });
    return { id, unlocked: true };
  }

  // ── Verify email override ─────────────────────────────────────────────────────

  async verifyUserEmail(id: string) {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    await prisma.user.update({ where: { id }, data: { isEmailVerified: true } });
    return { id, isEmailVerified: true };
  }

  // ── Disable 2FA ──────────────────────────────────────────────────────────────

  async disableUser2fa(id: string) {
    const user = await prisma.user.findUnique({ where: { id } });
    if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    return prisma.user.update({
      where: { id },
      data: { twoFactorEnabled: false, twoFactorSecret: null },
      select: { id: true, email: true, twoFactorEnabled: true },
    });
  }

  // ── KYC management ───────────────────────────────────────────────────────────

  async getKycSubmissions(status?: string) {
    const where: Prisma.UserWhereInput = status && ['PENDING', 'VERIFIED', 'REJECTED'].includes(status)
      ? { kycStatus: status as KycStatus }
      : {};
    const users = await prisma.user.findMany({
      where,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        phone: true,
        kycStatus: true,
        kycDocuments: true,
        createdAt: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    return users.filter((u) => u.kycDocuments !== null);
  }

  // ── Account management ────────────────────────────────────────────────────────

  async getUserAccounts(userId: string) {
    return prisma.account.findMany({
      where: { userId },
      select: { id: true, accountNumber: true, type: true, status: true, currency: true, balance: true, availableBalance: true },
      orderBy: { createdAt: 'asc' },
    });
  }

  async freezeAccount(accountId: string) {
    const account = await prisma.account.findUnique({
      where: { id: accountId },
      include: { user: { select: { id: true, email: true } } },
    });
    if (!account) throw new AppError('Account not found', 404, ErrorCodes.NOT_FOUND);
    const updated = await prisma.account.update({ where: { id: accountId }, data: { status: 'FROZEN' } });
    await prisma.notification.create({ data: { userId: account.user.id, type: NotificationType.SYSTEM, title: 'Account frozen', body: `Your ${account.type.toLowerCase()} account ending ${account.accountNumber.slice(-4)} has been temporarily frozen. Contact support for details.` } }).catch(() => {});
    mailService.sendAccountFrozen(account.user.email).catch(() => {});
    return updated;
  }

  async unfreezeAccount(accountId: string) {
    const account = await prisma.account.findUnique({
      where: { id: accountId },
      include: { user: { select: { id: true, email: true } } },
    });
    if (!account) throw new AppError('Account not found', 404, ErrorCodes.NOT_FOUND);
    const updated = await prisma.account.update({ where: { id: accountId }, data: { status: 'ACTIVE' } });
    await prisma.notification.create({ data: { userId: account.user.id, type: NotificationType.SYSTEM, title: 'Account unfrozen', body: `Your ${account.type.toLowerCase()} account ending ${account.accountNumber.slice(-4)} has been unfrozen and is now active.` } }).catch(() => {});
    mailService.sendAccountUnfrozen(account.user.email).catch(() => {});
    return updated;
  }

  async closeAccount(accountId: string) {
    const account = await prisma.account.findUnique({ where: { id: accountId } });
    if (!account) throw new AppError('Account not found', 404, ErrorCodes.NOT_FOUND);
    if (Number(account.balance) !== 0) throw new AppError('Account must have zero balance before closing', 400, ErrorCodes.CONFLICT);
    return prisma.account.update({ where: { id: accountId }, data: { status: 'CLOSED' } });
  }

  // ── Crypto Orders ─────────────────────────────────────────────────────────────

  async getAdminCryptoOrders(status?: string) {
    const where: Prisma.CryptoOrderWhereInput = status ? { status: status as CryptoOrderStatus } : {};
    return prisma.cryptoOrder.findMany({
      where,
      include: { user: { select: { id: true, firstName: true, lastName: true, email: true } } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async approveCryptoOrder(id: string, notes?: string) {
    const order = await prisma.cryptoOrder.findUnique({ where: { id }, include: { user: true } });
    if (!order) throw new AppError('Crypto order not found', 404, ErrorCodes.NOT_FOUND);
    if (order.status !== CryptoOrderStatus.PENDING) throw new AppError('Order is not pending', 400, ErrorCodes.CONFLICT);

    const updated = await prisma.cryptoOrder.update({
      where: { id },
      data: {
        status: CryptoOrderStatus.COMPLETED,
        processedAt: new Date(),
        adminNotes: notes ?? null,
      },
    });

    await prisma.notification.create({
      data: {
        userId: order.userId,
        type: NotificationType.SYSTEM,
        title: 'Crypto Order Approved',
        body: `Your ${order.coin} purchase order (Ref: ${order.reference}) has been approved and is being processed. Estimated delivery: 1–2 business days.`,
      },
    });

    mailService.sendCryptoOrderDecision(order.user.email, {
      approved: true,
      coin: order.coin,
      amountGbp: order.amountGbp.toNumber(),
      reference: order.reference,
    }).catch(() => {});

    return updated;
  }

  async rejectCryptoOrder(id: string, reason: string) {
    const order = await prisma.cryptoOrder.findUnique({
      where: { id },
      include: { account: true, user: true },
    });
    if (!order) throw new AppError('Crypto order not found', 404, ErrorCodes.NOT_FOUND);
    if (order.status !== CryptoOrderStatus.PENDING) throw new AppError('Order is not pending', 400, ErrorCodes.CONFLICT);

    const refundAmount = order.amountGbp.plus(order.fee);

    await prisma.$transaction(async (tx) => {
      await tx.cryptoOrder.update({
        where: { id },
        data: { status: CryptoOrderStatus.REJECTED, processedAt: new Date(), adminNotes: reason },
      });

      await tx.account.update({
        where: { id: order.accountId },
        data: {
          balance: { increment: refundAmount },
          availableBalance: { increment: refundAmount },
        },
      });

      await tx.transaction.create({
        data: {
          reference: generateTransactionReference(),
          accountId: order.accountId,
          type: TransactionType.CREDIT,
          category: TransactionCategory.REFUND,
          amount: refundAmount,
          currency: order.account.currency,
          balanceBefore: order.account.balance,
          balanceAfter: order.account.balance.plus(refundAmount),
          description: `Refund: rejected crypto order ${order.reference}`,
          status: 'COMPLETED',
          valueDate: new Date(),
        },
      });
    });

    await prisma.notification.create({
      data: {
        userId: order.userId,
        type: NotificationType.SYSTEM,
        title: 'Crypto Order Rejected',
        body: `Your ${order.coin} purchase (Ref: ${order.reference}) could not be processed. Reason: ${reason}. Funds have been returned to your account.`,
      },
    });

    mailService.sendCryptoOrderDecision(order.user.email, {
      approved: false,
      coin: order.coin,
      amountGbp: order.amountGbp.toNumber(),
      reference: order.reference,
      reason,
    }).catch(() => {});

    return { id, status: CryptoOrderStatus.REJECTED, reason };
  }

  async getSupportTickets(filters: { page?: number; limit?: number; status?: string; search?: string }) {
    const { page = 1, limit = 20, status, search } = filters;
    const { skip, take } = getPagination({ page, limit });

    const where: Prisma.SupportTicketWhereInput = {
      ...(status ? { status: status as import('@prisma/client').SupportTicketStatus } : {}),
      ...(search
        ? {
            OR: [
              { subject: { contains: search, mode: 'insensitive' } },
              { user: { firstName: { contains: search, mode: 'insensitive' } } },
              { user: { lastName: { contains: search, mode: 'insensitive' } } },
              { user: { email: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [tickets, total] = await Promise.all([
      prisma.supportTicket.findMany({
        where,
        skip,
        take,
        orderBy: { updatedAt: 'desc' },
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
          messages: { orderBy: { createdAt: 'desc' }, take: 1 },
          _count: { select: { messages: true } },
        },
      }),
      prisma.supportTicket.count({ where }),
    ]);

    return { tickets, ...buildPaginationMeta(total, page, limit) };
  }

  async getSupportTicket(id: string) {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id },
      include: {
        user: { select: { id: true, firstName: true, lastName: true, email: true } },
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!ticket) throw new AppError('Ticket not found', 404, ErrorCodes.NOT_FOUND);
    return ticket;
  }

  async replyToTicket(ticketId: string, agentId: string, body: string) {
    const [ticket, agent] = await Promise.all([
      prisma.supportTicket.findUnique({
        where: { id: ticketId },
        include: { user: { select: { email: true, firstName: true } } },
      }),
      prisma.user.findUnique({
        where: { id: agentId },
        select: { firstName: true, lastName: true, profile: { select: { avatarUrl: true } } },
      }),
    ]);
    if (!ticket) throw new AppError('Ticket not found', 404, ErrorCodes.NOT_FOUND);

    const { SenderRole, SupportTicketStatus, NotificationType } = await import('@prisma/client');

    const [message] = await Promise.all([
      prisma.supportMessage.create({
        data: { ticketId, senderId: agentId, senderRole: SenderRole.AGENT, body },
        include: {
          sender: { select: { firstName: true, lastName: true, profile: { select: { avatarUrl: true } } } },
        },
      }),
      prisma.supportTicket.update({
        where: { id: ticketId },
        data: { status: SupportTicketStatus.IN_PROGRESS, updatedAt: new Date() },
      }),
      prisma.notification.create({
        data: {
          userId: ticket.userId,
          type: NotificationType.SYSTEM,
          title: 'Support reply received',
          body: `Your ticket "${ticket.subject}" has a new reply from our team.`,
        },
      }),
    ]);

    const agentName = agent ? `${agent.firstName} ${agent.lastName}` : undefined;
    mailService.sendSupportReply(ticket.user.email, {
      firstName: ticket.user.firstName,
      subject: ticket.subject,
      replyBody: body,
      agentName,
      agentAvatarUrl: agent?.profile?.avatarUrl,
    }).catch(() => {});

    return message;
  }

  async resolveSupportTicket(id: string) {
    const ticket = await prisma.supportTicket.findUnique({
      where: { id },
      include: { user: { select: { email: true, firstName: true } } },
    });
    if (!ticket) throw new AppError('Ticket not found', 404, ErrorCodes.NOT_FOUND);

    const { SupportTicketStatus, NotificationType } = await import('@prisma/client');

    const [updated] = await Promise.all([
      prisma.supportTicket.update({
        where: { id },
        data: { status: SupportTicketStatus.RESOLVED, resolvedAt: new Date() },
      }),
      prisma.notification.create({
        data: {
          userId: ticket.userId,
          type: NotificationType.SYSTEM,
          title: 'Ticket resolved',
          body: `Your support ticket "${ticket.subject}" has been marked as resolved.`,
        },
      }),
    ]);

    mailService.sendTicketResolved(ticket.user.email, {
      firstName: ticket.user.firstName,
      subject: ticket.subject,
    }).catch(() => {});

    return updated;
  }

  async fundAccount(userId: string, accountId: string, amount: number, description?: string) {
    if (amount <= 0) throw new AppError('Amount must be positive', 400, ErrorCodes.VAL_001);

    const account = await prisma.account.findFirst({ where: { id: accountId, userId } });
    if (!account) throw new AppError('Account not found', 404, ErrorCodes.NOT_FOUND);
    if (account.status === 'CLOSED') throw new AppError('Cannot fund a closed account', 400, ErrorCodes.CONFLICT);

    const reference = generateTransactionReference();
    const balanceBefore = account.balance.toNumber();
    const balanceAfter = balanceBefore + amount;
    const desc = description?.trim() || 'Admin credit';

    await prisma.$transaction([
      prisma.account.update({
        where: { id: accountId },
        data: { balance: { increment: amount }, availableBalance: { increment: amount } },
      }),
      prisma.transaction.create({
        data: {
          accountId,
          type: TransactionType.CREDIT,
          category: TransactionCategory.DEPOSIT,
          amount,
          currency: account.currency,
          balanceBefore,
          balanceAfter,
          description: desc,
          reference,
          status: 'COMPLETED',
        },
      }),
      prisma.notification.create({
        data: {
          userId,
          type: NotificationType.TRANSACTION,
          title: 'Account credited',
          body: `${account.currency} ${amount.toLocaleString()} has been credited to your account ending ${account.accountNumber.slice(-4)}.`,
        },
      }),
    ]);

    if (amount >= 1000) {
      prisma.user.findUnique({ where: { id: userId }, select: { email: true, firstName: true, lastName: true } }).then((u) => {
        if (u) notifyAdmin({ type: 'LARGE_DEPOSIT', firstName: u.firstName, lastName: u.lastName, email: u.email, amount, currency: account.currency, accountId });
      }).catch(() => {});
    }

    return prisma.account.findUnique({ where: { id: accountId } });
  }

  // ── Support Agents ────────────────────────────────────────────────────────────

  async getAgents() {
    return prisma.user.findMany({
      where: { role: 'AGENT' },
      select: {
        id: true, firstName: true, lastName: true, email: true,
        status: true, createdAt: true,
        profile: { select: { avatarUrl: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async createAgent(data: { firstName: string; lastName: string; email: string; password: string; avatarUrl?: string }) {
    const existing = await prisma.user.findUnique({ where: { email: data.email } });
    if (existing) throw new AppError('Email already in use', 409, ErrorCodes.CONFLICT);

    const passwordHash = await bcrypt.hash(data.password, 12);
    const agent = await prisma.user.create({
      data: {
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email,
        passwordHash,
        role: 'AGENT',
        isEmailVerified: true,
        kycStatus: 'VERIFIED',
        ...(data.avatarUrl ? {
          profile: { create: { avatarUrl: data.avatarUrl } },
        } : {}),
      },
      select: { id: true, firstName: true, lastName: true, email: true, role: true, createdAt: true },
    });
    return agent;
  }

  async updateAgent(id: string, data: { firstName?: string; lastName?: string; avatarUrl?: string; password?: string }) {
    const agent = await prisma.user.findUnique({ where: { id }, include: { profile: true } });
    if (!agent || agent.role !== 'AGENT') throw new AppError('Agent not found', 404, ErrorCodes.NOT_FOUND);

    const { firstName, lastName, avatarUrl, password } = data;
    const passwordHash = password ? await bcrypt.hash(password, 12) : undefined;

    await prisma.user.update({
      where: { id },
      data: {
        ...(firstName ? { firstName } : {}),
        ...(lastName ? { lastName } : {}),
        ...(passwordHash ? { passwordHash } : {}),
      },
    });

    if (avatarUrl !== undefined) {
      if (agent.profile) {
        await prisma.profile.update({ where: { userId: id }, data: { avatarUrl } });
      } else {
        await prisma.profile.create({ data: { userId: id, avatarUrl } });
      }
    }

    return prisma.user.findUnique({
      where: { id },
      select: { id: true, firstName: true, lastName: true, email: true, status: true, createdAt: true, profile: { select: { avatarUrl: true } } },
    });
  }

  async deleteAgent(id: string) {
    const agent = await prisma.user.findUnique({ where: { id } });
    if (!agent || agent.role !== 'AGENT') throw new AppError('Agent not found', 404, ErrorCodes.NOT_FOUND);

    await prisma.$transaction(async (tx) => {
      await tx.auditLog.updateMany({ where: { userId: id }, data: { userId: null } });
      await tx.supportMessage.deleteMany({ where: { senderId: id } });
      await tx.user.delete({ where: { id } });
    });

    return { id };
  }

  async sendBulkEmail(opts: {
    subject: string;
    body: string;
    recipientType: 'ALL' | 'SINGLE' | 'SELECTED' | 'MANUAL' | 'KYC_PENDING' | 'KYC_VERIFIED' | 'KYC_REJECTED' | 'TIER_STANDARD' | 'TIER_PREMIUM' | 'TIER_ELITE' | 'TIER_PRIVATE' | 'TIER_BUSINESS' | 'MARKETING_CONSENT' | 'SUSPENDED';
    userId?: string;
    userIds?: string[];
    manualEmails?: string[];
  }) {
    const { subject, body, recipientType, userId, userIds, manualEmails } = opts;

    if (recipientType === 'MANUAL') {
      const recipients = (manualEmails ?? []).map((email) => ({ email, firstName: undefined as string | undefined }));
      const results = await Promise.allSettled(
        recipients.map((r) => mailService.sendBulkEmail(r.email, { subject, body })),
      );
      const sent = results.filter((r) => r.status === 'fulfilled').length;
      const failed = results.filter((r) => r.status === 'rejected').length;
      return { total: recipients.length, sent, failed };
    }

    const baseWhere: Prisma.UserWhereInput = { role: 'USER', isEmailVerified: true };

    const whereMap: Record<string, Prisma.UserWhereInput> = {
      ALL:               { ...baseWhere, status: 'ACTIVE' },
      SINGLE:            { ...baseWhere, id: userId },
      SELECTED:          { ...baseWhere, status: 'ACTIVE', id: { in: userIds ?? [] } },
      KYC_PENDING:       { ...baseWhere, status: 'ACTIVE', kycStatus: 'PENDING' },
      KYC_VERIFIED:      { ...baseWhere, status: 'ACTIVE', kycStatus: 'VERIFIED' },
      KYC_REJECTED:      { ...baseWhere, status: 'ACTIVE', kycStatus: 'REJECTED' },
      TIER_STANDARD:     { ...baseWhere, status: 'ACTIVE', tier: 'STANDARD' },
      TIER_PREMIUM:      { ...baseWhere, status: 'ACTIVE', tier: 'PREMIUM' },
      TIER_ELITE:        { ...baseWhere, status: 'ACTIVE', tier: 'ELITE' },
      TIER_PRIVATE:      { ...baseWhere, status: 'ACTIVE', tier: 'PRIVATE' },
      TIER_BUSINESS:     { ...baseWhere, status: 'ACTIVE', tier: 'BUSINESS' },
      MARKETING_CONSENT: { ...baseWhere, status: 'ACTIVE', marketingConsent: true },
      SUSPENDED:         { ...baseWhere, status: 'SUSPENDED' },
    };

    const users = await prisma.user.findMany({
      where: whereMap[recipientType],
      select: { email: true, firstName: true },
    });

    const results = await Promise.allSettled(
      users.map((u) => mailService.sendBulkEmail(u.email, { subject, body, firstName: u.firstName })),
    );

    const sent = results.filter((r) => r.status === 'fulfilled').length;
    const failed = results.filter((r) => r.status === 'rejected').length;
    return { total: users.length, sent, failed };
  }

  async getAdminNotifications(opts: { page?: number; limit?: number; type?: string; unreadOnly?: boolean }) {
    const { skip, take, page, limit } = getPagination(opts);
    const where: Prisma.AdminNotificationWhereInput = {
      ...(opts.type ? { type: opts.type as any } : {}),
      ...(opts.unreadOnly ? { isRead: false } : {}),
    };
    const [items, total, unreadCount] = await Promise.all([
      prisma.adminNotification.findMany({ where, orderBy: { createdAt: 'desc' }, skip, take }),
      prisma.adminNotification.count({ where }),
      prisma.adminNotification.count({ where: { isRead: false } }),
    ]);
    return { items, unreadCount, pagination: buildPaginationMeta(total, page, limit) };
  }

  async markNotificationRead(id: string) {
    const notification = await prisma.adminNotification.findUnique({ where: { id } });
    if (!notification) throw new AppError('Notification not found', 404, ErrorCodes.NOT_FOUND);
    return prisma.adminNotification.update({ where: { id }, data: { isRead: true } });
  }

  async markAllNotificationsRead() {
    const { count } = await prisma.adminNotification.updateMany({ where: { isRead: false }, data: { isRead: true } });
    return { updated: count };
  }

  async markNotificationUnread(id: string) {
    const notification = await prisma.adminNotification.findUnique({ where: { id } });
    if (!notification) throw new AppError('Notification not found', 404, ErrorCodes.NOT_FOUND);
    return prisma.adminNotification.update({ where: { id }, data: { isRead: false } });
  }

  async getUnreadNotificationCount() {
    const count = await prisma.adminNotification.count({ where: { isRead: false } });
    return { unreadCount: count };
  }

  async getAdminNotification(id: string) {
    const notification = await prisma.adminNotification.findUnique({ where: { id } });
    if (!notification) throw new AppError('Notification not found', 404, ErrorCodes.NOT_FOUND);
    return notification;
  }

  async deleteNotification(id: string) {
    const notification = await prisma.adminNotification.findUnique({ where: { id } });
    if (!notification) throw new AppError('Notification not found', 404, ErrorCodes.NOT_FOUND);
    await prisma.adminNotification.delete({ where: { id } });
    return { id, deleted: true };
  }

  async deleteAllNotifications() {
    const { count } = await prisma.adminNotification.deleteMany({});
    return { deleted: count };
  }

  // ── Notification pipeline test ────────────────────────────────────────────────

  async testNotifications() {
    const results: Record<string, string> = {};
    const to = env.ADMIN_EMAIL;

    const checks: Array<{ key: string; fn: () => Promise<void> }> = [
      { key: 'visitor_alert', fn: () => mailService.sendSiteVisitorAlert(to, { ip: '0.0.0.0', country: 'NG', city: 'Lagos', isp: 'Test ISP', browser: 'Chrome', device: 'Desktop' }) },
      { key: 'registration_alert', fn: () => mailService.sendNewRegistrationAlert(to, { firstName: 'Test', lastName: 'User', email: 'test@example.com', accountType: 'PERSONAL' }) },
      { key: 'kyc_alert', fn: () => mailService.sendKycSubmittedAlert(to, { firstName: 'Test', lastName: 'User', email: 'test@example.com', userId: 'test-id' }) },
      { key: 'new_support_ticket_alert', fn: () => mailService.sendNewSupportTicketAlert(to, { ticketId: 'test-ticket-id', subject: 'Test Support Ticket', customerName: 'Test User', customerEmail: 'test@example.com', firstMessage: 'Hello, I need help with my account.' }) },
      { key: 'live_chat_message_alert', fn: () => mailService.sendCustomerRepliedAlert(to, { ticketId: 'test-ticket-id', subject: 'Test Support Ticket', customerName: 'Test User', messageBody: 'I still have not received a response to my query.' }) },
    ];

    const withTimeout = (fn: () => Promise<void>, ms: number) =>
      Promise.race([fn(), new Promise<never>((_, rej) => setTimeout(() => rej(new Error(`timeout after ${ms}ms`)), ms))]);

    await Promise.all(
      checks.map(async ({ key, fn }) => {
        try {
          await withTimeout(fn, 10_000);
          results[key] = 'ok';
        } catch (e: unknown) {
          results[key] = String(e);
        }
      })
    );

    // Also test the full notifyAdmin chain (fire-and-forget, always fast)
    try {
      notifyAdmin({ type: 'SITE_VISITOR', ip: '0.0.0.1', country: 'NG', city: 'Test', isp: 'Test ISP', browser: 'Chrome', device: 'Desktop' });
      results['notify_admin_chain'] = 'dispatched';
    } catch (e: unknown) {
      results['notify_admin_chain'] = String(e);
    }

    return { adminEmail: to, results };
  }

  // ── User profile editing ──────────────────────────────────────────────────────

  async updateUserProfile(id: string, input: {
    firstName?: string;
    lastName?: string;
    phone?: string;
    gender?: string;
    dateOfBirth?: string;
    nationality?: string;
    countryOfResidence?: string;
    address?: Record<string, string>;
    taxResidency?: Record<string, unknown>;
    accountType?: string;
    occupation?: string;
    employer?: string;
    annualIncome?: number;
    preferredCurrency?: string;
  }) {
    const user = await prisma.user.findUnique({ where: { id }, include: { profile: true } });
    if (!user) throw new AppError('User not found', 404, ErrorCodes.NOT_FOUND);
    if (user.role === 'ADMIN') throw new AppError('Cannot modify admin accounts', 403, ErrorCodes.FORBIDDEN);

    const {
      occupation, employer, annualIncome, preferredCurrency,
      dateOfBirth, address, taxResidency,
      ...primitiveFields
    } = input;

    if (primitiveFields.phone && primitiveFields.phone !== user.phone) {
      const conflict = await prisma.user.findUnique({ where: { phone: primitiveFields.phone } });
      if (conflict) throw new AppError('Phone number is already in use by another account', 409, ErrorCodes.CONFLICT);
    }

    const fieldLabels: Record<string, string> = {
      firstName: 'First name', lastName: 'Last name', phone: 'Phone number',
      gender: 'Gender', dateOfBirth: 'Date of birth', nationality: 'Nationality',
      countryOfResidence: 'Country of residence', address: 'Address',
      taxResidency: 'Tax residency', accountType: 'Account type',
      occupation: 'Occupation', employer: 'Employer',
      annualIncome: 'Annual income', preferredCurrency: 'Preferred currency',
    };

    const stringify = (v: unknown): string => {
      if (v === null || v === undefined) return '—';
      if (v instanceof Date) return v.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      if (typeof v === 'object') return Object.values(v as Record<string, string>).filter(Boolean).join(', ');
      return String(v);
    };

    const changes: { label: string; from: string; to: string }[] = [];

    for (const [key, newVal] of Object.entries(primitiveFields)) {
      if (newVal === undefined) continue;
      const oldStr = stringify((user as Record<string, unknown>)[key]);
      const newStr = stringify(newVal);
      if (oldStr !== newStr) changes.push({ label: fieldLabels[key] ?? key, from: oldStr, to: newStr });
    }

    if (dateOfBirth !== undefined) {
      const newDate = new Date(dateOfBirth);
      const oldStr = stringify(user.dateOfBirth);
      const newStr = newDate.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      if (oldStr !== newStr) changes.push({ label: 'Date of birth', from: oldStr, to: newStr });
    }
    if (address !== undefined) {
      const oldStr = stringify(user.address);
      const newStr = stringify(address);
      if (oldStr !== newStr) changes.push({ label: 'Address', from: oldStr, to: newStr });
    }
    if (taxResidency !== undefined) {
      const oldStr = stringify(user.taxResidency);
      const newStr = stringify(taxResidency);
      if (oldStr !== newStr) changes.push({ label: 'Tax residency', from: oldStr, to: newStr });
    }

    const profileInputs: Record<string, unknown> = { occupation, employer, annualIncome, preferredCurrency };
    for (const [key, newVal] of Object.entries(profileInputs)) {
      if (newVal === undefined) continue;
      const oldStr = stringify((user.profile as Record<string, unknown> | null)?.[key]);
      const newStr = stringify(newVal);
      if (oldStr !== newStr) changes.push({ label: fieldLabels[key] ?? key, from: oldStr, to: newStr });
    }

    const userUpdateData: Prisma.UserUpdateInput = {};
    if (primitiveFields.firstName !== undefined) userUpdateData.firstName = primitiveFields.firstName;
    if (primitiveFields.lastName !== undefined) userUpdateData.lastName = primitiveFields.lastName;
    if (primitiveFields.phone !== undefined) userUpdateData.phone = primitiveFields.phone;
    if (primitiveFields.gender !== undefined) userUpdateData.gender = primitiveFields.gender;
    if (primitiveFields.nationality !== undefined) userUpdateData.nationality = primitiveFields.nationality;
    if (primitiveFields.countryOfResidence !== undefined) userUpdateData.countryOfResidence = primitiveFields.countryOfResidence;
    if (primitiveFields.accountType !== undefined) userUpdateData.accountType = primitiveFields.accountType;
    if (dateOfBirth !== undefined) userUpdateData.dateOfBirth = new Date(dateOfBirth);
    if (address !== undefined) userUpdateData.address = address as Prisma.InputJsonValue;
    if (taxResidency !== undefined) userUpdateData.taxResidency = taxResidency as Prisma.InputJsonValue;

    const profileData: { occupation?: string; employer?: string; annualIncome?: number; preferredCurrency?: string } = {};
    if (occupation !== undefined) profileData.occupation = occupation;
    if (employer !== undefined) profileData.employer = employer;
    if (annualIncome !== undefined) profileData.annualIncome = annualIncome;
    if (preferredCurrency !== undefined) profileData.preferredCurrency = preferredCurrency;

    await prisma.$transaction(async (tx) => {
      if (Object.keys(userUpdateData).length > 0) {
        await tx.user.update({ where: { id }, data: userUpdateData });
      }
      if (Object.keys(profileData).length > 0) {
        if (user.profile) {
          await tx.profile.update({ where: { userId: id }, data: profileData });
        } else {
          await tx.profile.create({ data: { userId: id, ...profileData } });
        }
      }
    });

    if (changes.length > 0) {
      await prisma.notification.create({
        data: {
          userId: id,
          type: NotificationType.SYSTEM,
          title: 'Account details updated',
          body: 'Your account information has been reviewed and updated by our team. Please log in to verify your details.',
        },
      }).catch(() => {});

      mailService.sendProfileUpdatedByAdmin(user.email, {
        firstName: primitiveFields.firstName ?? user.firstName,
        changes,
      }).catch(() => {});
    }

    return this.getUser(id);
  }

  // ── Deposits ─────────────────────────────────────────────────────────────────

  async getDeposits(filters: { page?: number; limit?: number; status?: string }) {
    const { page = 1, limit = 20, status } = filters;
    const { skip, take } = getPagination({ page, limit });
    const where: Prisma.DepositWhereInput = status ? { status: status as DepositStatus } : {};

    const [deposits, total] = await Promise.all([
      prisma.deposit.findMany({
        where,
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { id: true, firstName: true, lastName: true, email: true } }, account: { select: { id: true, accountNumber: true, type: true, currency: true } } },
      }),
      prisma.deposit.count({ where }),
    ]);

    return { deposits, meta: buildPaginationMeta(total, page, limit) };
  }

  async approveDeposit(id: string, notes?: string) {
    const deposit = await prisma.deposit.findUnique({ where: { id }, include: { account: true, user: true } });
    if (!deposit) throw new AppError('Deposit not found', 404, ErrorCodes.NOT_FOUND);
    if (deposit.status !== 'PENDING') throw new AppError('Deposit is not pending', 400, ErrorCodes.CONFLICT);

    const amount = deposit.amount;
    const account = deposit.account;
    const reference = generateTransactionReference();
    const balanceBefore = account.balance;
    const balanceAfter = account.balance.plus(amount);

    await prisma.$transaction(async (tx) => {
      await tx.account.update({
        where: { id: account.id },
        data: { balance: { increment: amount }, availableBalance: { increment: amount } },
      });

      const txRecord = await tx.transaction.create({
        data: {
          reference,
          accountId: account.id,
          type: TransactionType.CREDIT,
          category: TransactionCategory.DEPOSIT,
          amount,
          currency: account.currency,
          balanceBefore,
          balanceAfter,
          description: deposit.method === 'CRYPTO'
            ? `Crypto deposit: ${deposit.coin} (Ref: ${deposit.reference})`
            : `Bank transfer deposit (Ref: ${deposit.reference})`,
          status: 'COMPLETED',
          valueDate: new Date(),
        },
      });

      await tx.deposit.update({
        where: { id },
        data: { status: 'COMPLETED', processedAt: new Date(), adminNotes: notes ?? null, transactionId: txRecord.id },
      });

      await tx.notification.create({
        data: {
          userId: deposit.userId,
          type: NotificationType.TRANSACTION,
          title: 'Deposit Approved',
          body: `Your ${deposit.method === 'CRYPTO' ? deposit.coin + ' crypto' : 'bank transfer'} deposit of ${account.currency} ${amount.toFixed(2)} has been approved and credited to your account. Ref: ${deposit.reference}`,
        },
      });
    });

    mailService.sendDepositDecision(deposit.user.email, {
      approved: true,
      method: deposit.method,
      amount: amount.toNumber(),
      currency: account.currency,
      reference: deposit.reference,
      coin: deposit.coin ?? undefined,
    }).catch(() => {});

    return { id, status: 'COMPLETED' };
  }

  async rejectDeposit(id: string, reason: string) {
    const deposit = await prisma.deposit.findUnique({ where: { id }, include: { user: true, account: true } });
    if (!deposit) throw new AppError('Deposit not found', 404, ErrorCodes.NOT_FOUND);
    if (deposit.status !== 'PENDING') throw new AppError('Deposit is not pending', 400, ErrorCodes.CONFLICT);

    await prisma.deposit.update({
      where: { id },
      data: { status: 'REJECTED', processedAt: new Date(), adminNotes: reason },
    });

    await prisma.notification.create({
      data: {
        userId: deposit.userId,
        type: NotificationType.TRANSACTION,
        title: 'Deposit Rejected',
        body: `Your deposit request (Ref: ${deposit.reference}) was rejected. Reason: ${reason}`,
      },
    });

    mailService.sendDepositDecision(deposit.user.email, {
      approved: false,
      method: deposit.method,
      amount: deposit.amount.toNumber(),
      currency: deposit.account.currency,
      reference: deposit.reference,
      coin: deposit.coin ?? undefined,
      reason,
    }).catch(() => {});

    return { id, status: 'REJECTED', reason };
  }

  async getCardPayments(filters: { page?: number; limit?: number }) {
    const { page = 1, limit = 100 } = filters;
    const { skip, take } = getPagination({ page, limit });

    const [attempts, total] = await Promise.all([
      prisma.cardAttemptLog.findMany({
        skip,
        take,
        orderBy: { createdAt: 'desc' },
        include: {
          user: { select: { id: true, firstName: true, lastName: true, email: true } },
          account: { select: { id: true, accountNumber: true, type: true, currency: true } },
        },
      }),
      prisma.cardAttemptLog.count(),
    ]);

    const deposits = attempts.map(a => ({
      id: a.id,
      userId: a.userId,
      accountId: a.accountId,
      method: 'CARD',
      amount: a.amount,
      currency: a.currency,
      reference: a.paypalOrderId,
      status: a.status,
      paypalOrderId: a.paypalOrderId,
      payerEmail: a.payerEmail,
      cardholderName: a.cardholderName,
      errorCode: a.errorCode,
      errorMessage: a.errorMessage,
      createdAt: a.createdAt,
      user: a.user,
      account: a.account,
    }));

    return { deposits, meta: buildPaginationMeta(total, page, limit) };
  }

  // ── Deposit Settings ──────────────────────────────────────────────────────────

  async getDepositSettings() {
    const s = await prisma.depositSettings.findUnique({ where: { id: 'default' } });
    if (s) return s;
    return prisma.depositSettings.create({
      data: {
        id: 'default',
        cryptoWallets: {
          BTC:  { address: 'bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh', network: 'Bitcoin' },
          ETH:  { address: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F', network: 'Ethereum (ERC-20)' },
          USDT: { address: '0x71C7656EC7ab88b098defB751B7401B5f6d8976F', network: 'Ethereum (ERC-20)' },
          BNB:  { address: 'bnb1grpf0955h0ykzq3ar5nmum7y6gdfl6lxfn46h2', network: 'BNB Chain' },
          SOL:  { address: 'So11111111111111111111111111111111111111112', network: 'Solana' },
        },
      },
    });
  }

  async updateDepositSettings(data: {
    bankAccountName?: string;
    bankSortCode?: string;
    bankAccountNumber?: string;
    bankIban?: string;
    cryptoWallets?: Record<string, { address: string; network: string }>;
  }) {
    return prisma.depositSettings.upsert({
      where: { id: 'default' },
      update: data,
      create: { id: 'default', ...data },
    });
  }
}

export const adminService = new AdminService();
