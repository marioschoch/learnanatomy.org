import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMockDataSource } from '@/mocks';
import { useAtlasStore } from '@/state';
import { initialBody } from '../lib/body';
import { loadPrefs } from '../lib/prefs';
import { useUiStore } from '../uiStore';
import { initMockStore, renderUi } from '../testUtils';
import { BodySwitch } from './BodySwitch';

const s = () => useAtlasStore.getState();

describe('BodySwitch', () => {
  beforeEach(async () => {
    await initMockStore();
    await s().init(createMockDataSource(), { body: 'male', sourceFor: () => createMockDataSource() });
  });

  it('is one switch that shows the other body and remembers it', async () => {
    renderUi(<BodySwitch />);
    const button = screen.getByRole('switch');
    expect(screen.getAllByRole('switch')).toHaveLength(1);
    expect(button).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(button);
    await waitFor(() => expect(s().body).toBe('female'));
    expect(button).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => expect(loadPrefs().body).toBe('female'));
    expect(initialBody('')).toBe('female');
    await userEvent.click(button);
    await waitFor(() => expect(s().body).toBe('male'));
  });

  it('does nothing during a quiz', async () => {
    act(() => s().setMode('quiz'));
    renderUi(<BodySwitch />);
    await userEvent.click(screen.getByRole('switch'));
    expect(s().body).toBe('male');
    expect(s().bodyLoading).toBeNull();
  });

  it('says so when the other body cannot be loaded', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    await s().init(createMockDataSource(), {
      body: 'male',
      sourceFor: () => ({
        ...createMockDataSource(),
        loadManifest: () => Promise.reject(new Error('HTTP 404')),
      }),
    });
    renderUi(<BodySwitch />);
    await userEvent.click(screen.getByRole('switch'));
    await waitFor(() => expect(useUiStore.getState().toast?.tone).toBe('error'));
    expect(s().body).toBe('male');
    expect(loadPrefs().body).toBeUndefined();
    log.mockRestore();
  });

  it('a link decides over the saved choice', () => {
    localStorage.setItem('oaa.prefs.v1', JSON.stringify({ body: 'female' }));
    expect(initialBody('?s=femur-l')).toBe('male');
    expect(initialBody('?b=f&s=femur-l')).toBe('female');
    expect(initialBody('?stats=1')).toBe('female');
  });
});
