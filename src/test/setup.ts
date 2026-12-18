import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import { abortAllActiveNimiOperations, setRequireRuntimeOverride } from '../nimi/runtime';

beforeEach(() => {
  window.localStorage.clear();
  setRequireRuntimeOverride(null);
});

afterEach(() => {
  abortAllActiveNimiOperations();
  setRequireRuntimeOverride(null);
  cleanup();
});
