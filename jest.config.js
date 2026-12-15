/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  // Schema and DB tests are pure logic: run them in Node so better-sqlite3 (devDependency only) can load.
  testEnvironment: 'node',
  roots: ['<rootDir>/__tests__'],
  testMatch: ['**/*.test.ts'],
  setupFiles: ['<rootDir>/__tests__/support/setup.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
  },
};
