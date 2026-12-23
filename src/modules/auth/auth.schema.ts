import { z } from 'zod';
import { isSupportedCurrency } from '../../shared/constants/currencies';

export const registerSchema = z.object({
  firstName: z.string().min(1).max(50).trim(),
  lastName: z.string().min(1).max(50).trim(),
  email: z.string().email().toLowerCase().trim(),
  phone: z.string().regex(/^\+?[1-9]\d{7,14}$/).optional(),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must contain at least one uppercase letter')
    .regex(/[0-9]/, 'Password must contain at least one number'),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']).optional(),
  dateOfBirth: z.string().date().optional(),
  nationality: z.string().length(2).toUpperCase().optional(),
  countryOfResidence: z.string().optional(),
  taxResidency: z.array(z.string()).optional(),
  accountType: z.enum(['PERSONAL', 'STUDENT', 'JOINT', 'BUSINESS', 'PREMIUM']).optional(),
  currency: z.string().refine(isSupportedCurrency, { message: 'Unsupported currency code' }).optional().default('GBP'),
  ssn: z.string().regex(/^\d{3}-\d{2}-\d{4}$/).optional(),
});

export const loginSchema = z.object({
  // identifier accepts email address or account number; email is kept for backwards compat
  identifier: z.string().min(1).trim().optional(),
  email: z.string().trim().optional(),
  password: z.string().min(1),
  deviceName: z.string().optional(),
}).refine((d) => d.identifier ?? d.email, {
  message: 'Email address or account number is required',
  path: ['identifier'],
});

export const verifyEmailSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
  code: z.string().length(6),
});

export const resendVerificationSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
});

export const forgotPasswordSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
});

export const resetPasswordSchema = z.object({
  email: z.string().email().toLowerCase().trim(),
  code: z.string().length(6),
  newPassword: z
    .string()
    .min(8)
    .regex(/[A-Z]/)
    .regex(/[0-9]/),
});

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(1),
});

export const setup2FASchema = z.object({
  method: z.enum(['TOTP', 'EMAIL', 'BOTH']).optional().default('TOTP'),
});

export const twoFaEnableSchema = z.object({
  method: z.enum(['TOTP', 'EMAIL', 'BOTH']).optional().default('TOTP'),
  token: z.string().length(6),
});

export const twoFaDisableSchema = z.object({
  password: z.string().min(1),
  token: z.string().length(6),
});

export const twoFaVerifySchema = z.object({
  tempToken: z.string().min(1),
  token: z.string().length(6).optional(),
  recoveryCode: z.string().min(1).optional(),
}).refine((d) => d.token || d.recoveryCode, {
  message: 'Either a 6-digit code or a recovery code is required',
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
