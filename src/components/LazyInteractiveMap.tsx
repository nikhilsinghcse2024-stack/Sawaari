import React, { Suspense, lazy } from 'react';
import type { InteractiveMap as InteractiveMapComponent } from './InteractiveMap';

type InteractiveMapProps = React.ComponentProps<typeof InteractiveMapComponent>;

const InteractiveMapLazy = lazy(() =>
  import('./InteractiveMap').then((mod) => ({ default: mod.InteractiveMap }))
);

export const LazyInteractiveMap: React.FC<InteractiveMapProps> = (props) => {
  return (
    <Suspense
      fallback={
        <div
          className={`${props.className || 'h-56 w-full rounded-2xl'} bg-stone-100 dark:bg-slate-800 border border-stone-200 dark:border-slate-700 flex items-center justify-center text-xs font-semibold text-stone-500 dark:text-slate-400`}
        >
          Loading campus map...
        </div>
      }
    >
      <InteractiveMapLazy {...props} />
    </Suspense>
  );
};
