import { api } from '/api.js';
import { unwrapData } from './store-1-0-0.js';
import { tr, formatDecimal, formatDateLocalized } from './i18n-1-0-0.js';

const PARENT_ROLES = new Set(['dad', 'mom', 'parent']);
let cachedSchoolTaskCategory = undefined;

export function canReadDocuments(base) {
  if (!base) return false;
  return base.documentsLevel !== 'none';
}

export function canWriteDocuments(base) {
  if (!base) return false;
  return base.documentsLevel === 'write' && base.schoolLevel !== 'none' && base.schoolLevel !== 'read';
}

export function canWriteTasks(base) {
  if (!base) return false;
  return base.tasksLevel === 'write' && base.schoolLevel !== 'none' && base.schoolLevel !== 'read';
}

export function canManageDocument(base, doc) {
  if (!canWriteDocuments(base) || !doc) return false;
  if (base.isAdmin) return true;
  return Number(doc.created_by) === Number(base.user?.id);
}

/**
 * Returns adult/parent household members for parent-letter task assignment & restricted visibility.
 * Prefers dad/mom/parent roles; falls back to all non-child members if none carry those roles.
 */
export function getParentMembers(base) {
  const members = base?.members || [];
  const explicitParents = members.filter((m) => PARENT_ROLES.has(m.family_role));
  if (explicitParents.length > 0) return explicitParents;
  const nonChildren = members.filter((m) => m.family_role !== 'child');
  if (nonChildren.length > 0) return nonChildren;
  return base?.user ? [base.user] : [];
}

export function getAdultCandidates(base) {
  const members = base?.members || [];
  const nonChildren = members.filter((m) => m.family_role !== 'child');
  return nonChildren.length > 0 ? nonChildren : members;
}

export async function loadSchoolDocuments(status = 'active') {
  const res = await api.get(`/documents?category=school&status=${encodeURIComponent(status)}`);
  return unwrapData(res) || [];
}

export async function loadAllActiveDocuments() {
  const res = await api.get('/documents?status=active');
  return unwrapData(res) || [];
}

export async function loadDocumentOptions() {
  const res = await api.get('/documents/meta/options');
  return unwrapData(res) || {};
}

export async function loadDocumentFolders() {
  const res = await api.get('/documents/folders');
  return unwrapData(res) || [];
}

export async function resolveSchoolTaskCategory() {
  if (cachedSchoolTaskCategory !== undefined) return cachedSchoolTaskCategory;
  try {
    const res = await api.get('/tasks/meta/options');
    const categories = Array.isArray(res?.categories)
      ? res.categories
      : (Array.isArray(res?.data?.categories) ? res.data.categories : []);
    const hasSchool = categories.some((c) => c?.key === 'school');
    cachedSchoolTaskCategory = hasSchool ? 'school' : null;
  } catch {
    cachedSchoolTaskCategory = null;
  }
  return cachedSchoolTaskCategory;
}

export async function uploadSchoolDocument({
  name,
  originalName,
  contentData,
  description = null,
  visibility = 'family',
  allowedMemberIds = [],
  folderId = null,
  subjectUserId = null,
  expiresAt = null,
  expiryReminderDays = null
}) {
  const cleanAllowed = Array.from(
    new Set((allowedMemberIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))
  );
  const payload = {
    name: String(name || '').trim(),
    original_name: String(originalName || '').trim(),
    content_data: contentData,
    description: description && String(description).trim() ? String(description).trim() : null,
    category: 'school',
    visibility,
    folder_id: folderId ? Number(folderId) : null,
    subject_user_id: subjectUserId ? Number(subjectUserId) : null,
    expires_at: expiresAt && String(expiresAt).trim() ? String(expiresAt).trim() : null,
    expiry_reminder_days:
      expiresAt && expiryReminderDays !== null && expiryReminderDays !== '' && Number.isFinite(Number(expiryReminderDays))
        ? Math.max(0, Math.min(365, Math.round(Number(expiryReminderDays))))
        : null
  };
  if (visibility === 'restricted') {
    payload.allowed_member_ids = cleanAllowed;
  }
  const res = await api.post('/documents', payload);
  return unwrapData(res);
}

export async function updateSchoolDocument(doc, patch) {
  const nextVisibility = patch.visibility !== undefined ? patch.visibility : (doc.visibility || 'family');
  let nextAllowed;
  if (patch.allowed_member_ids !== undefined) {
    nextAllowed = patch.allowed_member_ids;
  } else {
    nextAllowed = Array.isArray(doc.allowed_member_ids) ? doc.allowed_member_ids : [];
  }
  const cleanAllowed = Array.from(
    new Set((nextAllowed || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))
  );

  const payload = {
    name: patch.name !== undefined ? String(patch.name).trim() : doc.name,
    description:
      patch.description !== undefined
        ? (patch.description && String(patch.description).trim() ? String(patch.description).trim() : null)
        : (doc.description ?? null),
    category: patch.category !== undefined ? patch.category : (doc.category || 'school'),
    visibility: nextVisibility,
    folder_id: patch.folder_id !== undefined ? (patch.folder_id ? Number(patch.folder_id) : null) : (doc.folder_id ?? null),
    subject_user_id:
      patch.subject_user_id !== undefined
        ? (patch.subject_user_id ? Number(patch.subject_user_id) : null)
        : (doc.subject_user_id ?? null),
    expires_at:
      patch.expires_at !== undefined
        ? (patch.expires_at && String(patch.expires_at).trim() ? String(patch.expires_at).trim() : null)
        : (doc.expires_at ?? null),
    expiry_reminder_days:
      patch.expiry_reminder_days !== undefined
        ? (patch.expiry_reminder_days !== null && patch.expiry_reminder_days !== '' && Number.isFinite(Number(patch.expiry_reminder_days))
          ? Math.max(0, Math.min(365, Math.round(Number(patch.expiry_reminder_days))))
          : null)
        : (doc.expiry_reminder_days ?? null),
    allowed_member_ids: nextVisibility === 'restricted' ? cleanAllowed : []
  };
  const res = await api.put(`/documents/${doc.id}`, payload);
  return unwrapData(res);
}

