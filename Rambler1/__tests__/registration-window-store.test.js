import {
  REGISTRATION_WINDOW_KEY,
  loadSavedWindow,
  saveWindow,
  clearSavedWindow,
  getSavedWindow,
  __resetWindowStoreForTests,
} from '../registration-window-store';

jest.mock('../AppContext', () => ({ useAppContext: () => ({}) }));

const fakeStorage = (initial = {}) => {
  const data = { ...initial };
  return {
    data,
    getItem: jest.fn(async (k) => (k in data ? data[k] : null)),
    setItem: jest.fn(async (k, v) => { data[k] = v; }),
    removeItem: jest.fn(async (k) => { delete data[k]; }),
  };
};

const OPENS = new Date(2027, 3, 13, 10, 0);

beforeEach(() => __resetWindowStoreForTests());

describe('saveWindow', () => {
  it('stores the time with its term and account, and updates readers at once', async () => {
    const storage = fakeStorage();
    const ok = await saveWindow({ uid: 'u1', termCode: '1276', opensAt: OPENS }, storage);
    expect(ok).toBe(true);
    expect(JSON.parse(storage.data[REGISTRATION_WINDOW_KEY])).toEqual({
      uid: 'u1', termCode: '1276', opensAt: OPENS.toISOString(),
    });
    expect(getSavedWindow()).toEqual({ uid: 'u1', termCode: '1276', opensAt: OPENS.toISOString() });
  });

  it('reports a failed write but keeps the time for this session', async () => {
    const storage = fakeStorage();
    storage.setItem.mockRejectedValueOnce(new Error('disk full'));
    const ok = await saveWindow({ uid: 'u1', termCode: '1276', opensAt: OPENS }, storage);
    expect(ok).toBe(false);
    expect(getSavedWindow().opensAt).toBe(OPENS.toISOString());
  });

  it('refuses a bad date or a missing account', async () => {
    const storage = fakeStorage();
    expect(await saveWindow({ uid: 'u1', termCode: '1276', opensAt: 'soon' }, storage)).toBe(false);
    expect(await saveWindow({ uid: null, termCode: '1276', opensAt: OPENS }, storage)).toBe(false);
    expect(storage.setItem).not.toHaveBeenCalled();
    expect(getSavedWindow()).toBeNull();
  });
});

describe('loadSavedWindow', () => {
  const stored = (v) => fakeStorage({ [REGISTRATION_WINDOW_KEY]: JSON.stringify(v) });

  it('reads back what was saved for this account', async () => {
    const storage = stored({ uid: 'u1', termCode: '1276', opensAt: OPENS.toISOString() });
    const got = await loadSavedWindow('u1', storage);
    expect(got).toEqual({ uid: 'u1', termCode: '1276', opensAt: OPENS.toISOString() });
    expect(getSavedWindow()).toEqual(got);
  });

  it("ignores another account's time on the same phone", async () => {
    const storage = stored({ uid: 'someone-else', termCode: '1276', opensAt: OPENS.toISOString() });
    expect(await loadSavedWindow('u1', storage)).toBeNull();
    expect(getSavedWindow()).toBeNull();
  });

  it('treats unreadable or malformed data as nothing saved', async () => {
    expect(await loadSavedWindow('u1', fakeStorage({ [REGISTRATION_WINDOW_KEY]: '{not json' }))).toBeNull();
    expect(await loadSavedWindow('u1', stored({ uid: 'u1', termCode: '1276', opensAt: 'soon' }))).toBeNull();
    expect(await loadSavedWindow('u1', stored({ uid: 'u1', opensAt: OPENS.toISOString() }))).toBeNull();
    const broken = fakeStorage();
    broken.getItem.mockRejectedValueOnce(new Error('nope'));
    expect(await loadSavedWindow('u1', broken)).toBeNull();
  });

  it('clears a previous account’s time from memory when the next account has none', async () => {
    await saveWindow({ uid: 'u1', termCode: '1276', opensAt: OPENS }, fakeStorage());
    await loadSavedWindow('u2', fakeStorage());
    expect(getSavedWindow()).toBeNull();
  });
});

describe('clearSavedWindow', () => {
  it('removes the saved time', async () => {
    const storage = fakeStorage();
    await saveWindow({ uid: 'u1', termCode: '1276', opensAt: OPENS }, storage);
    expect(await clearSavedWindow(storage)).toBe(true);
    expect(storage.data[REGISTRATION_WINDOW_KEY]).toBeUndefined();
    expect(getSavedWindow()).toBeNull();
  });
});
