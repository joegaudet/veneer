import js from '@eslint/js'
import tseslint from 'typescript-eslint'
import prettier from 'eslint-config-prettier'
import globals from 'globals'

// All the packages are plain TypeScript now. An Ember package adds eslint-plugin-ember here,
// as in Dovetail.
export default tseslint.config(
  {
    ignores: [
      '**/dist/**',
      '**/*.d.ts',
      'docs/**',
      '.skillsaw/**',
      'scripts/release-kit/**',
      'scripts/workbench-footer/**',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],
    },
  },
  {
    // Tests and build tooling are not in the publishable projects, so they use the tools project.
    files: [
      '*.config.ts',
      'eslint.config.js',
      'packages/*/tsup.config.ts',
      'packages/*/tests/**/*.ts',
    ],
    languageOptions: {
      parserOptions: {
        projectService: false,
        project: './tsconfig.tools.json',
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    // The scripts are plain Node modules. No TypeScript project has them.
    files: ['scripts/**/*.mjs'],
    languageOptions: {
      parserOptions: { projectService: false, project: null },
      globals: globals.node,
    },
  },
  prettier,
)
