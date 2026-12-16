import { ref } from 'vue';
import { loadUnlocked, recordActivity, type Activity, type ActivityOutcome, type Badge } from '../utils/achievements';
import { browserStore } from '../utils/localStore';
import { markProgressChanged } from './useProgressSync';

/** Badges waiting to be shown by BadgeToast (one at a time). */
const queue = ref<Badge[]>([]);
/** the badges just earned are this device's first ones */
const firstBadge = ref(false);

export function useAchievements() {
  /** Record a finished activity; new badges are queued for the toast. */
  function record(a: Activity): ActivityOutcome {
    // the theme in use (seasonal badges) and how many themes were tried (collector badge)
    const { theme, tried } = useTheme();
    const holidayThemes = tried.value.filter((t) => t !== 'arcade').length;
    const out = recordActivity(browserStore(), a, undefined, { theme: theme.value, themesTried: holidayThemes });
    if (out.newBadges.length) {
      // the very first badge on this device: the toast suggests signing in to keep it (BadgeToast)
      if (out.newBadges.length === loadUnlocked(browserStore()).length) firstBadge.value = true;
      queue.value = [...queue.value, ...out.newBadges];
    }
    // a finished round, review or game: keep it on the account too (signed-in students; at most every 2 minutes)
    markProgressChanged();
    return out;
  }

  function shift() {
    queue.value = queue.value.slice(1);
  }

  return { queue, firstBadge, record, shift };
}
