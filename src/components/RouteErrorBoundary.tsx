import { Component, type ErrorInfo, type ReactNode } from "react";
import { Link, useLocation } from "react-router";
import { isChunkLoadError } from "@/lib/stale-build-reload";

type BoundaryProps = { resetKey: string; children: ReactNode };
type BoundaryState = { error: Error | null };

class Boundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): BoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("Page crashed", error, info.componentStack);
  }

  componentDidUpdate(previous: BoundaryProps) {
    // Moving to another page gives it a fresh start.
    if (this.state.error && previous.resetKey !== this.props.resetKey) {
      this.setState({ error: null });
    }
  }

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const updated = isChunkLoadError(error);
    return (
      <div className="p-6" role="alert">
        <div className="card-surface max-w-lg space-y-3 p-5">
          <div className="text-sm font-semibold text-foreground">
            {updated ? "Life OS was updated" : "This page hit a problem"}
          </div>
          <p className="text-sm text-muted-foreground">
            {updated
              ? "Reload to get the new version. Saved data is not affected."
              : "Your saved data is not affected. Reload to try again, or open another page."}
          </p>
          {!updated && (
            <p className="break-words font-mono-data text-xs text-muted-foreground">
              {error.message}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-primary px-3 py-2 text-sm font-medium text-primary-foreground"
            >
              Reload
            </button>
            <Link
              to="/"
              className="rounded-xl border border-border px-3 py-2 text-sm text-foreground"
            >
              Go home
            </Link>
          </div>
        </div>
      </div>
    );
  }
}

/**
 * Keeps one page's crash, or a page file that failed to load, from blanking
 * the whole app. The menu stays usable and the next page starts clean.
 */
export function RouteErrorBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <Boundary resetKey={pathname}>{children}</Boundary>;
}
