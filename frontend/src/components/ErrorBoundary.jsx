import React from 'react';
import { AlertTriangle, Home, RotateCcw } from 'lucide-react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error) {
    return {
      hasError: true,
      errorMessage: error?.message || 'An unexpected interface error occurred.',
    };
  }

  componentDidCatch(error, info) {
    // Keep trace visible in console for developers while protecting user session
    console.error('KlubHRMS UI ErrorBoundary caught error:', error, info?.componentStack);
  }

  handleReset = () => {
    this.setState({ hasError: false, errorMessage: '' });
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            minHeight: '100vh',
            background: 'var(--kb-cream)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
          }}
        >
          <div
            className="card"
            style={{
              maxWidth: 480,
              width: '100%',
              padding: 28,
              textAlign: 'center',
              borderColor: 'var(--kb-danger-border)',
            }}
          >
            <div
              style={{
                width: 48,
                height: 48,
                margin: '0 auto 14px',
                borderRadius: '50%',
                background: 'var(--kb-danger-soft)',
                color: 'var(--kb-danger)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <AlertTriangle size={24} />
            </div>
            <h2 style={{ margin: '0 0 8px', fontSize: 19, color: 'var(--kb-cocoa)' }}>
              Something went wrong
            </h2>
            <p style={{ margin: '0 0 18px', fontSize: 13.5, color: 'var(--kb-text-muted)', lineHeight: 1.5 }}>
              {this.state.errorMessage}
            </p>
            <div style={{ display: 'flex', justifyContent: 'center', flexWrap: 'wrap', gap: 10 }}>
              <button type="button" className="btn btn-primary" onClick={this.handleReset}>
                <RotateCcw size={14} /> Try Again
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  window.location.href = '/';
                }}
              >
                <Home size={14} /> Go to Dashboard
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
