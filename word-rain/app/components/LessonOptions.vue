<script setup lang="ts">
/** The <option>s of a lesson <select>, grouped by folder (<optgroup>), unfiled lessons last. */
import { computed } from 'vue';
import { lessonOptionGroups, type FolderLike, type LessonLike } from '../utils/folders';

const props = defineProps<{ lessons: readonly LessonLike[]; folders?: readonly FolderLike[] }>();
const groups = computed(() => lessonOptionGroups(props.lessons, props.folders ?? []));
</script>

<template>
  <template v-for="(g, i) in groups" :key="g.label ?? i">
    <optgroup v-if="g.label" :label="g.label">
      <option v-for="l in g.options" :key="l.id" :value="l.id">{{ l.title }}</option>
    </optgroup>
    <template v-else>
      <option v-for="l in g.options" :key="l.id" :value="l.id">{{ l.title }}</option>
    </template>
  </template>
</template>
