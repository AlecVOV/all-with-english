<script setup lang="ts">
/**
 * Landing page for teachers, parents and students arriving from a shared
 * link (Zalo, Facebook). The app stays at /. Its share tags are also written
 * into the static HTML at build time (server/plugins/landing-meta.ts), since
 * the app is ssr: false. Screenshots in public/landing/ are real screens of
 * the app with made-up lessons (Playwright, mocked data).
 *
 * Shown in Arcade (the brand look) whatever theme the visitor saved; the
 * "try a theme" buttons preview others without saving anything.
 *
 * The games come from utils/games.ts (the lesson page lists the same ones),
 * and every count on the page (games, battle question kinds and choices,
 * themes, badges) is computed from the app's own data:
 * tests/landingGames.test.ts keeps it that way. Screenshots:
 * scripts/landing-shots.mjs.
 */
import { onBeforeUnmount, onMounted, ref } from 'vue';
import { LANDING_META, LANDING_PATH, absoluteUrl } from '../utils/landing';
import { DEFAULT_THEME, THEME_IDS, THEMES } from '../themes';
import { GAMES, gameShot, vietnameseNumber } from '../utils/games';
import { AUTO_NEXT_CHOICES, KIND_LABELS, MAX_BATTLE_LESSONS, QUESTION_CHOICES, QUESTION_KINDS } from '../utils/battle';
import { BADGE_GROUPS, BADGES } from '../utils/achievements';
import type { ThemeId } from '../themes/types';
import type { GameWord } from '../composables/useGameState';
import type { GameResult } from '../components/WordRainGame.vue';

// ---------- playable demo ----------
const DEMO_WORDS: GameWord[] = [
  ['apple', 'quả táo'],
  ['family', 'gia đình'],
  ['school', 'trường học'],
  ['friend', 'bạn bè'],
  ['teacher', 'giáo viên'],
  ['happy', 'vui vẻ'],
  ['rain', 'mưa'],
  ['book', 'quyển sách'],
].map(([term, meaning], i) => ({ id: `demo-${i}`, term: term!, meaning: meaning! }));
const demoResult = ref<GameResult | null>(null);
const demoKey = ref(0);
function replayDemo() {
  demoResult.value = null;
  demoKey.value++;
}

const config = useRuntimeConfig();
const site = String(config.public.siteUrl || '');
useSeoMeta({
  title: LANDING_META.title,
  description: LANDING_META.description,
  ogTitle: LANDING_META.title,
  ogDescription: LANDING_META.description,
  ogUrl: absoluteUrl(site, LANDING_PATH),
  ogImage: absoluteUrl(site, LANDING_META.image),
});

const { preview } = useTheme();
const trying = ref<ThemeId>('arcade');
function tryTheme(id: ThemeId) {
  trying.value = id;
  preview(id);
}
onMounted(() => preview('arcade'));
onBeforeUnmount(() => preview(null));

