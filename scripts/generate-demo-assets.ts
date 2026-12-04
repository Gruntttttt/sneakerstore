import fs from "node:fs";
import path from "node:path";

const DEMO_DIR = path.join(process.cwd(), "public", "images", "demo");

interface ShoeArtSpec {
  slug: string;
  name: string;
  brand: string;
  primary: string;
  secondary: string;
  accent: string;
  bg: string;
}

export const DEMO_SHOE_SPECS: ShoeArtSpec[] = [
  { slug: "nike-air-velocity-1", name: "Air Velocity 1", brand: "NIKE", primary: "#18181b", secondary: "#f97316", accent: "#ffffff", bg: "#f4f4f5" },
  { slug: "nike-pegasus-stride-41", name: "Pegasus Stride 41", brand: "NIKE", primary: "#2563eb", secondary: "#e0f2fe", accent: "#0f172a", bg: "#eff6ff" },
  { slug: "nike-dunk-metro-low", name: "Dunk Metro Low", brand: "NIKE", primary: "#1e293b", secondary: "#ffffff", accent: "#ef4444", bg: "#f8fafc" },
  { slug: "nike-court-legacy-lift", name: "Court Legacy Lift", brand: "NIKE", primary: "#f5f5f4", secondary: "#d6d3d1", accent: "#f97316", bg: "#fafaf9" },
  { slug: "adidas-ultraboost-pulse", name: "Ultraboost Pulse", brand: "ADIDAS", primary: "#111827", secondary: "#374151", accent: "#38bdf8", bg: "#f3f4f6" },
  { slug: "adidas-samba-heritage", name: "Samba Heritage", brand: "ADIDAS", primary: "#ffffff", secondary: "#18181b", accent: "#b45309", bg: "#f5f5f4" },
  { slug: "adidas-gazelle-velvet", name: "Gazelle Velvet", brand: "ADIDAS", primary: "#0f766e", secondary: "#f0fdfa", accent: "#d97706", bg: "#f0fdfa" },
  { slug: "adidas-supernova-glide", name: "Supernova Glide", brand: "ADIDAS", primary: "#ea580c", secondary: "#1c1917", accent: "#fed7aa", bg: "#fff7ed" },
  { slug: "new-balance-550-retro", name: "550 Retro Court", brand: "NEW BALANCE", primary: "#f8fafc", secondary: "#166534", accent: "#cbd5e1", bg: "#f0fdf4" },
  { slug: "new-balance-9060-cloud", name: "9060 Cloud Runner", brand: "NEW BALANCE", primary: "#9ca3af", secondary: "#e5e7eb", accent: "#1f2937", bg: "#f9fafb" },
  { slug: "new-balance-fresh-foam-x", name: "Fresh Foam X 1080", brand: "NEW BALANCE", primary: "#1d4ed8", secondary: "#93c5fd", accent: "#ffffff", bg: "#eff6ff" },
  { slug: "new-balance-327-dune", name: "327 Dune Edition", brand: "NEW BALANCE", primary: "#d6b892", secondary: "#f5f0e6", accent: "#78350f", bg: "#fefce8" },
  { slug: "puma-palermo-classic", name: "Palermo Classic", brand: "PUMA", primary: "#1e3a8a", secondary: "#facc15", accent: "#ffffff", bg: "#eff6ff" },
  { slug: "puma-velocity-nitro-3", name: "Velocity Nitro 3", brand: "PUMA", primary: "#dc2626", secondary: "#18181b", accent: "#fef2f2", bg: "#fef2f2" },
  { slug: "puma-suede-xl-street", name: "Suede XL Street", brand: "PUMA", primary: "#27272a", secondary: "#f4f4f5", accent: "#f97316", bg: "#f4f4f5" },
  { slug: "puma-cali-dream-pastel", name: "Cali Dream Pastel", brand: "PUMA", primary: "#fbcfe8", secondary: "#ffffff", accent: "#db2777", bg: "#fdf2f8" },
  { slug: "converse-chuck-70-canvas", name: "Chuck 70 Hi Canvas", brand: "CONVERSE", primary: "#1c1917", secondary: "#fafaf9", accent: "#dc2626", bg: "#f5f5f4" },
  { slug: "converse-run-star-hike", name: "Run Star Hike", brand: "CONVERSE", primary: "#f5f5f4", secondary: "#18181b", accent: "#ea580c", bg: "#fafaf9" },
  { slug: "converse-one-star-pro", name: "One Star Pro Suede", brand: "CONVERSE", primary: "#3f6212", secondary: "#ecfccb", accent: "#1a2e05", bg: "#f7fee7" },
  { slug: "asics-gel-kayano-14", name: "GEL-Kayano 14", brand: "ASICS", primary: "#e2e8f0", secondary: "#0f172a", accent: "#2563eb", bg: "#f8fafc" },
  { slug: "asics-novablast-4", name: "Novablast 4 Speed", brand: "ASICS", primary: "#0284c7", secondary: "#f97316", accent: "#ffffff", bg: "#f0f9ff" },
  { slug: "asics-gel-nyc-urban", name: "GEL-NYC Urban", brand: "ASICS", primary: "#475569", secondary: "#cbd5e1", accent: "#10b981", bg: "#f1f5f9" },
  { slug: "nike-jordan-apex-mid", name: "Apex Mid Court", brand: "NIKE", primary: "#b91c1c", secondary: "#111827", accent: "#ffffff", bg: "#fef2f2" },
  { slug: "adidas-forum-low-cream", name: "Forum Low Cream", brand: "ADIDAS", primary: "#f3ead8", secondary: "#1e3a8a", accent: "#a16207", bg: "#fefce8" },
];

