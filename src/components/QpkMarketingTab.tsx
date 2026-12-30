import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowsClockwise,
  Check,
  CheckCircle,
  Image,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  ShoppingBag,
  Tag,
  Trash,
  X,
} from '@phosphor-icons/react';
import { apiFetch } from '../lib/api.ts';
import {
  deleteMarketProductFromFirestore,
  isMarketFirebaseReady,
  saveMarketProductToFirestore,
  updateMarketProductInFirestore,
} from '../lib/firestoreMarket.ts';
import type { MarketProduct, PublicRuntimeConfig } from '../types/pkall.ts';
import { uploadFileToCloudinary } from '../utils/cloudinaryUpload.ts';
import { saveCachedMarketProducts } from '../utils/marketCart.ts';
import { VerifiedBadge } from './VerifiedBadge.tsx';

interface QpkMarketingTabProps {
  qpkToken: string;
  runtimeConfig?: PublicRuntimeConfig | null;
}

const CATEGORIES = [
  'Phones & Tablets',
  'Headphones & Audio',
  'Computer Clips',
  'Bluetooth Speakers',
  'Computers & Laptops',
  'Smart Watches',
  'Electronics',
  'Fashion',
  'Gaming',
  'Home & Living',
  'Other',
] as const;

const CURRENCIES = ['RWF', 'USD', 'EUR'] as const;

function fileToCompressedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read photo file.'));
    reader.onload = () => {
      const img = new window.Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxSide = 960;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height, 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function formatPrice(amount: number, currency: string): string {
  try {
    return `${Math.round(amount).toLocaleString()} ${currency}`;
  } catch {
    return `${amount} ${currency}`;
  }
}

export function QpkMarketingTab({ qpkToken, runtimeConfig }: QpkMarketingTabProps) {
  const [products, setProducts] = useState<MarketProduct[]>([]);
  const [inquiryCounts, setInquiryCounts] = useState<Record<string, number>>({});
  const [totalInquiries, setTotalInquiries] = useState(0);
  const [loading, setLoading] = useState(true);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'available' | 'sold'>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');

  // Add / Edit modal form state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<MarketProduct | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('Kigali, Rwanda');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState<string>('RWF');
  const [contactNote, setContactNote] = useState('');
  const [productStatus, setProductStatus] = useState<'available' | 'sold'>('available');
  const [images, setImages] = useState<string[]>([]);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const authHeaders = useMemo(
    () => ({ Authorization: `Bearer ${qpkToken}` }),
    [qpkToken]
  );

  const showToast = (msg: string) => {
    setErrorMsg('');
    setStatusMsg(msg);
    setTimeout(() => {
      setStatusMsg((prev) => (prev === msg ? '' : prev));
    }, 3500);
  };

  const loadProducts = useCallback(async () => {
    setLoading(true);
    setErrorMsg('');
    try {
      const data = await apiFetch<{
        products: MarketProduct[];
        inquiryCounts: Record<string, number>;
        totalInquiries: number;
      }>('/api/qpk/market/products', { headers: authHeaders });
      const list = Array.isArray(data.products) ? data.products : [];
      setProducts(list);
      setInquiryCounts(data.inquiryCounts || {});
      setTotalInquiries(data.totalInquiries || 0);
      saveCachedMarketProducts(list);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to load Marketing listings.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    void loadProducts();
  }, [loadProducts]);

  const resetForm = () => {
    setEditingProduct(null);
    setTitle('');
    setCategory(CATEGORIES[0]);
    setDescription('');
    setLocation('Kigali, Rwanda');
    setPrice('');
    setCurrency('RWF');
    setContactNote('');
    setProductStatus('available');
    setImages([]);
    setImageUrlInput('');
  };

  const openCreateModal = () => {
    resetForm();
    setEditorOpen(true);
  };

  const openEditModal = (product: MarketProduct) => {
    setEditingProduct(product);
    setTitle(product.title);
    setCategory(product.category || CATEGORIES[0]);
    setDescription(product.description);
    setLocation(product.location);
    setPrice(String(product.price));
    setCurrency(product.currency || 'RWF');
    setContactNote(product.contactNote || '');
    setProductStatus(product.status);
    setImages([...(product.images || [])]);
    setImageUrlInput('');
    setEditorOpen(true);
  };

  const handlePhotoSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selected = Array.from(e.target.files || []);
    if (selected.length === 0) return;
    const remaining = Math.max(0, 6 - images.length);
    const slice = selected.slice(0, remaining);
    if (slice.length === 0) return;

    setUploadingPhotos(true);
    setErrorMsg('');
    const uploaded: string[] = [];
    for (const file of slice) {
      try {
        const url = await uploadFileToCloudinary(file, 'image', runtimeConfig);
        uploaded.push(url);
      } catch {
        try {
          const fallback = await fileToCompressedDataUrl(file);
          if (fallback) uploaded.push(fallback);
        } catch {
          setErrorMsg('One or more photos could not be processed.');
        }
      }
    }
    if (uploaded.length > 0) {
      setImages((prev) => [...prev, ...uploaded].slice(0, 6));
    }
    setUploadingPhotos(false);
    e.target.value = '';
  };

  const handleAddImageUrl = () => {
    const trimmed = imageUrlInput.trim();
    if (!trimmed || !/^https?:\/\//i.test(trimmed)) {
      setErrorMsg('Enter a valid image link starting with https://');
      return;
    }
    if (images.length >= 6) {
      setErrorMsg('Maximum 6 photos per product.');
      return;
    }
    setImages((prev) => [...prev, trimmed]);
    setImageUrlInput('');
    setErrorMsg('');
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(price);
    if (!title.trim() || !description.trim() || !location.trim()) {
      setErrorMsg('Product name, description, and location are required.');
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      setErrorMsg('Enter a valid product price.');
      return;
    }
    if (images.length === 0) {
      setErrorMsg('Add at least one product photo.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const payload = {
        title: title.trim(),
        category,
        description: description.trim(),
        location: location.trim(),
        price: numericPrice,
        currency,
        contactNote: contactNote.trim() || undefined,
        status: productStatus,
        images,
      };

      if (editingProduct) {
        const res = await apiFetch<{ product: MarketProduct }>(
          `/api/qpk/market/products/${encodeURIComponent(editingProduct.id)}`,
          {
            method: 'PUT',
            headers: authHeaders,
            body: JSON.stringify(payload),
          }
        );
        const nextList = products.map((p) => (p.id === res.product.id ? res.product : p));
        setProducts(nextList);
        saveCachedMarketProducts(nextList);
        if (isMarketFirebaseReady()) {
          void updateMarketProductInFirestore(res.product.id, {
            title: res.product.title,
            category: res.product.category,
            description: res.product.description,
            location: res.product.location,
            price: res.product.price,
            currency: res.product.currency,
            images: res.product.images,
            contactNote: res.product.contactNote || '',
            sellerVerified: Boolean(res.product.sellerVerified),
            status: res.product.status,
          });
        }
        showToast(`Updated "${res.product.title}".`);
      } else {
        const res = await apiFetch<{ product: MarketProduct }>('/api/qpk/market/products', {
          method: 'POST',
          headers: authHeaders,
          body: JSON.stringify(payload),
        });
        const nextList = [res.product, ...products];
        setProducts(nextList);
        saveCachedMarketProducts(nextList);
        if (isMarketFirebaseReady()) {
          void saveMarketProductToFirestore(res.product);
        }
        showToast(`Published "${res.product.title}" to Marketing.`);
      }

      setEditorOpen(false);
      resetForm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save product.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (product: MarketProduct) => {
    const nextStatus = product.status === 'available' ? 'sold' : 'available';
    setBusyId(product.id);
    setErrorMsg('');
    try {
      const res = await apiFetch<{ product: MarketProduct }>(
        `/api/qpk/market/products/${encodeURIComponent(product.id)}`,
        {
          method: 'PUT',
          headers: authHeaders,
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      const nextList = products.map((p) => (p.id === res.product.id ? res.product : p));
      setProducts(nextList);
      saveCachedMarketProducts(nextList);
      if (isMarketFirebaseReady()) {
        void updateMarketProductInFirestore(product.id, { status: nextStatus });
      }
      showToast(
        nextStatus === 'sold'
          ? `Marked "${product.title}" as Sold Out.`
          : `Marked "${product.title}" as Available.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to update product status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteProduct = async (product: MarketProduct) => {
    setBusyId(product.id);
    setErrorMsg('');
    try {
      await apiFetch(`/api/qpk/market/products/${encodeURIComponent(product.id)}`, {
        method: 'DELETE',
        headers: authHeaders,
      });
      const nextList = products.filter((p) => p.id !== product.id);
      setProducts(nextList);
      saveCachedMarketProducts(nextList);
      if (isMarketFirebaseReady()) {
        void deleteMarketProductFromFirestore(product.id);
      }
      showToast(`Deleted "${product.title}".`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to delete product.');
    } finally {
      setBusyId(null);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (statusFilter !== 'all' && p.status !== statusFilter) return false;
      if (categoryFilter !== 'All' && p.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        p.location.toLowerCase().includes(q) ||
        p.sellerName.toLowerCase().includes(q)
      );
    });
  }, [products, searchQuery, statusFilter, categoryFilter]);

  const availableCount = products.filter((p) => p.status === 'available').length;
  const soldCount = products.filter((p) => p.status === 'sold').length;

  return (
    <section className="space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-3xl border border-[#FF7A00]/30 bg-[#0B110D] p-5">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#FF7A00]/15 text-[#FF7A00]">
            <ShoppingBag size={22} weight="duotone" />
          </div>
          <div>
            <h2 className="font-display text-lg font-extrabold text-white">
              Marketing &amp; Ubucuruzi Control
            </h2>
            <p className="text-xs text-neutral-400">
              Manage every product shown on Marketing (English) and Ubucuruzi (Kinyarwanda). Hidden automatically in Français.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadProducts()}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-xs font-semibold text-neutral-200 hover:border-[#00FF66]/45 hover:text-[#00FF66]"
          >
            <ArrowsClockwise size={14} weight="bold" className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF7A00] px-4 py-2 text-xs font-extrabold text-[#050806] hover:bg-[#FF8C1A]"
          >
            <Plus size={14} weight="bold" />
            Add Product
          </button>
        </div>
      </div>

      {/* KPI Row */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-[#0B110D] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            Total Products
          </p>
          <p className="font-mono-tabular mt-1 font-display text-2xl font-extrabold text-white">
            {products.length}
          </p>
        </div>
        <div className="rounded-2xl border border-[#00FF66]/25 bg-[#0B110D] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#00FF66]">
            Available
          </p>
          <p className="font-mono-tabular mt-1 font-display text-2xl font-extrabold text-[#00FF66]">
            {availableCount}
          </p>
        </div>
        <div className="rounded-2xl border border-[#FF7A00]/25 bg-[#0B110D] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#FF7A00]">
            Sold Out
          </p>
          <p className="font-mono-tabular mt-1 font-display text-2xl font-extrabold text-[#FF7A00]">
            {soldCount}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-[#0B110D] p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-neutral-400">
            Inquiries
          </p>
          <p className="font-mono-tabular mt-1 font-display text-2xl font-extrabold text-white">
            {totalInquiries}
          </p>
        </div>
      </div>

      {/* Status Banner */}
      {statusMsg ? (
        <div className="flex items-center gap-2 rounded-2xl border border-[#00FF66]/40 bg-[#00FF66]/10 px-4 py-2.5 text-xs font-semibold text-[#E8FFF0]">
          <CheckCircle size={15} weight="fill" className="text-[#00FF66]" />
          {statusMsg}
        </div>
      ) : null}
      {errorMsg ? (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-red-400/40 bg-red-500/10 px-4 py-2.5 text-xs font-semibold text-red-200">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg('')} aria-label="Dismiss error">
            <X size={13} weight="bold" />
          </button>
        </div>
      ) : null}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-2.5 rounded-2xl border border-white/10 bg-[#0B110D] p-3">
        <div className="relative min-w-[200px] flex-1">
          <MagnifyingGlass
            size={14}
            weight="bold"
            className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400"
          />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search products, sellers, locations…"
            className="w-full rounded-xl border border-white/15 bg-[#050806] py-2 pl-9 pr-3 text-xs text-white outline-none focus:border-[#FF7A00]"
          />
        </div>
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#FF7A00]"
        >
          <option value="All">All Categories</option>
          {CATEGORIES.map((cat) => (
            <option key={cat} value={cat}>
              {cat}
            </option>
          ))}
        </select>
        <div className="flex items-center gap-1 rounded-xl border border-white/10 bg-[#050806] p-1">
          {(['all', 'available', 'sold'] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-bold capitalize transition-colors ${
                statusFilter === st
                  ? 'bg-[#FF7A00] text-[#050806]'
                  : 'text-neutral-300 hover:text-white'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Product Grid */}
      {loading ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-white/10 bg-[#0B110D] py-16">
          <div className="animate-orange-orbit h-9 w-9 rounded-full border-2 border-[#FF7A00]/25 border-t-[#FF7A00]" />
          <p className="text-xs text-neutral-400">Loading Marketing products…</p>
        </div>
      ) : filteredProducts.length === 0 ? (
        <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-white/10 bg-[#0B110D] px-6 py-16 text-center">
          <Tag size={28} weight="duotone" className="text-neutral-500" />
          <p className="font-display text-sm font-bold text-white">No matching products found</p>
          <p className="max-w-sm text-xs text-neutral-400">
            Adjust your filters or add a new product to publish immediately across the Marketing slideshow and shop catalog.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-[#FF7A00] px-4 py-2 text-xs font-extrabold text-[#050806]"
          >
            <Plus size={14} weight="bold" />
            Add First Product
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
          {filteredProducts.map((product) => {
            const busy = busyId === product.id;
            const inquiryCount = inquiryCounts[product.id] || 0;
            return (
              <div
                key={product.id}
                className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0B110D] transition-colors hover:border-[#FF7A00]/45"
              >
                <div className="relative h-44 w-full bg-[#050806]">
                  {product.images?.[0] ? (
                    <img
                      src={product.images[0]}
                      alt={product.title}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-neutral-600">
                      <Image size={28} weight="duotone" />
                    </div>
                  )}
                  <span
                    className={`absolute left-3 top-3 rounded-lg px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider ${
                      product.status === 'available'
                        ? 'bg-[#00FF66] text-[#050806]'
                        : 'bg-red-500 text-white'
                    }`}
                  >
                    {product.status === 'available' ? 'Available' : 'Sold Out'}
                  </span>
                  <span className="absolute right-3 top-3 rounded-lg bg-black/75 px-2 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
                    {product.category}
                  </span>
                </div>

                <div className="flex flex-1 flex-col gap-2.5 p-4">
                  <div className="space-y-1">
                    <h3 className="line-clamp-1 font-display text-sm font-extrabold text-white">
                      {product.title}
                    </h3>
                    <p className="font-mono-tabular text-base font-extrabold text-[#FF7A00]">
                      {formatPrice(product.price, product.currency)}
                    </p>
                  </div>

                  <p className="line-clamp-2 text-xs leading-relaxed text-neutral-400">
                    {product.description}
                  </p>

                  <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-[11px] text-neutral-400">
                    <span className="inline-flex min-w-0 items-center gap-1 truncate text-neutral-200">
                      <span className="truncate">{product.sellerName}</span>
                      {product.sellerVerified ? <VerifiedBadge size={13} /> : null}
                    </span>
                    <span className="shrink-0">
                      {product.location} · {inquiryCount} {inquiryCount === 1 ? 'inquiry' : 'inquiries'}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 pt-1">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => openEditModal(product)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-white/15 bg-white/5 py-1.5 text-[11px] font-bold text-white hover:border-[#00FF66]/50 hover:text-[#00FF66] disabled:opacity-50"
                    >
                      <PencilSimple size={12} weight="duotone" />
                      Edit
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleToggleStatus(product)}
                      className={`inline-flex items-center justify-center gap-1 rounded-xl border py-1.5 text-[11px] font-bold disabled:opacity-50 ${
                        product.status === 'available'
                          ? 'border-[#FF7A00]/40 bg-[#FF7A00]/10 text-[#FF7A00] hover:bg-[#FF7A00]/20'
                          : 'border-[#00FF66]/40 bg-[#00FF66]/10 text-[#00FF66] hover:bg-[#00FF66]/20'
                      }`}
                    >
                      <Check size={12} weight="bold" />
                      {product.status === 'available' ? 'Mark Sold' : 'Re-list'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteProduct(product)}
                      className="inline-flex items-center justify-center gap-1 rounded-xl border border-red-400/35 bg-red-500/10 py-1.5 text-[11px] font-bold text-red-200 hover:bg-red-500/20 disabled:opacity-50"
                    >
                      <Trash size={12} weight="duotone" />
                      Delete
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Product Modal */}
      {editorOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          onClick={() => {
            if (!saving) setEditorOpen(false);
          }}
        >
          <form
            onSubmit={handleSaveProduct}
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-3xl border border-[#FF7A00]/35 bg-[#0B110D] p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-extrabold text-white">
                {editingProduct ? 'Edit Product' : 'Add New Product'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                aria-label="Close modal"
                className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 text-neutral-300 hover:text-white"
              >
                <X size={15} weight="bold" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-bold text-neutral-300">
                  Product Name *
                </label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Wireless Noise-Cancelling Headphones"
                  className="w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#FF7A00]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-neutral-300">
                  Category *
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#FF7A00]"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-neutral-300">
                  Status
                </label>
                <select
                  value={productStatus}
                  onChange={(e) => setProductStatus(e.target.value as 'available' | 'sold')}
                  className="w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#FF7A00]"
                >
                  <option value="available">Available</option>
                  <option value="sold">Sold Out</option>
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-neutral-300">
                  Price *
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  step="any"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="45000"
                  className="w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#FF7A00]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-neutral-300">
                  Currency
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#FF7A00]"
                >
                  {CURRENCIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-neutral-300">
                  Location *
                </label>
                <input
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="Kigali, Rwanda"
                  className="w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#FF7A00]"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-bold text-neutral-300">
                  Delivery / Contact Note
                </label>
                <input
                  type="text"
                  value={contactNote}
                  onChange={(e) => setContactNote(e.target.value)}
                  placeholder="Optional delivery details"
                  className="w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#FF7A00]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-bold text-neutral-300">
                  Description *
                </label>
                <textarea
                  required
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe condition, features, warranty, and what is included."
                  className="w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#FF7A00]"
                />
              </div>

              {/* Clean Product Photos Box */}
              <div className="space-y-2.5 rounded-2xl border border-dashed border-[#FF7A00]/45 bg-[#050806] p-3.5 sm:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold text-white">Product Photos *</p>
                    <p className="text-[11px] text-neutral-400">
                      Add clear photos of your product (up to 6 images).
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={uploadingPhotos || images.length >= 6}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF7A00]/15 px-3 py-1.5 text-xs font-bold text-[#FF7A00] hover:bg-[#FF7A00]/25 disabled:opacity-45"
                  >
                    <Image size={14} weight="duotone" />
                    {uploadingPhotos ? 'Adding…' : 'Choose Photos'}
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    multiple
                    onChange={(e) => void handlePhotoSelect(e)}
                    className="hidden"
                  />
                </div>

                <div className="flex gap-2">
                  <input
                    type="url"
                    value={imageUrlInput}
                    onChange={(e) => setImageUrlInput(e.target.value)}
                    placeholder="Or paste image link (https://...)"
                    className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0B110D] px-3 py-1.5 text-xs text-white outline-none focus:border-[#FF7A00]"
                  />
                  <button
                    type="button"
                    onClick={handleAddImageUrl}
                    className="shrink-0 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-bold text-white hover:border-[#FF7A00]"
                  >
                    Add
                  </button>
                </div>

                {images.length > 0 ? (
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                    {images.map((src, idx) => (
                      <div
                        key={`${idx}-${src.slice(0, 24)}`}
                        className="group relative aspect-square overflow-hidden rounded-xl border border-white/15"
                      >
                        <img
                          src={src}
                          alt={`Product ${idx + 1}`}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                          aria-label="Remove photo"
                          className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-black/80 text-white hover:bg-red-500"
                        >
                          <X size={10} weight="bold" />
                        </button>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-neutral-300 hover:text-white"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || uploadingPhotos}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF7A00] px-5 py-2 text-xs font-extrabold text-[#050806] hover:bg-[#FF8C1A] disabled:opacity-50"
              >
                <Check size={14} weight="bold" />
                {saving
                  ? 'Saving…'
                  : editingProduct
                    ? 'Save Changes'
                    : 'Publish Product'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </section>
  );
}