export async function archiveSchoolDocument(docId, archived = true) {
  const res = await api.patch(`/documents/${docId}/archive`, { archived: Boolean(archived) });
  return unwrapData(res);
}

export async function deleteSchoolDocument(docId) {
  return api.delete(`/documents/${docId}`);
}

/**
 * Creates a task visible ONLY to the assigned parents (`visibility: 'assignees'`, `points: 0`)
 * and links the given document ID to it via PUT /api/v1/tasks/{id}/documents.
 */
export async function createLinkedParentTask({
  documentId,
  title,
  dueDate = null,
  description = null,
  assigneeIds = [],
  priority = 'medium'
}) {
  const cleanTitle = String(title || '').trim().slice(0, 200);
  if (!cleanTitle) {
    throw new Error(tr('task.err_no_title'));
  }

  const cleanAssignees = Array.from(
    new Set((assigneeIds || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))
  );
  const cleanDue = dueDate && /^\d{4}-\d{2}-\d{2}$/.test(String(dueDate).trim())
    ? String(dueDate).trim()
    : null;
  const cleanPriority = ['none', 'low', 'medium', 'high', 'urgent'].includes(priority)
    ? priority
    : 'medium';
  const categoryKey = await resolveSchoolTaskCategory();

  const body = {
    title: cleanTitle,
    description: description && String(description).trim() ? String(description).trim().slice(0, 5000) : null,
    priority: cleanPriority,
    due_date: cleanDue,
    assigned_to: cleanAssignees.length > 0 ? cleanAssignees : null,
    visibility: 'assignees',
    points: 0
  };
  if (categoryKey) {
    body.category = categoryKey;
  }

  const createdRes = await api.post('/tasks', body);
  const task = unwrapData(createdRes);
  if (!task?.id) {
    throw new Error(tr('task.err_no_id'));
  }

  let linked = false;
  let linkError = null;
  if (documentId) {
    try {
      await api.put(`/tasks/${task.id}/documents`, { document_ids: [Number(documentId)] });
      linked = true;
    } catch (err) {
      linkError = err?.message || tr('task.err_link');
    }
  }

  return { task, linked, linkError };
}

export function buildDefaultTaskTitle(docTitle, childName = '') {
  const clean = String(docTitle || '').trim();
  const suffix = childName ? ` (${childName})` : '';
  if (!clean) return tr('task.default_fallback', { suffix }).slice(0, 200);
  return tr('task.default_title', { title: clean, suffix }).slice(0, 200);
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(tr('docs.err_read_file')));
    reader.readAsDataURL(file);
  });
}

export function formatFileSize(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${formatDecimal(n / 1024, n < 10240 ? 1 : 0)} KB`;
  return `${formatDecimal(n / (1024 * 1024), 1)} MB`;
}

export function formatDateDE(isoStr) {
  return formatDateLocalized(isoStr);
}

export function expiryBadgeInfo(doc) {
  if (!doc?.expires_at) return null;
  const m = String(doc.expires_at).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const target = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((target - today) / 86400000);
  const lead = doc.expiry_reminder_days != null ? Number(doc.expiry_reminder_days) : 30;

  const formatted = formatDateLocalized(doc.expires_at);
  if (diffDays < 0) {
    return { text: tr('docs.expiry_past', { date: formatted }), tone: 'danger' };
  }
  if (diffDays === 0) {
    return { text: tr('docs.expiry_today'), tone: 'warning' };
  }
  if (diffDays === 1) {
    return { text: tr('docs.expiry_tomorrow'), tone: 'warning' };
  }
  if (diffDays <= lead) {
    return { text: tr('docs.expiry_in_days', { days: diffDays, date: formatted }), tone: 'warning' };
  }
  return { text: tr('docs.expiry_date', { date: formatted }), tone: 'neutral' };
}

export function docTypeKind(doc) {
  const mime = String(doc?.mime_type || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (mime === 'application/pdf') return 'pdf';
  return 'file';
}

export function visibilityLabel(vis) {
  if (vis === 'private') return tr('vis.private');
  if (vis === 'restricted') return tr('vis.parents');
  return tr('vis.family');
}

export function filterDocumentsForChild(docs, memberId, scope, query) {
  const q = String(query || '').trim().toLowerCase();
  return (docs || [])
    .filter((d) => {
      if (scope === 'child') {
        if (Number(d.subject_user_id) !== Number(memberId)) return false;
      } else if (scope === 'general') {
        if (d.subject_user_id !== null && d.subject_user_id !== undefined) return false;
      }
      if (!q) return true;
      const hay = [d.name, d.description, d.original_name, d.folder_name, d.subject_name]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    })
    .sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
}
