/** Hai danh sách có cùng các phần tử (không xét thứ tự, không có phần tử lặp). */
export const sameSet = <T>(a: readonly T[], b: readonly T[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Bản sao sâu dữ liệu thuần JSON (kho dữ liệu giả trả bản sao để trang không sửa nhầm dữ liệu gốc). */
export const deepClone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
