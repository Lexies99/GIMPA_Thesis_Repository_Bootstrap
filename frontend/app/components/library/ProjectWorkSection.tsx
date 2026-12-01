import { useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import {
  apiGetProjectWorks,
  apiCreateProjectWork,
  apiUploadProjectWorkStudents,
  apiRemoveProjectWorkStudent,
  apiSubmitProjectWork,
  apiGradeProjectWork,
  apiDownloadProjectWorkSubmission,
  type ApiProjectWork,
  type ApiProjectWorkStudent,
} from '../../lib/api'
import { Button } from '../ui/button'
import { Badge } from '../ui/badge'
import { Input } from '../ui/input'
import { Label } from '../ui/label'
import {
  Briefcase,
  Upload,
  Users,
  CheckCircle2,
  Download,
  Trash2,
  FileText,
  Lock,
  Plus,
  X,
  RefreshCw,
} from 'lucide-react'

export function ProjectWorkSection() {
  const { user } = useAuth()
  const token = typeof window !== 'undefined' ? (localStorage.getItem('murrs_access_token') || '') : ''
  const roles = (user?.roles || (user?.role ? [user.role] : [])) as string[]
  const isStaff = roles.some((r) =>
    ['lecturer', 'project_supervisor', 'project_coordinator', 'hod', 'dean', 'deputy_rector', 'system_admin'].includes(r)
  )
  const isStudent = !isStaff

  const [projects, setProjects] = useState<ApiProjectWork[]>([])
  const [loading, setLoading] = useState(true)
  const [banner, setBanner] = useState<{ text: string; isError?: boolean } | null>(null)

  // Initiate Project Work Modal (Lecturer)
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [creating, setCreating] = useState(false)
  const [title, setTitle] = useState('')
  const [courseCode, setCourseCode] = useState('')
  const [description, setDescription] = useState('')
  const [instructions, setInstructions] = useState('')
  const [academicYear, setAcademicYear] = useState('2025/2026')
  const [semester, setSemester] = useState('Semester 1')
  const [deadline, setDeadline] = useState('')
  const [manualStudents, setManualStudents] = useState('')
  const [studentsFile, setStudentsFile] = useState<File | null>(null)

  // Add Students Modal
  const [uploadTargetProject, setUploadTargetProject] = useState<ApiProjectWork | null>(null)
  const [extraManualStudents, setExtraManualStudents] = useState('')
  const [extraStudentsFile, setExtraStudentsFile] = useState<File | null>(null)
  const [uploadingStudents, setUploadingStudents] = useState(false)

  // Grade Student Modal
  const [gradeTarget, setGradeTarget] = useState<{ projectId: number; student: ApiProjectWorkStudent } | null>(null)
  const [gradeScore, setGradeScore] = useState<number>(80)
  const [gradeFeedback, setGradeFeedback] = useState('')
  const [savingGrade, setSavingGrade] = useState(false)

  // Student Submission State (keyed by project id)
  const [subFiles, setSubFiles] = useState<Record<number, File | null>>({})
  const [subNotes, setSubNotes] = useState<Record<number, string>>({})
  const [submittingId, setSubmittingId] = useState<number | null>(null)

  const loadProjects = async () => {
    if (!token) return
    setLoading(true)
    try {
      const data = await apiGetProjectWorks(token)
      setProjects(data)
    } catch (err: any) {
      setBanner({ text: err?.message || 'Failed to load project works.', isError: true })
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void loadProjects()
  }, [token])

  const handleDownloadTemplate = () => {
    const csv = [
      'Student Name,Student ID,School Email',
      'John Smith,22001122,john.smith@st.gimpa.edu.gh',
      'Ama Mensah,22001123,ama.mensah@st.gimpa.edu.gh',
    ].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'project_work_authorized_students_template.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  const handleCreateProject = async () => {
    if (!title.trim()) {
      setBanner({ text: 'Please enter a Project Work title.', isError: true })
      return
    }
    if (!studentsFile && !manualStudents.trim()) {
      setBanner({
        text: 'Please upload a student file (.csv/.xlsx) or enter at least one authorized Student ID / email.',
        isError: true,
      })
      return
    }
    setCreating(true)
    setBanner(null)
    try {
      const fd = new FormData()
      fd.append('title', title.trim())
      fd.append('course_code', courseCode.trim())
      fd.append('description', description.trim())
      fd.append('instructions', instructions.trim())
      fd.append('academic_year', academicYear.trim())
      fd.append('semester', semester.trim())
      fd.append('deadline', deadline.trim())
      fd.append('manual_students', manualStudents.trim())
      if (studentsFile) fd.append('students_file', studentsFile)

      await apiCreateProjectWork(token, fd)
      setShowCreateModal(false)
      setTitle('')
      setCourseCode('')
      setDescription('')
      setInstructions('')
      setDeadline('')
      setManualStudents('')
      setStudentsFile(null)
      setBanner({ text: '✓ Project Work initiated! Only the uploaded/authorized student(s) can access and submit to it.' })
      await loadProjects()
    } catch (err: any) {
      setBanner({ text: err?.message || 'Failed to initiate Project Work.', isError: true })
    } finally {
      setCreating(false)
    }
  }

  const handleAddMoreStudents = async () => {
    if (!uploadTargetProject) return
    if (!extraStudentsFile && !extraManualStudents.trim()) return
    setUploadingStudents(true)
    try {
      const fd = new FormData()
      fd.append('manual_students', extraManualStudents.trim())
      if (extraStudentsFile) fd.append('students_file', extraStudentsFile)
      await apiUploadProjectWorkStudents(token, uploadTargetProject.id, fd)
      setUploadTargetProject(null)
      setExtraManualStudents('')
      setExtraStudentsFile(null)
      setBanner({ text: '✓ Authorized student list updated.' })
      await loadProjects()
    } catch (err: any) {
      setBanner({ text: err?.message || 'Failed to upload students.', isError: true })
    } finally {
      setUploadingStudents(false)
    }
  }

  const handleStudentSubmit = async (projectId: number) => {
    const file = subFiles[projectId]
    if (!file) {
      setBanner({ text: 'Please choose a file to upload for your project work.', isError: true })
      return
    }
    setSubmittingId(projectId)
    setBanner(null)
    try {
      await apiSubmitProjectWork(token, projectId, file, subNotes[projectId] || '')
      setSubFiles((prev) => ({ ...prev, [projectId]: null }))
      setSubNotes((prev) => ({ ...prev, [projectId]: '' }))
      setBanner({ text: '✓ Your Project Work submission has been uploaded and sent to your lecturer!' })
      await loadProjects()
    } catch (err: any) {
      setBanner({ text: err?.message || 'Submission failed.', isError: true })
    } finally {
      setSubmittingId(null)
    }
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-[28px] sm:text-[32px] font-bold tracking-tight text-[#1a1d1a] leading-tight">
            Project Work
          </h1>
          <p className="text-[13px] text-[#6e766b] mt-1">
            {isStaff
              ? 'Initiate a Project Work and upload the exact authorized student(s). Only uploaded students can view and submit.'
              : 'View and submit Project Work explicitly assigned to your Student ID by your lecturer.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {isStaff && (
            <>
              <Button variant="outline" size="sm" onClick={handleDownloadTemplate}>
                <Download className="size-3.5 mr-1.5" />
                Student List Template (.csv)
              </Button>
              <Button size="sm" onClick={() => setShowCreateModal(true)}>
                <Plus className="size-3.5 mr-1.5" />
                Initiate Project Work
              </Button>
            </>
          )}
          <Button variant="outline" size="sm" onClick={() => void loadProjects()} disabled={loading}>
            <RefreshCw className={`size-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      {banner && (
        <div
          className={`p-4 rounded-xl text-[13px] font-medium flex items-center justify-between border ${
            banner.isError
              ? 'bg-[#fdf2f0] border-[#f5d0ca] text-[#c93b2b]'
              : 'bg-[#dce7d0] border-[#c5d4b2] text-[#1a1d1a]'
          }`}
        >
          <span>{banner.text}</span>
          <button onClick={() => setBanner(null)} className="text-xs font-bold underline cursor-pointer">
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <div className="fp-card py-12 text-center text-[#6e766b]">Loading project works...</div>
      ) : projects.length === 0 ? (
        <div className="fp-card py-12 text-center space-y-3">
          <div className="w-12 h-12 rounded-full bg-[#dce7d0] mx-auto flex items-center justify-center text-[#1a1d1a]">
            {isStudent ? <Lock className="size-5" /> : <Briefcase className="size-5" />}
          </div>
          <h3 className="text-[16px] font-bold text-[#1a1d1a]">
            {isStudent ? 'No Authorized Project Work Assigned Yet' : 'No Project Works Initiated Yet'}
          </h3>
          <p className="text-[13px] text-[#6e766b] max-w-md mx-auto">
            {isStudent
              ? 'Only students explicitly uploaded by their lecturer can see and do a Project Work. Once your lecturer uploads your Student ID or email, it will appear here.'
              : 'Click "Initiate Project Work" to create a project and upload the authorized student(s) who can do it.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {projects.map((pw) => {
            const myAssignment = isStudent ? pw.students[0] : null
            return (
              <div key={pw.id} className="fp-card space-y-5">
                {/* Top Project Header */}
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 border-b border-[#eaece4] pb-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      {pw.course_code && <Badge variant="secondary">{pw.course_code}</Badge>}
                      <Badge variant="default">
                        {isStudent ? '✓ Authorized for Your Account Only' : `${pw.assigned_count} Authorized Student(s)`}
                      </Badge>
                      {pw.deadline && (
                        <Badge variant="outline">Deadline: {pw.deadline}</Badge>
                      )}
                    </div>
                    <h3 className="text-[18px] font-bold text-[#1a1d1a]">{pw.title}</h3>
                    <p className="text-[12.5px] text-[#6e766b]">
                      Initiated by <strong>{pw.lecturer_name}</strong> · {pw.academic_year} ({pw.semester})
                      {pw.department ? ` · ${pw.department}` : ''}
                    </p>
                    {pw.description && <p className="text-[13px] text-[#3c443a] pt-1">{pw.description}</p>}
                    {pw.instructions && (
                      <div className="p-3 rounded-lg bg-white border border-[#eaece4] text-[12.5px] text-[#6e766b] mt-2">
                        <strong className="text-[#1a1d1a]">Instructions:</strong> {pw.instructions}
                      </div>
                    )}
                  </div>

                  {isStaff && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <Button size="sm" variant="outline" onClick={() => setUploadTargetProject(pw)}>
                        <Users className="size-3.5 mr-1.5" />
                        + Upload / Add Student(s)
                      </Button>
                    </div>
                  )}
                </div>

                {/* STUDENT VIEW: Strictly only the authorized student can submit */}
                {isStudent && myAssignment && (
                  <div className="space-y-4">
                    <div className="p-4 rounded-xl bg-white border border-[#eaece4] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="space-y-1">
                        <div className="text-[13px] font-bold text-[#1a1d1a] flex items-center gap-2">
                          <CheckCircle2 className="size-4 text-[#3b7a57]" />
                          Status: <span className="capitalize">{myAssignment.status}</span>
                        </div>
                        {myAssignment.submission_file_name && (
                          <p className="text-[12px] text-[#6e766b]">
                            Uploaded File: <strong>{myAssignment.submission_file_name}</strong>
                            {myAssignment.submitted_at ? ` · ${new Date(myAssignment.submitted_at).toLocaleString()}` : ''}
                          </p>
                        )}
                        {myAssignment.grade != null && (
                          <p className="text-[13px] font-bold text-[#3b7a57]">
                            Grade: {myAssignment.grade} / 100
                            {myAssignment.lecturer_feedback ? ` — "${myAssignment.lecturer_feedback}"` : ''}
                          </p>
                        )}
                      </div>
                      {myAssignment.submission_file_name && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            try {
                              const { blob, filename } = await apiDownloadProjectWorkSubmission(token, pw.id, myAssignment.id)
                              const url = URL.createObjectURL(blob)
                              const a = document.createElement('a')
                              a.href = url
                              a.download = filename
                              a.click()
                              URL.revokeObjectURL(url)
                            } catch {}
                          }}
                        >
                          <Download className="size-3.5 mr-1.5" />
                          Download My File
                        </Button>
                      )}
                    </div>

                    <div className="p-4 rounded-xl bg-white border border-[#eaece4] space-y-3">
                      <h4 className="text-[13.5px] font-bold text-[#1a1d1a]">
                        {myAssignment.submission_file_name ? 'Upload Updated Project Work File' : 'Submit Your Project Work'}
                      </h4>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <Label>Project Work File (.pdf, .docx, .zip)</Label>
                          <Input
                            type="file"
                            accept=".pdf,.doc,.docx,.zip,.pptx"
                            onChange={(e) => setSubFiles((prev) => ({ ...prev, [pw.id]: e.target.files?.[0] || null }))}
                          />
                        </div>
                        <div>
                          <Label>Submission Notes (Optional)</Label>
                          <Input
                            value={subNotes[pw.id] || ''}
                            onChange={(e) => setSubNotes((prev) => ({ ...prev, [pw.id]: e.target.value }))}
                            placeholder="Any notes for your lecturer..."
                          />
                        </div>
                      </div>
                      <Button
                        size="sm"
                        disabled={submittingId === pw.id || !subFiles[pw.id]}
                        onClick={() => void handleStudentSubmit(pw.id)}
                      >
                        <Upload className="size-3.5 mr-1.5" />
                        {submittingId === pw.id ? 'Uploading...' : 'Submit Project Work'}
                      </Button>
                    </div>
                  </div>
                )}

                {/* LECTURER / STAFF VIEW: Authorized Students & Submissions Table */}
                {isStaff && (
                  <div className="space-y-3">
                    <div className="text-[13px] font-bold text-[#1a1d1a]">
                      Authorized Student(s) ({pw.students.length}) · Submitted ({pw.submitted_count})
                    </div>
                    <div className="overflow-x-auto">
                      <table className="fp-table">
                        <thead>
                          <tr>
                            <th>Student Name</th>
                            <th>Student ID / Email</th>
                            <th>Status</th>
                            <th>Submitted File</th>
                            <th>Grade</th>
                            <th className="text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {pw.students.map((st) => (
                            <tr key={st.id}>
                              <td className="font-medium">{st.student_name || 'Student'}</td>
                              <td className="text-[12px] text-[#6e766b]">
                                {st.student_id_code ? `${st.student_id_code} · ` : ''}
                                {st.student_email || '-'}
                              </td>
                              <td>
                                <Badge variant={st.status === 'graded' ? 'default' : st.status === 'submitted' ? 'secondary' : 'outline'}>
                                  {st.status}
                                </Badge>
                              </td>
                              <td>
                                {st.submission_file_name ? (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        const { blob, filename } = await apiDownloadProjectWorkSubmission(token, pw.id, st.id)
                                        const url = URL.createObjectURL(blob)
                                        const a = document.createElement('a')
                                        a.href = url
                                        a.download = filename
                                        a.click()
                                        URL.revokeObjectURL(url)
                                      } catch {}
                                    }}
                                    className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#3b7a57] hover:underline cursor-pointer"
                                  >
                                    <FileText className="size-3.5" />
                                    {st.submission_file_name}
                                  </button>
                                ) : (
                                  <span className="text-[12px] text-[#8c9489]">Not submitted yet</span>
                                )}
                              </td>
                              <td className="font-bold text-[#3b7a57]">
                                {st.grade != null ? `${st.grade} / 100` : '-'}
                              </td>
                              <td className="text-right">
                                <div className="flex items-center justify-end gap-1.5">
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => {
                                      setGradeTarget({ projectId: pw.id, student: st })
                                      setGradeScore(st.grade ?? 80)
                                      setGradeFeedback(st.lecturer_feedback || '')
                                    }}
                                  >
                                    Grade
                                  </Button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await apiRemoveProjectWorkStudent(token, pw.id, st.id)
                                      await loadProjects()
                                    }}
                                    className="p-2 rounded-lg text-[#6e766b] hover:text-[#c93b2b] cursor-pointer"
                                    title="Remove student access"
                                  >
                                    <Trash2 className="size-4" />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {/* MODAL 1: Initiate Project Work & Upload Authorized Students */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-[#5a6552]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-xl w-full p-6 sm:p-8 space-y-5 shadow-xl border border-[#eaece4] max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-[20px] font-bold text-[#1a1d1a]">Initiate Project Work</h3>
              <button onClick={() => setShowCreateModal(false)} className="text-[#6e766b] hover:text-[#1a1d1a] cursor-pointer">
                <X className="size-5" />
              </button>
            </div>

            <div className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <Label>Project Work Title *</Label>
                  <Input
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="e.g. Enterprise Network Security Capstone"
                  />
                </div>
                <div>
                  <Label>Course Code</Label>
                  <Input
                    value={courseCode}
                    onChange={(e) => setCourseCode(e.target.value)}
                    placeholder="e.g. CS 402"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <Label>Academic Year</Label>
                  <Input value={academicYear} onChange={(e) => setAcademicYear(e.target.value)} />
                </div>
                <div>
                  <Label>Semester</Label>
                  <Input value={semester} onChange={(e) => setSemester(e.target.value)} />
                </div>
                <div>
                  <Label>Submission Deadline</Label>
                  <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
                </div>
              </div>

              <div>
                <Label>Description</Label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Brief overview of the project work..."
                  className="w-full p-3 rounded-lg border border-[#e2e5dc] bg-white text-[13px] text-[#1a1d1a]"
                />
              </div>

              <div>
                <Label>Project Instructions / Deliverables</Label>
                <textarea
                  rows={2}
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  placeholder="Deliverables, formatting rules, chapters..."
                  className="w-full p-3 rounded-lg border border-[#e2e5dc] bg-white text-[13px] text-[#1a1d1a]"
                />
              </div>

              <div className="p-4 rounded-xl bg-[#fafbf8] border border-[#eaece4] space-y-3">
                <div className="text-[13px] font-bold text-[#1a1d1a]">
                  Authorize Specific Student(s) Only *
                </div>
                <p className="text-[12px] text-[#6e766b]">
                  Upload a CSV/XLSX file of authorized students (columns: <code>Student Name</code>, <code>Student ID</code>, <code>School Email</code>) OR enter Student IDs / emails below. <strong>Only these students</strong> will see and do this project.
                </p>
                <div>
                  <Label>Upload Authorized Student(s) File (.csv / .xlsx)</Label>
                  <Input
                    type="file"
                    accept=".csv,.xlsx"
                    onChange={(e) => setStudentsFile(e.target.files?.[0] || null)}
                  />
                </div>
                <div>
                  <Label>Or Enter Student ID(s) / GIMPA Email(s) (comma or new line separated)</Label>
                  <textarea
                    rows={2}
                    value={manualStudents}
                    onChange={(e) => setManualStudents(e.target.value)}
                    placeholder="e.g. john.smith@st.gimpa.edu.gh, 22001122"
                    className="w-full p-3 rounded-lg border border-[#e2e5dc] bg-white text-[13px] text-[#1a1d1a]"
                  />
                </div>
              </div>
            </div>

            <Button className="w-full h-11 font-bold" onClick={() => void handleCreateProject()} disabled={creating}>
              {creating ? 'Creating...' : 'Create Project Work & Authorize Student(s)'}
            </Button>
          </div>
        </div>
      )}

      {/* MODAL 2: Upload Additional Authorized Students */}
      {uploadTargetProject && (
        <div className="fixed inset-0 z-50 bg-[#5a6552]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 sm:p-8 space-y-5 shadow-xl border border-[#eaece4]">
            <div className="flex items-center justify-between">
              <h3 className="text-[18px] font-bold text-[#1a1d1a]">Add Authorized Student(s)</h3>
              <button onClick={() => setUploadTargetProject(null)} className="text-[#6e766b] hover:text-[#1a1d1a] cursor-pointer">
                <X className="size-5" />
              </button>
            </div>
            <p className="text-[12.5px] text-[#6e766b]">
              Project: <strong>{uploadTargetProject.title}</strong>
            </p>
            <div className="space-y-3">
              <div>
                <Label>Upload CSV / XLSX</Label>
                <Input
                  type="file"
                  accept=".csv,.xlsx"
                  onChange={(e) => setExtraStudentsFile(e.target.files?.[0] || null)}
                />
              </div>
              <div>
                <Label>Or Enter Student IDs / Emails</Label>
                <textarea
                  rows={3}
                  value={extraManualStudents}
                  onChange={(e) => setExtraManualStudents(e.target.value)}
                  placeholder="student@st.gimpa.edu.gh, 22001144"
                  className="w-full p-3 rounded-lg border border-[#e2e5dc] bg-white text-[13px] text-[#1a1d1a]"
                />
              </div>
            </div>
            <Button className="w-full" onClick={() => void handleAddMoreStudents()} disabled={uploadingStudents}>
              {uploadingStudents ? 'Uploading...' : 'Authorize Student(s)'}
            </Button>
          </div>
        </div>
      )}

      {/* MODAL 3: Grade Student Submission */}
      {gradeTarget && (
        <div className="fixed inset-0 z-50 bg-[#5a6552]/60 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 sm:p-8 space-y-5 shadow-xl border border-[#eaece4]">
            <div className="flex items-center justify-between">
              <h3 className="text-[18px] font-bold text-[#1a1d1a]">Grade Project Work</h3>
              <button onClick={() => setGradeTarget(null)} className="text-[#6e766b] hover:text-[#1a1d1a] cursor-pointer">
                <X className="size-5" />
              </button>
            </div>
            <p className="text-[12.5px] text-[#6e766b]">
              Student: <strong>{gradeTarget.student.student_name}</strong>
            </p>
            <div className="space-y-3">
              <div>
                <Label>Score (/100)</Label>
                <Input
                  type="number"
                  min={0}
                  max={100}
                  value={gradeScore}
                  onChange={(e) => setGradeScore(Number(e.target.value))}
                />
              </div>
              <div>
                <Label>Lecturer Feedback</Label>
                <textarea
                  rows={3}
                  value={gradeFeedback}
                  onChange={(e) => setGradeFeedback(e.target.value)}
                  placeholder="Enter qualitative remarks..."
                  className="w-full p-3 rounded-lg border border-[#e2e5dc] bg-white text-[13px] text-[#1a1d1a]"
                />
              </div>
            </div>
            <Button
              className="w-full"
              disabled={savingGrade}
              onClick={async () => {
                setSavingGrade(true)
                try {
                  await apiGradeProjectWork(token, gradeTarget.projectId, gradeTarget.student.id, gradeScore, gradeFeedback)
                  setGradeTarget(null)
                  setBanner({ text: '✓ Grade & feedback saved.' })
                  await loadProjects()
                } finally {
                  setSavingGrade(false)
                }
              }}
            >
              {savingGrade ? 'Saving...' : 'Save Grade'}
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
