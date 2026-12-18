// ESLint (flat config). Scope: agro-erp only for now; other projects can opt in later.
// `npm run lint:agro` runs it, and CI runs the same script in the "Workspace build" job.
// Errors block CI. `no-explicit-any` is a warning while the existing uses are typed step by step.
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    files: ['projects/agro-erp/src/**/*.ts'],
    extends: [tseslint.configs.recommended],
    rules: {
      // Use ToastService / app-confirm-action-modal instead of native dialogs.
      'no-alert': 'error',
      'no-debugger': 'error',
      // console.warn / console.error stay; plain logs go through LoggerService.
      'no-console': ['error', { allow: ['warn', 'error'] }],
      '@typescript-eslint/no-explicit-any': 'warn',
    },
  },
  {
    // Specs may use `any` for mocks.
    files: ['projects/agro-erp/src/**/*.spec.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
);