function renderShoeSvg(spec: ShoeArtSpec, viewIndex: number): string {
  const angleLabel = viewIndex === 1 ? "SIDE PROFILE" : viewIndex === 2 ? "DETAIL VIEW" : "SOLE & HEEL";
  const flip = viewIndex === 2 ? 'transform="translate(800,0) scale(-1,1)"' : "";
  const scale = viewIndex === 3 ? 'transform="translate(60,30) scale(0.88) rotate(-8 400 320)"' : "";

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 640" width="800" height="640">
  <defs>
    <radialGradient id="bg-${spec.slug}-${viewIndex}" cx="50%" cy="45%" r="65%">
      <stop offset="0%" stop-color="#ffffff"/>
      <stop offset="100%" stop-color="${spec.bg}"/>
    </radialGradient>
    <filter id="shadow-${spec.slug}-${viewIndex}" x="-20%" y="-20%" width="140%" height="140%">
      <feDropShadow dx="0" dy="26" stdDeviation="18" flood-color="#0f172a" flood-opacity="0.16"/>
    </filter>
  </defs>
  <rect width="800" height="640" fill="url(#bg-${spec.slug}-${viewIndex})"/>
  <circle cx="640" cy="120" r="180" fill="${spec.secondary}" opacity="0.12"/>
  <circle cx="150" cy="520" r="140" fill="${spec.accent}" opacity="0.10"/>

  <!-- Subtle Demo Watermark -->
  <text x="44" y="54" font-family="system-ui, -apple-system, sans-serif" font-size="13" font-weight="700" letter-spacing="3" fill="#71717a">${spec.brand} • DEMO CATALOG</text>
  <text x="756" y="54" text-anchor="end" font-family="system-ui, -apple-system, sans-serif" font-size="12" font-weight="600" letter-spacing="2" fill="#a1a1aa">${angleLabel}</text>

  <!-- Floor Shadow -->
  <ellipse cx="400" cy="488" rx="250" ry="26" fill="#0f172a" opacity="0.10"/>

  <!-- Sneaker Silhouette -->
  <g ${flip} ${scale} filter="url(#shadow-${spec.slug}-${viewIndex})">
    <!-- Outsole -->
    <path d="M138 430 C138 456 175 470 250 470 L595 470 C650 470 676 448 672 424 C668 408 640 402 605 405 L165 405 C146 405 138 415 138 430 Z" fill="#ffffff" stroke="#e4e4e7" stroke-width="4"/>
    <!-- Midsole Accent -->
    <path d="M150 434 L658 434 C654 446 636 456 594 456 L246 456 C186 456 158 448 150 434 Z" fill="${spec.accent}" opacity="0.88"/>
    <!-- Upper Body -->
    <path d="M164 408 L172 252 C175 224 202 214 232 232 C264 252 296 266 332 254 L394 202 C412 188 438 192 454 210 L542 308 C584 320 638 334 656 362 C668 380 666 404 646 408 Z" fill="${spec.primary}"/>
    <!-- Heel Counter Overlay -->
    <path d="M164 408 L172 268 C196 270 228 292 252 332 L264 408 Z" fill="${spec.secondary}"/>
    <!-- Toe Cap Overlay -->
    <path d="M530 408 C545 360 584 342 632 350 C656 358 666 382 652 408 Z" fill="${spec.secondary}" opacity="0.92"/>
    <!-- Dynamic Side Stripe / Emblem -->
    <path d="M270 356 C350 364 442 338 518 286 C480 344 396 386 286 386 Z" fill="${spec.accent}"/>
    <!-- Collar Padding -->
    <path d="M174 252 C180 220 210 212 240 232 C270 252 304 264 334 252 C310 278 268 278 228 258 C206 248 188 250 174 252 Z" fill="${spec.secondary}"/>
    <!-- Laces -->
    <line x1="386" y1="224" x2="432" y2="246" stroke="#ffffff" stroke-width="7" stroke-linecap="round"/>
    <line x1="410" y1="248" x2="458" y2="270" stroke="#ffffff" stroke-width="7" stroke-linecap="round"/>
    <line x1="436" y1="274" x2="484" y2="294" stroke="#ffffff" stroke-width="7" stroke-linecap="round"/>
    <line x1="462" y1="298" x2="508" y2="316" stroke="#ffffff" stroke-width="7" stroke-linecap="round"/>
    <!-- Air Cushion Window -->
    <rect x="206" y="420" width="74" height="18" rx="9" fill="${spec.primary}" opacity="0.85"/>
  </g>

  <!-- Model Title Footer -->
  <text x="44" y="592" font-family="system-ui, -apple-system, sans-serif" font-size="22" font-weight="800" fill="#18181b">${spec.name}</text>
  <text x="756" y="592" text-anchor="end" font-family="system-ui, -apple-system, sans-serif" font-size="13" font-weight="600" fill="#71717a">SNEAKERSTORE</text>
</svg>`;
}

function renderBannerSvg(title: string, subtitle: string, c1: string, c2: string, accent: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1440 600" width="1440" height="600">
  <defs>
    <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
  </defs>
  <rect width="1440" height="600" fill="url(#g)"/>
  <circle cx="1120" cy="290" r="340" fill="${accent}" opacity="0.18"/>
  <circle cx="1220" cy="460" r="200" fill="#ffffff" opacity="0.06"/>
  <g transform="translate(680, 90) rotate(-14 320 220)" opacity="0.95">
    <path d="M90 320 C90 352 135 370 230 370 L560 370 C620 370 648 344 644 316 C640 296 606 288 566 292 L120 292 C98 292 90 302 90 320 Z" fill="#ffffff"/>
    <path d="M118 296 L128 134 C132 104 162 92 196 112 C232 134 268 150 306 138 L374 82 C396 66 424 70 442 90 L536 196 C582 210 638 224 658 256 C672 276 668 294 646 296 Z" fill="${accent}"/>
    <path d="M236 242 C326 250 424 222 508 166 C468 228 378 274 256 274 Z" fill="#ffffff"/>
  </g>
  <text x="80" y="130" font-family="system-ui, -apple-system, sans-serif" font-size="16" font-weight="700" letter-spacing="4" fill="${accent}">SNEAKERSTORE COLLECTION</text>
  <text x="80" y="240" font-family="system-ui, -apple-system, sans-serif" font-size="64" font-weight="900" fill="#ffffff">${title}</text>
  <text x="80" y="305" font-family="system-ui, -apple-system, sans-serif" font-size="24" font-weight="400" fill="#e4e4e7">${subtitle}</text>
</svg>`;
}

