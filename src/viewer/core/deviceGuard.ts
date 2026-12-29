/**
 * Keeps the 3D view alive on phones.
 *
 *  - touchDevice(): phones and tablets get the lighter shaders (tissue.ts Look.lite)
 *  - crash guard: a browser that kills the page while a model loads or is first drawn runs no code any more. So a
 *    mark is stored before that work and removed once it went well (or the user leaves). A mark that is still there
 *    on the next visit means the last one died: `fragile()` then turns the textures off and lowers the resolution
 *    for a few days instead of crashing again and again.
 */
const LOADING_KEY = 'oaa.viewer.loading';
const FRAGILE_KEY = 'oaa.viewer.fragile';
const FRAGILE_MS = 3 * 24 * 3600 * 1000;
/** The page counts as stable this long after the last chunk was built. */
const STABLE_MS = 6000;

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}
function put(key: string, value: string | null): void {
  try {
    if (value === null) storage()?.removeItem(key);
    else storage()?.setItem(key, value);
  } catch {
    // private mode or quota: no guard
  }
}

export function touchDevice(): boolean {
  try {
    return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

let isFragile: boolean | null = null;

/** True when the 3D view recently crashed this device's page (fixed for the session). */
export function fragile(): boolean {
  if (isFragile !== null) return isFragile;
  if (storage()?.getItem(LOADING_KEY)) markFragile();
  put(LOADING_KEY, null);
  isFragile = Date.now() < Number(storage()?.getItem(FRAGILE_KEY) ?? 0);
  return isFragile;
}

export function markFragile(): void {
  put(FRAGILE_KEY, String(Date.now() + FRAGILE_MS));
}

/** Forget the session's answer (tests). */
export function resetFragile(): void {
  isFragile = null;
}

let pending = 0;
let timer: ReturnType<typeof setTimeout> | undefined;

function clearMark(): void {
  clearTimeout(timer);
  put(LOADING_KEY, null);
}

/** Heavy work starts (loading a system). Call the returned function when it is done or has failed. */
export function guardLoading(): () => void {
  fragile(); // read last visit's mark before setting a new one
  clearTimeout(timer);
  pending++;
  put(LOADING_KEY, '1');
  let done = false;
  return () => {
    if (done) return;
    done = true;
    pending--;
    clearTimeout(timer);
    if (pending === 0) timer = setTimeout(clearMark, STABLE_MS);
  };
}

/**
 * Leaving or hiding the page is no crash: phones often end background tabs. The mark comes back when the page is
 * shown again while something is still loading.
 */
export function watchPage(): () => void {
  const onHide = () => put(LOADING_KEY, null);
  const onVisibility = () => {
    if (document.visibilityState === 'hidden') onHide();
    else if (pending > 0) put(LOADING_KEY, '1');
  };
  window.addEventListener('pagehide', onHide);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('pagehide', onHide);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
