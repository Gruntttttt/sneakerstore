import { PrismaClient, type Prisma, Gender, UserRole, CouponType, BannerPosition, OrderStatus, PaymentMethod, PaymentStatus } from "@prisma/client";
import { hash } from "@node-rs/argon2";
import { randomBytes } from "node:crypto";

const client = new PrismaClient();

const REAL_SHOE_GALLERY: Record<string, string[]> = {
  "nike-air-velocity-1": ["/images/shoes/sneaker-01.jpg", "/images/shoes/sneaker-13.jpg", "/images/shoes/sneaker-22.jpg"],
  "nike-pegasus-stride-41": ["/images/shoes/sneaker-12.jpg", "/images/shoes/sneaker-06.jpg", "/images/shoes/sneaker-11.jpg"],
  "nike-dunk-metro-low": ["/images/shoes/sneaker-20.jpg", "/images/shoes/sneaker-07.jpg", "/images/shoes/sneaker-03.jpg"],
  "nike-court-legacy-lift": ["/images/shoes/sneaker-03.jpg", "/images/shoes/sneaker-16.jpg", "/images/shoes/sneaker-27.jpg"],
  "adidas-ultraboost-pulse": ["/images/shoes/sneaker-26.jpg", "/images/shoes/sneaker-19.jpg", "/images/shoes/sneaker-25.jpg"],
  "adidas-samba-heritage": ["/images/shoes/sneaker-25.jpg", "/images/shoes/sneaker-18.jpg", "/images/shoes/sneaker-16.jpg"],
  "adidas-gazelle-velvet": ["/images/shoes/sneaker-14.jpg", "/images/shoes/sneaker-08.jpg", "/images/shoes/sneaker-29.jpg"],
  "adidas-supernova-glide": ["/images/shoes/sneaker-11.jpg", "/images/shoes/sneaker-06.jpg", "/images/shoes/sneaker-23.jpg"],
  "new-balance-550-retro": ["/images/shoes/sneaker-18.jpg", "/images/shoes/sneaker-04.jpg", "/images/shoes/sneaker-27.jpg"],
  "new-balance-9060-cloud": ["/images/shoes/sneaker-29.jpg", "/images/shoes/sneaker-21.jpg", "/images/shoes/sneaker-19.jpg"],
  "new-balance-fresh-foam-x": ["/images/shoes/sneaker-10.jpg", "/images/shoes/sneaker-12.jpg", "/images/shoes/sneaker-23.jpg"],
  "new-balance-327-dune": ["/images/shoes/sneaker-02.jpg", "/images/shoes/sneaker-15.jpg", "/images/shoes/sneaker-28.jpg"],
  "puma-palermo-classic": ["/images/shoes/sneaker-15.jpg", "/images/shoes/sneaker-08.jpg", "/images/shoes/sneaker-24.jpg"],
  "puma-velocity-nitro-3": ["/images/shoes/sneaker-22.jpg", "/images/shoes/sneaker-01.jpg", "/images/shoes/sneaker-06.jpg"],
  "puma-suede-xl-street": ["/images/shoes/sneaker-19.jpg", "/images/shoes/sneaker-13.jpg", "/images/shoes/sneaker-24.jpg"],
  "puma-cali-dream-pastel": ["/images/shoes/sneaker-28.jpg", "/images/shoes/sneaker-05.jpg", "/images/shoes/sneaker-16.jpg"],
  "converse-chuck-70-canvas": ["/images/shoes/sneaker-30.jpg", "/images/shoes/sneaker-09.jpg", "/images/shoes/sneaker-24.jpg"],
  "converse-run-star-hike": ["/images/shoes/sneaker-09.jpg", "/images/shoes/sneaker-30.jpg", "/images/shoes/sneaker-18.jpg"],
  "converse-one-star-pro": ["/images/shoes/sneaker-24.jpg", "/images/shoes/sneaker-30.jpg", "/images/shoes/sneaker-14.jpg"],
  "asics-gel-kayano-14": ["/images/shoes/sneaker-21.jpg", "/images/shoes/sneaker-10.jpg", "/images/shoes/sneaker-29.jpg"],
  "asics-novablast-4": ["/images/shoes/sneaker-23.jpg", "/images/shoes/sneaker-11.jpg", "/images/shoes/sneaker-06.jpg"],
  "asics-gel-nyc-urban": ["/images/shoes/sneaker-04.jpg", "/images/shoes/sneaker-21.jpg", "/images/shoes/sneaker-29.jpg"],
  "nike-jordan-apex-mid": ["/images/shoes/sneaker-17.jpg", "/images/shoes/sneaker-07.jpg", "/images/shoes/sneaker-01.jpg"],
  "adidas-forum-low-cream": ["/images/shoes/sneaker-27.jpg", "/images/shoes/sneaker-15.jpg", "/images/shoes/sneaker-03.jpg"],
};

async function hashPassword(password: string) {
  return hash(password, {
    memoryCost: 19456,
    timeCost: 2,
    outputLen: 32,
    parallelism: 1,
  });
}

