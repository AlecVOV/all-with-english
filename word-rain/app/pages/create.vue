<script setup lang="ts">
import { ref } from 'vue';
import type { WordInput } from '../composables/useWordSets';

const { createWordSet } = useWordSets();
const router = useRouter();
const formRef = ref();

async function handleSubmit(title: string, words: WordInput[]) {
  try {
    await createWordSet(title, words);
    router.push('/');
  } catch (e: any) {
    formRef.value?.setError(e.message ?? 'Có lỗi xảy ra, thử lại nhé');
    formRef.value?.setSubmitting(false);
  }
}
</script>

<template>
  <main class="page">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>
    <h1 class="page-title">Nhập từ vựng mới</h1>
    <WordSetForm ref="formRef" @submit="handleSubmit" />
  </main>
</template>
