import { useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ShieldCheck, Zap, ToggleRight, Upload, ArrowRight, AlertCircle } from 'lucide-react'

const API_BASE = import.meta.env.VITE_API_URL || ''

const features = [
  { icon: <ShieldCheck size={15} />, label: 'View all Account validation rules in real-time' },
  { icon: <ToggleRight size={15} />, label: 'Toggle individual rules active or inactive' },
  { icon: <Zap size={15} />,        label: 'Bulk activate or deactivate all rules at once' },
  { icon: <Upload size={15} />,     label: 'Deploy changes directly to Salesforce' },
]

export default function LoginPage() {
  const navigate = useNavigate()

  // If already authenticated (cookie exists server-side), go straight to dashboard
  useEffect(() => {
    fetch(`${API_BASE}/api/me`, { credentials: 'include' })
      .then(r => { if (r.ok) navigate('/dashboard') })
      .catch(() => {}) // Not logged in — stay on login page
  }, [navigate])

  const error = new URLSearchParams(window.location.search).get('error')

  const handleLogin = () => {
    window.location.href = `${API_BASE}/auth/login`
  }

  return (
    <div className="login-root">
      <div className="login-card">
        {/* Logo */}
        <div className="login-logo">
          <div className="login-logo-icon">
            <ShieldCheck size={26} />
          </div>
          <div className="login-logo-text">
            SF <span>ValidManager</span>
          </div>
        </div>

        {/* Badge */}
        <div className="login-badge">
          <Zap size={11} />
          Salesforce Integration
        </div>

        {/* Heading */}
        <h1 className="login-h1">Manage Validation Rules with Ease</h1>
        <p className="login-sub">
          Connect your Salesforce org and take full control of your Account
          validation rules — no code, no Setup navigation.
        </p>

        {/* Error */}
        {error && (
          <div className="login-error">
            <AlertCircle size={16} />
            Authentication failed. Please try again.
          </div>
        )}

        {/* Features */}
        <div className="login-features">
          {features.map((f, i) => (
            <div className="login-feature" key={i}>
              <div className="login-feature-icon">{f.icon}</div>
              <span>{f.label}</span>
            </div>
          ))}
        </div>

        {/* Login Button */}
        <button id="btn-salesforce-login" className="btn-login" onClick={handleLogin}>
          <ShieldCheck size={18} />
          Login with Salesforce
          <ArrowRight size={16} />
        </button>

        <p className="login-footer">
          Secured via OAuth 2.0 · Session stored in httpOnly cookie
        </p>
      </div>
    </div>
  )
}
