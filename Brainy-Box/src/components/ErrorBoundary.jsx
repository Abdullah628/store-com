import { Component } from 'react';
import { AlertTriangle, RotateCw } from 'lucide-react';

/**
 * Catches render-time errors anywhere in its subtree and shows the message
 * instead of unmounting the whole app. Without this, a single bad render
 * blanks the page.
 *
 * Use it as a wrapper around route content or any volatile component.
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // Log to console so devtools picks it up.
    // eslint-disable-next-line no-console
    console.error('[ErrorBoundary]', error, info);
  }

  reset = () => this.setState({ error: null });

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="m-6 rounded-2xl border border-rose-200 bg-rose-50/80 p-5 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300">
        <div className="mb-2 flex items-center gap-2 font-bold">
          <AlertTriangle size={16} />
          Something went wrong rendering this view
        </div>
        <pre className="mb-3 max-h-64 overflow-auto rounded-lg bg-white/60 p-3 text-xs leading-relaxed text-slate-800 dark:bg-slate-900/60 dark:text-slate-200">
          {String(this.state.error?.stack || this.state.error?.message || this.state.error)}
        </pre>
        <div className="flex gap-2">
          <button
            onClick={this.reset}
            className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white/80 px-3 py-1.5 text-xs font-semibold text-rose-700 hover:bg-white dark:border-rose-800 dark:bg-slate-900/60 dark:text-rose-300 dark:hover:bg-slate-900"
          >
            <RotateCw size={12} /> Try again
          </button>
          <button
            onClick={() => window.location.reload()}
            className="rounded-lg border border-slate-300 bg-white/80 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-white dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-300 dark:hover:bg-slate-900"
          >
            Reload page
          </button>
        </div>
      </div>
    );
  }
}
