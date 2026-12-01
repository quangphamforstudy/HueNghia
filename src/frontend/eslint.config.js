import js from '@eslint/js';
import pluginQuery from '@tanstack/eslint-plugin-query';
import reactHooks from 'eslint-plugin-react-hooks';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * ESLint + luật Feature-Sliced Design (FSD) cho frontend.
 *
 * Luật FSD được diễn đạt bằng `no-restricted-imports` (đủ cho dự án này, không cần plugin riêng vì mọi import
 * liên slice đều dùng bí danh `@/<tầng>/<slice>`):
 *   1. Chỉ import từ tầng THẤP HƠN (app > pages > widgets > features > entities > shared). Không import ngược lên.
 *   2. Không import chéo giữa các slice cùng tầng (vd. entity này dùng entity kia). Dùng import tương đối trong chính slice.
 *   3. Chỉ import slice khác qua Public API (`@/entities/transport`), không vào sâu (`@/entities/transport/api/...`).
 *      File test được phép import sâu và import lên tầng trên (test tích hợp); luật chéo slice vẫn áp dụng.
 */

const LAYERS = ['app', 'pages', 'widgets', 'features', 'entities', 'shared'];
const ABOVE = {
  app: [],
  pages: ['app'],
  widgets: ['app', 'pages'],
  features: ['app', 'pages', 'widgets'],
  entities: ['app', 'pages', 'widgets', 'features'],
  shared: ['app', 'pages', 'widgets', 'features', 'entities'],
};
// Tầng có slice: import vào sâu 1 slice (`@/<tầng>/<slice>/<segment>`) là sai; `shared` chia theo segment nên được phép.
const SLICED = ['pages', 'widgets', 'features', 'entities'];

const patterns = (layer, { allowDeep, allowUpper = false }) => [
  ...(allowUpper ? [] : ABOVE[layer]).map((upper) => ({
    group: [`@/${upper}`, `@/${upper}/**`],
    message: `FSD: tầng "${layer}" không được import tầng trên "${upper}".`,
  })),
  ...(SLICED.includes(layer)
    ? [
        {
          group: [`@/${layer}/*`, `@/${layer}/*/**`],
          message: `FSD: không import chéo slice cùng tầng "${layer}" — gộp logic xuống tầng thấp hơn hoặc dùng import tương đối trong chính slice.`,
        },
      ]
    : []),
  ...(allowDeep
    ? []
    : SLICED.filter((l) => l !== layer).map((lower) => ({
        group: [`@/${lower}/*/*`, `@/${lower}/*/**`],
        message: `FSD: chỉ import slice "${lower}" qua Public API (index.ts), không import sâu vào segment.`,
      }))),
];

const fsdRules = LAYERS.flatMap((layer) => [
  {
    files: [`${layer}/**/*.{ts,tsx}`],
    ignores: [`${layer}/**/*.test.{ts,tsx}`],
    rules: { 'no-restricted-imports': ['error', { patterns: patterns(layer, { allowDeep: false }) }] },
  },
  {
    files: [`${layer}/**/*.test.{ts,tsx}`],
    // Test tích hợp (vd. kiểm thử lớp API qua nhiều entity, hoặc điều hướng qua nhiều trang) được import lên tầng trên và vào sâu slice.
    rules: { 'no-restricted-imports': ['error', { patterns: patterns(layer, { allowDeep: true, allowUpper: true }) }] },
  },
]);

export default tseslint.config(
  { ignores: ['node_modules/**', 'dist/**', 'dist-e2e/**', 'coverage/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  // TanStack Query: exhaustive-deps bắt `queryKey` thiếu biến dùng trong `queryFn` — áp cho mọi `defineQuery({ queryKey, queryFn })` ở entity.
  ...pluginQuery.configs['flat/recommended'],
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      // Bộ luật đầy đủ của react-hooks v7: ngoài rules-of-hooks / exhaustive-deps còn bắt setState đồng bộ trong effect, đọc / ghi ref
      // lúc render, gọi hàm không thuần (Date.now...) lúc render, sửa giá trị sau khi đã đưa vào JSX...
      ...reactHooks.configs['recommended-latest'].rules,
      'react-hooks/exhaustive-deps': 'warn',
      // Chỉ có nghĩa khi build bằng React Compiler (báo compiler bỏ qua component vì không giữ được useMemo / useCallback tự viết).
      // Dự án KHÔNG dùng React Compiler → tắt; bật lại nếu sau này thêm compiler.
      'react-hooks/preserve-manual-memoization': 'off',
      // tsc (noUnusedLocals/noUnusedParameters) đã kiểm tra biến thừa — tránh báo trùng.
      '@typescript-eslint/no-unused-vars': 'off',
    },
  },
  {
    // Kết thúc dòng LF (xem .editorconfig / .gitattributes ở thư mục gốc). Các file dưới đây ĐÃ commit bằng CRLF
    // từ trước nên giữ nguyên, tránh một commit đổi toàn bộ file đăng nhập / đổi mật khẩu.
    files: ['**/*.{ts,tsx,js}'],
    ignores: [
      'features/auth-by-username/ui/LoginForm.tsx',
      'features/change-password/ui/ChangePasswordForm.tsx',
      'pages/change-password/ui/ChangePasswordPage.tsx',
      'pages/login/ui/LoginPage.tsx',
      'shared/ui/PasswordField/PasswordField.tsx',
    ],
    rules: { 'linebreak-style': ['error', 'unix'] },
  },
  {
    files: ['vite.config.ts', 'eslint.config.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  ...fsdRules,
);
