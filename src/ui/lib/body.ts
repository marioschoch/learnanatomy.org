/** Choosing the male or female body: where the first one comes from, and the switch behind the button. */
import i18next from 'i18next';
import type { BodyId } from '@/contract';
import { useAtlasStore } from '@/state';
import { useUiStore } from '../uiStore';
import { loadPrefs, savePrefs } from './prefs';
import { bodyFromSearch } from './urlState';

/** The body to start with: the link's, else the last choice, else the male. */
export function initialBody(search = window.location.search): BodyId {
  return bodyFromSearch(search) ?? loadPrefs().body ?? 'male';
}

/** Show the other body and remember the choice. */
export async function chooseBody(body: BodyId): Promise<void> {
  const ok = await useAtlasStore.getState().setBody(body);
  const now = useAtlasStore.getState();
  if (ok) savePrefs({ body });
  else if (now.body !== body && now.bodyLoading === null)
    useUiStore.getState().showToast(i18next.t('body.error'), 'error');
}
