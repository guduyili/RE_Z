import type { StateStorage } from 'zustand/middleware';

const memoryNoopStorage: StateStorage = {
  getItem: () => null,
  setItem: () => undefined,
  removeItem: () => undefined,
};

function getStorage(): StateStorage {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : memoryNoopStorage;
  } catch {
    return memoryNoopStorage;
  }
}

export const safeStorage: StateStorage = {
  getItem(name) {
    try {
      return getStorage().getItem(name);
    } catch {
      return null;
    }
  },
  setItem(name, value) {
    try {
      getStorage().setItem(name, value);
    } catch {
      // Blocked or full localStorage must leave the in-memory run playable.
    }
  },
  removeItem(name) {
    try {
      getStorage().removeItem(name);
    } catch {
      // Storage can become unavailable after the run starts.
    }
  },
};
