<script setup lang="ts">
/**
 * Near a holiday, suggest its theme ("Sắp Tết rồi! Đổi sang theme Tết?").
 * Never switches by itself. "Thôi" hides it until the next season.
 */
import { computed, ref } from 'vue';
import { THEMES } from '../themes';
import { seasonKey, seasonOn } from '../themes/seasons';
import { browserStore, readJson, writeJson } from '../utils/localStore';

const DISMISS_KEY = 'wordrain:season-dismissed';
const { theme, setTheme } = useTheme();
const season = seasonOn();
const dismissed = ref<string[]>(readJson<string[]>(browserStore(), DISMISS_KEY, []));
const show = computed(() => !!season && theme.value !== season.theme && !dismissed.value.includes(seasonKey(season)));
const def = computed(() => (season ? THEMES[season.theme] : null));

function accept() {
  if (season) setTheme(season.theme);
}
function dismiss() {
  if (!season) return;
  dismissed.value = [...dismissed.value, seasonKey(season)];
  writeJson(browserStore(), DISMISS_KEY, dismissed.value);
}
</script>

<template>
  <PixelPanel v-if="show && def" class="season" role="region" aria-label="Gợi ý theme theo mùa">
    <ThemeIcon :art="def.icons[0]?.art ?? def.streak" :size="40" />
    <p class="text">Mùa <strong>{{ def.name }}</strong> tới rồi! Đổi sang theme {{ def.name }}?</p>
    <div class="actions">
      <PixelButton variant="primary" size="sm" @click="accept">Đổi theme</PixelButton>
      <PixelButton size="sm" @click="dismiss">Thôi</PixelButton>
    </div>
  </PixelPanel>
</template>

<style scoped>
.season {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--sp-3) var(--sp-4);
  margin-bottom: var(--sp-6);
  padding: var(--sp-3) var(--sp-4);
}
.text {
  flex: 1 1 220px;
}
.actions {
  display: flex;
  gap: var(--sp-2);
}
</style>
