// expo-crypto is a native module; in Node tests, back randomUUID with Node's implementation.
// jest.mock factories are hoisted above imports, so require() is the only way in.
jest.mock('expo-crypto', () => ({
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  randomUUID: () => (require('node:crypto') as typeof import('node:crypto')).randomUUID(),
}));
