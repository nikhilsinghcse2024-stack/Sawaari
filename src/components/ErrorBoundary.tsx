import React from 'react';
import { RefreshCw, AlertTriangle } from 'lucide-react';
import { reportError } from '../utils/telemetry';

interface State {
  hasError: boolean;
  isQuota: boolean;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  declare props: { children: React.ReactNode };
  state: State = { hasError: false, isQuota: false };
  declare setState: (next: Partial<State> | ((prev: State) => Partial<State>)) => void;

  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, isQuota: false };
  }

  static getDerivedStateFromError(error: unknown): State {
    const msg = error instanceof Error ? error.message : String(error || '');
    const isQuota =
      msg.includes('resource-exhausted') || msg.includes('Quota exceeded');
    return { hasError: true, isQuota };
  }

  componentDidCatch(error: Error) {
    reportError(error, { screen: 'ErrorBoundary', operation: 'render' });
  }

  handleRetry = () => {
    this.setState({ hasError: false, isQuota: false });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-stone-50 dark:bg-slate-950 p-6">
          <div className="bg-white dark:bg-slate-900 border border-stone-200 dark:border-slate-800 rounded-3xl p-6 max-w-sm w-full text-center shadow-xl space-y-4">
            <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-900/40 text-amber-600 dark:text-amber-300 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <h1 className="font-heading font-extrabold text-lg text-stone-900 dark:text-white">
              {this.state.isQuota
                ? 'Sawaari is very busy right now'
                : 'Something went wrong'}
            </h1>
            <p className="text-xs text-stone-600 dark:text-slate-300 leading-relaxed">
              {this.state.isQuota
                ? 'We reached our busy-hour capacity. Please try again in a little while—your rides and account are completely safe.'
                : 'A quick hiccup happened on this screen. Tap Try again to reload cleanly.'}
            </p>
            <div className="flex flex-col gap-2 pt-1">
              <button
                type="button"
                onClick={this.handleRetry}
                className="w-full min-h-[44px] py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-sm rounded-2xl flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Try again</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="w-full min-h-[40px] py-2 bg-stone-100 dark:bg-slate-800 text-stone-700 dark:text-slate-200 font-semibold text-xs rounded-2xl cursor-pointer"
              >
                Reload app
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
