export type AdminRole =
  | 'super_admin'
  | 'admin'
  | 'content_manager'
  | 'moderator'
  | 'finance_manager'
  | 'support_manager'
  | 'analytics_manager';

export type RbacResource =
  | 'dashboard'
  | 'users'
  | 'channels'
  | 'videos'
  | 'shorts'
  | 'liveStreams'
  | 'comments'
  | 'advertisements'
  | 'monetization'
  | 'payments'
  | 'reports'
  | 'analytics'
  | 'settings';

export type RbacAction = 'view' | 'create' | 'edit' | 'delete' | 'approve' | 'reject' | 'manage';

export type PermissionMatrix = Record<RbacResource, Record<RbacAction, boolean>>;

export const RBAC_RESOURCES: RbacResource[] = [
  'dashboard',
  'users',
  'channels',
  'videos',
  'shorts',
  'liveStreams',
  'comments',
  'advertisements',
  'monetization',
  'payments',
  'reports',
  'analytics',
  'settings',
];

export const RBAC_ACTIONS: RbacAction[] = [
  'view',
  'create',
  'edit',
  'delete',
  'approve',
  'reject',
  'manage',
];

export const ADMIN_ROLE_LABELS: Record<AdminRole, { en: string; bn: string }> = {
  super_admin: { en: 'Super Admin', bn: 'সুপার অ্যাডমিন' },
  admin: { en: 'Admin', bn: 'অ্যাডমিন' },
  content_manager: { en: 'Content Manager', bn: 'কনটেন্ট ম্যানেজার' },
  moderator: { en: 'Moderator', bn: 'মডারেটর' },
  finance_manager: { en: 'Finance Manager', bn: 'ফাইন্যান্স ম্যানেজার' },
  support_manager: { en: 'Support Manager', bn: 'সাপোর্ট ম্যানেজার' },
  analytics_manager: { en: 'Analytics Manager', bn: 'অ্যানালিটিক্স ম্যানেজার' },
};

export function createEmptyMatrix(defaultValue = false): PermissionMatrix {
  const m = {} as PermissionMatrix;
  for (const r of RBAC_RESOURCES) {
    m[r] = {
      view: defaultValue,
      create: defaultValue,
      edit: defaultValue,
      delete: defaultValue,
      approve: defaultValue,
      reject: defaultValue,
      manage: defaultValue,
    };
  }
  return m;
}

export function getDefaultPermissionsForRole(role: AdminRole): PermissionMatrix {
  if (role === 'super_admin') return createEmptyMatrix(true);
  const m = createEmptyMatrix(false);
  m.dashboard.view = true;

  if (role === 'admin') {
    for (const r of RBAC_RESOURCES) {
      if (r === 'settings') {
        m[r].view = true;
        m[r].edit = true;
      } else {
        m[r] = {
          view: true,
          create: true,
          edit: true,
          delete: true,
          approve: true,
          reject: true,
          manage: true,
        };
      }
    }
    return m;
  }

  if (role === 'content_manager') {
    for (const r of ['channels', 'videos', 'shorts', 'liveStreams', 'comments'] as RbacResource[]) {
      m[r].view = true;
      m[r].edit = true;
      m[r].delete = true;
      m[r].approve = true;
      m[r].reject = true;
    }
    m.reports.view = true;
    m.reports.approve = true;
    m.reports.reject = true;
    m.analytics.view = true;
    return m;
  }

  if (role === 'moderator') {
    for (const r of ['videos', 'shorts', 'liveStreams', 'comments', 'reports'] as RbacResource[]) {
      m[r].view = true;
      m[r].delete = true;
      m[r].approve = true;
      m[r].reject = true;
    }
    m.channels.view = true;
    m.users.view = true;
    return m;
  }

  if (role === 'finance_manager') {
    for (const r of ['monetization', 'payments', 'advertisements'] as RbacResource[]) {
      m[r].view = true;
      m[r].create = true;
      m[r].edit = true;
      m[r].approve = true;
      m[r].reject = true;
      m[r].manage = true;
    }
    m.channels.view = true;
    m.analytics.view = true;
    return m;
  }

  if (role === 'support_manager') {
    m.users.view = true;
    m.users.edit = true;
    m.channels.view = true;
    m.reports.view = true;
    m.reports.approve = true;
    m.reports.reject = true;
    m.comments.view = true;
    return m;
  }

  // analytics_manager
  m.analytics.view = true;
  m.users.view = true;
  m.channels.view = true;
  m.videos.view = true;
  m.shorts.view = true;
  m.liveStreams.view = true;
  m.advertisements.view = true;
  m.monetization.view = true;
  m.payments.view = true;
  return m;
}

export function canPerform(
  permissions: PermissionMatrix | null | undefined,
  role: AdminRole | null | undefined,
  resource: RbacResource,
  action: RbacAction
): boolean {
  if (role === 'super_admin') return true;
  if (!permissions) return false;
  const row = permissions[resource];
  if (!row) return false;
  return Boolean(row[action] || row.manage);
}
