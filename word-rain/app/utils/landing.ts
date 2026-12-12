/**
 * The landing page's title, description and share image, used twice: by
 * the page itself (useSeoMeta, for the open tab) and by the Nitro plugin
 * server/plugins/landing-meta.ts that writes them into the static
 * gioi-thieu/index.html at build time. The app is ssr: false, so without
 * that plugin the tags would only exist after JavaScript runs, and Zalo /
 * Facebook, which never run it, would see the app's generic tags.
 */
export const LANDING_PATH = '/gioi-thieu';

export const LANDING_META = {
  title: 'Word Rain — học từ vựng tiếng Anh bằng game pixel',
  description:
    'Từ rơi, gõ theo, nghe chép, ghép cặp, nối từ, flashcard và thi đấu cả lớp trên điện thoại. Giáo viên giao bài, xem tiến độ. Học sinh không cần tài khoản.',
  /** 1200×630 PNG in public/ (PNG: every share preview reads it, WebP not always) */
  image: '/landing/og.png',
  imageAlt: 'Word Rain: chữ WORD RAIN kiểu pixel, các từ tiếng Anh rơi xuống và khẩu pháo bắn từ',
} as const;

/** Absolute URL (share previews need absolute og:url / og:image). */
export function absoluteUrl(siteUrl: string, path: string): string {
  return siteUrl.replace(/\/+$/, '') + (path.startsWith('/') ? path : `/${path}`);
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The <head> tags of the static landing HTML. */
export function landingHeadTags(siteUrl: string): string {
  const url = absoluteUrl(siteUrl, LANDING_PATH);
  const image = absoluteUrl(siteUrl, LANDING_META.image);
  const tags = [
    `<title>${esc(LANDING_META.title)}</title>`,
    `<meta name="description" content="${esc(LANDING_META.description)}">`,
    `<link rel="canonical" href="${esc(url)}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Word Rain">`,
    `<meta property="og:locale" content="vi_VN">`,
    `<meta property="og:title" content="${esc(LANDING_META.title)}">`,
    `<meta property="og:description" content="${esc(LANDING_META.description)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    `<meta property="og:image" content="${esc(image)}">`,
    `<meta property="og:image:width" content="1200">`,
    `<meta property="og:image:height" content="630">`,
    `<meta property="og:image:alt" content="${esc(LANDING_META.imageAlt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="robots" content="index, follow">`,
  ];
  return tags.join('\n');
}

/** Put the landing tags into a page's head HTML: the app's generic title and description go. */
export function withLandingHead(head: string, siteUrl: string): string {
  return head.replace(/<title>[\s\S]*?<\/title>/i, '').replace(/<meta name="description"[^>]*>/i, '') + '\n' + landingHeadTags(siteUrl);
}
