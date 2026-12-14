import React, { useState } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { api } from '../services/api';
import KlubnikaLogo from '../components/KlubnikaLogo';

export default function LoginPage({ mode: initialMode = 'login' }) {
  const { hasAdminUser, login, setupInitialAdmin } = useAuth();
  const [mode, setMode] = useState(initialMode); // 'login' | 'forgot' | 'reset' | 'activate'
  const [name, setName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [token, setToken] = useState(() => new URLSearchParams(window.location.search).get('token') || '');
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setSuccessMsg('');
    setSubmitting(true);
    try {
      if (mode === 'forgot') {
        const res = await api.forgotPassword({ identifier: identifier || email });
        setSuccessMsg(res.message || 'Password reset email sent if account exists.');
      } else if (mode === 'reset') {
        const res = await api.resetPassword({ token, newPassword: password });
        setSuccessMsg(res.message || 'Password reset successful.');
        setMode('login');
      } else if (mode === 'activate') {
        const res = await api.activateAccount({ token, newPassword: password });
        setSuccessMsg(res.message || 'Account activated.');
        setMode('login');
      } else if (hasAdminUser) {
        await login({ identifier, password, rememberMe });
      } else {
        await setupInitialAdmin({ name, email: identifier, password });
      }
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-split">
        <div className="auth-brand-panel">
          <div>
            <KlubnikaLogo size={78} />
            <div className="auth-brand-rule" />
            <h1 style={{ margin: '0 0 6px', fontSize: 28, fontWeight: 800, color: 'var(--kb-white)', letterSpacing: '-0.02em' }}>
              KlubHRMS
            </h1>
            <p style={{ margin: '0 0 6px', fontSize: 16.5, fontWeight: 700, color: 'var(--kb-coral)', lineHeight: 1.4 }}>
              A Klubnika Bytes (KB) Product
            </p>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--kb-cream-deep)', lineHeight: 1.5 }}>
              Internal HRMS &amp; Biometric Console
            </p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 12.5, color: 'var(--kb-cream)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--kb-coral)' }} />
              <span>TeamOffice Z900 Real-Time Biometric Attendance</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--kb-coral)' }} />
              <span>Payroll, Leave Accrual &amp; PDF Payslips</span>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--kb-coral)' }} />
              <span>IT &amp; HR Helpdesk + 5-Day PIP Governance</span>
            </div>
          </div>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--kb-cream-deep)' }}>
            Klubnika Bytes (KB) Private Workspace
          </div>
        </div>

        <div className="auth-card">
          <h2 style={{ fontSize: 18, margin: '0 0 6px', color: 'var(--kb-cocoa)' }}>
            {mode === 'forgot'
              ? 'Forgot Password'
              : mode === 'reset'
              ? 'Reset Password'
              : mode === 'activate'
              ? 'Activate Employee Account'
              : hasAdminUser
              ? 'Sign in to your account'
              : 'Initial Super Admin Setup'}
          </h2>
          <p style={{ margin: '0 0 18px', fontSize: 13, color: 'var(--kb-text-muted)' }}>
          {mode === 'forgot'
            ? 'Enter your email, Employee ID, or username to receive a password reset link.'
            : mode === 'reset' || mode === 'activate'
            ? 'Enter the verification token from your email and choose a strong password.'
            : hasAdminUser
            ? 'Sign in using your Email, Employee ID, or Username.'
            : 'No administrator account exists yet. Create the initial super_admin account.'}
        </p>

        {error && (
          <div className="banner banner-danger" style={{ marginBottom: 14 }}>
            <span>{error}</span>
          </div>
        )}
        {successMsg && (
          <div className="banner banner-info" style={{ marginBottom: 14 }}>
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {mode === 'login' && !hasAdminUser && (
            <div className="form-field">
              <label htmlFor="name">Full Name</label>
              <input
                id="name"
                className="input"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Super Administrator"
              />
            </div>
          )}

          {(mode === 'login' || mode === 'forgot') && (
            <div className="form-field">
              <label htmlFor="identifier">
                {hasAdminUser ? 'Email / Employee ID / Username' : 'Work Email'}
              </label>
              <input
                id="identifier"
                className="input"
                type={hasAdminUser ? 'text' : 'email'}
                required
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder={hasAdminUser ? 'you@klubnikabytes.com or EMP-001' : 'admin@klubnikabytes.com'}
              />
            </div>
          )}

          {(mode === 'reset' || mode === 'activate') && (
            <div className="form-field">
              <label htmlFor="token">Verification Token</label>
              <input
                id="token"
                className="input"
                type="text"
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste token from email"
              />
            </div>
          )}

          {mode !== 'forgot' && (
            <div className="form-field">
              <label htmlFor="password">
                {mode === 'reset' || mode === 'activate' ? 'New Password (min 8 chars)' : 'Password'}
              </label>
              <input
                id="password"
                className="input"
                type="password"
                required
                minLength={hasAdminUser && mode === 'login' ? 1 : 8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
              />
            </div>
          )}

          {mode === 'login' && hasAdminUser && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 13 }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                />
                Remember me
              </label>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setSuccessMsg('');
                  setMode('forgot');
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--kb-strawberry)',
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: 600,
                }}
              >
                Forgot Password?
              </button>
            </div>
          )}

          <button type="submit" className="btn btn-primary" disabled={submitting} style={{ justifyContent: 'center' }}>
            {mode === 'forgot' ? <KeyRound size={16} /> : <ShieldCheck size={16} />}
            {submitting
              ? 'Please wait...'
              : mode === 'forgot'
              ? 'Send Reset Link'
              : mode === 'reset'
              ? 'Reset Password'
              : mode === 'activate'
              ? 'Activate Account'
              : hasAdminUser
              ? 'Sign In'
              : 'Create Super Admin & Continue'}
          </button>

          {mode !== 'login' && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ justifyContent: 'center' }}
              onClick={() => {
                setError('');
                setSuccessMsg('');
                setMode('login');
              }}
            >
              Back to Sign In
            </button>
          )}
        </form>
        </div>
      </div>
    </div>
  );
}
