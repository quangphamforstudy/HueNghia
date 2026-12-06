import { UserFacingError } from '@/shared/api';
import { isSafeCheckoutUrl, storefrontApi } from '@/entities/storefront';

/**
 * Xin địa chỉ cổng VNPAY cho đơn rồi chuyển khách sang đó (rời trang). Địa chỉ không phải http(s) thì coi là lỗi, không chuyển.
 * Ném lỗi (ApiError / UserFacingError) để nơi gọi hiện thông báo: 409 ORDER_EXPIRED / ORDER_CLOSED, 503 cổng chưa sẵn sàng...
 */
export async function payAndRedirect(orderCode: string): Promise<void> {
  const { checkoutUrl } = await storefrontApi.startPayment(orderCode);
  if (!isSafeCheckoutUrl(checkoutUrl)) throw new UserFacingError('Không mở được cổng thanh toán. Vui lòng thử lại hoặc liên hệ nhà xe.');
  window.location.assign(checkoutUrl);
}
