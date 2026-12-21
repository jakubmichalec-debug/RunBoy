import { keepStorage, type StorageLike } from './persist';

const storage = (isPersisted: boolean, grants: boolean): StorageLike & { asked: number } => {
  const s = {
    asked: 0,
    persisted: async () => isPersisted,
    persist: async () => {
      s.asked += 1;
      return grants;
    },
  };
  return s;
};

describe('keepStorage', () => {
  it('does not ask again when the data is already kept', async () => {
    const s = storage(true, true);
    expect(await keepStorage(s)).toBe('kept');
    expect(s.asked).toBe(0);
  });

  it('asks the browser to keep the data and reports a yes', async () => {
    const s = storage(false, true);
    expect(await keepStorage(s)).toBe('granted');
    expect(s.asked).toBe(1);
  });

  it('reports a no without failing', async () => {
    expect(await keepStorage(storage(false, false))).toBe('denied');
  });

  it('copes with browsers without the API', async () => {
    expect(await keepStorage(undefined)).toBe('unsupported');
    expect(await keepStorage({} as StorageLike)).toBe('unsupported');
  });

  it('never throws when the browser call fails', async () => {
    const failing: StorageLike = {
      persisted: async () => false,
      persist: async () => {
        throw new Error('blocked');
      },
    };
    expect(await keepStorage(failing)).toBe('failed');
  });
});
