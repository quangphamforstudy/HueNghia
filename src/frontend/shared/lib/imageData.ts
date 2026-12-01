/** Ảnh bài đăng lưu thẳng dạng data URL (ERD_TuyenDung: `image` = data URL hoặc rỗng) nên phải thu nhỏ trước khi gửi. */
export const MAX_IMAGE_FILE_BYTES = 8 * 1024 * 1024;

/**
 * Đọc file ảnh → data URL JPEG đã thu nhỏ (cạnh dài tối đa `maxSide`, nền trắng cho ảnh trong suốt).
 * Ném Error có câu tiếng Việt nếu không phải ảnh / quá lớn / không đọc được.
 */
export async function imageFileToDataUrl(file: File, maxSide = 1280, quality = 0.82): Promise<string> {
  if (!file.type.startsWith('image/')) throw new Error('Tệp đã chọn không phải ảnh.');
  if (file.size > MAX_IMAGE_FILE_BYTES) throw new Error('Ảnh quá lớn (tối đa 8 MB).');
  const bitmap = await createImageBitmap(file).catch(() => {
    throw new Error('Không đọc được ảnh này. Hãy chọn ảnh JPG, PNG hoặc WEBP.');
  });
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Trình duyệt không xử lý được ảnh.');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', quality);
}
