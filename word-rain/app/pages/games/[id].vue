<script setup lang="ts">
/** Every way to practise one lesson. */
import { computed, onMounted, ref } from 'vue';
import { dueWords, loadSrs } from '../../utils/srs';
import { browserStore, dayKey } from '../../utils/localStore';
import { downloadText } from '../../utils/chainExport';
import { formatWordLines, wordFileName } from '../../utils/wordLine';

const route = useRoute();
const wordSetId = computed(() => String(route.params.id));
const { title, words, loading, error, load } = useLessonWords(() => wordSetId.value);

const GAMES = computed(() => [
  { to: `/play/${wordSetId.value}`, name: 'WORD RAIN', vi: 'Từ rơi', desc: 'Gõ từ trước khi nó chạm đất, cuối bài đánh boss.', tone: 'rain' },
  { to: `/play/${wordSetId.value}?style=copy`, name: 'COPY', vi: 'Gõ theo', desc: 'Từ rơi hiện sẵn chữ: gõ theo từng chữ, vỡ khối thì nghe đọc và xem nghĩa.', tone: 'copy' },
  { to: `/match/${wordSetId.value}`, name: 'MATCH', vi: 'Ghép cặp', desc: 'Lật thẻ, ghép từ tiếng Anh với nghĩa của nó.', tone: 'match' },
  { to: `/spell/${wordSetId.value}`, name: 'SPELL', vi: 'Điền chữ', desc: 'Từ bị che mất vài chữ cái, gõ lại cả từ.', tone: 'spell' },
  { to: `/chain?lesson=${wordSetId.value}`, name: 'CHAIN', vi: 'Nối từ', desc: 'Nối từ với máy hoặc với bạn. Từ trong bài được ×2 điểm.', tone: 'chain' },
  { to: `/review/${wordSetId.value}`, name: 'CARDS', vi: 'Flashcard', desc: 'Lật thẻ ôn từ và nghĩa, nghe phát âm.', tone: 'cards' },
  {
    to: `/review/${wordSetId.value}?due=1`,
    name: 'TODAY',
    vi: 'Ôn hôm nay',
    desc: due.value ? `${due.value} từ đến hạn. Nhớ rồi thì vài ngày sau mới gặp lại.` : 'Hôm nay đã ôn xong, mai quay lại nhé.',
    tone: 'today',
  },
]);

/** the lesson as "term - pos - meaning" lines, the same format the lesson form and its file import read */
function downloadWords() {
  downloadText(formatWordLines(words.value), wordFileName(title.value));
}

const due = ref(0);
onMounted(async () => {
  await load();
  due.value = dueWords(words.value, loadSrs(browserStore(), wordSetId.value), dayKey()).length;
});
</script>

<template>
  <main class="page">
    <NuxtLink to="/" class="back-link">◄ Danh sách bài học</NuxtLink>
    <p v-if="loading" class="status" role="status">Đang tải<span class="blink">_</span></p>
    <p v-else-if="error" class="alert" role="alert">{{ error }}</p>
    <template v-else>
      <h1 class="page-title">{{ title }}</h1>
      <p class="lead"><span class="font-arcade num">{{ words.length }}</span> từ · chọn một trò để luyện</p>
      <PixelButton v-if="words.length" size="sm" variant="info" class="download" @click="downloadWords">⬇ Tải danh sách từ (.txt)</PixelButton>
      <ul class="games">
        <li v-for="g in GAMES" :key="g.to">
          <NuxtLink :to="g.to" class="game px-surface" :class="g.tone">
            <span class="name font-arcade" aria-hidden="true">{{ g.name }}</span>
            <span class="vi">{{ g.vi }}</span>
            <span class="desc">{{ g.desc }}</span>
          </NuxtLink>
        </li>
      </ul>
    </template>
  </main>
</template>

<style scoped>
.lead {
  margin-bottom: var(--sp-6);
  color: var(--color-text-muted);
}
.download {
  margin: calc(-1 * var(--sp-4)) 0 var(--sp-6);
}
.num {
  color: var(--color-info);
  font-size: var(--fs-arcade-md);
}
.games {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--sp-5);
}
@media (max-width: 560px) {
  .games {
    grid-template-columns: 1fr;
  }
}
.game {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  height: 100%;
  padding: var(--sp-5);
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow-lg);
  text-decoration: none;
}
.game:hover,
.game:focus-visible {
  filter: brightness(0.94);
}
.game:active {
  transform: translate(4px, 4px);
  box-shadow: var(--shadow);
}
.name {
  font-size: var(--fs-arcade-md);
}
.rain .name {
  color: var(--color-highlight);
}
.copy .name {
  color: var(--color-success);
}
.match .name {
  color: var(--color-info);
}
.spell .name {
  color: var(--color-success);
}
.cards .name {
  color: var(--color-warm);
}
.chain .name {
  color: var(--color-info);
}
.today .name {
  color: var(--color-danger);
}
.vi {
  font-size: var(--fs-lg);
}
.desc {
  font-size: var(--fs-sm);
  color: var(--color-text-muted);
}
</style>