async function seedDemoData(prisma: Prisma.TransactionClient) {
  console.log("Seeding SneakerStore database with real sneaker photography...");

  // 1. Store Settings
  const settings = [
    { key: "store_name", value: "SneakerStore", group: "general" },
    { key: "store_tagline", value: "Modern Premium Sneaker & Athletic Footwear", group: "general" },
    { key: "store_email", value: "support@sneakerstore.vn", group: "contact" },
    { key: "store_phone", value: "1900 6868", group: "contact" },
    { key: "store_address", value: "128 Nguyễn Huệ, Phường Bến Nghé, Quận 1, TP. Hồ Chí Minh", group: "contact" },
    { key: "shipping_fee", value: "30000", group: "shipping" },
    { key: "free_shipping_threshold", value: "1500000", group: "shipping" },
    { key: "about_story", value: "SneakerStore được thành lập với sứ mệnh mang đến những đôi giày sneaker và giày thể thao chính hãng, thiết kế hiện đại cùng trải nghiệm mua sắm trực tuyến minh bạch, nhanh chóng và tận tâm.", group: "content" },
    { key: "shipping_policy", value: "Giao hàng toàn quốc từ 2–4 ngày làm việc. Miễn phí vận chuyển cho đơn hàng từ 1.500.000₫. Hỗ trợ kiểm tra hàng trước khi thanh toán COD.", group: "policy" },
    { key: "return_policy", value: "Đổi size hoặc đổi trả miễn phí trong vòng 14 ngày kể từ ngày nhận hàng với điều kiện sản phẩm còn nguyên tem mác, hộp giày và chưa qua sử dụng ngoài trời.", group: "policy" },
    { key: "privacy_policy", value: "SneakerStore cam kết bảo mật tuyệt đối thông tin cá nhân và lịch sử giao dịch của khách hàng. Chúng tôi không lưu trữ thông tin thẻ ngân hàng và không chia sẻ dữ liệu cho bên thứ ba trái phép.", group: "policy" },
  ];

  for (const s of settings) {
    await prisma.storeSetting.upsert({
      where: { key: s.key },
      update: { value: s.value, group: s.group },
      create: s,
    });
  }

  // 2. Brands
  const brandsData = [
    { name: "Nike", slug: "nike", description: "Thương hiệu thể thao biểu tượng với công nghệ đệm Air và thiết kế năng động (Demo)." },
    { name: "Adidas", slug: "adidas", description: "Sự giao thoa giữa di sản ba sọc kinh điển và công nghệ Boost hiện đại (Demo)." },
    { name: "New Balance", slug: "new-balance", description: "Nổi tiếng với sự êm ái vượt trội và phong cách retro lifestyle tinh tế (Demo)." },
    { name: "Puma", slug: "puma", description: "Thiết kế trẻ trung, tốc độ và đậm dấu ấn thời trang đường phố (Demo)." },
    { name: "Converse", slug: "converse", description: "Biểu tượng văn hóa sneaker vượt thời gian với chất liệu canvas bền bỉ (Demo)." },
    { name: "ASICS", slug: "asics", description: "Chuyên gia giày chạy bộ Nhật Bản với công nghệ GEL giảm chấn (Demo)." },
  ];

  const brandMap: Record<string, string> = {};
  for (const b of brandsData) {
    const brand = await prisma.brand.upsert({
      where: { slug: b.slug },
      update: { name: b.name, description: b.description },
      create: b,
    });
    brandMap[b.slug] = brand.id;
  }

  // 3. Categories
  const categoriesData = [
    { name: "Sneaker Lifestyle", slug: "sneaker-lifestyle", description: "Giày sneaker thời trang dễ phối đồ mỗi ngày.", sortOrder: 1 },
    { name: "Giày Chạy Bộ", slug: "giay-chay-bo", description: "Giày running siêu nhẹ, đệm êm và hỗ trợ hoàn trả năng lượng.", sortOrder: 2 },
    { name: "Giày Bóng Rổ", slug: "giay-bong-ro", description: "Hỗ trợ cổ chân, độ bám sân cao và đệm bật nhảy tối ưu.", sortOrder: 3 },
    { name: "Giày Nam", slug: "giay-nam", description: "Bộ sưu tập giày sneaker và thể thao dành cho nam giới.", sortOrder: 4 },
    { name: "Giày Nữ", slug: "giay-nu", description: "Bộ sưu tập giày thời trang và vận động thanh lịch cho nữ.", sortOrder: 5 },
    { name: "Giày Tập Luyện", slug: "giay-tap-luyen", description: "Đế vững chắc cho gym, HIIT và tập luyện đa năng.", sortOrder: 6 },
  ];

  const categoryMap: Record<string, string> = {};
  for (const c of categoriesData) {
    const cat = await prisma.category.upsert({
      where: { slug: c.slug },
      update: { name: c.name, description: c.description, sortOrder: c.sortOrder },
      create: c,
    });
    categoryMap[c.slug] = cat.id;
  }

  // 4. Products (24 Demo Products)
  const productsData = [
    {
      name: "Nike Air Velocity 1",
      slug: "nike-air-velocity-1",
      brand: "nike",
      category: "sneaker-lifestyle",
      gender: Gender.UNISEX,
      basePrice: 3490000,
      salePrice: 2890000,
      isFeatured: true,
      isBestSeller: true,
      soldCount: 142,
      shortDesc: "Thiết kế đường phố hiện đại kết hợp đệm Air toàn phần êm ái.",
      description: "[Sản phẩm Demo] Nike Air Velocity 1 mang đến diện mạo tối giản nhưng nổi bật với phần upper da tổng hợp cao cấp kết hợp lưới thoáng khí. Bộ đệm Air giảm chấn giúp bạn di chuyển linh hoạt suốt cả ngày.",
      colors: [{ name: "Đen Cam", hex: "#18181b" }, { name: "Trắng Xám", hex: "#e4e4e7" }],
      sizes: ["39", "40", "41", "42", "43"],
      stockPattern: [12, 8, 15, 6, 4],
    },
    {
      name: "Nike Pegasus Stride 41",
      slug: "nike-pegasus-stride-41",
      brand: "nike",
      category: "giay-chay-bo",
      gender: Gender.MEN,
      basePrice: 3850000,
      salePrice: 3390000,
      isFeatured: true,
      isBestSeller: true,
      soldCount: 118,
      shortDesc: "Đôi giày chạy bộ đa năng với đệm ReactX hoàn trả năng lượng.",
      description: "[Sản phẩm Demo] Pegasus Stride 41 nâng tầm trải nghiệm chạy hàng ngày với lớp lưới kỹ thuật siêu thoáng và hai túi Zoom Air ở mũi và gót chân.",
      colors: [{ name: "Xanh Cobalt", hex: "#2563eb" }, { name: "Đen Tuyền", hex: "#0f172a" }],
      sizes: ["40", "41", "42", "43", "44"],
      stockPattern: [9, 14, 10, 7, 3],
    },
    {
      name: "Nike Dunk Metro Low",
      slug: "nike-dunk-metro-low",
      brand: "nike",
      category: "sneaker-lifestyle",
      gender: Gender.UNISEX,
      basePrice: 3190000,
      salePrice: null,
      isFeatured: true,
      isBestSeller: true,
      soldCount: 196,
      shortDesc: "Phối màu kinh điển dễ mặc, chất liệu da mềm bền bỉ.",
      description: "[Sản phẩm Demo] Lấy cảm hứng từ sân bóng rổ thập niên 80, Dunk Metro Low sở hữu cổ thấp linh hoạt, đế cao su chống trượt và đường khâu tinh xảo.",
      colors: [{ name: "Trắng Đen", hex: "#1e293b" }, { name: "Đỏ Đen", hex: "#dc2626" }],
      sizes: ["37", "38", "39", "40", "41", "42"],
      stockPattern: [5, 11, 14, 9, 12, 6],
    },
    {
      name: "Nike Court Legacy Lift",
      slug: "nike-court-legacy-lift",
      brand: "nike",
      category: "giay-nu",
      gender: Gender.WOMEN,
      basePrice: 2590000,
      salePrice: 2190000,
      isFeatured: false,
      isBestSeller: true,
      soldCount: 88,
      shortDesc: "Đế platform nhẹ nhàng tôn dáng, phù hợp phong cách thanh lịch.",
      description: "[Sản phẩm Demo] Nike Court Legacy Lift dành cho phái nữ với phần đế nâng tinh tế, lớp lót cổ chân êm ái và gam màu kem dễ phối mọi trang phục.",
      colors: [{ name: "Kem Cam", hex: "#f5f5f4" }, { name: "Trắng Tinh", hex: "#ffffff" }],
      sizes: ["36", "37", "38", "39"],
      stockPattern: [8, 12, 10, 5],
    },
    {
      name: "Adidas Ultraboost Pulse",
      slug: "adidas-ultraboost-pulse",
      brand: "adidas",
      category: "giay-chay-bo",
      gender: Gender.MEN,
      basePrice: 4600000,
      salePrice: 3890000,
      isFeatured: true,
      isBestSeller: true,
      soldCount: 134,
      shortDesc: "Công nghệ Light BOOST siêu nhẹ cùng thân dệt Primeknit ôm chân.",
      description: "[Sản phẩm Demo] Adidas Ultraboost Pulse mang lại cảm giác đàn hồi tức thì trên từng bước chạy, kết hợp đế ngoài cao su bám đường kể cả trời mưa.",
      colors: [{ name: "Đen Xanh", hex: "#111827" }, { name: "Xám Bạc", hex: "#9ca3af" }],
      sizes: ["40", "41", "42", "43", "44"],
      stockPattern: [7, 10, 12, 5, 2],
    },
    {
      name: "Adidas Samba Heritage",
      slug: "adidas-samba-heritage",
      brand: "adidas",
      category: "sneaker-lifestyle",
      gender: Gender.UNISEX,
      basePrice: 2890000,
      salePrice: null,
      isFeatured: true,
      isBestSeller: true,
      soldCount: 215,
      shortDesc: "Biểu tượng đế gum retro không bao giờ lỗi mốt.",
      description: "[Sản phẩm Demo] Samba Heritage kết hợp da trơn cao cấp, mũi da lộn chữ T đặc trưng và đế cao su nâu tự nhiên mang đậm hơi thở cổ điển.",
      colors: [{ name: "Trắng Sọc Đen", hex: "#ffffff" }, { name: "Đen Sọc Trắng", hex: "#18181b" }],
      sizes: ["36", "37", "38", "39", "40", "41", "42"],
      stockPattern: [6, 9, 11, 14, 10, 8, 4],
    },
    {
      name: "Adidas Gazelle Velvet",
      slug: "adidas-gazelle-velvet",
      brand: "adidas",
      category: "giay-nu",
      gender: Gender.WOMEN,
      basePrice: 2950000,
      salePrice: 2490000,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 64,
      shortDesc: "Chất liệu da lộn xanh ngọc nổi bật, phom dáng gọn gàng.",
      description: "[Sản phẩm Demo] Gazelle Velvet tái hiện di sản thập niên 70 với bề mặt da lộn mềm mịn, điểm nhấn chữ ánh kim và đế cao su cổ điển.",
      colors: [{ name: "Xanh Ngọc", hex: "#0f766e" }, { name: "Be Sáng", hex: "#e7e5e4" }],
      sizes: ["36", "37", "38", "39", "40"],
      stockPattern: [7, 9, 8, 6, 3],
    },
    {
      name: "Adidas Supernova Glide",
      slug: "adidas-supernova-glide",
      brand: "adidas",
      category: "giay-chay-bo",
      gender: Gender.UNISEX,
      basePrice: 3290000,
      salePrice: 2790000,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 51,
      shortDesc: "Đệm Dreamstrike+ tối ưu cho người mới bắt đầu và chạy 5K–10K.",
      description: "[Sản phẩm Demo] Supernova Glide được thiết kế để mang lại sự ổn định và êm ái tối đa, với màu cam năng động nổi bật trên đường chạy.",
      colors: [{ name: "Cam Đen", hex: "#ea580c" }],
      sizes: ["39", "40", "41", "42", "43"],
      stockPattern: [4, 7, 9, 6, 2],
    },
    {
      name: "New Balance 550 Retro Court",
      slug: "new-balance-550-retro",
      brand: "new-balance",
      category: "sneaker-lifestyle",
      gender: Gender.UNISEX,
      basePrice: 3150000,
      salePrice: 2690000,
      isFeatured: true,
      isBestSeller: true,
      soldCount: 127,
      shortDesc: "Phom dáng court cổ điển với điểm nhấn xanh lá đậm tinh tế.",
      description: "[Sản phẩm Demo] New Balance 550 Retro Court mang thiết kế thấp cổ từ năm 1989, chất liệu da đục lỗ thoáng khí và đế cao su chắc chắn.",
      colors: [{ name: "Trắng Xanh Lá", hex: "#166534" }, { name: "Trắng Xám", hex: "#94a3b8" }],
      sizes: ["37", "38", "39", "40", "41", "42"],
      stockPattern: [8, 10, 12, 9, 7, 4],
    },
    {
      name: "New Balance 9060 Cloud Runner",
      slug: "new-balance-9060-cloud",
      brand: "new-balance",
      category: "sneaker-lifestyle",
      gender: Gender.UNISEX,
      basePrice: 4390000,
      salePrice: null,
      isFeatured: true,
      isBestSeller: true,
      soldCount: 95,
      shortDesc: "Thiết kế chunky tương lai kết hợp đệm ABZORB và SBS.",
      description: "[Sản phẩm Demo] New Balance 9060 Cloud Runner nổi bật với bộ đế điêu khắc ấn tượng, sắc xám đặc trưng và độ êm vượt trội cho cả ngày dài.",
      colors: [{ name: "Xám Mây", hex: "#9ca3af" }, { name: "Đen Khói", hex: "#374151" }],
      sizes: ["38", "39", "40", "41", "42", "43"],
      stockPattern: [5, 7, 9, 8, 6, 3],
    },
    {
      name: "New Balance Fresh Foam X 1080",
      slug: "new-balance-fresh-foam-x",
      brand: "new-balance",
      category: "giay-chay-bo",
      gender: Gender.MEN,
      basePrice: 4290000,
      salePrice: 3690000,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 44,
      shortDesc: "Đệm Fresh Foam X dày dặn cho quãng đường marathon êm ái.",
      description: "[Sản phẩm Demo] Fresh Foam X 1080 là lựa chọn hàng đầu cho runner ưu tiên sự mềm mại, bảo vệ khớp gối và độ thoáng khí cao.",
      colors: [{ name: "Xanh Hoàng Gia", hex: "#1d4ed8" }],
      sizes: ["40", "41", "42", "43"],
      stockPattern: [6, 8, 5, 2],
    },
    {
      name: "New Balance 327 Dune Edition",
      slug: "new-balance-327-dune",
      brand: "new-balance",
      category: "giay-nu",
      gender: Gender.WOMEN,
      basePrice: 2850000,
      salePrice: null,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 73,
      shortDesc: "Đế gai kéo dài lên gót độc đáo cùng tông màu cát sa mạc.",
      description: "[Sản phẩm Demo] New Balance 327 Dune kết hợp vải nylon nhẹ và da lộn cao cấp, tạo cảm giác thon gọn và cá tính.",
      colors: [{ name: "Cát Be", hex: "#d6b892" }],
      sizes: ["36", "37", "38", "39"],
      stockPattern: [9, 11, 7, 4],
    },
    {
      name: "Puma Palermo Classic",
      slug: "puma-palermo-classic",
      brand: "puma",
      category: "sneaker-lifestyle",
      gender: Gender.UNISEX,
      basePrice: 2590000,
      salePrice: 2190000,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 61,
      shortDesc: "Phong cách terrace Ý với phối màu xanh navy vàng nổi bật.",
      description: "[Sản phẩm Demo] Puma Palermo Classic mang hơi thở bóng đá cổ điển châu Âu với phom thấp gọn và đế cao su bền bỉ.",
      colors: [{ name: "Navy Vàng", hex: "#1e3a8a" }],
      sizes: ["38", "39", "40", "41", "42"],
      stockPattern: [6, 8, 9, 5, 3],
    },
    {
      name: "Puma Velocity Nitro 3",
      slug: "puma-velocity-nitro-3",
      brand: "puma",
      category: "giay-tap-luyen",
      gender: Gender.MEN,
      basePrice: 3390000,
      salePrice: 2890000,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 39,
      shortDesc: "Bọt NITRO nhẹ và đế PUMAGRIP bám mọi bề mặt.",
      description: "[Sản phẩm Demo] Velocity Nitro 3 phù hợp cho cả chạy bộ tốc độ lẫn tập luyện cường độ cao trong phòng gym.",
      colors: [{ name: "Đỏ Đen", hex: "#dc2626" }],
      sizes: ["40", "41", "42", "43"],
      stockPattern: [5, 7, 4, 2],
    },
    {
      name: "Puma Suede XL Street",
      slug: "puma-suede-xl-street",
      brand: "puma",
      category: "giay-nam",
      gender: Gender.MEN,
      basePrice: 2790000,
      salePrice: null,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 52,
      shortDesc: "Lưỡi gà phồng và dây giày bản to mang cảm hứng trượt ván Y2K.",
      description: "[Sản phẩm Demo] Puma Suede XL Street nâng cấp mẫu Suede huyền thoại với tỷ lệ phóng đại cá tính và cổ giày đệm dày êm ái.",
      colors: [{ name: "Đen Trắng", hex: "#27272a" }],
      sizes: ["39", "40", "41", "42", "43"],
      stockPattern: [7, 10, 8, 6, 3],
    },
    {
      name: "Puma Cali Dream Pastel",
      slug: "puma-cali-dream-pastel",
      brand: "puma",
      category: "giay-nu",
      gender: Gender.WOMEN,
      basePrice: 2650000,
      salePrice: 2250000,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 68,
      shortDesc: "Gam màu hồng phấn ngọt ngào với đế xếp lớp thời trang.",
      description: "[Sản phẩm Demo] Cali Dream Pastel dành riêng cho các tín đồ thời trang nữ yêu thích sự trẻ trung và năng động.",
      colors: [{ name: "Hồng Pastel", hex: "#fbcfe8" }],
      sizes: ["36", "37", "38", "39"],
      stockPattern: [8, 10, 6, 4],
    },
    {
      name: "Converse Chuck 70 Hi Canvas",
      slug: "converse-chuck-70-canvas",
      brand: "converse",
      category: "sneaker-lifestyle",
      gender: Gender.UNISEX,
      basePrice: 2200000,
      salePrice: null,
      isFeatured: false,
      isBestSeller: true,
      soldCount: 164,
      shortDesc: "Vải canvas 12oz dày dặn cùng lót OrthoLite êm hơn bản thường.",
      description: "[Sản phẩm Demo] Chuck 70 Hi Canvas giữ nguyên tinh thần nguyên bản thập niên 70 với viền đế ngà bóng và đường chỉ khâu tỉ mỉ.",
      colors: [{ name: "Đen Cổ Điển", hex: "#1c1917" }, { name: "Kem Ngà", hex: "#f5f5f4" }],
      sizes: ["36", "37", "38", "39", "40", "41", "42"],
      stockPattern: [10, 12, 15, 14, 11, 9, 5],
    },
    {
      name: "Converse Run Star Hike",
      slug: "converse-run-star-hike",
      brand: "converse",
      category: "giay-nu",
      gender: Gender.WOMEN,
      basePrice: 2990000,
      salePrice: 2590000,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 79,
      shortDesc: "Đế răng cưa phá cách giúp tăng chiều cao và tạo điểm nhấn.",
      description: "[Sản phẩm Demo] Run Star Hike biến hóa đôi Chuck cổ điển thành thiết kế thời trang đường phố đầy cá tính.",
      colors: [{ name: "Trắng Đen", hex: "#f5f5f4" }],
      sizes: ["36", "37", "38", "39"],
      stockPattern: [6, 8, 5, 3],
    },
    {
      name: "Converse One Star Pro Suede",
      slug: "converse-one-star-pro",
      brand: "converse",
      category: "giay-nam",
      gender: Gender.MEN,
      basePrice: 2450000,
      salePrice: null,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 31,
      shortDesc: "Da lộn xanh rêu cổ điển, bền bỉ cho trượt ván và đi chơi.",
      description: "[Sản phẩm Demo] One Star Pro trang bị lớp đệm CX foam đàn hồi và mặt đế cao su chống mài mòn.",
      colors: [{ name: "Xanh Rêu", hex: "#3f6212" }],
      sizes: ["39", "40", "41", "42"],
      stockPattern: [0, 0, 0, 0], // Out of stock demo product #1
    },
    {
      name: "ASICS GEL-Kayano 14",
      slug: "asics-gel-kayano-14",
      brand: "asics",
      category: "sneaker-lifestyle",
      gender: Gender.UNISEX,
      basePrice: 4490000,
      salePrice: null,
      isFeatured: true,
      isBestSeller: true,
      soldCount: 112,
      shortDesc: "Cơn sốt Y2K với lớp phủ ánh bạc kim loại và công nghệ GEL.",
      description: "[Sản phẩm Demo] ASICS GEL-Kayano 14 giữ nguyên hệ thống hỗ trợ TRUSSTIC và túi GEL ở gót chân, mang lại vẻ đẹp retro-tech cuốn hút.",
      colors: [{ name: "Bạc Xanh", hex: "#e2e8f0" }],
      sizes: ["38", "39", "40", "41", "42", "43"],
      stockPattern: [4, 6, 8, 7, 5, 2],
    },
    {
      name: "ASICS Novablast 4 Speed",
      slug: "asics-novablast-4",
      brand: "asics",
      category: "giay-chay-bo",
      gender: Gender.UNISEX,
      basePrice: 3790000,
      salePrice: 3290000,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 58,
      shortDesc: "Đế nảy trampoline giúp bứt tốc nhẹ nhàng trên mọi cự ly.",
      description: "[Sản phẩm Demo] Novablast 4 sử dụng đệm FF BLAST PLUS ECO êm và thân thiện môi trường, phù hợp cho cả chạy tempo và chạy dài.",
      colors: [{ name: "Xanh Cam", hex: "#0284c7" }],
      sizes: ["39", "40", "41", "42", "43"],
      stockPattern: [6, 9, 7, 4, 2],
    },
    {
      name: "ASICS GEL-NYC Urban",
      slug: "asics-gel-nyc-urban",
      brand: "asics",
      category: "giay-tap-luyen",
      gender: Gender.UNISEX,
      basePrice: 3650000,
      salePrice: null,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 47,
      shortDesc: "Kết hợp phong cách đường phố New York và bộ đế GEL-CUMULUS.",
      description: "[Sản phẩm Demo] GEL-NYC Urban có phối màu xám đá dễ phối đồ và khả năng nâng đỡ bàn chân tuyệt vời.",
      colors: [{ name: "Xám Đá", hex: "#475569" }],
      sizes: ["38", "39", "40", "41", "42"],
      stockPattern: [3, 5, 7, 4, 1],
    },
    {
      name: "Nike Apex Mid Court",
      slug: "nike-jordan-apex-mid",
      brand: "nike",
      category: "giay-bong-ro",
      gender: Gender.MEN,
      basePrice: 4190000,
      salePrice: 3590000,
      isFeatured: true,
      isBestSeller: false,
      soldCount: 83,
      shortDesc: "Cổ lửng bảo vệ cổ chân với phối màu Đỏ Đen quyền lực.",
      description: "[Sản phẩm Demo] Nike Apex Mid Court mang lại độ bám sân xuất sắc và hỗ trợ bật nhảy ổn định cho những trận bóng rổ nảy lửa.",
      colors: [{ name: "Đỏ Đen", hex: "#b91c1c" }],
      sizes: ["40", "41", "42", "43", "44"],
      stockPattern: [0, 0, 0, 0, 0], // Out of stock demo product #2
    },
    {
      name: "Adidas Forum Low Cream",
      slug: "adidas-forum-low-cream",
      brand: "adidas",
      category: "giay-bong-ro",
      gender: Gender.UNISEX,
      basePrice: 2890000,
      salePrice: 2390000,
      isFeatured: false,
      isBestSeller: false,
      soldCount: 66,
      shortDesc: "Quai dán cổ chân đặc trưng trên nền da kem vintage.",
      description: "[Sản phẩm Demo] Forum Low Cream mang phong cách bóng rổ cổ điển với chi tiết quai dán tháo rời tiện lợi và màu sắc trang nhã.",
      colors: [{ name: "Kem Navy", hex: "#f3ead8" }],
      sizes: ["37", "38", "39", "40", "41", "42"],
      stockPattern: [5, 8, 10, 7, 6, 3],
    },
  ];

  const createdProducts: Record<string, { id: string; firstVariantId: string; name: string; brandName: string; price: number }> = {};

  for (const p of productsData) {
    const product = await prisma.product.upsert({
      where: { slug: p.slug },
      update: {
        name: p.name,
        basePrice: p.basePrice,
        salePrice: p.salePrice,
        isFeatured: p.isFeatured,
        isBestSeller: p.isBestSeller,
        soldCount: p.soldCount,
        shortDesc: p.shortDesc,
        description: p.description,
      },
      create: {
        name: p.name,
        slug: p.slug,
        skuPrefix: p.slug.toUpperCase().replace(/-/g, "").slice(0, 8),
        shortDesc: p.shortDesc,
        description: p.description,
        gender: p.gender,
        basePrice: p.basePrice,
        salePrice: p.salePrice,
        isFeatured: p.isFeatured,
        isBestSeller: p.isBestSeller,
        isActive: true,
        soldCount: p.soldCount,
        seoTitle: `${p.name} Chính Hãng | SneakerStore`,
        seoDescription: p.shortDesc,
        brandId: brandMap[p.brand],
        categoryId: categoryMap[p.category],
      },
    });

    // Images (real sneaker photography)
    const gallery = REAL_SHOE_GALLERY[p.slug] ?? [
      "/images/shoes/sneaker-01.jpg",
      "/images/shoes/sneaker-02.jpg",
      "/images/shoes/sneaker-03.jpg",
    ];
    await prisma.productImage.deleteMany({ where: { productId: product.id } });
    await prisma.productImage.createMany({
      data: gallery.map((url, idx) => ({
        productId: product.id,
        url,
        alt: `${p.name} - Ảnh ${idx + 1}`,
        sortOrder: idx,
        isPrimary: idx === 0,
      })),
    });

    let firstVariantId = "";
    for (let cIdx = 0; cIdx < p.colors.length; cIdx++) {
      const color = p.colors[cIdx];
      for (let sIdx = 0; sIdx < p.sizes.length; sIdx++) {
        const size = p.sizes[sIdx];
        const stock = p.stockPattern[sIdx] ?? 5;
        const sku = `${p.slug.toUpperCase()}-C${cIdx + 1}-S${size}`;
        const variant = await prisma.productVariant.upsert({
          where: {
            productId_size_color: {
              productId: product.id,
              size,
              color: color.name,
            },
          },
          update: { colorHex: color.hex, stock },
          create: {
            productId: product.id,
            sku,
            size,
            color: color.name,
            colorHex: color.hex,
            stock,
            isActive: true,
          },
        });
        if (!firstVariantId) firstVariantId = variant.id;
      }
    }

    createdProducts[p.slug] = {
      id: product.id,
      firstVariantId,
      name: product.name,
      brandName: brandsData.find((b) => b.slug === p.brand)?.name ?? "",
      price: p.salePrice ?? p.basePrice,
    };
  }

  // 5. Banners (real photography)
  await prisma.banner.deleteMany();
  await prisma.banner.createMany({
    data: [
      {
        title: "RUN THE STREETS 2026",
        subtitle: "Khám phá bộ sưu tập sneaker mới nhất với công nghệ đệm nhẹ và thiết kế tối giản.",
        imageUrl: "/images/banners/hero-1.jpg",
        linkUrl: "/products?sort=newest",
        ctaText: "Khám phá ngay",
        position: BannerPosition.HERO,
        sortOrder: 1,
        isActive: true,
      },
      {
        title: "PERFORMANCE RUNNING",
        subtitle: "Tối ưu tốc độ và sự êm ái cho mọi cự ly chạy bộ của bạn.",
        imageUrl: "/images/banners/hero-2.jpg",
        linkUrl: "/categories/giay-chay-bo",
        ctaText: "Xem giày chạy bộ",
        position: BannerPosition.HERO,
        sortOrder: 2,
        isActive: true,
      },
      {
        title: "ƯU ĐÃI MÙA HÈ — GIẢM ĐẾN 30%",
        subtitle: "Nhập mã WELCOME10 giảm thêm 10% (tối đa 250.000₫) cho đơn hàng từ 1.000.000₫.",
        imageUrl: "/images/banners/promo-1.jpg",
        linkUrl: "/products?sort=best_selling",
        ctaText: "Săn ưu đãi",
        position: BannerPosition.PROMO,
        sortOrder: 1,
        isActive: true,
      },
      {
        title: "Retro Court Icons",
        subtitle: "Cảm hứng sân bóng rổ thập niên 80",
        imageUrl: "/images/banners/collection-1.jpg",
        linkUrl: "/categories/sneaker-lifestyle",
        ctaText: "Xem bộ sưu tập",
        position: BannerPosition.COLLECTION,
        sortOrder: 1,
        isActive: true,
      },
      {
        title: "Daily Runners",
        subtitle: "Hiệu năng bền bỉ cho từng bước chạy",
        imageUrl: "/images/banners/collection-2.jpg",
        linkUrl: "/categories/giay-chay-bo",
        ctaText: "Xem bộ sưu tập",
        position: BannerPosition.COLLECTION,
        sortOrder: 2,
        isActive: true,
      },
      {
        title: "Women's Modern Edit",
        subtitle: "Thanh lịch, trẻ trung & dễ phối đồ",
        imageUrl: "/images/banners/collection-3.jpg",
        linkUrl: "/categories/giay-nu",
        ctaText: "Xem bộ sưu tập",
        position: BannerPosition.COLLECTION,
        sortOrder: 3,
        isActive: true,
      },
    ],
  });

  // 6. Coupons
  const now = new Date();
  const nextYear = new Date(now.getFullYear() + 1, now.getMonth(), now.getDate());
  const lastMonth = new Date(now.getFullYear(), now.getMonth() - 1, now.getDate());

  const couponsData = [
    {
      code: "WELCOME10",
      description: "Giảm 10% tối đa 250.000₫ cho đơn từ 1.000.000₫",
      type: CouponType.PERCENTAGE,
      value: 10,
      maxDiscount: 250000,
      minOrderValue: 1000000,
      usageLimit: 500,
      startsAt: lastMonth,
      expiresAt: nextYear,
      isActive: true,
    },
    {
      code: "SNEAKER200K",
      description: "Giảm trực tiếp 200.000₫ cho đơn từ 2.000.000₫",
      type: CouponType.FIXED,
      value: 200000,
      maxDiscount: 200000,
      minOrderValue: 2000000,
      usageLimit: 200,
      startsAt: lastMonth,
      expiresAt: nextYear,
      isActive: true,
    },
    {
      code: "EXPIRED50",
      description: "Mã khuyến mãi đã hết hạn (dùng để kiểm thử)",
      type: CouponType.PERCENTAGE,
      value: 50,
      maxDiscount: 500000,
      minOrderValue: 500000,
      usageLimit: 10,
      startsAt: new Date(now.getFullYear() - 1, 0, 1),
      expiresAt: lastMonth,
      isActive: true,
    },
  ];

  for (const c of couponsData) {
    await prisma.coupon.upsert({
      where: { code: c.code },
      update: { ...c },
      create: c,
    });
  }

  // 7. Users (Admin + Demo Customer). No password lives in the source: take it from the environment, or
  // generate one and print it once to this local console (the demo seed refuses to run in production).
  const adminEmail = process.env.SEED_ADMIN_EMAIL || "admin@sneakerstore.vn";
  const adminPassword = demoPassword("SEED_ADMIN_PASSWORD", adminEmail);
  const customerPassword = demoPassword("SEED_CUSTOMER_PASSWORD", "customer@sneakerstore.vn");

  const adminUser = await prisma.user.upsert({
    where: { email: adminEmail },
    update: {},
    create: {
      name: "Quản trị viên SneakerStore",
      email: adminEmail,
      phone: "0901234567",
      passwordHash: await hashPassword(adminPassword),
      role: UserRole.ADMIN,
    },
  });

  const customerUser = await prisma.user.upsert({
    where: { email: "customer@sneakerstore.vn" },
    update: {},
    create: {
      name: "Nguyễn Minh Anh (Demo)",
      email: "customer@sneakerstore.vn",
      phone: "0912345678",
      passwordHash: await hashPassword(customerPassword),
      role: UserRole.CUSTOMER,
    },
  });

  // 8. Addresses for Demo Customer
  const existingAddresses = await prisma.address.count({ where: { userId: customerUser.id } });
  if (existingAddresses === 0) {
    await prisma.address.createMany({
      data: [
        {
          userId: customerUser.id,
          receiverName: "Nguyễn Minh Anh",
          phone: "0912345678",
          street: "45 Lê Lợi",
          ward: "Phường Bến Thành",
          province: "TP. Hồ Chí Minh",
          isDefault: true,
        },
        {
          userId: customerUser.id,
          receiverName: "Nguyễn Minh Anh (Văn phòng)",
          phone: "0912345678",
          street: "720A Điện Biên Phủ",
          ward: "Phường 22, Bình Thạnh",
          province: "TP. Hồ Chí Minh",
          isDefault: false,
        },
      ],
    });
  }

  // 9. Demo Orders (1 Delivered so customer can test verified review, 1 Pending)
  const p1 = createdProducts["nike-air-velocity-1"];
  const p2 = createdProducts["adidas-samba-heritage"];

  const deliveredOrderCode = "SNK-2026-DEMO01";
  const existingDemoOrder = await prisma.order.findUnique({ where: { orderCode: deliveredOrderCode } });
  if (!existingDemoOrder && p1 && p2) {
    const deliveredOrder = await prisma.order.create({
      data: {
        orderCode: deliveredOrderCode,
        userId: customerUser.id,
        receiverName: "Nguyễn Minh Anh",
        receiverPhone: "0912345678",
        receiverEmail: customerUser.email,
        shippingAddress: "45 Lê Lợi",
        ward: "Phường Bến Thành",
        province: "TP. Hồ Chí Minh",
        note: "Đơn hàng mẫu đã giao thành công",
        subtotal: p1.price + p2.price,
        discountAmount: 250000,
        shippingFee: 0,
        totalAmount: p1.price + p2.price - 250000,
        couponCode: "WELCOME10",
        status: OrderStatus.DELIVERED,
        paymentMethod: PaymentMethod.COD,
        paymentStatus: PaymentStatus.PAID,
        items: {
          create: [
            {
              productId: p1.id,
              variantId: p1.firstVariantId,
              productName: p1.name,
              brandName: p1.brandName,
              productImage: "/images/shoes/sneaker-01.jpg",
              sku: "NIKE-AIR-V-C1-S39",
              size: "39",
              color: "Đen Cam",
              unitPrice: p1.price,
              quantity: 1,
              lineTotal: p1.price,
            },
            {
              productId: p2.id,
              variantId: p2.firstVariantId,
              productName: p2.name,
              brandName: p2.brandName,
              productImage: "/images/shoes/sneaker-25.jpg",
              sku: "ADIDAS-SAM-C1-S36",
              size: "36",
              color: "Trắng Sọc Đen",
              unitPrice: p2.price,
              quantity: 1,
              lineTotal: p2.price,
            },
          ],
        },
        statusHistory: {
          create: [
            { fromStatus: null, toStatus: OrderStatus.PENDING, note: "Khách hàng đặt đơn" },
            { fromStatus: OrderStatus.PENDING, toStatus: OrderStatus.CONFIRMED, note: "Admin xác nhận đơn", changedById: adminUser.id },
            { fromStatus: OrderStatus.CONFIRMED, toStatus: OrderStatus.SHIPPING, note: "Bàn giao đơn vị vận chuyển", changedById: adminUser.id },
            { fromStatus: OrderStatus.SHIPPING, toStatus: OrderStatus.DELIVERED, note: "Giao hàng & thu tiền COD thành công", changedById: adminUser.id },
          ],
        },
        payments: {
          create: {
            provider: PaymentMethod.COD,
            amount: p1.price + p2.price - 250000,
            status: PaymentStatus.PAID,
            paidAt: new Date(),
          },
        },
      },
    });

    // Verified review on product 1
    await prisma.review.upsert({
      where: { productId_userId: { productId: p1.id, userId: customerUser.id } },
      update: {},
      create: {
        productId: p1.id,
        userId: customerUser.id,
        orderId: deliveredOrder.id,
        rating: 5,
        title: "Rất êm và đúng size",
        comment: "Giày đẹp như hình, đi bộ cả ngày không đau chân. Giao hàng nhanh và đóng gói hộp rất kỹ.",
      },
    });

    await prisma.product.update({
      where: { id: p1.id },
      data: { ratingAvg: 5, ratingCount: 1 },
    });
  }

  // Pending Demo Order
  const pendingOrderCode = "SNK-2026-DEMO02";
  const existingPendingOrder = await prisma.order.findUnique({ where: { orderCode: pendingOrderCode } });
  const p3 = createdProducts["new-balance-550-retro"];
  if (!existingPendingOrder && p3) {
    await prisma.order.create({
      data: {
        orderCode: pendingOrderCode,
        userId: customerUser.id,
        receiverName: "Nguyễn Minh Anh",
        receiverPhone: "0912345678",
        receiverEmail: customerUser.email,
        shippingAddress: "720A Điện Biên Phủ",
        ward: "Phường 22, Bình Thạnh",
        province: "TP. Hồ Chí Minh",
        note: "Giao giờ hành chính",
        subtotal: p3.price,
        discountAmount: 0,
        shippingFee: 0,
        totalAmount: p3.price,
        status: OrderStatus.PENDING,
        paymentMethod: PaymentMethod.COD,
        paymentStatus: PaymentStatus.UNPAID,
        items: {
          create: [
            {
              productId: p3.id,
              variantId: p3.firstVariantId,
              productName: p3.name,
              brandName: p3.brandName,
              productImage: "/images/shoes/sneaker-18.jpg",
              sku: "NEW-BALANC-C1-S37",
              size: "37",
              color: "Trắng Xanh Lá",
              unitPrice: p3.price,
              quantity: 1,
              lineTotal: p3.price,
            },
          ],
        },
        statusHistory: {
          create: [{ fromStatus: null, toStatus: OrderStatus.PENDING, note: "Khách hàng đặt đơn" }],
        },
        payments: {
          create: {
            provider: PaymentMethod.COD,
            amount: p3.price,
            status: PaymentStatus.UNPAID,
          },
        },
      },
    });
  }

  return true;
}

