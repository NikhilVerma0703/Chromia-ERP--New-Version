/**
 * Application navigation tree.
 *
 * Kept as data (not JSX) so it can be filtered by role, rendered by any shell,
 * and unit-tested.
 */
export interface NavItem {
  /** Visible label. */
  title: string;
  /** App Router path. */
  href: string;
  /** Glyph name, resolved at render time. */
  icon?: string;
  /** Roles allowed to see this entry; undefined means "everyone signed in". */
  roles?: readonly string[];
  children?: readonly NavItem[];
}

/**
 * Slab Intake is deliberately absent.
 *
 * The form is not a place you visit; it is what opens when you click a slab
 * that still needs finishing. Leaving it in the menu invited someone to open a
 * blank one and type a slab the operator had already entered. The route is
 * unchanged — only the way in is.
 */
export const navigation: readonly NavItem[] = [
  { title: 'Dashboard', href: '/chromia/dashboard', icon: 'dashboard' },
  { title: 'Slab Entry', href: '/chromia/operator', icon: 'operator' },
  { title: 'Slab Records', href: '/chromia/slabs', icon: 'slabs' },
  { title: 'Stockyard', href: '/chromia/stockyard', icon: 'stockyard' },
  { title: 'Dispatched', href: '/chromia/dispatch', icon: 'dispatch' },
  { title: 'Approved Slabs', href: '/chromia/approved', icon: 'approved' },
  // Grade C → Trimming, first of Recalibration & Trimming (7 Nov 2026).
  { title: 'Trimming', href: '/chromia/trimming', icon: 'trimming' },
  { title: 'Recalibration', href: '/chromia/recalibrations', icon: 'recalibration' },
  // "Recalibration Tracking" in full (the owner, 21 Dec 2026; was "Recal. Tracking").
  { title: 'Recalibration Tracking', href: '/chromia/recalibration-tracking', icon: 'tracking' },
  { title: 'Reports', href: '/chromia/reports', icon: 'reports' },
  { title: 'Downloads', href: '/chromia/downloads', icon: 'downloads' },
  { title: 'Import', href: '/chromia/import', icon: 'import' },
  // Last, so swiping on past Import reaches it and nothing before it moves.
  { title: 'Attendance', href: '/chromia/attendance', icon: 'attendance' },
  // Beside Attendance, whose times it is read against (19 Dec 2026).
  { title: 'Daily Activities', href: '/chromia/daily-activities', icon: 'activities' },
  // Customer orders (17 Nov 2026): standalone, so it goes last and nothing moves.
  { title: 'Orders', href: '/chromia/orders', icon: 'orders' },
];
