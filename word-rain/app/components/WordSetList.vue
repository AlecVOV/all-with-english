<script setup lang="ts">
defineProps<{
  wordSets: Array<{
    id: string;
    title: string;
    wordCount?: number | null;
    createdAt?: string | null;
  }>;
  deletingId?: string | null;
  /** show the Xoá button (signed-in teachers only) */
  canDelete?: boolean;
  /** show "Lịch sử" (teachers/admins: revisions and restore) */
  canHistory?: boolean;
}>();

const emit = defineEmits<{
  delete: [id: string];
}>();

const slot = (i: number) => `SLOT ${String(i + 1).padStart(2, '0')}`;
</script>

<template>
  <ul class="slots">
    <li v-for="(ws, i) in wordSets" :key="ws.id">
      <PixelPanel as="article" :label="slot(i)" class="slot">
        <div class="info">
          <h2 class="title">{{ ws.title }}</h2>
          <p class="meta">
            <span class="count font-arcade">{{ ws.wordCount ?? 0 }}</span> từ
            <span v-if="ws.createdAt"> · {{ new Date(ws.createdAt).toLocaleDateString('vi-VN') }}</span>
          </p>
        </div>
        <div class="actions">
          <PixelButton :to="`/play/${ws.id}`" variant="primary">▶ Chơi</PixelButton>
          <PixelButton :to="`/review/${ws.id}`" variant="info">Ôn flashcard</PixelButton>
          <PixelButton :to="`/games/${ws.id}`" variant="success">Trò khác</PixelButton>
          <PixelButton :to="`/edit/${ws.id}`" variant="secondary">Sửa</PixelButton>
          <PixelButton v-if="canHistory" :to="`/lich-su/${ws.id}`" variant="secondary">Lịch sử</PixelButton>
          <ShareLesson :word-set-id="ws.id" :title="ws.title" />
          <PixelButton
            v-if="canDelete"
            variant="danger"
            :disabled="deletingId === ws.id"
            :aria-label="`Xoá bài ${ws.title}`"
            @click="emit('delete', ws.id)"
          >
            {{ deletingId === ws.id ? 'Đang xoá…' : 'Xoá' }}
          </PixelButton>
        </div>
      </PixelPanel>
    </li>
  </ul>
</template>

<style scoped>
.slots {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: var(--sp-6);
}
.slot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--sp-4);
}
.info {
  min-width: 0;
  flex: 1 1 240px;
}
.title {
  font-size: var(--fs-lg);
  overflow-wrap: anywhere;
}
.meta {
  margin-top: var(--sp-1);
  color: var(--color-text-muted);
  font-size: var(--fs-md);
}
.count {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-sm);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-3);
}
@media (max-width: 480px) {
  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    width: 100%;
  }
}
</style>
