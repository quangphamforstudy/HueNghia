import { defineQuery, OPERATION_WRITES } from '@/shared/api';
import { listPriceFrames } from './pricingApi';

/** Quản lý giá — danh mục Admin: không đổi khi bán vé / trung chuyển / kết phơi / kế toán (keepOnWrite). */
export const pricingQueries = {
  priceFrames: () => defineQuery({ queryKey: ['pricing', 'priceFrames'], queryFn: ({ signal }) => listPriceFrames(signal), keepOnWrite: OPERATION_WRITES }),
};
