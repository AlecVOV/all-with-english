import { ref } from 'vue';
import { recordActivity, type Activity, type ActivityOutcome, type Badge } from '../utils/achievements';
import { browserStore } from '../utils/localStore';

/** Badges waiting to be shown by BadgeToast (one at a time). */
const queue = ref<Badge[]>([]);

export function useAchievements() {
  /** Record a finished activity; new badges are queued for the toast. */
  function record(a: Activity): ActivityOutcome {
    // the theme in use (seasonal badges) and how many themes were tried (collector badge)
    const { theme, tried } = useTheme();
    const holidayThemes = tried.value.filter((t) => t !== 'arcade').length;
    const out = recordActivity(browserStore(), a, undefined, { theme: theme.value, themesTried: holidayThemes });
    if (out.newBadges.length) queue.value = [...queue.value, ...out.newBadges];
    return out;
  }

  function shift() {
    queue.value = queue.value.slice(1);
  }

  return { queue, record, shift };
}
