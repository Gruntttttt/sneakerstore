"use client";

import { useState, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { SlidersHorizontal, X, Search, RotateCcw } from "lucide-react";
import { ProductCard, type ProductCardData } from "@/components/storefront/product-card";
import { Button, Skeleton } from "@/components/ui/primitives";

interface FilterOption {
  id: string;
  name: string;
  slug: string;
}

interface ProductCatalogProps {
  brands: FilterOption[];
  categories: FilterOption[];
  sizes: string[];
  colors: string[];
  lockedCategorySlug?: string;
  title?: string;
  subtitle?: string;
}

export function ProductCatalog({
  brands,
  categories,
  sizes,
  colors,
  lockedCategorySlug,
  title = "Tất cả sản phẩm",
  subtitle = "Khám phá bộ sưu tập giày sneaker & thể thao mới nhất",
}: ProductCatalogProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [q, setQ] = useState(searchParams.get("q") || "");
  const [brand, setBrand] = useState(searchParams.get("brand") || "");
  const [category, setCategory] = useState(lockedCategorySlug || searchParams.get("category") || "");
  const [gender, setGender] = useState(searchParams.get("gender") || "");
  const [size, setSize] = useState(searchParams.get("size") || "");
  const [color, setColor] = useState(searchParams.get("color") || "");
  const [minPrice, setMinPrice] = useState(searchParams.get("minPrice") || "");
  const [maxPrice, setMaxPrice] = useState(searchParams.get("maxPrice") || "");
  const [inStock, setInStock] = useState(searchParams.get("inStock") === "true");
  const [sort, setSort] = useState(searchParams.get("sort") || "newest");
  const [page, setPage] = useState(Number(searchParams.get("page") || 1));

  const [products, setProducts] = useState<ProductCardData[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [apiError, setApiError] = useState<string | null>(null);
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (brand) params.set("brand", brand);
    if (category) params.set("category", category);
    if (gender) params.set("gender", gender);
    if (size) params.set("size", size);
    if (color) params.set("color", color);
    if (minPrice) params.set("minPrice", minPrice);
    if (maxPrice) params.set("maxPrice", maxPrice);
    if (inStock) params.set("inStock", "true");
    params.set("sort", sort);
    params.set("page", String(page));
    params.set("limit", "12");

    fetch(`/api/products?${params.toString()}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          const msg =
            res.status === 429
              ? "Bạn gửi yêu cầu quá nhanh (429 Too Many Requests). Vui lòng chờ vài giây rồi thử lại."
              : "Không thể kết nối tới Backend API. Vui lòng thử lại sau.";
          throw new Error(msg);
        }
        return res.json();
      })
      .then((data) => {
        if (!active || !data) return;
        setApiError(null);
        setProducts(data.products ?? []);
        setTotal(data.pagination?.total ?? 0);
        setTotalPages(data.pagination?.totalPages ?? 1);
      })
      .catch((err) => {
        if (!active) return;
        setApiError(
          err instanceof Error
            ? err.message
            : "Không thể kết nối tới Backend API. Vui lòng thử lại sau."
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [q, brand, category, gender, size, color, minPrice, maxPrice, inStock, sort, page]);

  const resetFilters = () => {
    setQ("");
    setBrand("");
    if (!lockedCategorySlug) setCategory("");
    setGender("");
    setSize("");
    setColor("");
    setMinPrice("");
    setMaxPrice("");
    setInStock(false);
    setSort("newest");
    setPage(1);
    if (!lockedCategorySlug) {
      router.replace("/products");
    }
  };

  const FilterPanel = (
    <div className="space-y-6">
      {/* Search inside catalog */}
      <div>
        <label className="text-xs font-bold uppercase tracking-wider text-zinc-500">Tìm kiếm</label>
        <div className="relative mt-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
          <input
            type="search"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setPage(1);
            }}
            placeholder="Tên giày, thương hiệu..."
            className="h-10 w-full rounded-xl border border-zinc-200 bg-white pl-9 pr-3 text-sm focus:border-zinc-900 focus:outline-none"
          />
        </div>
      </div>

      {/* Gender */}
      <div>
        <label className="text-xs font-bold uppercase tracking-wider text-zinc-500">Giới tính</label>
        <div className="mt-2 grid grid-cols-2 gap-2">
          {[
            { val: "", label: "Tất cả" },
            { val: "MEN", label: "Nam" },
            { val: "WOMEN", label: "Nữ" },
            { val: "UNISEX", label: "Unisex" },
          ].map((g) => (
            <button
              key={g.val}
              type="button"
              onClick={() => {
                setGender(g.val);
                setPage(1);
              }}
              className={`rounded-xl border px-3 py-2 text-xs font-semibold transition cursor-pointer ${
                gender === g.val
                  ? "border-zinc-950 bg-zinc-950 text-white"
                  : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400"
              }`}
            >
              {g.label}
            </button>
          ))}
        </div>
      </div>

      {/* Categories */}
      {!lockedCategorySlug && (
        <div>
          <label className="text-xs font-bold uppercase tracking-wider text-zinc-500">Danh mục</label>
          <select
            value={category}
            onChange={(e) => {
              setCategory(e.target.value);
              setPage(1);
            }}
            className="mt-2 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm focus:border-zinc-900 focus:outline-none"
          >
            <option value="">Tất cả danh mục</option>
            {categories.map((c) => (
              <option key={c.id} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Brand */}
      <div>
        <label className="text-xs font-bold uppercase tracking-wider text-zinc-500">Thương hiệu</label>
        <select
          value={brand}
          onChange={(e) => {
            setBrand(e.target.value);
            setPage(1);
          }}
          className="mt-2 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm focus:border-zinc-900 focus:outline-none"
        >
          <option value="">Tất cả thương hiệu</option>
          {brands.map((b) => (
            <option key={b.id} value={b.slug}>
              {b.name}
            </option>
          ))}
        </select>
      </div>

      {/* Price Range */}
      <div>
        <label className="text-xs font-bold uppercase tracking-wider text-zinc-500">Khoảng giá (VNĐ)</label>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <input
            type="number"
            min={0}
            step={100000}
            value={minPrice}
            onChange={(e) => {
              setMinPrice(e.target.value);
              setPage(1);
            }}
            placeholder="Từ..."
            className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-xs focus:border-zinc-900 focus:outline-none"
          />
          <input
            type="number"
            min={0}
            step={100000}
            value={maxPrice}
            onChange={(e) => {
              setMaxPrice(e.target.value);
              setPage(1);
            }}
            placeholder="Đến..."
            className="h-10 rounded-xl border border-zinc-200 bg-white px-3 text-xs focus:border-zinc-900 focus:outline-none"
          />
        </div>
      </div>

      {/* Size */}
      <div>
        <label className="text-xs font-bold uppercase tracking-wider text-zinc-500">Kích thước (EU)</label>
        <div className="mt-2 flex flex-wrap gap-1.5">
          {sizes.map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setSize(size === s ? "" : s);
                setPage(1);
              }}
              className={`h-9 min-w-10 rounded-lg border px-2 text-xs font-bold transition cursor-pointer ${
                size === s
                  ? "border-orange-600 bg-orange-600 text-white"
                  : "border-zinc-200 bg-white text-zinc-700 hover:border-zinc-400"
              }`}
            >
              {s}
            </button>
          ))}
        </div>
      </div>

      {/* Color */}
      <div>
        <label className="text-xs font-bold uppercase tracking-wider text-zinc-500">Màu sắc</label>
        <select
          value={color}
          onChange={(e) => {
            setColor(e.target.value);
            setPage(1);
          }}
          className="mt-2 h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm focus:border-zinc-900 focus:outline-none"
        >
          <option value="">Tất cả màu sắc</option>
          {colors.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* In stock */}
      <label className="flex items-center gap-2.5 cursor-pointer select-none">
        <input
          type="checkbox"
          checked={inStock}
          onChange={(e) => {
            setInStock(e.target.checked);
            setPage(1);
          }}
          className="h-4 w-4 rounded border-zinc-300 accent-orange-600"
        />
        <span className="text-sm font-medium text-zinc-800">Chỉ hiển thị sản phẩm còn hàng</span>
      </label>

      <Button type="button" variant="outline" className="w-full" onClick={resetFilters}>
        <RotateCcw className="h-4 w-4" /> Xóa bộ lọc
      </Button>
    </div>
  );

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      {/* Header */}
      <div className="flex flex-col gap-4 border-b border-zinc-200 pb-6 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-zinc-950 sm:text-3xl">{title}</h1>
          <p className="mt-1 text-sm text-zinc-500">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => setMobileFilterOpen(true)}
            className="inline-flex h-10 items-center gap-2 rounded-xl border border-zinc-300 bg-white px-4 text-sm font-semibold text-zinc-800 lg:hidden cursor-pointer"
          >
            <SlidersHorizontal className="h-4 w-4" /> Bộ lọc
          </button>

          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold text-zinc-500">{total} sản phẩm</span>
            <select
              aria-label="Sắp xếp sản phẩm"
              value={sort}
              onChange={(e) => {
                setSort(e.target.value);
                setPage(1);
              }}
              className="h-10 rounded-xl border border-zinc-300 bg-white px-3 text-sm font-semibold text-zinc-800 focus:border-zinc-900 focus:outline-none"
            >
              <option value="newest">Mới nhất</option>
              <option value="best_selling">Bán chạy nhất</option>
              <option value="price_asc">Giá thấp đến cao</option>
              <option value="price_desc">Giá cao đến thấp</option>
              <option value="name_asc">Tên A–Z</option>
            </select>
          </div>
        </div>
      </div>

      {/* Main layout */}
      <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-4">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 rounded-2xl border border-zinc-200 bg-white p-5">
            {FilterPanel}
          </div>
        </aside>

        {/* Product Grid */}
        <div className="lg:col-span-3">
          {loading ? (
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="space-y-3 rounded-2xl border border-zinc-200 bg-white p-4">
                  <Skeleton className="aspect-[4/3] w-full" />
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-9 w-full" />
                </div>
              ))}
            </div>
          ) : apiError ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-amber-200 bg-amber-50/70 px-6 py-16 text-center">
              <h2 className="text-lg font-bold text-zinc-900">Tạm thời không tải được sản phẩm</h2>
              <p className="mt-2 max-w-md text-sm text-zinc-600">{apiError}</p>
              <Button
                type="button"
                variant="primary"
                className="mt-6"
                onClick={() => window.location.reload()}
              >
                Thử tải lại
              </Button>
            </div>
          ) : products.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-3xl border border-dashed border-zinc-300 bg-white px-6 py-16 text-center">
              <Search className="h-10 w-10 text-zinc-300" />
              <h2 className="mt-4 text-lg font-bold text-zinc-900">Không tìm thấy sản phẩm phù hợp</h2>
              <p className="mt-1 max-w-md text-sm text-zinc-500">
                Thử thay đổi từ khóa tìm kiếm, nới rộng khoảng giá hoặc đặt lại bộ lọc.
              </p>
              <Button type="button" variant="primary" className="mt-6" onClick={resetFilters}>
                Đặt lại tất cả bộ lọc
              </Button>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 xl:grid-cols-3">
                {products.map((product) => (
                  <ProductCard
                    key={product.id}
                    product={product}
                    // 3 columns inside lg:col-span-3 of 4, 2 columns from sm, 1 on phones
                    imageSizes="(min-width: 1280px) 296px, (min-width: 1024px) 36vw, (min-width: 640px) 47vw, calc(100vw - 32px)"
                  />
                ))}
              </div>

              {totalPages > 1 && (
                <div className="mt-10 flex items-center justify-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Trang trước
                  </Button>
                  <span className="px-3 text-sm font-semibold text-zinc-700">
                    Trang {page} / {totalPages}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                  >
                    Trang sau
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Mobile Filter Drawer */}
      {mobileFilterOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-black/50" onClick={() => setMobileFilterOpen(false)} />
          <div className="relative z-10 ml-auto flex h-full w-80 max-w-[85vw] flex-col overflow-y-auto bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-100 pb-4 mb-5">
              <h2 className="text-base font-bold text-zinc-950">Bộ lọc sản phẩm</h2>
              <button
                type="button"
                onClick={() => setMobileFilterOpen(false)}
                className="rounded-lg p-1.5 hover:bg-zinc-100 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            {FilterPanel}
          </div>
        </div>
      )}
    </div>
  );
}
