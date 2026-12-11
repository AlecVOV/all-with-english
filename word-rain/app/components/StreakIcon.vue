<script setup lang="ts">
/** The streak icon of the current theme (Arcade keeps its flame). */
withDefaults(defineProps<{ size?: number; locked?: boolean }>(), { size: 22, locked: false });
const { def } = useTheme();
</script>

<template>
  <PixelMedal v-if="def.id === 'arcade'" flame :size="size" :locked="locked" />
  <ThemeIcon v-else :art="def.streak" :size="size" :class="{ locked }" />
</template>

<style scoped>
.locked {
  filter: grayscale(1) brightness(0.7);
}
</style>
