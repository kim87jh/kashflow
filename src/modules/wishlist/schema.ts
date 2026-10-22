import { z } from 'zod';
import { dateSchema, idSchema, moneySchema } from '@/modules/ledger/schema';
export const wishlistStatuses = ['planned', 'purchased', 'cancelled'] as const;
export const wishlistCategories = [
  '전자제품',
  '신발',
  '의류',
  '가방·잡화',
  '뷰티',
  '가구·인테리어',
  '생활용품',
  '도서',
  '취미',
  '기타',
] as const;
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .default(null)
    .transform((v) => (v ? v : null));
export const webUrlSchema = z
  .string()
  .trim()
  .max(2000, '링크가 너무 깁니다.')
  .refine((value) => {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
    } catch {
      return false;
    }
  }, 'http 또는 https로 시작하는 주소를 입력해 주세요.');
const optionalUrl = webUrlSchema
  .nullable()
  .default(null)
  .or(z.literal('').transform(() => null));
export const wishlistItemSchema = z
  .object({
    id: idSchema.optional(),
    name: z.string().trim().min(1, '상품명을 입력해 주세요.').max(200),
    category: optionalText(40),
    price: moneySchema.nullable().default(null),
    releaseOn: dateSchema.nullable().default(null),
    url: optionalUrl,
    imageUrl: optionalUrl,
    note: optionalText(1000),
    status: z.enum(wishlistStatuses).default('planned'),
    cancelReason: optionalText(500),
  })
  .superRefine((v, c) => {
    if (v.status === 'cancelled' && !v.cancelReason)
      c.addIssue({ code: 'custom', message: '취소 사유를 입력해 주세요.', path: ['cancelReason'] });
  })
  .transform((v) => ({ ...v, cancelReason: v.status === 'cancelled' ? v.cancelReason : null }));
export const wishlistRecord = z.object({
  id: idSchema,
  version: z.number().int().positive(),
  name: z.string(),
  category: z.string().nullable(),
  price: z.string().nullable(),
  releaseOn: z.string().nullable(),
  url: z.string().nullable(),
  imageUrl: z.string().nullable(),
  note: z.string().nullable(),
  status: z.enum(wishlistStatuses),
  cancelReason: z.string().nullable(),
  statusChangedAt: z.string(),
});
export const previewRequestSchema = z.object({ url: webUrlSchema });
