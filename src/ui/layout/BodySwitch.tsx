/**
 * The male / female button at the upper left. One button: both choices are visible, the marked one is on screen, and
 * a press shows the other one. Off while a quiz runs (its questions belong to the body it started with).
 */
import { useTranslation } from 'react-i18next';
import type { BodyId } from '@/contract';
import { useAtlasStore } from '@/state';
import { cx, focusRing, panelClass } from '../components/classes';
import { Icon } from '../components/Icon';
import { Spinner, Tip } from '../components/ui';
import { chooseBody } from '../lib/body';

const BODIES: BodyId[] = ['male', 'female'];

export function BodySwitch({ compact = false }: { compact?: boolean }) {
  const { t } = useTranslation();
  const body = useAtlasStore((s) => s.body);
  const loading = useAtlasStore((s) => s.bodyLoading);
  const ready = useAtlasStore((s) => s.dataStatus === 'loaded');
  const quiz = useAtlasStore((s) => s.mode === 'quiz');
  const shown = loading ?? body;
  const other: BodyId = shown === 'male' ? 'female' : 'male';
  const names: Record<BodyId, string> = { male: t('body.male'), female: t('body.female') };
  const off = quiz || !ready;
  return (
    <Tip
      label={quiz ? t('body.quiz') : other === 'female' ? t('body.toFemale') : t('body.toMale')}
      side="bottom"
    >
      <button
        type="button"
        role="switch"
        aria-checked={shown === 'female'}
        aria-label={t('body.label')}
        aria-busy={loading !== null}
        aria-disabled={off}
        data-testid="body-switch"
        data-body={body}
        onClick={() => {
          if (!off) void chooseBody(other);
        }}
        className={cx(
          panelClass,
          'relative grid shrink-0 grid-cols-2 items-center rounded-xl p-1 select-none',
          compact ? 'h-10' : 'h-11',
          off ? 'cursor-not-allowed opacity-60' : 'cursor-pointer',
          focusRing,
        )}
      >
        <span
          aria-hidden="true"
          className={cx(
            'absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-lg bg-teal-700 shadow-sm motion-safe:transition-transform motion-safe:duration-200 dark:bg-teal-400',
            shown === 'female' && 'translate-x-full',
          )}
        />
        {BODIES.map((b) => (
          <span
            key={b}
            className={cx(
              'relative flex h-full items-center justify-center gap-1.5 text-sm font-medium motion-safe:transition-colors',
              compact ? 'w-9' : 'px-3',
              b === shown ? 'text-white dark:text-zinc-950' : 'text-zinc-600 dark:text-zinc-300',
            )}
          >
            {loading === b ? <Spinner /> : <Icon name={b} className="size-[18px]" />}
            <span className={compact ? 'sr-only' : undefined}>{names[b]}</span>
          </span>
        ))}
      </button>
    </Tip>
  );
}