export function generateDemoAssets() {
  fs.mkdirSync(DEMO_DIR, { recursive: true });

  for (const spec of DEMO_SHOE_SPECS) {
    for (const view of [1, 2, 3]) {
      const filePath = path.join(DEMO_DIR, `${spec.slug}-${view}.svg`);
      fs.writeFileSync(filePath, renderShoeSvg(spec, view), "utf8");
    }
  }

  const banners = [
    { file: "hero-1.svg", title: "RUN THE STREETS", subtitle: "Bộ sưu tập Sneaker 2026 — Êm ái, nhẹ nhàng, đậm chất riêng", c1: "#09090b", c2: "#18181b", accent: "#f97316" },
    { file: "hero-2.svg", title: "NEW SEASON DROP", subtitle: "Thiết kế tối giản kết hợp công nghệ đệm phản hồi năng lượng", c1: "#0f172a", c2: "#1e3a8a", accent: "#38bdf8" },
    { file: "promo-1.svg", title: "FLASH SALE -30%", subtitle: "Nhập mã WELCOME10 giảm thêm 10% cho đơn từ 1.000.000₫", c1: "#18181b", c2: "#27272a", accent: "#fb923c" },
    { file: "collection-1.svg", title: "RETRO COURT", subtitle: "Cảm hứng sân bóng rổ thập niên 80", c1: "#14532d", c2: "#052e16", accent: "#4ade80" },
    { file: "collection-2.svg", title: "DAILY RUNNERS", subtitle: "Hiệu năng bền bỉ cho từng bước chạy mỗi ngày", c1: "#1e3a8a", c2: "#0f172a", accent: "#60a5fa" },
    { file: "collection-3.svg", title: "WOMEN EDITION", subtitle: "Thanh lịch, năng động với bảng màu trung tính hiện đại", c1: "#4c1d95", c2: "#1e1b4b", accent: "#f472b6" },
  ];

  for (const b of banners) {
    fs.writeFileSync(
      path.join(DEMO_DIR, b.file),
      renderBannerSvg(b.title, b.subtitle, b.c1, b.c2, b.accent),
      "utf8"
    );
  }
}

if (require.main === module) {
  generateDemoAssets();
  console.log("Generated demo assets in public/images/demo");
}
