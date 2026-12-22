import React from 'react';
import { reportError } from './errorLog.js';

/** A crashed page shows this instead of a white screen; the menu keeps working and the error is logged. */
export default class AppErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error) {
    reportError('screen', error);
  }

  componentDidUpdate(previous) {
    if (this.state.failed && previous.resetKey !== this.props.resetKey) this.setState({ failed: false });
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="tech-crash" role="alert">
        <h3>Trang này đang bị lỗi</h3>
        <p>Lỗi đã được ghi lại cho đội kỹ thuật. Thầy cô tải lại trang, hoặc mở menu khác để làm tiếp.</p>
        <button type="button" className="work-primary-button" onClick={() => window.location.reload()}>Tải lại trang</button>
      </div>
    );
  }
}
