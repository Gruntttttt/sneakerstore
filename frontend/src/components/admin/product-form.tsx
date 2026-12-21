"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2, Upload } from "lucide-react";
import { Button, Input, Textarea } from "@/components/ui/primitives";
import { toast } from "sonner";
import { requestJson, requestMessage } from "@/lib/client-request";

interface Option {
  id: string;
  name: string;
}

interface VariantInput {
  id?: string;
  sku: string;
  size: string;
  color: string;
  colorHex: string;
  stock: number;
  priceOverride: string;
  isActive: boolean;
}

interface ImageInput {
  url: string;
  alt: string;
  isPrimary: boolean;
}

export interface ProductFormInitialData {
  id?: string;
  inventoryVersion?: string;
  name: string;
  slug: string;
  shortDesc: string;
  description: string;
  gender: "MEN" | "WOMEN" | "UNISEX";
  basePrice: number;
  salePrice: number | null;
  brandId: string;
  categoryId: string;
  isFeatured: boolean;
  isBestSeller: boolean;
  isActive: boolean;
  seoTitle: string;
  seoDescription: string;
  images: ImageInput[];
  variants: VariantInput[];
}

export function ProductForm({
  brands,
  categories,
  initialData,
}: {
  brands: Option[];
  categories: Option[];
  initialData?: ProductFormInitialData;
}) {
  const router = useRouter();
  const isEdit = Boolean(initialData?.id);

  const [name, setName] = useState(initialData?.name || "");
  const [slug, setSlug] = useState(initialData?.slug || "");
  const [shortDesc, setShortDesc] = useState(initialData?.shortDesc || "");
  const [description, setDescription] = useState(initialData?.description || "");
  const [gender, setGender] = useState<"MEN" | "WOMEN" | "UNISEX">(initialData?.gender || "UNISEX");
  const [basePrice, setBasePrice] = useState(String(initialData?.basePrice || 2500000));
  const [salePrice, setSalePrice] = useState(initialData?.salePrice ? String(initialData.salePrice) : "");
  const [brandId, setBrandId] = useState(initialData?.brandId || brands[0]?.id || "");
  const [categoryId, setCategoryId] = useState(initialData?.categoryId || categories[0]?.id || "");
  const [isFeatured, setIsFeatured] = useState(initialData?.isFeatured ?? false);
  const [isBestSeller, setIsBestSeller] = useState(initialData?.isBestSeller ?? false);
  const [isActive, setIsActive] = useState(initialData?.isActive ?? true);
  const [seoTitle, setSeoTitle] = useState(initialData?.seoTitle || "");
  const [seoDescription, setSeoDescription] = useState(initialData?.seoDescription || "");

  const [images, setImages] = useState<ImageInput[]>(
    initialData?.images?.length
      ? initialData.images
      : [{ url: "/images/shoes/sneaker-01.jpg", alt: "", isPrimary: true }]
  );
  const [uploading, setUploading] = useState(false);

  const [variants, setVariants] = useState<VariantInput[]>(
    initialData?.variants?.length
      ? initialData.variants
      : [
          {
            sku: "SNK-NEW-40",
            size: "40",
            color: "Đen Trắng",
            colorHex: "#18181b",
            stock: 10,
            priceOverride: "",
            isActive: true,
          },
        ]
  );

  const [saving, setSaving] = useState(false);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0 || uploading || saving) return;
    setUploading(true);
    try {
      let uploaded = 0;
      for (const file of Array.from(files)) {
        const fd = new FormData();
        fd.append("file", file);
        try {
          const data = await requestJson<{ url: string }>("/api/upload", { method: "POST", body: fd });
          setImages((prev) => [...prev, { url: data.url, alt: name, isPrimary: prev.length === 0 }]);
          uploaded++;
        } catch (error) {
          toast.error(requestMessage(error));
        }
      }
      if (uploaded > 0) toast.success(`Đã tải ${uploaded}/${files.length} ảnh`);
    } finally {
      setUploading(false);
      e.target.value = "";
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving || uploading) return;
    setSaving(true);
    try {
      const payload = {
        inventoryVersion: initialData?.inventoryVersion,
        name,
        slug: slug || undefined,
        shortDesc,
        description,
        gender,
        basePrice: Number(basePrice),
        salePrice: salePrice ? Number(salePrice) : null,
        brandId,
        categoryId,
        isFeatured,
        isBestSeller,
        isActive,
        seoTitle,
        seoDescription,
        images: images.filter((i) => i.url.trim()),
        variants: variants.map((v) => ({
          id: v.id,
          sku: v.sku,
          size: v.size,
          color: v.color,
          colorHex: v.colorHex || null,
          stock: Number(v.stock),
          priceOverride: v.priceOverride ? Number(v.priceOverride) : null,
          isActive: v.isActive,
        })),
      };

      const url = isEdit ? `/api/admin/products/${initialData!.id}` : "/api/admin/products";
      const method = isEdit ? "PATCH" : "POST";

      await requestJson(url, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      toast.success(isEdit ? "Đã cập nhật sản phẩm" : "Đã tạo sản phẩm mới");
      router.push("/admin/products");
      router.refresh();
    } catch (error) {
      toast.error(requestMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 w-full">
      {/* Basic Info */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-4">
        <h2 className="text-lg font-extrabold text-zinc-950">Thông tin cơ bản</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">Tên sản phẩm *</label>
            <Input value={name} onChange={(e) => setName(e.target.value)} required className="mt-1" />
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">Slug URL (tự động nếu bỏ trống)</label>
            <Input value={slug} onChange={(e) => setSlug(e.target.value)} className="mt-1" />
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">Thương hiệu *</label>
            <select
              value={brandId}
              onChange={(e) => setBrandId(e.target.value)}
              className="mt-1 h-10 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm"
            >
              {brands.map((b) => (
                <option key={b.id} value={b.id}>{b.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">Danh mục *</label>
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              className="mt-1 h-10 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm"
            >
              {categories.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">Giới tính *</label>
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value as "MEN" | "WOMEN" | "UNISEX")}
              className="mt-1 h-10 w-full rounded-xl border border-zinc-300 bg-white px-3 text-sm"
            >
              <option value="UNISEX">Unisex</option>
              <option value="MEN">Nam</option>
              <option value="WOMEN">Nữ</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">Giá gốc (VNĐ) *</label>
            <Input type="number" min={10000} value={basePrice} onChange={(e) => setBasePrice(e.target.value)} required className="mt-1" />
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">Giá khuyến mãi (VNĐ, tùy chọn)</label>
            <Input type="number" min={0} value={salePrice} onChange={(e) => setSalePrice(e.target.value)} className="mt-1" />
          </div>
        </div>

        <div>
          <label className="text-xs font-bold uppercase text-zinc-500">Mô tả ngắn</label>
          <Input value={shortDesc} onChange={(e) => setShortDesc(e.target.value)} className="mt-1" />
        </div>
        <div>
          <label className="text-xs font-bold uppercase text-zinc-500">Mô tả chi tiết *</label>
          <Textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} required className="mt-1" />
        </div>

        <div className="flex flex-wrap gap-6 pt-2 text-sm">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="accent-orange-600" />
            Hiển thị trên cửa hàng
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={isBestSeller} onChange={(e) => setIsBestSeller(e.target.checked)} className="accent-orange-600" />
            Đánh dấu Bán chạy
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="checkbox" checked={isFeatured} onChange={(e) => setIsFeatured(e.target.checked)} className="accent-orange-600" />
            Sản phẩm nổi bật
          </label>
        </div>
      </div>

      {/* Images */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold text-zinc-950">Hình ảnh sản phẩm</h2>
          <label className="inline-flex h-9 items-center gap-2 rounded-xl bg-zinc-950 px-3.5 text-xs font-semibold text-white hover:bg-orange-600 cursor-pointer">
            <Upload className="h-3.5 w-3.5" /> {uploading ? "Đang tải..." : "Upload ảnh"}
            <input type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={handleFileUpload} className="hidden" />
          </label>
        </div>

        <div className="space-y-3">
          {images.map((img, idx) => (
            <div key={idx} className="flex items-center gap-3">
              {img.url && (
                <img src={img.url} alt="" className="h-12 w-14 rounded-lg bg-zinc-100 object-cover border border-zinc-200" />
              )}
              <Input
                value={img.url}
                onChange={(e) =>
                  setImages((prev) => prev.map((item, i) => (i === idx ? { ...item, url: e.target.value } : item)))
                }
                placeholder="/images/demo/..."
                className="flex-1"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                disabled={images.length <= 1}
              >
                <Trash2 className="h-4 w-4 text-red-600" />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => setImages((prev) => [...prev, { url: "", alt: name, isPrimary: false }])}
          >
            <Plus className="h-4 w-4" /> Thêm dòng URL ảnh
          </Button>
        </div>
      </div>

      {/* Variants */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-zinc-950">Biến thể Size / Màu & Tồn kho</h2>
            <p className="text-xs text-zinc-500">Mỗi cặp Size + Màu có SKU và số lượng tồn kho riêng.</p>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() =>
              setVariants((prev) => [
                ...prev,
                {
                  sku: `SNK-${Date.now().toString().slice(-5)}-${prev.length + 1}`,
                  size: "41",
                  color: prev[0]?.color || "Đen",
                  colorHex: prev[0]?.colorHex || "#18181b",
                  stock: 5,
                  priceOverride: "",
                  isActive: true,
                },
              ])
            }
          >
            <Plus className="h-4 w-4" /> Thêm biến thể
          </Button>
        </div>

        <div className="space-y-3">
          {variants.map((v, idx) => (
            <div key={idx} className="grid grid-cols-2 gap-2.5 rounded-2xl border border-zinc-200 bg-zinc-50 p-3 sm:grid-cols-6 items-end">
              <div>
                <label className="text-[11px] font-bold text-zinc-500">SKU *</label>
                <Input
                  value={v.sku}
                  onChange={(e) =>
                    setVariants((prev) => prev.map((it, i) => (i === idx ? { ...it, sku: e.target.value } : it)))
                  }
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-zinc-500">Size *</label>
                <Input
                  value={v.size}
                  onChange={(e) =>
                    setVariants((prev) => prev.map((it, i) => (i === idx ? { ...it, size: e.target.value } : it)))
                  }
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-zinc-500">Màu sắc *</label>
                <Input
                  value={v.color}
                  onChange={(e) =>
                    setVariants((prev) => prev.map((it, i) => (i === idx ? { ...it, color: e.target.value } : it)))
                  }
                  required
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-zinc-500">Mã màu HEX</label>
                <Input
                  value={v.colorHex}
                  onChange={(e) =>
                    setVariants((prev) => prev.map((it, i) => (i === idx ? { ...it, colorHex: e.target.value } : it)))
                  }
                  placeholder="#18181b"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-zinc-500">Tồn kho *</label>
                <Input
                  type="number"
                  min={0}
                  value={v.stock}
                  onChange={(e) =>
                    setVariants((prev) =>
                      prev.map((it, i) => (i === idx ? { ...it, stock: Number(e.target.value) } : it))
                    )
                  }
                  required
                />
              </div>
              <div className="flex justify-end">
                <label className="mr-2 flex items-center gap-1 text-xs">
                  <input
                    type="checkbox"
                    checked={v.isActive}
                    onChange={(e) => setVariants((prev) => prev.map((it, i) => i === idx ? { ...it, isActive: e.target.checked } : it))}
                  /> Đang bán
                </label>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  disabled={variants.length <= 1}
                  onClick={() => setVariants((prev) => prev.filter((_, i) => i !== idx))}
                  aria-label="Bỏ biến thể khỏi danh sách đang bán"
                >
                  <Trash2 className="h-4 w-4 text-red-600" />
                </Button>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* SEO */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-6 space-y-4">
        <h2 className="text-lg font-extrabold text-zinc-950">Tối ưu SEO</h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">SEO Title</label>
            <Input value={seoTitle} onChange={(e) => setSeoTitle(e.target.value)} className="mt-1" />
          </div>
          <div>
            <label className="text-xs font-bold uppercase text-zinc-500">SEO Description</label>
            <Input value={seoDescription} onChange={(e) => setSeoDescription(e.target.value)} className="mt-1" />
          </div>
        </div>
      </div>

      <div className="flex items-center gap-3">
        <Button type="submit" variant="primary" size="lg" disabled={saving}>
          {saving ? "Đang lưu..." : isEdit ? "Lưu thay đổi sản phẩm" : "Tạo sản phẩm mới"}
        </Button>
        <Button type="button" variant="outline" size="lg" onClick={() => router.push("/admin/products")}>
          Hủy
        </Button>
      </div>
    </form>
  );
}
