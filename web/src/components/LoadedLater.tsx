import { Component, Suspense, type ReactNode } from "react";
import { Page } from "./Page";
import { Problem } from "./Problem";
import { Skeleton } from "./Skeleton";

/** Around a part of the app that is its own download. */
export class LoadedLater extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    if (this.state.error) {
      return (
        <Page back>
          <Problem error={this.state.error} onRetry={() => window.location.reload()} />
        </Page>
      );
    }
    const outline = (
      <Page back>
        <Skeleton shape="lines" />
      </Page>
    );
    return <Suspense fallback={outline}>{this.props.children}</Suspense>;
  }
}
