<script setup lang="ts">
/** A lesson folder on the home page: a pixel folder with its name and how many lessons it holds. */
defineProps<{
  folder: { id: string; title: string; description?: string | null; color?: string | null };
  count: number;
}>();
</script>

<template>
  <NuxtLink :to="`/folder/${folder.id}`" class="folder-card" :class="`c-${folder.color || 'info'}`">
    <span class="tab" aria-hidden="true" />
    <span class="body px-surface">
      <svg class="icon" viewBox="0 0 16 14" width="40" height="35" aria-hidden="true" shape-rendering="crispEdges">
        <path fill="currentColor" d="M0 1h6v1h1v1h9v11H0z" />
        <path fill="var(--color-surface)" opacity="0.35" d="M1 5h14v1H1z" />
      </svg>
      <span class="title">{{ folder.title }}</span>
      <span v-if="folder.description" class="desc">{{ folder.description }}</span>
      <span class="count"><span class="font-arcade num">{{ count }}</span> bài</span>
    </span>
  </NuxtLink>
</template>

<style scoped>
.folder-card {
  --folder: var(--color-info);
  display: flex;
  flex-direction: column;
  height: 100%;
  color: var(--color-text);
  text-decoration: none;
}
.c-success {
  --folder: var(--color-success);
}
.c-warm {
  --folder: var(--color-warm);
}
.c-accent {
  --folder: var(--color-accent);
}
.c-danger {
  --folder: var(--color-danger);
}
/* the folder's tab sticking up from the top-left */
.tab {
  width: 45%;
  height: 12px;
  background: var(--folder);
  border: var(--border) solid var(--color-border);
  border-bottom: 0;
}
.body {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: var(--sp-1);
  padding: var(--sp-4);
  background: var(--color-surface);
  border: var(--border) solid var(--color-border);
  border-top-color: var(--folder);
  box-shadow: var(--shadow-lg);
}
.folder-card:hover .body,
.folder-card:focus-visible .body {
  border-color: var(--folder);
}
.folder-card:active .body {
  transform: translate(4px, 4px);
  box-shadow: var(--shadow);
}
.icon {
  color: var(--folder);
}
.title {
  font-size: var(--fs-lg);
  line-height: 1.1;
}
.desc {
  color: var(--color-text-muted);
  font-size: var(--fs-sm);
}
.count {
  margin-top: auto;
  color: var(--color-text-muted);
  font-size: var(--fs-md);
}
.num {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
</style>
