import fs from "node:fs";
import path from "node:path";

// Curated Unsplash sneaker, running shoe, basketball shoe, and streetwear footwear photos (Unsplash License - free to use)
const CANDIDATE_URLS = [
  // Nike & athletic sneakers
  "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=900&q=85", // Red Nike sneaker
  "https://images.unsplash.com/photo-1549298916-b41d501d3772?auto=format&fit=crop&w=900&q=85", // Brown/white sneaker
  "https://images.unsplash.com/photo-1600185365926-3a2ce3cdb9eb?auto=format&fit=crop&w=900&q=85", // White Nike Air Force style
  "https://images.unsplash.com/photo-1600185365483-26d7a4cc7519?auto=format&fit=crop&w=900&q=85", // Classic athletic sneaker
  "https://images.unsplash.com/photo-1595950653106-6c9ebd614d3a?auto=format&fit=crop&w=900&q=85", // Colorful Nike sneaker
  "https://images.unsplash.com/photo-1551107696-a4b0c5a0d9a2?auto=format&fit=crop&w=900&q=85", // Nike running sneaker
  "https://images.unsplash.com/photo-1584735935682-2f2b69dff9d2?auto=format&fit=crop&w=900&q=85", // White/red Nike
  "https://images.unsplash.com/photo-1560769629-975ec94e6a86?auto=format&fit=crop&w=900&q=85", // Colorful lifestyle sneaker
  "https://images.unsplash.com/photo-1525966222134-fcfa99b8ae77?auto=format&fit=crop&w=900&q=85", // Classic red/white sneaker
  "https://images.unsplash.com/photo-1539185441755-769473a23570?auto=format&fit=crop&w=900&q=85", // White runner shoe
  "https://images.unsplash.com/photo-1460353581641-37baddab0fa2?auto=format&fit=crop&w=900&q=85", // Running shoes studio
  "https://images.unsplash.com/photo-1515955656352-a1fa3ffcd111?auto=format&fit=crop&w=900&q=85", // Blue Nike sneaker
  "https://images.unsplash.com/photo-1543508282-6319a3e2621f?auto=format&fit=crop&w=900&q=85", // Black/white Nike
  "https://images.unsplash.com/photo-1606107557195-0e29a4b5b4aa?auto=format&fit=crop&w=900&q=85", // Green/neon Nike sneaker
  "https://images.unsplash.com/photo-1608231387042-66d1773070a5?auto=format&fit=crop&w=900&q=85", // White/cream Puma/retro sneaker
  "https://images.unsplash.com/photo-1587563871167-1ee9c731aefb?auto=format&fit=crop&w=900&q=85", // White clean sneaker
  "https://images.unsplash.com/photo-1552346154-21d32810aba3?auto=format&fit=crop&w=900&q=85", // Red/black Jordan basketball
  "https://images.unsplash.com/photo-1579338559194-a162d19bf842?auto=format&fit=crop&w=900&q=85", // White/black retro sneaker
  "https://images.unsplash.com/photo-1605348532760-6753d2c43329?auto=format&fit=crop&w=900&q=85", // Dark grey/black sneaker
  "https://images.unsplash.com/photo-1597045566677-8cf032ed6634?auto=format&fit=crop&w=900&q=85", // Nike Dunk style
  "https://images.unsplash.com/photo-1582588678413-dbf45f4823e9?auto=format&fit=crop&w=900&q=85", // White/grey running shoe
  "https://images.unsplash.com/photo-1575537302964-96cd47c06b1b?auto=format&fit=crop&w=900&q=85", // Red/white sport sneaker
  "https://images.unsplash.com/photo-1562183241-b937e95585b6?auto=format&fit=crop&w=900&q=85", // Running shoe closeup
  "https://images.unsplash.com/photo-1514989940723-e8e51635b782?auto=format&fit=crop&w=900&q=85", // Streetwear sneakers
  "https://images.unsplash.com/photo-1520256862855-398228c41684?auto=format&fit=crop&w=900&q=85", // Adidas sneaker
  "https://images.unsplash.com/photo-1518002171953-a080ee817e1f?auto=format&fit=crop&w=900&q=85", // Adidas Boost style
  "https://images.unsplash.com/photo-1600269452121-4f2416e55c28?auto=format&fit=crop&w=900&q=85", // White Air Force / retro
  "https://images.unsplash.com/photo-1588361861040-ac9b1018f6d5?auto=format&fit=crop&w=900&q=85", // White/pastel sneaker
  "https://images.unsplash.com/photo-1595341888016-a392ef81b7de?auto=format&fit=crop&w=900&q=85", // Grey/white sneaker
  "https://images.unsplash.com/photo-1511556532299-8f662fc26c06?auto=format&fit=crop&w=900&q=85", // Classic Converse/street
];

const BANNER_URLS = [
  { file: "hero-1.jpg", url: "https://images.unsplash.com/photo-1556906781-9a412961c28c?auto=format&fit=crop&w=1600&q=85" },
  { file: "hero-2.jpg", url: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=1600&q=85" },
  { file: "promo-1.jpg", url: "https://images.unsplash.com/photo-1514989940723-e8e51635b782?auto=format&fit=crop&w=1600&q=85" },
  { file: "collection-1.jpg", url: "https://images.unsplash.com/photo-1552346154-21d32810aba3?auto=format&fit=crop&w=1200&q=85" },
  { file: "collection-2.jpg", url: "https://images.unsplash.com/photo-1460353581641-37baddab0fa2?auto=format&fit=crop&w=1200&q=85" },
  { file: "collection-3.jpg", url: "https://images.unsplash.com/photo-1560769629-975ec94e6a86?auto=format&fit=crop&w=1200&q=85" },
];

async function downloadFile(url, destPath) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) return false;
  const ct = res.headers.get("content-type") || "";
  if (!ct.startsWith("image/")) return false;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 5000) return false;
  fs.writeFileSync(destPath, buf);
  return true;
}

async function main() {
  const shoesDir = path.join(process.cwd(), "public", "images", "shoes");
  const bannersDir = path.join(process.cwd(), "public", "images", "banners");
  fs.mkdirSync(shoesDir, { recursive: true });
  fs.mkdirSync(bannersDir, { recursive: true });

  const downloadedShoes = [];
  for (let i = 0; i < CANDIDATE_URLS.length; i++) {
    const fileName = `sneaker-${String(i + 1).padStart(2, "0")}.jpg`;
    const dest = path.join(shoesDir, fileName);
    const ok = await downloadFile(CANDIDATE_URLS[i], dest);
    if (ok) {
      downloadedShoes.push(`/images/shoes/${fileName}`);
      console.log(`OK shoe ${fileName}`);
    } else {
      console.log(`SKIP shoe ${i + 1}`);
    }
  }

  for (const b of BANNER_URLS) {
    const dest = path.join(bannersDir, b.file);
    const ok = await downloadFile(b.url, dest);
    console.log(`${ok ? "OK" : "FAIL"} banner ${b.file}`);
  }

  console.log(`\nTotal real sneaker photos downloaded: ${downloadedShoes.length}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
