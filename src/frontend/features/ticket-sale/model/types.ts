/** Quyền thao tác vé của người đang đăng nhập (B16): sell_ticket bao gồm book_ticket; change_price mở ô giá khi giá đã tra được. */
export interface BookingPerms {
  canBook: boolean;
  canSell: boolean;
  changePrice: boolean;
}
