import { useState, useEffect, useCallback } from 'react'
import { useNavigate, useLocation } from 'react-router-dom'
import axios from 'axios'
import {
  ShieldCheck, LogOut, RefreshCw, CheckCircle2, XCircle,
  ToggleRight, User, Building2, Upload,
  CheckCheck, X, Info, AlertCircle, List, Clock
} from 'lucide-react'

const API_BASE = import.meta.env.VITE_API_URL || ''

// Send httpOnly cookie automatically on every request — no JS token handling needed
axios.defaults.withCredentials = true

// ─── Toast Component ──────────────────────────────────────────────────────────
function Toast({ toasts, remove }) {
  return (
    <div className="toast-container">
      {toasts.map(t => (
        <div key={t.id} className={`toast toast-${t.type}`}>
          {t.type === 'success' && <CheckCircle2 size={16} />}
          {t.type === 'error'   && <XCircle size={16} />}
          {t.type === 'info'    && <Info size={16} />}
          <span style={{ flex: 1 }}>{t.message}</span>
          <button
            onClick={() => remove(t.id)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', padding: '2px' }}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>
  )
}

// ─── Toggle Switch ────────────────────────────────────────────────────────────
function ToggleSwitch({ checked, onChange, disabled }) {
  return (
    <div className="toggle-wrap">
      <label className="toggle">
        <input
          type="checkbox"
          checked={checked}
          onChange={e => onChange(e.target.checked)}
          disabled={disabled}
        />
        <span className="toggle-slider" />
      </label>
      <span className="toggle-label">{checked ? 'Active' : 'Inactive'}</span>
    </div>
  )
}

// ─── Dashboard ────────────────────────────────────────────────────────────────
export default function Dashboard() {
  const navigate    = useNavigate()
  const location    = useLocation()

  const [user, setUser]                   = useState(null)
  const [rules, setRules]                 = useState([])
  const [loading, setLoading]             = useState(true)
  const [deploying, setDeploying]         = useState(false)

  // pendingChanges: { [ruleId]: newActiveState }
  // Stores staged changes that haven't been deployed to Salesforce yet
  const [pendingChanges, setPendingChanges] = useState({})

  const [toasts, setToasts] = useState([])

  // ── Toast helpers ──────────────────────────────────────────────────────────
  const addToast = useCallback((message, type = 'info') => {
    const id = Date.now()
    setToasts(prev => [...prev, { id, message, type }])
    setTimeout(() => setToasts(prev => prev.filter(t => t.id !== id)), 4000)
  }, [])

  const removeToast = (id) => setToasts(prev => prev.filter(t => t.id !== id))

  // ── Pending helpers ────────────────────────────────────────────────────────
  // What the toggle switch should display (pending overrides actual)
  const getEffectiveState = (rule) =>
    rule.Id in pendingChanges ? pendingChanges[rule.Id] : rule.Active

  // Is this rule staged but not yet deployed?
  const isPendingRule = (rule) =>
    rule.Id in pendingChanges && pendingChanges[rule.Id] !== rule.Active

  // Total staged changes count
  const pendingCount = Object.keys(pendingChanges).filter(id => {
    const rule = rules.find(r => r.Id === id)
    return rule && pendingChanges[id] !== rule.Active
  }).length

  // ── OAuth redirect handler ─────────────────────────────────────────────────
  useEffect(() => {
    // Cookie is set by backend — nothing to extract from URL
  }, [location])

  // ── Fetch user info ────────────────────────────────────────────────────────
  const fetchUser = useCallback(async () => {
    try {
      const res = await axios.get(`${API_BASE}/api/me`)
      setUser(res.data)
    } catch {
      navigate('/')
    }
  }, [navigate])

  // ── Fetch validation rules from Salesforce ─────────────────────────────────
  const fetchRules = useCallback(async () => {
    setLoading(true)
    try {
      const res = await axios.get(`${API_BASE}/api/validation-rules`)
      setRules(res.data)
      setPendingChanges({}) // Clear pending after a fresh fetch
    } catch (err) {
      addToast(err.response?.data?.error || 'Failed to load validation rules', 'error')
    } finally {
      setLoading(false)
    }
  }, [addToast])

  useEffect(() => {
    fetchUser()
    fetchRules()
  }, [fetchUser, fetchRules])

  // ── Toggle single rule — STAGES change only, does NOT call API ─────────────
  const handleToggle = (rule, newActive) => {
    setPendingChanges(prev => {
      const updated = { ...prev }
      if (newActive === rule.Active) {
        // User toggled back to original state — remove from pending
        delete updated[rule.Id]
      } else {
        // New state differs from Salesforce state — stage it
        updated[rule.Id] = newActive
      }
      return updated
    })
  }

  // ── Activate All / Deactivate All — STAGES all, does NOT call API ──────────
  const handleStageAll = (active) => {
    const staged = {}
    rules.forEach(rule => {
      if (rule.Active !== active) {
        staged[rule.Id] = active
      }
    })
    if (Object.keys(staged).length === 0) {
      addToast(`All rules are already ${active ? 'active' : 'inactive'}.`, 'info')
      return
    }
    setPendingChanges(staged)
    addToast(
      `${Object.keys(staged).length} rule(s) staged to ${active ? 'activate' : 'deactivate'}. Click Deploy to apply.`,
      'info'
    )
  }

  // ── Deploy — pushes ALL staged changes to Salesforce at once ──────────────
  const handleDeploy = async () => {
    const changes = rules
      .filter(rule => isPendingRule(rule))
      .map(rule => ({ id: rule.Id, active: pendingChanges[rule.Id] }))

    if (changes.length === 0) {
      addToast('No pending changes to deploy.', 'info')
      return
    }

    setDeploying(true)
    try {
      const res = await axios.post(`${API_BASE}/api/validation-rules/deploy`, { changes })

      if (res.data.success) {
        addToast(
          `✓ ${changes.length} change(s) deployed to Salesforce successfully!`,
          'success'
        )
      } else {
        const failed = res.data.results.filter(r => !r.success).length
        addToast(`Deploy completed: ${changes.length - failed} succeeded, ${failed} failed.`, 'error')
      }

      // Refresh from Salesforce to confirm actual state
      await fetchRules()
    } catch (err) {
      addToast(err.response?.data?.error || 'Deploy failed. Please try again.', 'error')
    } finally {
      setDeploying(false)
    }
  }

  // ── Discard pending changes ────────────────────────────────────────────────
  const handleDiscardPending = () => {
    setPendingChanges({})
    addToast('Pending changes discarded.', 'info')
  }

  // ── Logout ─────────────────────────────────────────────────────────────────
  const handleLogout = async () => {
    await axios.post(`${API_BASE}/auth/logout`).catch(() => {})
    navigate('/')
  }

  // ── Derived stats ──────────────────────────────────────────────────────────
  const totalRules    = rules.length
  const activeRules   = rules.filter(r => r.Active).length
  const inactiveRules = totalRules - activeRules

  // User initials for avatar
  const initials = user?.name
    ? user.name.split(' ').map(w => w[0]).slice(0, 2).join('').toUpperCase()
    : 'SF'

  return (
    <div className="dashboard-root">

      {/* ── Header ── */}
      <header className="header">
        <div className="header-left">
          <div className="header-logo"><ShieldCheck size={20} /></div>
          <span className="header-title">SF <span>ValidManager</span></span>
        </div>
        <div className="header-right">
          {user && (
            <div className="user-chip">
              <div className="user-avatar">{initials}</div>
              <span className="user-name">{user.name}</span>
            </div>
          )}
          <button id="btn-logout" className="btn-logout" onClick={handleLogout}>
            <LogOut size={14} /> Logout
          </button>
        </div>
      </header>

      {/* ── Main ── */}
      <main className="main-content">

        {/* Page Header */}
        <div className="page-header">
          <h1>Validation Rule Manager</h1>
          <p>Manage Account object validation rules — toggle rules locally, then deploy all at once</p>
        </div>

        {/* Org Banner */}
        {user && (
          <div className="org-banner">
            <Building2 size={17} />
            <span>Connected to org: <strong>{user.orgId}</strong></span>
            <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
              <User size={14} /> {user.username}
            </span>
          </div>
        )}

        {/* Pending changes banner */}
        {pendingCount > 0 && (
          <div style={{
            background: '#fffbeb', border: '1px solid #fcd34d', borderRadius: 'var(--radius-lg)',
            padding: '14px 20px', marginBottom: 20, display: 'flex', alignItems: 'center',
            gap: 12, fontSize: 13.5, color: '#92400e'
          }}>
            <Clock size={17} color="#d97706" />
            <span>
              <strong>{pendingCount} staged change(s)</strong> — not yet applied to Salesforce.
              Click <strong>Deploy</strong> to push, or <strong>Discard</strong> to revert.
            </span>
            <button
              id="btn-discard"
              className="btn btn-outline"
              style={{ marginLeft: 'auto', fontSize: 12.5, padding: '6px 12px' }}
              onClick={handleDiscardPending}
            >
              <X size={13} /> Discard
            </button>
          </div>
        )}

        {/* Stats */}
        <div className="stats-row">
          <div className="stat-card">
            <div className="stat-icon blue"><List size={22} /></div>
            <div className="stat-info">
              <div className="stat-value">{totalRules}</div>
              <div className="stat-label">Total Rules</div>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-icon green"><CheckCircle2 size={22} /></div>
            <div className="stat-info">
              <div className="stat-value">{activeRules}</div>
              <div className="stat-label">Active in Salesforce</div>
            </div>
          </div>
          <div className="stat-card">
            <div className="stat-icon red"><XCircle size={22} /></div>
            <div className="stat-info">
              <div className="stat-value">{inactiveRules}</div>
              <div className="stat-label">Inactive in Salesforce</div>
            </div>
          </div>
        </div>

        {/* Toolbar */}
        <div className="toolbar">
          <div className="toolbar-left">
            <AlertCircle size={16} style={{ color: 'var(--text-muted)' }} />
            <span style={{ fontSize: 13.5, color: 'var(--text-secondary)' }}>
              Account Object · Validation Rules
            </span>
          </div>
          <div className="toolbar-right">
            <button
              id="btn-refresh"
              className="btn btn-outline"
              onClick={fetchRules}
              disabled={loading || deploying}
            >
              <RefreshCw size={14} /> Refresh
            </button>
            <button
              id="btn-activate-all"
              className="btn btn-success"
              onClick={() => handleStageAll(true)}
              disabled={loading || deploying}
            >
              <CheckCheck size={15} /> Activate All
            </button>
            <button
              id="btn-deactivate-all"
              className="btn btn-danger"
              onClick={() => handleStageAll(false)}
              disabled={loading || deploying}
            >
              <XCircle size={15} /> Deactivate All
            </button>
            <button
              id="btn-deploy"
              className="btn btn-primary"
              onClick={handleDeploy}
              disabled={deploying || loading}
              style={{ position: 'relative', minWidth: 110 }}
            >
              <Upload size={15} />
              {deploying ? 'Deploying…' : `Deploy${pendingCount > 0 ? ` (${pendingCount})` : ''}`}
            </button>
          </div>
        </div>

        {/* Rules Table */}
        <div className="rules-card">
          {loading ? (
            <div className="loading-wrap">
              <div className="spinner" />
              <p className="loading-text">Fetching validation rules from Salesforce…</p>
            </div>
          ) : deploying ? (
            <div className="loading-wrap">
              <div className="spinner" />
              <p className="loading-text">Deploying {pendingCount} change(s) to Salesforce…</p>
            </div>
          ) : rules.length === 0 ? (
            <div className="empty-state">
              <div className="empty-icon">
                <AlertCircle size={28} color="var(--text-muted)" />
              </div>
              <h3>No Validation Rules Found</h3>
              <p>
                Create 4–5 validation rules on the Account object in Salesforce Setup,
                then click Refresh.
              </p>
            </div>
          ) : (
            <table className="rules-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Rule Name</th>
                  <th>Error Message</th>
                  <th>Salesforce State</th>
                  <th>Stage</th>
                </tr>
              </thead>
              <tbody>
                {rules.map((rule, idx) => {
                  const effectiveActive = getEffectiveState(rule)
                  const pending = isPendingRule(rule)

                  return (
                    <tr key={rule.Id} className={pending ? 'row-pending' : ''}>
                      <td style={{ color: 'var(--text-muted)', fontWeight: 600, width: 40 }}>
                        {idx + 1}
                      </td>
                      <td>
                        <div className="rule-name">{rule.ValidationName}</div>
                        {rule.Description && (
                          <div className="rule-desc">{rule.Description}</div>
                        )}
                      </td>
                      <td>
                        <div className="rule-error" title={rule.ErrorMessage}>
                          {rule.ErrorMessage || '—'}
                        </div>
                      </td>
                      <td>
                        {/* Current state in Salesforce */}
                        <span className={`badge ${rule.Active ? 'badge-active' : 'badge-inactive'}`}>
                          {rule.Active
                            ? <><CheckCircle2 size={11} /> Active</>
                            : <><XCircle size={11} /> Inactive</>
                          }
                        </span>
                        {/* Pending badge shown below if staged */}
                        {pending && (
                          <span className="badge badge-pending" style={{ marginTop: 5, display: 'flex', width: 'fit-content' }}>
                            <Clock size={11} />
                            → {pendingChanges[rule.Id] ? 'Activate' : 'Deactivate'}
                          </span>
                        )}
                      </td>
                      <td>
                        <ToggleSwitch
                          checked={effectiveActive}
                          onChange={(val) => handleToggle(rule, val)}
                          disabled={deploying}
                        />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
      </main>

      {/* Toast Notifications */}
      <Toast toasts={toasts} remove={removeToast} />
    </div>
  )
}
