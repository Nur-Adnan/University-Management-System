// Flat config (ESLint 10). Single root config lints both apps + packages.
// ponytail: typescript-eslint "recommended" (non type-checked) covers the whole repo with
// minimal risk. Add the type-checked config / framework rules (e.g. eslint-config-next) in a
// later hardening pass if we want stricter linting.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/.next/**',
      '**/node_modules/**',
      '**/coverage/**',
      '**/.turbo/**',
      '**/.remember/**',
      '**/next-env.d.ts',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  // Disables ESLint rules that conflict with Prettier; must be last.
  prettier,
);
