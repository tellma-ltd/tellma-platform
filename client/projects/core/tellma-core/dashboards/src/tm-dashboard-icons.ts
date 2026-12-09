// Copyright (c) Tellma Ltd. All rights reserved.
//
// This source code is licensed under the Apache-2.0 license found in the
// LICENSE file in the root directory of this source tree.

/// <reference types="@tellma/core-tools/lucide-icons" />

import type { TmIconRegistry, TmIconSource } from '@tellma/core-ui/icon';
import Bell from 'lucide/dist/esm/icons/bell.mjs';
import CalendarClock from 'lucide/dist/esm/icons/calendar-clock.mjs';
import ChartColumn from 'lucide/dist/esm/icons/chart-column.mjs';
import CircleAlert from 'lucide/dist/esm/icons/circle-alert.mjs';
import Ellipsis from 'lucide/dist/esm/icons/ellipsis.mjs';
import File from 'lucide/dist/esm/icons/file.mjs';
import FileDown from 'lucide/dist/esm/icons/file-down.mjs';
import FileText from 'lucide/dist/esm/icons/file-text.mjs';
import FileUp from 'lucide/dist/esm/icons/file-up.mjs';
import Globe from 'lucide/dist/esm/icons/globe.mjs';
import Inbox from 'lucide/dist/esm/icons/inbox.mjs';
import LayoutDashboard from 'lucide/dist/esm/icons/layout-dashboard.mjs';
import Link from 'lucide/dist/esm/icons/link.mjs';
import List from 'lucide/dist/esm/icons/list.mjs';
import Loader from 'lucide/dist/esm/icons/loader.mjs';
import Lock from 'lucide/dist/esm/icons/lock.mjs';
import Mail from 'lucide/dist/esm/icons/mail.mjs';
import Puzzle from 'lucide/dist/esm/icons/puzzle.mjs';
import RefreshCw from 'lucide/dist/esm/icons/refresh-cw.mjs';
import RotateCcwClock from 'lucide/dist/esm/icons/rotate-ccw-clock.mjs';
import Send from 'lucide/dist/esm/icons/send.mjs';
import Settings from 'lucide/dist/esm/icons/settings.mjs';
import Shield from 'lucide/dist/esm/icons/shield.mjs';
import ShieldCheck from 'lucide/dist/esm/icons/shield-check.mjs';
import SquareDashed from 'lucide/dist/esm/icons/square-dashed.mjs';
import SunMoon from 'lucide/dist/esm/icons/sun-moon.mjs';
import User from 'lucide/dist/esm/icons/user.mjs';
import UserCog from 'lucide/dist/esm/icons/user-cog.mjs';
import Users from 'lucide/dist/esm/icons/users.mjs';

// The icon names the home page and the grid draw (spec 0035 §8.6, §9.2): a
// recent page's icon, which is its launcher entry's (the default icon of
// each entry kind, the core entries' icons and the stock entities' and the
// access page's, spec 0032 §3) or else its family's, the recents' empty
// state, the assignment lists' empty states, the tiles' not-available and
// no-access states, the options menu with its Refresh and the status line's
// stale marker.
// No surface of the first frame draws them, so they load with this entry
// point rather than with the platform's first-frame names, as the launcher's
// do with its panel. A name the app already registered keeps its own glyph:
// a distribution may draw `settings` its own way.

/** The home page's and the grid's icons, by name. */
const ICONS: Readonly<Record<string, TmIconSource>> = {
  bell: Bell,
  'calendar-clock': CalendarClock,
  'chart-column': ChartColumn,
  'circle-alert': CircleAlert,
  ellipsis: Ellipsis,
  file: File,
  'file-down': FileDown,
  'file-text': FileText,
  'file-up': FileUp,
  globe: Globe,
  history: RotateCcwClock,
  inbox: Inbox,
  'layout-dashboard': LayoutDashboard,
  link: Link,
  list: List,
  loader: Loader,
  lock: Lock,
  mail: Mail,
  puzzle: Puzzle,
  'refresh-cw': RefreshCw,
  send: { node: Send, mirrorInRtl: true },
  settings: Settings,
  shield: Shield,
  'shield-check': ShieldCheck,
  'square-dashed': SquareDashed,
  'sun-moon': SunMoon,
  user: User,
  'user-cog': UserCog,
  users: Users,
};

/**
 * Registers the home page's and the grid's icon names that the app has not
 * registered.
 *
 * @param registry - The app's icon registry.
 */
export function tmRegisterDashboardIcons(registry: TmIconRegistry): void {
  registry.register(Object.fromEntries(Object.entries(ICONS).filter(([name]) => registry.get(name) === undefined)));
}