// ---------- counts from the app's data (never typed in) ----------
/** the lowercase list "a, b và c" */
const joinVi = (xs: readonly string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} và ${xs.at(-1)}` : (xs[0] ?? ''));
/** "Từ vựng" → "từ vựng" inside a sentence; a name such as "Word Rain" stays as it is */
const lower = (s: string) => (/^[A-Z][a-z]+ [A-Z]/.test(s) ? s : s.toLowerCase());
const gamesTitle = `${vietnameseNumber(GAMES.length)} cách luyện một bài từ vựng`;
/** every game but the first (the demo above is Word Rain) */
const otherGames = joinVi(GAMES.slice(1).map((g) => g.vi.split(' và ')[0]!));
const battleKinds = QUESTION_KINDS.map((k) => lower(KIND_LABELS[k]));
const holidayThemes = THEME_IDS.filter((id) => id !== DEFAULT_THEME);
const badgeGroups = joinVi(Object.values(BADGE_GROUPS).map(lower));

const FAQ = [
  {
    q: 'Học sinh có cần tạo tài khoản không?',
    a: 'Không cần để chơi: mở trang là chơi được. Muốn giáo viên thấy kết quả thì nhập tên và mã lớp giáo viên đưa; một học sinh có thể vào nhiều lớp. Chỉ khi tạo hoặc sửa bài học mới cần đăng nhập bằng email (mã gửi vào hộp thư, không cần mật khẩu); đăng nhập rồi thì chuỗi ngày và huy hiệu đi theo sang máy khác.',
  },
  {
    q: 'Giáo viên lấy tài khoản ở đâu?',
    a: 'Word Rain đang chạy thử (beta) nên chưa mở tài khoản giáo viên; tính năng này sẽ có ở bản sau. Muốn dùng cho lớp của mình thì nhắn tác giả qua chilonthon.com.',
  },
  {
    q: 'Có tốn phí không?',
    a: 'Bản beta hiện miễn phí, đang dùng cho một nhóm học sinh cố định. Giá cho các bản sau (nếu có) sẽ báo sau; cần hỏi thêm thì nhắn tác giả qua chilonthon.com.',
  },
  {
    q: 'Dùng trên điện thoại được không? Có cần cài app?',
    a: 'Chạy ngay trên trình duyệt điện thoại, máy tính bảng và máy tính. Muốn có biểu tượng như app thì bấm "Cài app" trên trang chủ (hoặc "Thêm vào màn hình chính").',
  },
  {
    q: 'Không có mạng thì sao?',
    a: 'Bài học đã mở trước đó vẫn chơi được khi mất mạng. Kết quả chỉ gửi cho giáo viên khi có mạng.',
  },
  {
    q: 'Dữ liệu của học sinh lưu ở đâu?',
    a: 'Chuỗi ngày, huy hiệu, kỷ lục và profile lưu ngay trên máy của học sinh; học sinh đăng nhập bằng email thì chúng đi theo tài khoản sang máy khác (chỉ chính em đọc được). Kết quả từng lượt (tên tự ghi, điểm, số từ) gửi cho giáo viên của lớp; học sinh khác không đọc được. Phát âm, ví dụ và nghĩa tiếng Anh lấy từ các từ điển miễn phí dictionaryapi.dev, Wiktionary và Datamuse, chỉ gửi từ tiếng Anh.',
  },
  {
    q: 'Ai cũng thêm được bài học?',
    a: 'Có: đăng nhập bằng email, bấm "Bài học mới", dán danh sách mỗi dòng một từ dạng "từ - loại từ - nghĩa" (ví dụ "beauty - noun - vẻ đẹp"; loại từ có thể bỏ trống) hoặc nhập từ file .txt/.csv. Bài của học sinh chờ giáo viên duyệt rồi mới hiện cho cả lớp; mỗi lần sửa đều có lịch sử để khôi phục.',
  },
];
</script>

<template>
  <main class="landing">
    <!-- ===== hero ===== -->
    <header class="hero px-sunken">
      <div class="hero-text">
        <p class="kicker font-arcade" aria-hidden="true">INSERT COIN</p>
        <h1 class="h1">
          <span class="logo font-arcade"><span>WORD</span> <span class="rain">RAIN</span></span>
          <span class="h1-vi">Học từ vựng tiếng Anh bằng game pixel</span>
        </h1>
        <p class="value read">
          Từ rơi, gõ theo, nghe chép, nối từ, biến đổi từ (Word Form), đánh boss và thi đấu cả lớp: mỗi bài từ vựng thành một màn chơi. Học sinh không cần tài
          khoản, giáo viên giao bài và xem tiến độ.
        </p>
        <div class="cta">
          <PixelButton to="/" variant="primary" size="lg">▶ Chơi ngay</PixelButton>
          <PixelButton to="#giao-vien" variant="info" size="lg">Dành cho giáo viên</PixelButton>
        </div>
        <a href="#choi-thu" class="try-link">▼ Hoặc chơi thử ngay bên dưới</a>
      </div>
      <div class="hero-art" aria-hidden="true">
        <div class="fall f1 px-surface">quả táo</div>
        <div class="fall f2 px-surface">trách nhiệm</div>
        <div class="fall f3 px-surface">gia đình</div>
        <div class="boss"><BossSprite kind="slime" /></div>
        <div class="avatars">
          <PixelAvatar :avatar="{ kind: 'cat', color: 'cyan' }" :size="56" />
          <PixelAvatar :avatar="{ kind: 'knight', color: 'yellow' }" :size="56" />
          <PixelAvatar :avatar="{ kind: 'frog', color: 'lime' }" :size="56" />
        </div>
      </div>
    </header>
    <!-- ===== playable demo: the real game, a few sample words, in the theme on screen ===== -->
    <section id="choi-thu" class="demo" aria-labelledby="demo-title">
      <h2 id="demo-title" class="h2"><span class="font-arcade tag">DEMO</span> Chơi thử ngay tại đây</h2>
      <PixelPanel v-if="demoResult" tone="accent" class="demo-result" role="status">
        <p class="demo-big font-arcade">{{ demoResult.completed ? 'STAGE CLEAR!' : 'GAME OVER' }}</p>
        <p class="read">
          Em gõ đúng <strong>{{ demoResult.cleared }}</strong>/{{ DEMO_WORDS.length }} từ, được <strong>{{ demoResult.points }}</strong> điểm.
          Bài thật có thêm {{ otherGames }}, và lưu kết quả cho giáo viên.
        </p>
        <div class="cta">
          <PixelButton variant="primary" size="lg" @click="replayDemo">▶ Chơi thử lại</PixelButton>
          <PixelButton to="/" variant="info" size="lg">Vào app chọn bài thật</PixelButton>
        </div>
      </PixelPanel>
      <WordRainGame v-else :key="demoKey" :words="DEMO_WORDS" class="demo-game" @finished="(r) => (demoResult = r)">
        <template #before>
          <p class="read demo-note">Bản chơi thử với {{ DEMO_WORDS.length }} từ mẫu. Không cần tên hay mã lớp, không lưu gì lên mạng.</p>
        </template>
      </WordRainGame>
    </section>

    <!-- ===== games ===== -->
    <section class="section" aria-labelledby="games-title">
      <h2 id="games-title" class="h2"><span class="font-arcade tag">GAMES</span> {{ gamesTitle }}</h2>
      <ul class="games">
        <li v-for="g in GAMES" :key="g.id" class="game px-surface" :data-game="g.id">
          <img :src="gameShot(g)" :alt="g.alt" width="390" height="760" loading="lazy" decoding="async" class="shot" />
          <div class="game-text">
            <h3 class="h3"><span class="font-arcade tag">{{ g.name }}</span> {{ g.vi }}</h3>
            <p class="read">{{ g.text }}</p>
          </div>
        </li>
      </ul>
    </section>

    <!-- ===== battle ===== -->
    <section class="section split" aria-labelledby="battle-title">
      <div>
        <h2 id="battle-title" class="h2"><span class="font-arcade tag">BATTLE</span> Thi đấu cả lớp trên điện thoại</h2>
        <p class="read">
          Giáo viên chiếu câu hỏi lên bảng, học sinh vào phòng bằng mã hoặc quét QR rồi trả lời trên điện thoại. Trả lời nhanh được nhiều điểm hơn, cả lớp cùng
          đánh một con boss chung. Một trận lấy từ một bài hoặc trộn tới {{ MAX_BATTLE_LESSONS }} bài (ôn nhiều unit cùng lúc), {{ QUESTION_CHOICES.join(' / ') }} câu, có <span data-count="battle-kinds">{{ QUESTION_KINDS.length }}</span> kiểu câu
          ({{ battleKinds.join(', ') }}). Câu nghe được đọc ngay trên điện thoại của từng em (có nút nghe lại, đọc chậm), hoặc trên loa máy chiếu. Ai cũng trả
          lời xong thì lật đáp án, rồi tự qua câu sau {{ AUTO_NEXT_CHOICES.join('/') }} giây; bảng vinh danh cuối trận.
        </p>
      </div>
      <img src="/landing/battle.webp" width="1280" height="800" alt="Màn hình chiếu của giáo viên trong trận thi đấu: câu hỏi, đồng hồ, boss chung và số người đã trả lời" loading="lazy" decoding="async" class="wide-shot" />
    </section>

    <!-- ===== teachers ===== -->
    <section id="giao-vien" class="section split reverse" aria-labelledby="teach-title">
      <div>
        <h2 id="teach-title" class="h2"><span class="font-arcade tag">TEACHER</span> Công cụ cho giáo viên</h2>
        <p class="beta-note read">
          Đang beta: tài khoản giáo viên chưa mở, các công cụ dưới đây sẽ dùng được ở bản sau. Muốn thử cho lớp của mình thì nhắn tác giả qua
          <a href="https://chilonthon.com" target="_blank" rel="noopener">chilonthon.com</a>.
        </p>
        <ul class="ticks read">
          <li>Tạo lớp, học sinh vào bằng mã 6 chữ.</li>
          <li>Giao bài cho lớp kèm hạn nộp; học sinh thấy ngay ở trang chủ.</li>
          <li>Trang tiến độ: lượt chơi mỗi ngày, từ hay trượt, điểm từng lượt, tải về file CSV.</li>
          <li>Bảng xếp hạng top 10 của lớp (mặc định tắt, giáo viên tự bật).</li>
          <li>Thư mục bài học, ví dụ "Từ vựng lớp 9" gồm Unit 1, Unit 2…</li>
          <li>Nhập từ theo dạng "từ - loại từ - nghĩa" (beauty - noun - vẻ đẹp), dán từ Excel hoặc nhập file .txt/.csv; tải danh sách từ về file .txt cùng dạng.</li>
          <li>Bài cũ có loại từ nằm trong nghĩa ("(n) quả táo"): nút "Tách loại từ" xem trước rồi mới lưu, có lịch sử để khôi phục.</li>
          <li>Duyệt bài học sinh tạo, xem lịch sử sửa và khôi phục bất kỳ bản nào.</li>
        </ul>
      </div>
      <img src="/landing/teacher.webp" width="1280" height="800" alt="Trang tiến độ của giáo viên: biểu đồ cột lượt chơi mỗi ngày và các từ hay trượt" loading="lazy" decoding="async" class="wide-shot" />
    </section>

    <!-- ===== themes, badges, app ===== -->
    <section class="section" aria-labelledby="fun-title">
      <h2 id="fun-title" class="h2"><span class="font-arcade tag">EXTRA</span> Theme lễ hội, huy hiệu, cài như app</h2>
      <div class="extras">
        <div class="extra px-surface">
          <h3 class="h3"><span data-count="themes">{{ holidayThemes.length }}</span> theme lễ hội</h3>
          <p class="read">{{ holidayThemes.map((id) => THEMES[id].name).join(', ') }}. Mỗi theme có màu, hình trang trí và hiệu ứng riêng.</p>
        </div>
        <div class="extra px-surface">
          <h3 class="h3"><span data-count="badges">{{ BADGES.length }}</span> huy hiệu và chuỗi ngày</h3>
          <p class="read">Chơi mỗi ngày giữ chuỗi, mở huy hiệu theo từng nhóm: {{ badgeGroups }}. Đăng nhập email thì huy hiệu đi theo sang máy khác.</p>
        </div>
        <div class="extra px-surface">
          <h3 class="h3">Cài như app, chơi offline</h3>
          <p class="read">Thêm vào màn hình chính để mở như một app. Bài đã mở vẫn chơi được khi mất mạng.</p>
        </div>
      </div>

      <div class="try px-sunken">
        <h3 class="h3">Đổi theme thử ngay trên trang này</h3>
        <p class="muted">Chỉ xem thử, không lưu gì. Trong app, chọn theme ở nút 🎨.</p>
        <div class="theme-btns" role="group" aria-label="Xem thử theme">
          <PixelButton v-for="id in THEME_IDS" :key="id" size="sm" :variant="trying === id ? 'primary' : 'secondary'" :aria-pressed="trying === id" @click="tryTheme(id)">
            {{ THEMES[id].name }}
          </PixelButton>
        </div>
      </div>
      <img src="/landing/themes.webp" width="1280" height="800" alt="Trang chủ Word Rain trong theme Giáng sinh: tuyết rơi và đồ trang trí pixel" loading="lazy" decoding="async" class="wide-shot" />
    </section>

    <!-- ===== start ===== -->
    <section class="section" aria-labelledby="start-title">
      <h2 id="start-title" class="h2"><span class="font-arcade tag">START</span> Cách bắt đầu</h2>
      <div class="steps">
        <div class="step-col px-surface">
          <h3 class="h3">Học sinh</h3>
          <ol class="read">
            <li>Mở trang, bấm <strong>Chơi ngay</strong>, chọn "Học sinh".</li>
            <li>Chọn một bài (hoặc đăng nhập email, bấm "Bài học mới" và dán danh sách "từ - loại từ - nghĩa").</li>
            <li>Ở màn PRESS START, nhập tên và mã lớp thầy cô đưa, chọn tốc độ rồi chơi.</li>
          </ol>
        </div>
        <div class="step-col px-surface">
          <h3 class="h3">Giáo viên <span class="soon font-arcade">SOON</span></h3>
          <p class="read">
            Bản beta chưa mở tài khoản giáo viên, sẽ nâng cấp ở bản sau. Muốn dùng cho lớp của mình thì nhắn tác giả qua
            <a href="https://chilonthon.com" target="_blank" rel="noopener">chilonthon.com</a>.
          </p>
        </div>
      </div>
    </section>

    <!-- ===== FAQ ===== -->
    <section class="section" aria-labelledby="faq-title">
      <h2 id="faq-title" class="h2"><span class="font-arcade tag">FAQ</span> Câu hỏi thường gặp</h2>
      <div class="faq">
        <details v-for="f in FAQ" :key="f.q" class="qa px-surface">
          <summary>{{ f.q }}</summary>
          <p class="read">{{ f.a }}</p>
        </details>
      </div>
    </section>

    <section class="final px-sunken">
      <p class="final-big font-arcade">PRESS START</p>
      <div class="cta">
        <PixelButton to="/" variant="primary" size="lg">▶ Chơi ngay</PixelButton>
        <PixelButton to="#giao-vien" variant="info" size="lg">Dành cho giáo viên</PixelButton>
      </div>
    </section>

    <footer class="footer read">
      <p>Word Rain · làm bởi: Chi Lon Thon · liên hệ: <a href="https://chilonthon.com" target="_blank" rel="noopener">chilonthon.com</a></p>
      <p class="muted">Danh sách từ cho trò Nối từ lấy từ SCOWL. Họ từ cho trò Word Form lấy từ WordNet 3.0 (Princeton). Phát âm và ví dụ từ dictionaryapi.dev; nghĩa bổ sung từ Wiktionary và Datamuse.</p>
    </footer>
  </main>
</template>

<style scoped>
.landing {
  max-width: 1120px;
  margin: 0 auto;
  padding: var(--sp-16) var(--sp-4) var(--sp-12);
}
/* long text in the reading font; headings stay in VT323 / Press Start 2P */
.read {
  font-family: var(--font-read);
  font-size: var(--fs-read);
  line-height: 1.55;
}
.muted {
  color: var(--color-text-muted);
}
.tag {
  display: inline-block;
  margin-right: var(--sp-2);
  padding: 2px var(--sp-2);
  background: var(--color-shadow);
  color: var(--color-on-shadow);
  font-size: var(--fs-arcade-xs);
  vertical-align: middle;
}

/* ---------- hero ---------- */
.hero {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  gap: var(--sp-6);
  align-items: center;
  padding: var(--sp-8) var(--sp-6);
  background-color: var(--color-surface-sunken);
  background-image: var(--pattern-stars);
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow-lg);
}
.kicker {
  color: var(--color-danger);
  font-size: var(--fs-arcade-sm);
}
.h1 {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
  margin: var(--sp-3) 0;
}
.logo {
  color: var(--color-info);
  font-size: clamp(28px, 6vw, 56px);
  line-height: 1.15;
  text-shadow: 4px 4px 0 var(--color-shadow);
}
.logo .rain {
  color: var(--color-highlight);
}
.h1-vi {
  font-size: var(--fs-xl);
  line-height: 1.1;
}
.try-link {
  display: inline-block;
  margin-top: var(--sp-4);
  color: var(--color-info);
  font-size: var(--fs-md);
}
.value {
  max-width: 56ch;
  margin-bottom: var(--sp-5);
}
.cta {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-3);
}
.hero-art {
  position: relative;
  height: 280px;
  overflow: hidden;
  background: var(--color-field);
  border: var(--border) solid var(--color-border);
}
.fall {
  position: absolute;
  padding: var(--sp-1) var(--sp-3);
  background: var(--color-surface);
  color: var(--color-text);
  border: var(--border) solid var(--color-border);
  font-size: var(--fs-md);
}
.f1 {
  left: 8%;
  top: 12%;
}
.f2 {
  right: 8%;
  top: 22%;
  background: var(--color-accent);
  color: var(--color-text-on-light);
}
.f3 {
  left: 18%;
  top: 58%;
}
@media (prefers-reduced-motion: no-preference) {
  html:not(.fx-off) .fall {
    animation: drift 6s steps(24) infinite;
  }
  html:not(.fx-off) .f2 {
    animation-delay: -2s;
  }
  html:not(.fx-off) .f3 {
    animation-delay: -4s;
  }
}
@keyframes drift {
  from {
    transform: translateY(-24px);
  }
  to {
    transform: translateY(48px);
  }
}
.boss {
  position: absolute;
  right: 6%;
  bottom: 64px;
  width: 72px;
}
.avatars {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  justify-content: center;
  gap: var(--sp-3);
  padding-bottom: var(--sp-1);
}
.demo {
  margin-top: var(--sp-8);
  scroll-margin-top: var(--sp-4);
}
.demo-note {
  color: var(--color-text-muted);
}
.demo-result {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-4);
  padding: var(--sp-8) var(--sp-4);
  text-align: center;
}
.demo-big {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-lg);
  text-shadow: 3px 3px 0 var(--color-shadow);
}
@media (max-width: 760px) {
  .hero {
    grid-template-columns: 1fr;
    padding: var(--sp-6) var(--sp-4);
  }
  .hero-art {
    height: 220px;
  }
}

/* ---------- sections ---------- */
.section {
  margin-top: var(--sp-16);
}
.h2 {
  margin-bottom: var(--sp-5);
  font-size: var(--fs-xl);
  line-height: 1.1;
  text-shadow: 3px 3px 0 var(--color-shadow);
}
.h3 {
  margin-bottom: var(--sp-2);
  font-size: var(--fs-lg);
  line-height: 1.1;
}
.games {
  list-style: none;
  margin: 0;
  padding: 0;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: var(--sp-5);
}
.game {
  display: flex;
  flex-direction: column;
  background: var(--color-surface);
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow);
}
.shot {
  display: block;
  width: 100%;
  height: auto;
  aspect-ratio: 390 / 760;
  object-fit: cover;
  object-position: top;
  border-bottom: var(--border) solid var(--color-border);
}
.game-text {
  padding: var(--sp-3) var(--sp-4) var(--sp-4);
}
.split {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
  gap: var(--sp-6);
  align-items: center;
}
.split.reverse > div {
  order: 2;
}
@media (max-width: 760px) {
  .split {
    grid-template-columns: 1fr;
  }
  .split.reverse > div {
    order: 0;
  }
}
.wide-shot {
  display: block;
  width: 100%;
  height: auto;
  margin-top: var(--sp-5);
  border: var(--border) solid var(--color-border);
  box-shadow: var(--shadow-lg);
}
.split .wide-shot {
  margin-top: 0;
}
.beta-note {
  margin-bottom: var(--sp-4);
  padding: var(--sp-2) var(--sp-3);
  background: var(--color-surface-sunken);
  border: 2px dashed var(--color-accent);
}
.soon {
  margin-left: var(--sp-2);
  padding: 2px var(--sp-1);
  background: var(--color-accent);
  color: var(--color-text-on-light);
  font-size: var(--fs-arcade-xs);
  vertical-align: middle;
}
#giao-vien {
  scroll-margin-top: var(--sp-4);
}
.ticks {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  padding-left: var(--sp-5);
}
.extras {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: var(--sp-4);
}
.extra,
.step-col,
.qa {
  padding: var(--sp-4);
  background: var(--color-surface);
  border: var(--border) solid var(--color-border);
}
.try {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  margin-top: var(--sp-6);
  padding: var(--sp-4);
  background: var(--color-surface-sunken);
  border: var(--border) solid var(--color-accent);
}
.theme-btns {
  display: flex;
  flex-wrap: wrap;
  gap: var(--sp-2);
  margin-top: var(--sp-2);
}
.steps {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
  gap: var(--sp-5);
}
.steps ol {
  display: flex;
  flex-direction: column;
  gap: var(--sp-2);
  padding-left: var(--sp-5);
}
.faq {
  display: flex;
  flex-direction: column;
  gap: var(--sp-3);
}
.qa summary {
  font-size: var(--fs-lg);
  cursor: pointer;
}
.qa p {
  margin-top: var(--sp-2);
}
.final {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--sp-4);
  margin-top: var(--sp-16);
  padding: var(--sp-8) var(--sp-4);
  background-color: var(--color-surface-sunken);
  background-image: var(--pattern-stars);
  border: var(--border) solid var(--color-border);
}
.final-big {
  color: var(--color-highlight);
  font-size: var(--fs-arcade-xl);
  text-align: center;
}
.footer {
  margin-top: var(--sp-10);
  text-align: center;
}
</style>
