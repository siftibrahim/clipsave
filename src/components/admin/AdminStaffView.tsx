import React, { useCallback, useEffect, useState } from 'react';
import { Lock, Pencil, Plus, ShieldOff, Trash2 } from 'lucide-react';
import { adminApi, type StaffAdmin } from '../../lib/adminApi';
import {
  ADMIN_ROLE_LABELS,
  type AdminRole,
  getDefaultPermissionsForRole,
  type PermissionMatrix,
  RBAC_ACTIONS,
  RBAC_RESOURCES,
} from '../../lib/rbac';
import {
  type AdminCommonProps,
  AdminModal,
  ConfirmDialog,
  EmptyState,
  SectionHeader,
  StatusText,
} from './adminUi';

const ALL_ROLES: AdminRole[] = [
  'super_admin',
  'admin',
  'content_manager',
  'moderator',
  'finance_manager',
  'support_manager',
  'analytics_manager',
];

export const AdminStaffView: React.FC<AdminCommonProps> = ({
  lang,
  adminToken,
  isPrimarySuperAdmin,
  can,
  notify,
  onAuditLogged,
}) => {
  const [staff, setStaff] = useState<StaffAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<StaffAdmin | null>(null);

  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [role, setRole] = useState<AdminRole>('moderator');
  const [permissions, setPermissions] = useState<PermissionMatrix>(() =>
    getDefaultPermissionsForRole('moderator')
  );
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState<StaffAdmin | null>(null);

  const canManageStaff = isPrimarySuperAdmin || can('settings', 'manage');

  const loadStaff = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi<{ ok: boolean; admins: StaffAdmin[] }>('/api/admin/staff', {
        token: adminToken,
      });
      setStaff(res.admins || []);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Could not load staff list', 'error');
    } finally {
      setLoading(false);
    }
  }, [adminToken, notify]);

  useEffect(() => {
    void loadStaff();
  }, [loadStaff]);

  const openCreate = () => {
    setEditing(null);
    setEmail('');
    setDisplayName('');
    setRole('moderator');
    setPermissions(getDefaultPermissionsForRole('moderator'));
    setModalOpen(true);
  };

  const openEdit = (member: StaffAdmin) => {
    setEditing(member);
    setEmail(member.email);
    setDisplayName(member.displayName);
    setRole(member.role);
    setPermissions(JSON.parse(JSON.stringify(member.permissions)) as PermissionMatrix);
    setModalOpen(true);
  };

  const handleRoleChange = (nextRole: AdminRole) => {
    setRole(nextRole);
    setPermissions(getDefaultPermissionsForRole(nextRole));
  };

  const togglePerm = (resource: (typeof RBAC_RESOURCES)[number], action: (typeof RBAC_ACTIONS)[number]) => {
    setPermissions((prev) => ({
      ...prev,
      [resource]: {
        ...prev[resource],
        [action]: !prev[resource][action],
      },
    }));
  };

  const handleSave = async () => {
    if (!canManageStaff) return;
    setSaving(true);
    try {
      if (editing) {
        await adminApi(`/api/admin/staff/${encodeURIComponent(editing.adminId)}`, {
          method: 'PATCH',
          body: { displayName: displayName.trim(), role, permissions },
          token: adminToken,
        });
        notify('Admin permissions updated', 'success');
      } else {
        await adminApi('/api/admin/staff', {
          method: 'POST',
          body: { email: email.trim(), displayName: displayName.trim(), role, permissions },
          token: adminToken,
        });
        notify('Staff admin created', 'success');
      }
      setModalOpen(false);
      await loadStaff();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Save failed', 'error');
    } finally {
      setSaving(false);
    }
  };

  const toggleSuspend = async (m: StaffAdmin) => {
    if (m.isPrimary) return;
    try {
      await adminApi(`/api/admin/staff/${encodeURIComponent(m.adminId)}`, {
        method: 'PATCH',
        body: { suspended: !m.suspended, active: m.suspended },
        token: adminToken,
      });
      notify(m.suspended ? 'Admin reactivated' : 'Admin suspended', 'success');
      await loadStaff();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed', 'error');
    }
  };

  const handleDelete = async () => {
    if (!deleting || deleting.isPrimary) return;
    try {
      await adminApi(`/api/admin/staff/${encodeURIComponent(deleting.adminId)}`, {
        method: 'DELETE',
        token: adminToken,
      });
      setDeleting(null);
      notify('Staff admin removed', 'success');
      await loadStaff();
      onAuditLogged?.();
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Delete failed', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={lang === 'bn' ? 'অ্যাডমিন ও RBAC পারমিশন' : 'Admins, Moderators & RBAC'}
        description="Manage staff roles across 7 presets and granular 13×7 resource permission matrices. Primary Super Admin is locked."
        actions={
          canManageStaff && (
            <button
              type="button"
              onClick={openCreate}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Staff Admin
            </button>
          )
        }
      />

      {loading ? (
        <p className="text-sm text-neutral-500 py-8 text-center">Loading staff admins…</p>
      ) : staff.length === 0 ? (
        <EmptyState title="No staff admins configured" />
      ) : (
        <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-[#141414] overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="border-b border-neutral-200 dark:border-neutral-800 text-xs text-neutral-500">
              <tr>
                <th className="px-4 py-3 font-medium">Admin</th>
                <th className="px-4 py-3 font-medium">Role</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Protection</th>
                <th className="px-4 py-3 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
              {staff.map((m) => (
                <tr key={m.adminId}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-neutral-900 dark:text-neutral-100">
                      {m.displayName}
                    </div>
                    <div className="text-xs font-mono text-neutral-500">{m.email}</div>
                  </td>
                  <td className="px-4 py-3 text-xs font-medium">
                    {ADMIN_ROLE_LABELS[m.role]?.en || m.role}
                  </td>
                  <td className="px-4 py-3">
                    <StatusText
                      label={m.suspended ? 'Suspended' : m.active ? 'Active' : 'Inactive'}
                      tone={m.suspended ? 'danger' : m.active ? 'success' : 'warning'}
                    />
                  </td>
                  <td className="px-4 py-3">
                    {m.isPrimary ? (
                      <span className="inline-flex items-center gap-1 text-xs font-mono text-sky-700 dark:text-sky-400">
                        <Lock className="w-3.5 h-3.5" />
                        Primary Locked
                      </span>
                    ) : (
                      <span className="text-xs text-neutral-400">Standard</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center justify-end gap-1">
                      {canManageStaff && !m.isPrimary && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(m)}
                            title="Edit role & permissions"
                            className="p-1.5 rounded-lg hover:bg-neutral-200 dark:hover:bg-neutral-800"
                          >
                            <Pencil className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void toggleSuspend(m)}
                            title={m.suspended ? 'Reactivate' : 'Suspend'}
                            className="p-1.5 rounded-lg hover:bg-amber-100 dark:hover:bg-amber-950/40 text-amber-600"
                          >
                            <ShieldOff className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleting(m)}
                            title="Delete staff admin"
                            className="p-1.5 rounded-lg hover:bg-rose-100 dark:hover:bg-rose-950/40 text-rose-600"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <AdminModal
        open={modalOpen}
        title={editing ? `Edit Permissions — ${editing.displayName}` : 'Add Staff Admin'}
        maxWidthClass="max-w-4xl"
        onClose={() => setModalOpen(false)}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Email</label>
              <input
                type="email"
                disabled={Boolean(editing)}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="staff@example.com"
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent disabled:opacity-60"
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Display Name</label>
              <input
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Moderator Name"
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-transparent"
              />
            </div>
            <div>
              <label className="block text-xs text-neutral-500 mb-1">Role Preset</label>
              <select
                value={role}
                onChange={(e) => handleRoleChange(e.target.value as AdminRole)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-[#141414]"
              >
                {ALL_ROLES.filter((r) => r !== 'super_admin' || isPrimarySuperAdmin).map((r) => (
                  <option key={r} value={r}>
                    {ADMIN_ROLE_LABELS[r].en}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/60">
                <tr>
                  <th className="px-3 py-2 font-semibold">Resource</th>
                  {RBAC_ACTIONS.map((a) => (
                    <th key={a} className="px-2 py-2 text-center font-semibold capitalize">
                      {a}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-200 dark:divide-neutral-800">
                {RBAC_RESOURCES.map((res) => (
                  <tr key={res}>
                    <td className="px-3 py-2 font-mono capitalize text-neutral-800 dark:text-neutral-200">
                      {res}
                    </td>
                    {RBAC_ACTIONS.map((act) => (
                      <td key={act} className="px-2 py-2 text-center">
                        <input
                          type="checkbox"
                          checked={Boolean(permissions[res]?.[act])}
                          onChange={() => togglePerm(res, act)}
                          className="w-3.5 h-3.5 accent-neutral-900 dark:accent-neutral-100"
                        />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setModalOpen(false)} className="px-3 py-2 text-sm rounded-lg border border-neutral-300 dark:border-neutral-700">
              Cancel
            </button>
            <button
              type="button"
              disabled={saving || (!editing && !email.trim())}
              onClick={() => void handleSave()}
              className="px-4 py-2 text-sm font-medium rounded-lg bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Admin & RBAC'}
            </button>
          </div>
        </div>
      </AdminModal>

      <ConfirmDialog
        open={Boolean(deleting)}
        danger
        title="Remove Staff Admin"
        description={`Remove admin access for "${deleting?.displayName}" (${deleting?.email})?`}
        confirmLabel="Remove"
        onCancel={() => setDeleting(null)}
        onConfirm={() => void handleDelete()}
      />
    </div>
  );
};
