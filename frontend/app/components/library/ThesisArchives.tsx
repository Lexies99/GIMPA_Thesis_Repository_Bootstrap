import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuth } from '../../context/AuthContext'
import {
  apiGetThesisArchives,
  apiUpdateThesisArchive,
  type ApiThesisArchiveItem,
} from '../../lib/api'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import { Archive, Search, RefreshCw, ExternalLink, Shield, X } from 'lucide-react'

export function ThesisArchives() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const token = typeof window !== 'undefined' ? (localStorage.getItem('murrs_access_token') || '') : ''
  const roles = (user?.roles || (user?.role ? [user.role] : [])) as string[]
  const canManageArchives = roles.some((r) =>
    ['librarian', 'head_library', 'system_admin', 'deputy_rector'].includes(r)
  )

  const [items, setItems] = useState<ApiThesisArchiveItem[]>([])
  const [loading, setLoading] = useState(true)
  const [search, setSearch] = useState('')
  const [yearFilter, setYearFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [banner, setBanner] = useState('')

  // Archive Edit Modal
  const [editing, setEditing] = useState<ApiThesisArchiveItem | null>(null)
  const [presStatus, setPresStatus] = useState('Archived')
  const [archiveNotes, setArchiveNotes] = useState('')
  const [saving, setSaving] = useState(false)

  const loadArchives = async () => {
    if (!token) return
    setLoading(true)
    try {
      const data = await apiGetThesisArchives(token, {
        q: search.trim() || undefined,
        year: yearFilter !== 'ALL' ? yearFilter : undefined,
        preservation_status: statusFilter !== 'ALL' ? statusFilter : undefined,
      })
      setItems(data)
    } catch {
      setItems([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadArchives()
  }, [token, yearFilter, statusFilter])

  const years = useMemo(() => {
    const s = new Set<number>(items.map((i) => i.year))
    return Array.from(s).sort((a, b) => b - a)
  }, [items])

  const filtered = useMemo(() => {
    if (!search.trim()) return items
    const q = search.trim().toLowerCase()
    return items.filter(
      (i) =>
        i.title.toLowerCase().includes(q) ||
        i.archive_ref_code.toLowerCase().includes(q) ||
        i.authors.join(' ').toLowerCase().includes(q) ||
        i.department.toLowerCase().includes(q) ||
        i.school.toLowerCase().includes(q)
    )
  }, [items, search])

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight text-[#1a1d1a] leading-tight">
            Thesis Archives
          </h1>
          <p className="text-[13px] text-[#6e766b] mt-1">
            Permanent institutional digital vault for certified, completed, and preserved GIMPA theses across all years and degree levels.
          </p>
        </div>

        <Button variant="outline" size="sm" onClick={() => void loadArchives()} disabled={loading}>
          <RefreshCw className={`size-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Vault
        </Button>
      </div>

      {banner && (
        <div className="p-3.5 rounded-xl bg-[#dce7d0] text-[#1a1d1a] text-[13px] font-medium flex items-center justify-between">
          <span>{banner}</span>
          <button onClick={() => setBanner('')} className="text-xs font-bold underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="fp-card">
          <div className="text-[12px] text-[#6e766b] font-medium">Total Archived Theses</div>
          <div className="text-[26px] font-bold text-[#1a1d1a] mt-1">{items.length}</div>
        </div>
        <div className="fp-card">
          <div className="text-[12px] text-[#6e766b] font-medium">Publicly Preserved</div>
          <div className="text-[26px] font-bold text-[#3b7a57] mt-1">
            {items.filter((i) => i.preservation_status !== 'Embargoed').length}
          </div>
        </div>
        <div className="fp-card">
          <div className="text-[12px] text-[#6e766b] font-medium">Embargoed / Restricted</div>
          <div className="text-[26px] font-bold text-[#1a1d1a] mt-1">
            {items.filter((i) => i.preservation_status === 'Embargoed').length}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="fp-card flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
        <div className="relative flex-1">
          <Search className="size-4 text-[#6e766b] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by archive ref ID, title, author, school, or department..."
            className="w-full h-10 pl-10 pr-4 rounded-lg border border-[#e2e5dc] bg-white text-[13px]"
          />
        </div>
        <select
          value={yearFilter}
          onChange={(e) => setYearFilter(e.target.value)}
          className="h-10 px-3 rounded-lg border border-[#e2e5dc] bg-white text-[13px]"
        >
          <option value="ALL">All Years</option>
          {years.map((y) => (
            <option key={y} value={String(y)}>{y}</option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="h-10 px-3 rounded-lg border border-[#e2e5dc] bg-white text-[13px]"
        >
          <option value="ALL">All Archive Statuses</option>
          <option value="Archived">Archived</option>
          <option value="Embargoed">Embargoed</option>
          <option value="Restored">Restored</option>
        </select>
      </div>

      {/* Archives Table / List */}
      {loading ? (
        <div className="fp-card py-12 text-center text-[#6e766b]">Loading Thesis Archives...</div>
      ) : filtered.length === 0 ? (
        <div className="fp-card py-12 text-center space-y-2 text-[#6e766b]">
          <Archive className="size-8 mx-auto opacity-60" />
          <p className="text-[14px]">No archived theses match your filter criteria.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="fp-table">
            <thead>
              <tr>
                <th>Archive Ref</th>
                <th>Thesis Title & Author(s)</th>
                <th>School / Department</th>
                <th>Year</th>
                <th>Preservation</th>
                <th className="text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((item) => (
                <tr key={item.paper_id}>
                  <td className="font-mono text-[12px] font-bold">{item.archive_ref_code}</td>
                  <td className="max-w-md">
                    <div className="font-bold text-[#1a1d1a]">{item.title}</div>
                    <div className="text-[12px] text-[#6e766b]">{item.authors.join(', ')} · {item.degree_level}</div>
                  </td>
                  <td>
                    <div className="text-[12.5px] font-medium">{item.department}</div>
                    <div className="text-[11px] text-[#6e766b]">{item.school}</div>
                  </td>
                  <td className="font-semibold">{item.year}</td>
                  <td>
                    <Badge variant={item.preservation_status === 'Embargoed' ? 'destructive' : 'default'}>
                      {item.preservation_status}
                    </Badge>
                  </td>
                  <td className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Button size="sm" variant="outline" onClick={() => navigate(`/paper/${item.paper_id}`)}>
                        <ExternalLink className="size-3.5 mr-1" />
                        Open
                      </Button>
                      {canManageArchives && (
                        <Button
                          size="sm"
                          onClick={() => {
                            setEditing(item)
                            setPresStatus(item.preservation_status)
                            setArchiveNotes(item.archive_notes || '')
                          }}
                        >
                          <Shield className="size-3.5 mr-1" />
                          Manage
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Manage Archive Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-[#5a6552]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 sm:p-8 space-y-5 shadow-xl border border-[#eaece4]">
            <div className="flex items-center justify-between">
              <h3 className="text-[18px] font-bold text-[#1a1d1a]">Manage Archive Record</h3>
              <button onClick={() => setEditing(null)} className="text-[#6e766b] hover:text-[#1a1d1a] cursor-pointer">
                <X className="size-5" />
              </button>
            </div>
            <div className="text-[12.5px] text-[#6e766b]">
              <div>Ref: <strong className="font-mono text-[#1a1d1a]">{editing.archive_ref_code}</strong></div>
              <div className="mt-1">{editing.title}</div>
            </div>
            <div className="space-y-3">
              <div>
                <Label>Preservation Status</Label>
                <select
                  value={presStatus}
                  onChange={(e) => setPresStatus(e.target.value)}
                  className="w-full h-10 px-3 rounded-lg border border-[#e2e5dc] bg-white text-[13px]"
                >
                  <option value="Archived">Archived (Publicly Preserved)</option>
                  <option value="Embargoed">Embargoed (Restricted Access)</option>
                  <option value="Restored">Restored</option>
                </select>
              </div>
              <div>
                <Label>Archive Preservation Notes</Label>
                <textarea
                  rows={3}
                  value={archiveNotes}
                  onChange={(e) => setArchiveNotes(e.target.value)}
                  className="w-full p-3 rounded-lg border border-[#e2e5dc] bg-white text-[13px]"
                />
              </div>
            </div>
            <Button
              className="w-full"
              disabled={saving}
              onClick={async () => {
                setSaving(true)
                try {
                  await apiUpdateThesisArchive(token, editing.paper_id, presStatus, archiveNotes)
                  setEditing(null)
                  setBanner(`✓ Archive ${editing.archive_ref_code} updated to ${presStatus}.`)
                  await loadArchives()
                } finally {
                  setSaving(false)
                }
              }}
            >
              {saving ? 'Saving...' : 'Save Archive Status'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
