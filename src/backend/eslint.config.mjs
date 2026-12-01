import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/**
 * ESLint + luật phụ thuộc theo module (cùng tinh thần FSD của frontend) cho backend.
 *
 * Tầng (trên → dưới): app (main.ts, app.module.ts) > modules/* > common + prisma.service.
 *   1. Chỉ import tầng THẤP HƠN. `common` và `prisma.service` không được import `modules` hay `app`; `modules` không import `app`.
 *   2. Không import chéo giữa các module (`modules/a.ts` → `modules/b.ts`). Cần dùng chung thì đưa xuống `common/`.
 *   3. Chỉ app.module.ts được import module, và chỉ qua file/`index.ts` của module (không vào sâu `modules/<x>/<segment>`).
 * Backend dùng import tương đối (không có bí danh `@/`) nên luật viết theo đường dẫn tương đối.
 */

const restrict = (...patterns) => ({
  'no-restricted-imports': ['error', { patterns }],
});
const UP = { group: ['../main', '../app.module'], message: 'Phụ thuộc: không import ngược lên tầng app.' };
const CROSS = { group: ['./*', './**'], message: 'Phụ thuộc: không import chéo module — đưa phần dùng chung xuống common/.' };
const DEEP = { group: ['./modules/*/*', './modules/*/**'], message: 'Phụ thuộc: chỉ import module qua file/index.ts của module, không vào sâu.' };

export default tseslint.config(
  { ignores: ['node_modules/**', 'dist/**', 'prisma/**', 'scripts/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  { rules: { '@typescript-eslint/no-unused-vars': 'off', '@typescript-eslint/no-unused-expressions': ['error', { allowTernary: true }] } }, // tsc đã kiểm tra biến thừa
  { files: ['src/modules/**/*.ts'], rules: restrict(UP, CROSS) },
  {
    files: ['src/common/**/*.ts'],
    rules: restrict(UP, { group: ['../modules', '../modules/**'], message: 'Phụ thuộc: common không được import modules (tầng trên).' }),
  },
  {
    files: ['src/prisma.service.ts'],
    rules: restrict(
      { group: ['./main', './app.module', './modules/**', './common/**'], message: 'Phụ thuộc: prisma.service là tầng thấp nhất, không import tầng trên.' },
    ),
  },
  { files: ['src/app.module.ts', 'src/main.ts'], rules: restrict(DEEP) },
);
