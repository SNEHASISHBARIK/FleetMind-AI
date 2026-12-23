import { Component } from 'react';
import GlassCard from '../ui/GlassCard.jsx';

export default class PageErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return (
        <GlassCard role="alert">
          <h1>This page could not be displayed</h1>
          <p>Try opening the page again. You can also use the navigation to open another page.</p>
          <button className="vehicle-primary" onClick={() => this.setState({ failed: false })}>
            Try again
          </button>
        </GlassCard>
      );
    }
    return this.props.children;
  }
}
