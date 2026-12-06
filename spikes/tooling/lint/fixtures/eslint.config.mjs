import ember from 'eslint-plugin-ember/recommended';
import migration from 'eslint-plugin-ember/configs/template-lint-migration';
import tsParser from '@typescript-eslint/parser';
import veneer from '../eslint-plugin-veneer.mjs';

const useVeneer = process.env.VENEER === '1';

export default [
  ...migration,
  {
    ...ember.configs.gts,
    languageOptions: { ...ember.configs.gts.languageOptions, parserOptions: { ...ember.configs.gts.languageOptions.parserOptions, parser: tsParser } },
    rules: { ...ember.configs.gts.rules, ...migration.at(-1).rules },
    ...(useVeneer ? { processor: veneer.processors.veneer } : {}),
  },
];
