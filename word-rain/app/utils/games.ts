/**
 * Every game of a lesson, in one place: the lesson page (games/[id].vue)
 * lists them, the landing page (gioi-thieu.vue) shows each with a
 * screenshot, and its "N cách luyện…" heading counts them. Add a game here
 * and both pages follow; tests/landingGames.test.ts checks that every game
 * has its screenshot (public/landing/<id>.webp, made by
 * scripts/landing-shots.mjs) and its card on the landing page.
 */
export interface GameDef {
  id: 'rain' | 'copy' | 'listen' | 'match' | 'spell' | 'chain' | 'wordform' | 'cards';
  /** arcade-font name */
  name: string;
  /** Vietnamese name */
  vi: string;
  /** one line on the lesson page */
  desc: string;
  /** the longer text of the landing page */
  text: string;
  /** colour of the name on the lesson page */
  tone: string;
  /** where the game opens for one lesson */
  path: (lessonId: string) => string;
  /** alt text of public/landing/<id>.webp */
  alt: string;
  /** only for lessons with a word-form pair (Word Form) */
  needsWordForms?: boolean;
}

export const GAMES: readonly GameDef[] = [
  {
    id: 'rain',
    name: 'WORD RAIN',
    vi: 'Từ rơi',
    desc: 'Gõ từ trước khi nó chạm đất, cuối bài đánh boss.',
    text: 'Nghĩa tiếng Việt rơi xuống, gõ đúng từ tiếng Anh để khẩu pháo bắn hạ. Có vật phẩm, combo, chế độ 3 mạng, 4 tốc độ và boss cuối bài.',
    tone: 'rain',
    path: (id) => `/play/${id}`,
    alt: 'Màn chơi Từ rơi trên điện thoại: các khối nghĩa tiếng Việt đang rơi, ô gõ ở dưới',
  },
  {
    id: 'copy',
    name: 'COPY',
    vi: 'Gõ theo',
    desc: 'Từ rơi hiện sẵn chữ: gõ theo từng chữ, vỡ khối thì nghe đọc và xem nghĩa.',
    text: 'Khối rơi hiện sẵn từ tiếng Anh, gõ theo từng chữ: chữ đã gõ sáng lên và lún xuống, con trỏ chỉ chữ tiếp theo. Vỡ khối thì hiện nghĩa, phiên âm và đọc to từ. Hợp cho bạn mới học.',
    tone: 'copy',
    path: (id) => `/play/${id}?style=copy`,
    alt: 'Gõ theo: các chữ cái đã gõ sáng màu trên khối đang rơi, con trỏ dưới chữ tiếp theo',
  },
  {
    id: 'listen',
    name: 'LISTEN',
    vi: 'Nghe chép',
    desc: 'Máy đọc từ, em gõ lại đúng chính tả.',
    text: 'Máy đọc từ, em gõ lại đúng chính tả. Luyện nghe và viết cùng lúc.',
    tone: 'listen',
    path: (id) => `/play/${id}?style=listen`,
    alt: 'Nghe chép: khối chỉ hiện các ô trống và biểu tượng loa',
  },
  {
    id: 'match',
    name: 'MATCH',
    vi: 'Ghép cặp',
    desc: 'Lật thẻ, ghép từ tiếng Anh với nghĩa của nó.',
    text: 'Lật thẻ, ghép từ tiếng Anh (kèm loại từ) với nghĩa của nó, càng ít lượt càng giỏi.',
    tone: 'match',
    path: (id) => `/match/${id}`,
    alt: 'Ghép cặp: lưới thẻ, vài thẻ đã lật hiện từ và nghĩa',
  },
  {
    id: 'spell',
    name: 'SPELL',
    vi: 'Điền chữ',
    desc: 'Từ bị che mất vài chữ cái, gõ lại cả từ.',
    text: 'Từ bị che vài chữ cái kèm nghĩa, gõ lại cả từ cho đúng.',
    tone: 'spell',
    path: (id) => `/spell/${id}`,
    alt: 'Điền chữ: các ô chữ cái, vài ô để trống, kèm nghĩa tiếng Việt',
  },
  {
    id: 'chain',
    name: 'CHAIN',
    vi: 'Nối từ',
    desc: 'Nối từ với máy hoặc với bạn. Từ trong bài được ×2 điểm.',
    text: 'Từ sau bắt đầu bằng chữ cuối của từ trước. Chơi với máy 3 mức hoặc PK với bạn qua mã phòng; từ không có trong danh sách được tra thêm ở từ điển trên mạng. Cuối ván tải được danh sách từ.',
    tone: 'chain',
    path: (id) => `/chain?lesson=${id}`,
    alt: 'Nối từ: chuỗi từ của hai bên, điểm và tim ở trên, ô gõ ở dưới',
  },
  {
    id: 'wordform',
    name: 'WORD FORM',
    vi: 'Biến đổi từ',
    desc: 'beauty (n) → ? (adj). Mỗi câu một dạng của một từ.',
    text: 'Cho một từ và loại từ của nó, hỏi một dạng khác: beauty (n) → ? (adj). Chọn 1 trong 4 hoặc tự gõ; đúng thì hiện cả họ từ (beauty → beautiful → beautifully) và đọc to. Mở khi bài có loại từ.',
    tone: 'form',
    path: (id) => `/wordform/${id}`,
    alt: 'Word Form: câu hỏi beauty (n) — vẻ đẹp, cần dạng tính từ (adj), bốn đáp án để chọn',
    needsWordForms: true,
  },
  {
    id: 'cards',
    name: 'CARDS',
    vi: 'Flashcard và ôn ngắt quãng',
    desc: 'Lật thẻ ôn từ và nghĩa, nghe phát âm.',
    text: 'Lật thẻ, nghe phát âm, xem ví dụ. "Ôn hôm nay" nhắc đúng những từ sắp quên (5 hộp Leitner).',
    tone: 'cards',
    path: (id) => `/review/${id}`,
    alt: 'Flashcard: một thẻ lớn hiện từ tiếng Anh',
  },
];

/** the landing screenshot of a game */
export const gameShot = (g: Pick<GameDef, 'id'>) => `/landing/${g.id}.webp`;

const NUMBERS = ['Không', 'Một', 'Hai', 'Ba', 'Bốn', 'Năm', 'Sáu', 'Bảy', 'Tám', 'Chín', 'Mười', 'Mười một', 'Mười hai', 'Mười ba', 'Mười bốn', 'Mười lăm'];
/** 8 → "Tám" (a heading starts with it); digits past fifteen */
export function vietnameseNumber(n: number): string {
  return NUMBERS[n] ?? String(n);
}
