import js from '@eslint/js';
import tseslint from 'typescript-eslint';
export default tseslint.config({ ignores: ['**/dist/**', '**/.next/**', '**/node_modules/**', '**/next-env.d.ts', '**/src/generated/prisma/**'] }, js.configs.recommended, ...tseslint.configs.recommended);
