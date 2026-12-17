// AppErrorBoundary — catches a screen that throws while drawing.
//
// Without it, one throwing component takes the whole app down: in a store
// build that is a crash, or, during startup, a launch screen that never goes
// away. With it the student sees what happened and a "Try again" that draws
// the app afresh.
//
// QuietBoundary is for the parts that draw nothing and only keep the phone
// in step (push, widgets, reminders, calendar): if one of those breaks, the
// app carries on without it.
import React from 'react';
import StartupFailure from './StartupFailure';
import { errorDetail } from '../startup';

export default class AppErrorBoundary extends React.Component {
  state = { error: null, attempt: 0 };

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error) {
    console.error('[app] a screen failed to draw:', error);
  }

  retry = () => this.setState((prev) => ({ error: null, attempt: prev.attempt + 1 }));

  render() {
    if (this.state.error) {
      return (
        <StartupFailure
          title="Something went wrong"
          message="Rambler Registrar ran into a problem. Try again. If that does not help, close the app and open it again."
          detail={errorDetail(this.state.error)}
          onRetry={this.retry}
        />
      );
    }
    // A new key after "Try again" draws everything below from scratch.
    return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>;
  }
}

export class QuietBoundary extends React.Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    console.error(`[app] ${this.props.name || 'a background part'} stopped:`, error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}
