import qrcode from 'qrcode-generator';

/**
 * Chuỗi → "chuỗi nhị phân" mỗi ký tự là MỘT byte UTF-8. Thư viện mặc định lấy `charCode & 0xff` cho chế độ Byte nên chữ có dấu (tên khách,
 * tên tuyến) sẽ hỏng nếu đưa thẳng; mã hoá trước thì máy quét đọc lại đúng UTF-8.
 */
export const utf8Binary = (text: string) => Array.from(new TextEncoder().encode(text), (b) => String.fromCharCode(b)).join('');

/**
 * Ảnh SVG của mã QR (vẽ ngay trong trình duyệt, không gọi dịch vụ ngoài). Mức sửa lỗi M: vé in nhiệt 80mm vẫn quét được khi hơi mờ / gấp.
 * `scalable` → kích thước theo CSS nơi đặt (ô .qr-img trên vé).
 */
export function qrSvg(text: string): string {
  const qr = qrcode(0, 'M');
  qr.addData(utf8Binary(text), 'Byte');
  qr.make();
  return qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
}