function demoPassword(envName: string, account: string): string {
  const fromEnv = process.env[envName];
  if (fromEnv) return fromEnv;
  // Upper + lower case + digit, as the password policy requires.
  const generated = `Demo-${randomBytes(9).toString("base64url")}7a`;
  console.log(`${envName} is not set. Generated password for ${account}: ${generated}`);
  return generated;
}

async function main() {
  if (process.env.NODE_ENV === "production") {
    throw new Error("Demo seed is disabled in production. Use npm run admin:create.");
  }
  const seeded = process.argv.includes("--if-empty")
    ? await client.$transaction(async (prisma) => {
        // Serialize local setup runs so only one can seed the empty database.
        await prisma.$executeRaw`SELECT pg_advisory_xact_lock(45376, 1)`;
        const existingData = await Promise.all([
          prisma.product.findFirst({ select: { id: true } }),
          prisma.brand.findFirst({ select: { id: true } }),
          prisma.category.findFirst({ select: { id: true } }),
          prisma.user.findFirst({ select: { id: true } }),
          prisma.banner.findFirst({ select: { id: true } }),
          prisma.coupon.findFirst({ select: { id: true } }),
          prisma.storeSetting.findFirst({ select: { id: true } }),
        ]);
        return existingData.some(Boolean) ? undefined : seedDemoData(prisma);
      }, { timeout: 60_000 })
    : await seedDemoData(client);

  if (!seeded) {
    console.log("The database already contains data. Skipping demo seed.");
    return;
  }

  console.log("Demo seed completed.");
}

main()
  .catch((e) => {
    console.error("Seed failed:", e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await client.$disconnect();
  });
