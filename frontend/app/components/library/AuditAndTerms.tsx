import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import {
  apiGetAuditTrack,
  apiGetTermsStatus,
  apiAcceptTerms,
  apiUpdateTermsPolicy,
  type ApiAuditTrackEntry,
  type ApiTermsStatusResponse,
} from '../../lib/api'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { ShieldCheck, FileText, RefreshCw, Search, CheckCircle2, Send } from 'lucide-react'

export function AuditAndTerms() {
  const { user } = useAuth()
  const token = typeof window !== 'undefined' ? (localStorage.getItem('murrs_access_token') || '') : ''
  const roles = (user?.roles || (user?.role ? [user.role] : [])) as string[]
  const isStaff = roles.some((r) =>
    ['lecturer', 'project_supervisor', 'project_coordinator', 'hod', 'dean', 'deputy_rector', 'system_admin', 'librarian', 'head_library'].includes(r)
  )

  const [subTab, setSubTab] = useState<'audit' | 'terms'>('audit')
  const [auditLogs, setAuditLogs] = useState<ApiAuditTrackEntry[]>([])
  const [termsData, setTermsData] = useState<ApiTermsStatusResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [category, setCategory] = useState('ALL')
  const [search, setSearch] = useState('')
  const [banner, setBanner] = useState('')

  // Issue Student Terms Form (for Registrar / Admin / Staff)
  const [editAudience, setEditAudience] = useState<'student' | 'registrar'>('student')
  const [policyVersion, setPolicyVersion] = useState('1.1')
  const [policyTitle, setPolicyTitle] = useState('')
  const [policyContent, setPolicyContent] = useState('')
  const [notifyStudents, setNotifyStudents] = useState(true)
  const [savingPolicy, setSavingPolicy] = useState(false)

  const loadAll = async () => {
    if (!token) return
    setLoading(true)
    try {
      const [logs, tStatus] = await Promise.all([
        apiGetAuditTrack(token, { category, search: search.trim() || undefined }).catch(() => []),
        apiGetTermsStatus(token).catch(() => null),
      ])
      setAuditLogs(logs)
      setTermsData(tStatus)
      if (tStatus) {
        const targetPol = editAudience === 'student' ? tStatus.student_policy : tStatus.registrar_policy
        if (targetPol) {
          setPolicyTitle(targetPol.title)
          setPolicyContent(targetPol.content)
          setPolicyVersion(targetPol.version)
        }
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadAll()
  }, [token, category])

  useEffect(() => {
    if (!termsData) return
    const targetPol = editAudience === 'student' ? termsData.student_policy : termsData.registrar_policy
    if (targetPol) {
      setPolicyTitle(targetPol.title)
      setPolicyContent(targetPol.content)
      setPolicyVersion(targetPol.version)
    }
  }, [editAudience])

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight text-[#1a1d1a] leading-tight">
            Audit Track & Terms
          </h1>
          <p className="text-[13px] text-[#6e766b] mt-1">
            Full institutional activity audit trail and Terms & Conditions issued by registrars to students.
          </p>
        </div>

        <Button variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading}>
          <RefreshCw className={`size-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </Button>
      </div>

      {/* Sub-navigation pills */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          onClick={() => setSubTab('audit')}
          className={`fp-subnav-pill ${subTab === 'audit' ? 'fp-subnav-pill-active' : 'fp-subnav-pill-inactive'}`}
        >
          <ShieldCheck className="size-3.5" />
          Audit Track ({auditLogs.length})
        </button>
        <button
          type="button"
          onClick={() => setSubTab('terms')}
          className={`fp-subnav-pill ${subTab === 'terms' ? 'fp-subnav-pill-active' : 'fp-subnav-pill-inactive'}`}
        >
          <FileText className="size-3.5" />
          Terms & Conditions
        </button>
      </div>

      {banner && (
        <div className="p-3.5 rounded-xl bg-[#dce7d0] text-[#1a1d1a] text-[13px] font-medium flex items-center justify-between">
          <span>{banner}</span>
          <button onClick={() => setBanner('')} className="text-xs font-bold underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* TAB 1: AUDIT TRACK */}
      {subTab === 'audit' && (
        <div className="space-y-4">
          <div className="fp-card flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            <div className="relative flex-1">
              <Search className="size-4 text-[#6e766b] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') void loadAll() }}
                placeholder="Search audit events by actor, action, or details..."
                className="w-full h-10 pl-10 pr-4 rounded-lg border border-[#e2e5dc] bg-white text-[13px]"
              />
            </div>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="h-10 px-3 rounded-lg border border-[#e2e5dc] bg-white text-[13px]"
            >
              <option value="ALL">All Categories</option>
              <option value="TERMS">Terms & Conditions</option>
              <option value="USER_MGMT">User Registration</option>
              <option value="PROJECT_WORK">Project Work</option>
              <option value="SUPERVISOR_AUTO_ASSIGN">Supervisor Auto-Fill</option>
              <option value="ARCHIVE">Thesis Archives</option>
            </select>
            <Button size="sm" onClick={() => void loadAll()}>Search</Button>
          </div>

          <div className="overflow-x-auto">
            <table className="fp-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Category</th>
                  <th>Actor & Role</th>
                  <th>Action</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {auditLogs.map((log) => (
                  <tr key={log.id}>
                    <td className="text-[12px] whitespace-nowrap">
                      {log.created_at ? new Date(log.created_at).toLocaleString() : '-'}
                    </td>
                    <td>
                      <Badge variant="secondary">{log.category}</Badge>
                    </td>
                    <td>
                      <div className="font-semibold text-[13px]">{log.actor_name || 'System'}</div>
                      <div className="text-[11px] text-[#6e766b]">{log.actor_role || 'system'}</div>
                    </td>
                    <td className="font-bold text-[13px]">{log.action}</td>
                    <td className="text-[12.5px] text-[#6e766b] max-w-md">{log.details || '-'}</td>
                  </tr>
                ))}
                {auditLogs.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#6e766b]">
                      No audit track records found for this filter yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: TERMS & CONDITIONS */}
      {subTab === 'terms' && termsData && (
        <div className="space-y-6">
          {/* Current User's Terms Acceptance Card */}
          <div className="fp-card space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-[17px] font-bold text-[#1a1d1a]">
                  {termsData.active_policy?.title || 'Institutional Terms & Conditions'}
                </h3>
                <p className="text-[12px] text-[#6e766b] mt-0.5">
                  Version {termsData.active_policy?.version || '1.0'} · Issued by <strong>{termsData.issued_by_name}</strong>
                </p>
              </div>
              <Badge variant={termsData.accepted_current ? 'default' : 'destructive'}>
                {termsData.accepted_current ? '✓ Accepted' : 'Action Required'}
              </Badge>
            </div>

            <div className="p-4 rounded-xl bg-white border border-[#eaece4] text-[13px] whitespace-pre-wrap leading-relaxed text-[#3c443a]">
              {termsData.active_policy?.content}
            </div>

            {!termsData.accepted_current ? (
              <Button
                onClick={async () => {
                  await apiAcceptTerms(token, termsData.audience, termsData.issued_by_name || undefined)
                  setBanner('✓ You have accepted the Terms & Conditions. Recorded in Audit Track.')
                  await loadAll()
                }}
              >
                <CheckCircle2 className="size-4 mr-1.5" />
                I Agree & Accept Terms & Conditions
              </Button>
            ) : (
              <p className="text-[12px] text-[#3b7a57] font-semibold">
                ✓ Accepted on {termsData.accepted_at ? new Date(termsData.accepted_at).toLocaleString() : 'record'} (Logged in Audit Track)
              </p>
            )}
          </div>

          {/* For Registrars / Staff / Admins: Issue Terms & Conditions to Students */}
          {isStaff && (
            <div className="fp-card space-y-4">
              <div>
                <h3 className="text-[17px] font-bold text-[#1a1d1a]">
                  Issue & Manage Terms & Conditions (Given to Students by Registrar)
                </h3>
                <p className="text-[12.5px] text-[#6e766b] mt-1">
                  Update the Terms & Conditions for Students or Registrants and dispatch them directly to registered students.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label>Target Audience</Label>
                  <select
                    value={editAudience}
                    onChange={(e) => setEditAudience(e.target.value as 'student' | 'registrar')}
                    className="w-full h-10 px-3 rounded-lg border border-[#e2e5dc] bg-white text-[13px]"
                  >
                    <option value="student">Students (Issued by Registrar)</option>
                    <option value="registrar">Person Registering (Staff / Admin)</option>
                  </select>
                </div>
                <div>
                  <Label>Version</Label>
                  <Input value={policyVersion} onChange={(e) => setPolicyVersion(e.target.value)} />
                </div>
                <div>
                  <Label>Policy Title</Label>
                  <Input value={policyTitle} onChange={(e) => setPolicyTitle(e.target.value)} />
                </div>
              </div>

              <div>
                <Label>Terms & Conditions Content</Label>
                <textarea
                  rows={6}
                  value={policyContent}
                  onChange={(e) => setPolicyContent(e.target.value)}
                  className="w-full p-3 rounded-lg border border-[#e2e5dc] bg-white text-[13px]"
                />
              </div>

              {editAudience === 'student' && (
                <label className="flex items-center gap-2 text-[13px] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={notifyStudents}
                    onChange={(e) => setNotifyStudents(e.target.checked)}
                    className="h-4 w-4 rounded"
                  />
                  <span>Deliver & notify all registered students to review and accept these Terms & Conditions</span>
                </label>
              )}

              <Button
                disabled={savingPolicy}
                onClick={async () => {
                  setSavingPolicy(true)
                  try {
                    const res = await apiUpdateTermsPolicy(token, {
                      audience: editAudience,
                      version: policyVersion,
                      title: policyTitle,
                      content: policyContent,
                      notify_students: notifyStudents,
                    })
                    setBanner(
                      `✓ Terms & Conditions (v${res.version}) saved and issued${
                        res.notified_students > 0 ? ` to ${res.notified_students} student(s)` : ''
                      }!`
                    )
                    await loadAll()
                  } finally {
                    setSavingPolicy(false)
                  }
                }}
              >
                <Send className="size-3.5 mr-1.5" />
                {savingPolicy ? 'Issuing...' : 'Save & Issue Terms & Conditions'}
              </Button>
            </div>
          )}

          {/* Acceptance History Table for Admins */}
          {termsData.acceptances && termsData.acceptances.length > 0 && (
            <div className="space-y-3">
              <h4 className="text-[16px] font-bold text-[#1a1d1a]">Terms & Conditions Acceptance Log</h4>
              <div className="overflow-x-auto">
                <table className="fp-table">
                  <thead>
                    <tr>
                      <th>User</th>
                      <th>Audience</th>
                      <th>Version</th>
                      <th>Issued By</th>
                      <th>Accepted Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {termsData.acceptances.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <div className="font-semibold">{a.user_name}</div>
                          <div className="text-[11px] text-[#6e766b]">{a.user_email}</div>
                        </td>
                        <td className="capitalize">{a.audience}</td>
                        <td>v{a.terms_version}</td>
                        <td>{a.issued_by_name}</td>
                        <td>{a.accepted_at ? new Date(a.accepted_at).toLocaleString() : '-'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
