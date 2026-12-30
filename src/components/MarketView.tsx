import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CaretLeft,
  CaretRight,
  ChatCircleDots,
  Check,
  CheckCircle,
  DeviceMobile,
  Desktop,
  GameController,
  Headphones,
  House,
  Laptop,
  LinkSimple,
  MagnifyingGlass,
  MapPin,
  Minus,
  Package,
  PaperPlaneTilt,
  Plus,
  ShoppingBag,
  ShoppingCart,
  SpeakerHifi,
  Sparkle,
  Tag,
  Trash,
  TShirt,
  Watch,
  X,
} from '@phosphor-icons/react';
import { PkBrandLogo } from './PkAiLogo.tsx';
import { UserAvatar } from './UserAvatar.tsx';
import { UserNameWithBadge } from './VerifiedBadge.tsx';
import { apiFetch } from '../lib/api.ts';
import {
  deleteMarketProductFromFirestore,
  fetchMarketProductsFromFirestore,
  isMarketFirebaseReady,
  saveMarketInquiryToFirestore,
  saveMarketProductToFirestore,
  updateMarketProductInFirestore,
} from '../lib/firestoreMarket.ts';
import { uploadFileToCloudinary } from '../utils/cloudinaryUpload.ts';
import {
  addProductToCart,
  clearMarketCart,
  getCartTotalCount,
  getCartTotalsByCurrency,
  loadCachedMarketProducts,
  loadCartItems,
  removeProductFromCart,
  saveCachedMarketProducts,
  subscribeToCart,
  updateCartQuantity,
  type MarketCartItem,
} from '../utils/marketCart.ts';
import type {
  LanguageCode,
  MarketInquiryThread,
  MarketProduct,
  PageId,
  PublicRuntimeConfig,
  UserProfile,
} from '../types/pkall.ts';

interface MarketViewProps {
  user: UserProfile;
  lang?: LanguageCode;
  runtimeConfig?: PublicRuntimeConfig | null;
  onNavigate: (page: PageId) => void;
}

const MARKET_CATEGORIES = [
  { id: 'All', label: 'All Mall', Icon: ShoppingBag },
  { id: 'Phones & Tablets', label: 'Mobile Phones', Icon: DeviceMobile },
  { id: 'Headphones & Audio', label: 'Headphones', Icon: Headphones },
  { id: 'Computer Clips', label: 'Computer Clips', Icon: Desktop },
  { id: 'Bluetooth Speakers', label: 'Speakers', Icon: SpeakerHifi },
  { id: 'Computers & Laptops', label: 'Laptops', Icon: Laptop },
  { id: 'Smart Watches', label: 'Watches', Icon: Watch },
  { id: 'Electronics', label: 'Electronics', Icon: Sparkle },
  { id: 'Fashion', label: 'Fashion', Icon: TShirt },
  { id: 'Gaming', label: 'Gaming', Icon: GameController },
  { id: 'Home & Living', label: 'Home & Living', Icon: Package },
  { id: 'Other', label: 'More', Icon: Tag },
] as const;

const QUICK_SEARCH_TERMS = [
  'Computer clips',
  'Mobile phone',
  'Headphone',
  'Bluetooth speaker',
  'Laptop',
  'Smart watch',
  'Charger',
  'Keyboard',
  'Mouse',
  'Sneakers',
  'AirPods',
  'Phone case',
] as const;

const CURRENCIES = ['RWF', 'USD', 'EUR', 'KES', 'UGX', 'TZS', 'BIF'] as const;

function formatPrice(amount: number, currency: string): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  try {
    return `${currency} ${safe.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;
  } catch {
    return `${currency} ${safe}`;
  }
}

async function compressImageFallback(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file.'));
      img.onload = () => {
        const maxSide = 1024;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function mergeProducts(serverList: MarketProduct[], fsList: MarketProduct[]): MarketProduct[] {
  const byId = new Map<string, MarketProduct>();
  for (const p of fsList) {
    if (p && p.id) byId.set(p.id, p);
  }
  for (const p of serverList) {
    if (!p || !p.id) continue;
    const prev = byId.get(p.id);
    if (!prev) {
      byId.set(p.id, p);
    } else {
      byId.set(p.id, {
        ...prev,
        ...p,
        images: p.images && p.images.length > 0 ? p.images : prev.images,
        contactNote: p.contactNote || prev.contactNote,
        sellerVerified: Boolean(p.sellerVerified || prev.sellerVerified),
      });
    }
  }
  return Array.from(byId.values()).sort((a, b) => b.createdAt - a.createdAt);
}

export function MarketView({ user, lang = 'en', runtimeConfig, onNavigate }: MarketViewProps) {
  const brandLabel = lang === 'rw' ? 'Ubucuruzi' : lang === 'fr' ? '' : 'Marketing';
  const [products, setProducts] = useState<MarketProduct[]>(() => loadCachedMarketProducts());
  const [threads, setThreads] = useState<MarketInquiryThread[]>([]);
  const [loading, setLoading] = useState(() => loadCachedMarketProducts().length === 0);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [scope, setScope] = useState<'all' | 'mine'>('all');
  const [notice, setNotice] = useState('');
  const [errorBanner, setErrorBanner] = useState('');

  // Shopping Cart
  const [cartItems, setCartItems] = useState<MarketCartItem[]>(() => loadCartItems());
  const [cartOpen, setCartOpen] = useState(false);
  const [checkingOut, setCheckingOut] = useState(false);
  const [justAddedId, setJustAddedId] = useState<string | null>(null);

  // Featured slideshow inside Ubucuruzi
  const [slideIdx, setSlideIdx] = useState(0);

  // Sell Product modal
  const [sellOpen, setSellOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<string>('Phones & Tablets');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState(user.countryName || 'Rwanda');
  const [price, setPrice] = useState('');
  const [currency, setCurrency] = useState<string>(user.isRwanda ? 'RWF' : 'USD');
  const [contactNote, setContactNote] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [imageUrlInput, setImageUrlInput] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  // Product detail & Ask Seller modal
  const [activeProduct, setActiveProduct] = useState<MarketProduct | null>(null);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [askText, setAskText] = useState('');
  const [sendingAsk, setSendingAsk] = useState(false);
  const [askError, setAskError] = useState('');

  // Direct Messages Inbox modal
  const [inboxOpen, setInboxOpen] = useState(false);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [mobileShowChat, setMobileShowChat] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  useEffect(() => {
    const unsub = subscribeToCart((next) => setCartItems(next));
    return unsub;
  }, []);

  const loadMarket = useCallback(async () => {
    setErrorBanner('');
    try {
      const [prodRes, inqRes] = await Promise.all([
        apiFetch<{ products: MarketProduct[] }>('/api/market/products').catch(() => ({
          products: loadCachedMarketProducts(),
        })),
        apiFetch<{ threads: MarketInquiryThread[] }>('/api/market/inquiries').catch(() => ({
          threads: [] as MarketInquiryThread[],
        })),
      ]);
      const cachedProducts = loadCachedMarketProducts();
      const serverProducts = prodRes.products || [];
      let fsProducts: MarketProduct[] = [];
      if (isMarketFirebaseReady()) {
        fsProducts = await fetchMarketProductsFromFirestore();
      }
      const merged = mergeProducts(serverProducts, mergeProducts(fsProducts, cachedProducts));
      setProducts(merged);
      saveCachedMarketProducts(merged);
      setThreads(inqRes.threads || []);
    } catch (err) {
      setErrorBanner(
        err instanceof Error
          ? err.message
          : `Unable to load ${brandLabel || 'shop'} right now.`
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMarket();
  }, [loadMarket]);

  useEffect(() => {
    if (products.length <= 1) return;
    const t = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % products.length);
    }, 4500);
    return () => window.clearInterval(t);
  }, [products.length]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => setNotice((prev) => (prev === msg ? '' : prev)), 3200);
  };

  const cartCount = useMemo(() => getCartTotalCount(cartItems), [cartItems]);
  const cartTotals = useMemo(() => getCartTotalsByCurrency(cartItems), [cartItems]);

  const handleAddToCart = (product: MarketProduct) => {
    if (product.status === 'sold') {
      showNotice('This product is already sold out.');
      return;
    }
    const next = addProductToCart(product, 1);
    setCartItems(next);
    setJustAddedId(product.id);
    window.setTimeout(() => setJustAddedId((prev) => (prev === product.id ? null : prev)), 1300);
    showNotice(`Added "${product.title}" to your shopping cart.`);
  };

  const handleCheckoutCart = async () => {
    if (cartItems.length === 0) return;
    setCheckingOut(true);
    try {
      let sentCount = 0;
      const orderedBySeller = new Map<string, MarketCartItem[]>();
      for (const entry of cartItems) {
        if (entry.product.sellerId === user.id) continue;
        const list = orderedBySeller.get(entry.product.sellerId) || [];
        list.push(entry);
        orderedBySeller.set(entry.product.sellerId, list);
      }

      if (orderedBySeller.size === 0) {
        showNotice('Your cart only contains your own posted listings.');
        setCheckingOut(false);
        return;
      }

      for (const [, itemsForSeller] of orderedBySeller.entries()) {
        const firstItem = itemsForSeller[0];
        const summaryLines = itemsForSeller.map(
          (i) =>
            `• ${i.product.title} x${i.quantity} (${formatPrice(
              i.product.price * i.quantity,
              i.product.currency
            )})`
        );
        const orderText = `Hello! I want to order${brandLabel ? ` from ${brandLabel}` : ''}:\n${summaryLines.join('\n')}`;
        try {
          const res = await apiFetch<{
            thread: MarketInquiryThread;
            message: MarketInquiryThread['messages'][number];
          }>(`/api/market/products/${encodeURIComponent(firstItem.product.id)}/inquiries`, {
            method: 'POST',
            body: JSON.stringify({ text: orderText.slice(0, 990) }),
          });
          setThreads((prev) => {
            const others = prev.filter((t) => t.id !== res.thread.id);
            return [res.thread, ...others].sort((a, b) => b.lastMessageAt - a.lastMessageAt);
          });
          if (isMarketFirebaseReady()) {
            void saveMarketInquiryToFirestore(res.message);
          }
          sentCount += 1;
        } catch {
          // Continue sending remaining seller orders
        }
      }

      if (sentCount > 0) {
        const cleared = clearMarketCart();
        setCartItems(cleared);
        setCartOpen(false);
        setInboxOpen(true);
        showNotice(`Order sent to ${sentCount} seller${sentCount > 1 ? 's' : ''} in Messages!`);
      } else {
        setErrorBanner('Could not submit your cart order right now. Try messaging the seller directly.');
      }
    } finally {
      setCheckingOut(false);
    }
  };

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (scope === 'mine' && p.sellerId !== user.id) return false;
      if (selectedCategory !== 'All') {
        const catLower = p.category.toLowerCase();
        const selLower = selectedCategory.toLowerCase();
        const matchesCat =
          catLower === selLower ||
          (selLower.includes('phone') && (catLower.includes('phone') || p.title.toLowerCase().includes('phone'))) ||
          (selLower.includes('headphone') && (catLower.includes('headphone') || catLower.includes('audio') || p.title.toLowerCase().includes('headphone'))) ||
          (selLower.includes('clip') && (catLower.includes('clip') || p.title.toLowerCase().includes('clip'))) ||
          (selLower.includes('speaker') && (catLower.includes('speaker') || p.title.toLowerCase().includes('speaker')));
        if (!matchesCat) return false;
      }
      if (!q) return true;
      const tokens = q.split(/\s+/).filter(Boolean);
      const haystack = `${p.title} ${p.description} ${p.location} ${p.category} ${p.sellerName}`.toLowerCase();
      return tokens.every((tk) => haystack.includes(tk));
    });
  }, [products, scope, selectedCategory, searchQuery, user.id]);

  const activeThread = useMemo(
    () => threads.find((t) => t.id === activeThreadId) || threads[0] || null,
    [threads, activeThreadId]
  );

  const featuredSlide = products.length > 0 ? products[slideIdx % products.length] : null;

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const remaining = Math.max(0, 6 - images.length);
    if (remaining === 0) {
      setFormError('Maximum 6 photos per product.');
      e.target.value = '';
      return;
    }
    setUploadingPhoto(true);
    setFormError('');
    try {
      const uploadedUrls: string[] = [];
      for (const file of files.slice(0, remaining)) {
        if (!file.type.startsWith('image/')) continue;
        try {
          const url = await uploadFileToCloudinary(file, 'image', runtimeConfig);
          uploadedUrls.push(url);
        } catch {
          // Safe fallback so posting still succeeds if Cloudinary is temporarily unreachable
          const fallbackDataUrl = await compressImageFallback(file);
          uploadedUrls.push(fallbackDataUrl);
        }
      }
      if (uploadedUrls.length === 0) {
        setFormError('Please select valid image files (JPG, PNG, or WEBP).');
      } else {
        setImages((prev) => [...prev, ...uploadedUrls].slice(0, 6));
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to upload product photo.');
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  const handleAddImageUrl = () => {
    const raw = imageUrlInput.trim();
    if (!raw) return;
    if (images.length >= 6) {
      setFormError('Maximum 6 photos per product.');
      return;
    }
    if (!/^https?:\/\/\S+/i.test(raw)) {
      setFormError('Paste a valid image link starting with https:// or http://.');
      return;
    }
    if (images.includes(raw)) {
      setImageUrlInput('');
      return;
    }
    setFormError('');
    setImages((prev) => [...prev, raw].slice(0, 6));
    setImageUrlInput('');
  };

  const handlePublishProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    const numericPrice = Number(price);
    if (!title.trim() || !description.trim() || !location.trim()) {
      setFormError('Enter product name, description, and location.');
      return;
    }
    if (!Number.isFinite(numericPrice) || numericPrice < 0) {
      setFormError('Enter a valid product price.');
      return;
    }
    if (images.length === 0) {
      setFormError('Upload at least one picture of your product.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch<{ product: MarketProduct }>('/api/market/products', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          category,
          description: description.trim(),
          location: location.trim(),
          price: numericPrice,
          currency,
          images,
          contactNote: contactNote.trim() || undefined,
        }),
      });
      const nextList = mergeProducts([res.product], products);
      setProducts(nextList);
      saveCachedMarketProducts(nextList);
      if (isMarketFirebaseReady()) {
        void saveMarketProductToFirestore(res.product).catch(() => {});
      }
      setTitle('');
      setDescription('');
      setPrice('');
      setContactNote('');
      setImages([]);
      setImageUrlInput('');
      setSellOpen(false);
      showNotice('Product published successfully!');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to post product.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleStatus = async (product: MarketProduct) => {
    const nextStatus: 'available' | 'sold' = product.status === 'sold' ? 'available' : 'sold';
    try {
      const res = await apiFetch<{ product: MarketProduct }>(
        `/api/market/products/${encodeURIComponent(product.id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ status: nextStatus }),
        }
      );
      const nextList = products.map((p) => (p.id === product.id ? res.product : p));
      setProducts(nextList);
      saveCachedMarketProducts(nextList);
      if (activeProduct?.id === product.id) setActiveProduct(res.product);
      if (isMarketFirebaseReady()) {
        void updateMarketProductInFirestore(product.id, { status: nextStatus });
      }
      showNotice(nextStatus === 'sold' ? 'Listing marked as sold.' : 'Listing is available again.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to update listing.');
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    try {
      await apiFetch(`/api/market/products/${encodeURIComponent(productId)}`, {
        method: 'DELETE',
      });
      const nextList = products.filter((p) => p.id !== productId);
      setProducts(nextList);
      saveCachedMarketProducts(nextList);
      if (activeProduct?.id === productId) setActiveProduct(null);
      if (isMarketFirebaseReady()) {
        void deleteMarketProductFromFirestore(productId);
      }
      showNotice('Listing removed.');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to delete listing.');
    }
  };

  const handleSendInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeProduct || !askText.trim()) return;
    setSendingAsk(true);
    setAskError('');
    try {
      const res = await apiFetch<{
        thread: MarketInquiryThread;
        message: MarketInquiryThread['messages'][number];
      }>(`/api/market/products/${encodeURIComponent(activeProduct.id)}/inquiries`, {
        method: 'POST',
        body: JSON.stringify({ text: askText.trim() }),
      });
      setThreads((prev) => {
        const others = prev.filter((t) => t.id !== res.thread.id);
        return [res.thread, ...others].sort((a, b) => b.lastMessageAt - a.lastMessageAt);
      });
      if (isMarketFirebaseReady()) {
        void saveMarketInquiryToFirestore(res.message);
      }
      setAskText('');
      setActiveThreadId(res.thread.id);
      setActiveProduct(null);
      setInboxOpen(true);
      showNotice('Message sent to seller.');
    } catch (err) {
      setAskError(err instanceof Error ? err.message : 'Unable to send your message.');
    } finally {
      setSendingAsk(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !replyText.trim()) return;
    setSendingReply(true);
    try {
      const res = await apiFetch<{
        thread: MarketInquiryThread;
        message: MarketInquiryThread['messages'][number];
      }>(`/api/market/inquiries/${encodeURIComponent(activeThread.id)}/reply`, {
        method: 'POST',
        body: JSON.stringify({ text: replyText.trim() }),
      });
      setThreads((prev) =>
        [res.thread, ...prev.filter((t) => t.id !== res.thread.id)].sort(
          (a, b) => b.lastMessageAt - a.lastMessageAt
        )
      );
      if (isMarketFirebaseReady()) {
        void saveMarketInquiryToFirestore(res.message);
      }
      setReplyText('');
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      setSendingReply(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#050806] pb-28">
      <header className="sticky top-0 z-30 border-b border-[#FF7A00]/25 bg-[#050806]/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <PkBrandLogo
              className="animate-ring-beat h-9 w-9 rounded-xl border-2 border-[#00FF66] shadow-lg shadow-[#00FF66]/20"
              svgClassName="h-7 w-7"
            />
            <div className="min-w-0">
              <h1 className="font-display truncate text-base font-extrabold text-white sm:text-lg">
                <span className="text-[#00FF66]">P</span>K Al<span className="text-[#00FF66]">l</span>
                {brandLabel ? (
                  <>
                    {' '}· <span className="text-[#FF7A00]">{brandLabel}</span>
                  </>
                ) : null}
              </h1>
              <p className="truncate text-[11px] text-neutral-400">
                Online Shopping Mall · Computer Clips, Phones, Audio &amp; More
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {/* Beating Orange Shopping Cart Button */}
            <button
              type="button"
              onClick={() => setCartOpen(true)}
              aria-label={`Open shopping cart (${cartCount} items)`}
              className="animate-cart-beat relative inline-flex items-center gap-1.5 rounded-xl border border-[#FFB366]/60 bg-[#FF7A00] px-3 py-1.5 text-xs font-extrabold text-white shadow-lg shadow-[#FF7A00]/35 hover:bg-[#FF8C1A]"
            >
              <ShoppingCart size={16} weight="fill" />
              <span className="hidden sm:inline">Cart</span>
              <span className="font-mono-tabular flex h-4 min-w-[16px] items-center justify-center rounded-full bg-white px-1 text-[10px] font-black text-[#FF7A00]">
                {cartCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setFormError('');
                setSellOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-3 py-1.5 text-xs font-extrabold text-[#050806] hover:bg-[#00E676]"
            >
              <Plus size={14} weight="bold" />
              <span>Sell</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileShowChat(false);
                setInboxOpen(true);
              }}
              aria-label={`Open chat messages (${threads.length})`}
              className="relative inline-flex items-center gap-1.5 rounded-xl border border-[#00FF66]/60 bg-[#00FF66]/15 px-3 py-1.5 text-xs font-extrabold text-[#00FF66] shadow-md shadow-[#00FF66]/15 hover:bg-[#00FF66]/25"
            >
              <ChatCircleDots size={17} weight="fill" />
              <span>Chat</span>
              {threads.length > 0 ? (
                <span className="font-mono-tabular flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#00FF66] px-1 text-[10px] font-black text-[#050806]">
                  {threads.length}
                </span>
              ) : null}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              aria-label="Go Home"
              className="flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#0B110D] px-2.5 py-1.5 text-xs font-bold text-white hover:border-[#00FF66]/40"
            >
              <House size={15} weight="duotone" className="text-[#00FF66]" />
            </button>
          </div>
        </div>

        {/* Kikku-style Search Bar */}
        <div className="mx-auto max-w-6xl space-y-2 px-4 pb-2.5 sm:px-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <MagnifyingGlass
                size={16}
                weight="bold"
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[#FF7A00]"
              />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search computer clips, mobile phone, headphone, Bluetooth speaker..."
                className="w-full rounded-2xl border border-[#FF7A00]/40 bg-[#0B110D] py-2.5 pl-10 pr-9 text-xs text-white placeholder:text-neutral-400 outline-none focus:border-[#FF7A00]"
              />
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-neutral-400 hover:bg-white/10 hover:text-white"
                >
                  <X size={13} weight="bold" />
                </button>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-1 rounded-xl border border-white/10 bg-[#0B110D] p-1">
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  scope === 'all' ? 'bg-[#FF7A00] text-white' : 'text-neutral-300 hover:text-white'
                }`}
              >
                All Mall ({products.length})
              </button>
              <button
                type="button"
                onClick={() => setScope('mine')}
                className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                  scope === 'mine' ? 'bg-[#00FF66] text-[#050806]' : 'text-neutral-300 hover:text-white'
                }`}
              >
                My Shop
              </button>
            </div>
          </div>

          {/* Quick-Search Trending Product Chips */}
          <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
            <span className="shrink-0 text-[10px] font-bold uppercase tracking-wider text-[#FF7A00]">
              Hot:
            </span>
            {QUICK_SEARCH_TERMS.map((term) => {
              const isActive = searchQuery.trim().toLowerCase() === term.toLowerCase();
              return (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    setSelectedCategory('All');
                    setSearchQuery(isActive ? '' : term);
                  }}
                  className={`shrink-0 whitespace-nowrap rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                    isActive
                      ? 'border-[#FF7A00] bg-[#FF7A00]/20 text-[#FFB366]'
                      : 'border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#FF7A00]/50 hover:text-white'
                  }`}
                >
                  {term}
                </button>
              );
            })}
          </div>
        </div>

        {/* Kikku-style Category Rail with Icons */}
        <div className="no-scrollbar mx-auto flex max-w-6xl items-center gap-1.5 overflow-x-auto px-4 pb-2.5 sm:px-6">
          {MARKET_CATEGORIES.map(({ id, label, Icon }) => {
            const active = selectedCategory === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSelectedCategory(id)}
                className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-[#FF7A00] text-white shadow shadow-[#FF7A00]/30'
                    : 'border border-white/10 bg-[#0B110D] text-neutral-300 hover:border-[#FF7A00]/45 hover:text-white'
                }`}
              >
                <Icon size={14} weight={active ? 'fill' : 'duotone'} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-5 px-4 pt-5 sm:px-6">
        {notice ? (
          <div className="flex items-center gap-2 rounded-2xl border border-[#00FF66]/45 bg-[#00FF66]/12 px-4 py-3 text-xs font-semibold text-[#00FF66]">
            <CheckCircle size={17} weight="fill" className="shrink-0" />
            <span>{notice}</span>
          </div>
        ) : null}

        {errorBanner ? (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
            {errorBanner}
          </div>
        ) : null}

        {/* Featured Mall Slideshow Banner (When Products Exist) */}
        {featuredSlide && scope === 'all' && !searchQuery && selectedCategory === 'All' ? (
          <section className="relative overflow-hidden rounded-3xl border border-[#FF7A00]/35 bg-gradient-to-r from-[#1A0E04] via-[#0B110D] to-[#07150D] shadow-xl">
            <div className="grid items-center gap-4 p-4 sm:grid-cols-12 sm:p-6">
              <div className="space-y-2.5 sm:col-span-7">
                <div className="flex flex-wrap items-center gap-2">
                  {brandLabel ? (
                    <span className="rounded-lg bg-[#FF7A00] px-2.5 py-0.5 text-[10px] font-black uppercase tracking-wider text-white">
                      {brandLabel} Featured
                    </span>
                  ) : null}
                  <span className="text-[11px] font-semibold text-[#00FF66]">
                    {featuredSlide.category}
                  </span>
                </div>
                <h2 className="font-display text-lg font-extrabold text-white sm:text-2xl">
                  {featuredSlide.title}
                </h2>
                <p className="line-clamp-2 text-xs leading-relaxed text-neutral-300">
                  {featuredSlide.description}
                </p>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="font-mono-tabular text-lg font-black text-[#FF7A00]">
                    {formatPrice(featuredSlide.price, featuredSlide.currency)}
                  </span>
                  <span className="inline-flex items-center gap-1 text-neutral-300">
                    <MapPin size={13} weight="fill" className="text-[#00FF66]" />
                    {featuredSlide.location}
                  </span>
                  <span className="text-neutral-300">
                    Seller:{' '}
                    <UserNameWithBadge
                      name={featuredSlide.sellerName}
                      isVerified={featuredSlide.sellerVerified}
                      badgeSize={13}
                      className="font-semibold text-white"
                    />
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleAddToCart(featuredSlide)}
                    disabled={featuredSlide.status === 'sold'}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#FF7A00] px-4 py-2 text-xs font-extrabold text-white hover:bg-[#FF8C1A] disabled:opacity-50"
                  >
                    <ShoppingCart size={15} weight="fill" />
                    <span>{featuredSlide.status === 'sold' ? 'Sold Out' : 'Add to Cart'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setActiveProduct(featuredSlide);
                      setGalleryIndex(0);
                      setAskText('');
                      setAskError('');
                    }}
                    className="rounded-xl border border-white/20 bg-black/40 px-4 py-2 text-xs font-bold text-white hover:border-[#00FF66]"
                  >
                    View Details
                  </button>
                </div>
              </div>

              <div className="relative aspect-[4/3] overflow-hidden rounded-2xl border border-white/10 bg-black sm:col-span-5">
                <img
                  src={featuredSlide.images[0]}
                  alt={featuredSlide.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
                {products.length > 1 ? (
                  <>
                    <button
                      type="button"
                      onClick={() =>
                        setSlideIdx((prev) => (prev - 1 + products.length) % products.length)
                      }
                      aria-label="Previous product"
                      className="absolute left-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/70 text-white hover:bg-[#FF7A00]"
                    >
                      <CaretLeft size={15} weight="bold" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setSlideIdx((prev) => (prev + 1) % products.length)}
                      aria-label="Next product"
                      className="absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/70 text-white hover:bg-[#FF7A00]"
                    >
                      <CaretRight size={15} weight="bold" />
                    </button>
                    <div className="absolute bottom-2 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full bg-black/65 px-2 py-1">
                      {products.slice(0, 10).map((p, idx) => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setSlideIdx(idx)}
                          aria-label={`Slide ${idx + 1}`}
                          className={`h-1.5 rounded-full transition-all ${
                            idx === slideIdx % products.length
                              ? 'w-5 bg-[#FF7A00]'
                              : 'w-1.5 bg-white/40'
                          }`}
                        />
                      ))}
                    </div>
                  </>
                ) : null}
              </div>
            </div>
          </section>
        ) : null}

        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-64 animate-pulse rounded-2xl border border-white/10 bg-[#0B110D]"
              />
            ))}
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 rounded-3xl border border-dashed border-[#FF7A00]/30 bg-[#0B110D] px-6 py-14 text-center">
            <ShoppingBag size={36} weight="duotone" className="text-[#FF7A00]" />
            <h2 className="font-display text-base font-bold text-white">
              {scope === 'mine'
                ? 'You have not posted any products yet'
                : searchQuery
                  ? `No products matching "${searchQuery}"`
                  : brandLabel
                    ? `${brandLabel} is ready for your products`
                    : 'Ready for your products'}
            </h2>
            <p className="max-w-sm text-xs text-neutral-400">
              Post computer clips, mobile phones, headphones, Bluetooth speakers, or any product. Listings appear right away for shoppers to browse and order.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              {searchQuery ? (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="rounded-xl border border-white/15 bg-[#050806] px-4 py-2 text-xs font-bold text-white"
                >
                  Clear Search
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => setSellOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-extrabold text-[#050806] hover:bg-[#00E676]"
              >
                <Plus size={14} weight="bold" />
                Post Product Now
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
            {filteredProducts.map((item) => {
              const isMine = item.sellerId === user.id || Boolean(user.isAdmin);
              const addedFlash = justAddedId === item.id;
              return (
                <article
                  key={item.id}
                  className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-white/10 bg-[#0B110D] transition-colors hover:border-[#FF7A00]/55"
                >
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveProduct(item);
                        setGalleryIndex(0);
                        setAskText('');
                        setAskError('');
                      }}
                      className="relative block aspect-square w-full overflow-hidden bg-black text-left"
                    >
                      <img
                        src={item.images[0]}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <span className="absolute left-2 top-2 max-w-[80%] truncate rounded-lg bg-black/75 px-2 py-0.5 text-[10px] font-semibold text-[#FFB366]">
                        {item.category}
                      </span>
                      {item.images.length > 1 ? (
                        <span className="absolute right-2 top-2 rounded-lg bg-black/75 px-1.5 py-0.5 text-[9px] font-semibold text-white">
                          {item.images.length} pics
                        </span>
                      ) : null}
                      {item.status === 'sold' ? (
                        <span className="absolute bottom-2 left-2 rounded-lg bg-rose-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                          SOLD
                        </span>
                      ) : null}
                    </button>

                    <div className="space-y-1.5 p-3">
                      <h2 className="font-display line-clamp-2 text-xs font-bold leading-snug text-white sm:text-sm">
                        {item.title}
                      </h2>
                      <p className="font-mono-tabular text-sm font-black text-[#FF7A00] sm:text-base">
                        {formatPrice(item.price, item.currency)}
                      </p>
                      <div className="flex items-center gap-1 truncate text-[10px] text-neutral-400">
                        <MapPin size={11} weight="fill" className="shrink-0 text-[#00FF66]" />
                        <span className="truncate">{item.location}</span>
                      </div>
                      <div className="truncate text-[10px] text-neutral-400">
                        <UserNameWithBadge
                          name={item.sellerName}
                          isVerified={item.sellerVerified}
                          badgeSize={12}
                          className="font-medium text-neutral-200"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-white/10 p-2.5">
                    <button
                      type="button"
                      disabled={item.status === 'sold'}
                      onClick={() => handleAddToCart(item)}
                      className={`inline-flex w-full items-center justify-center gap-1.5 rounded-xl px-2.5 py-2 text-[11px] font-extrabold transition-colors disabled:opacity-45 ${
                        addedFlash
                          ? 'bg-[#00FF66] text-[#050806]'
                          : 'bg-[#FF7A00] text-white hover:bg-[#FF8C1A]'
                      }`}
                    >
                      {addedFlash ? (
                        <>
                          <Check size={13} weight="bold" />
                          <span>Added to Cart</span>
                        </>
                      ) : (
                        <>
                          <ShoppingCart size={13} weight="fill" />
                          <span>{item.status === 'sold' ? 'Sold Out' : 'Add to Cart'}</span>
                        </>
                      )}
                    </button>

                    {isMine ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void handleToggleStatus(item)}
                          className="flex-1 rounded-xl border border-[#00FF66]/40 bg-[#00FF66]/10 px-2 py-1.5 text-[10px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20"
                        >
                          {item.status === 'sold' ? 'Available' : 'Mark Sold'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setMobileShowChat(false);
                            setInboxOpen(true);
                          }}
                          aria-label="Open seller chat messages"
                          className="flex h-7 w-7 items-center justify-center rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/12 text-[#00FF66] hover:bg-[#00FF66]/25"
                        >
                          <ChatCircleDots size={14} weight="fill" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteProduct(item.id)}
                          aria-label={`Delete ${item.title}`}
                          className="flex h-7 w-7 items-center justify-center rounded-xl border border-rose-500/35 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
                        >
                          <Trash size={13} weight="bold" />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setActiveProduct(item);
                          setGalleryIndex(0);
                          setAskText('');
                          setAskError('');
                        }}
                        className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[#00FF66]/55 bg-[#00FF66]/15 px-2.5 py-1.5 text-[11px] font-bold text-[#00FF66] hover:bg-[#00FF66]/25"
                      >
                        <ChatCircleDots size={14} weight="fill" />
                        Chat Seller
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </main>

      {/* Floating Orange Beating Shopping Cart Button (bottom-right above bottom nav) */}
      <button
        type="button"
        onClick={() => setCartOpen(true)}
        aria-label={`Shopping cart (${cartCount} items)`}
        className="animate-cart-beat fixed bottom-20 right-4 z-40 flex h-13 w-13 items-center justify-center rounded-full border-2 border-[#FFD2A6] bg-[#FF7A00] text-white shadow-2xl shadow-[#FF7A00]/50 hover:bg-[#FF8C1A]"
      >
        <ShoppingCart size={24} weight="fill" />
        <span className="font-mono-tabular absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full border border-[#FF7A00] bg-white px-1 text-[10px] font-black text-[#FF7A00]">
          {cartCount}
        </span>
      </button>

      {/* Shopping Cart Modal */}
      {cartOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-3xl border border-[#FF7A00]/45 bg-[#0B110D] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <h2 className="flex items-center gap-2 font-display text-base font-extrabold text-white">
                <span className="animate-cart-beat flex h-8 w-8 items-center justify-center rounded-xl bg-[#FF7A00] text-white">
                  <ShoppingCart size={16} weight="fill" />
                </span>
                <span>My Cart ({cartCount})</span>
              </h2>
              <button
                type="button"
                onClick={() => setCartOpen(false)}
                className="rounded-lg p-1 text-neutral-400 hover:text-white"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            {cartItems.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-3 p-10 text-center">
                <ShoppingCart size={40} weight="duotone" className="text-[#FF7A00]" />
                <p className="text-sm font-bold text-white">Your shopping cart is empty</p>
                <p className="text-xs text-neutral-400">
                  Browse computer clips, mobile phones, headphones, Bluetooth speakers, and tap &ldquo;Add to Cart&rdquo;.
                </p>
              </div>
            ) : (
              <>
                <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
                  {cartItems.map(({ product, quantity }) => (
                    <div
                      key={product.id}
                      className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#050806] p-2.5"
                    >
                      <img
                        src={product.images[0]}
                        alt={product.title}
                        referrerPolicy="no-referrer"
                        className="h-16 w-16 shrink-0 rounded-xl object-cover bg-black"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-bold text-white">{product.title}</p>
                        <p className="truncate text-[10px] text-neutral-400">
                          <UserNameWithBadge
                            name={product.sellerName}
                            isVerified={product.sellerVerified}
                            badgeSize={11}
                          />
                        </p>
                        <p className="font-mono-tabular mt-0.5 text-xs font-black text-[#FF7A00]">
                          {formatPrice(product.price * quantity, product.currency)}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1.5">
                        <div className="flex items-center gap-1 rounded-lg border border-white/15 bg-[#0B110D] p-0.5">
                          <button
                            type="button"
                            onClick={() => setCartItems(updateCartQuantity(product.id, quantity - 1))}
                            aria-label="Decrease quantity"
                            className="flex h-6 w-6 items-center justify-center rounded text-neutral-300 hover:bg-white/10"
                          >
                            <Minus size={11} weight="bold" />
                          </button>
                          <span className="font-mono-tabular w-5 text-center text-xs font-bold text-white">
                            {quantity}
                          </span>
                          <button
                            type="button"
                            onClick={() => setCartItems(updateCartQuantity(product.id, quantity + 1))}
                            aria-label="Increase quantity"
                            className="flex h-6 w-6 items-center justify-center rounded text-neutral-300 hover:bg-white/10"
                          >
                            <Plus size={11} weight="bold" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => setCartItems(removeProductFromCart(product.id))}
                          className="text-[10px] font-semibold text-rose-400 hover:underline"
                        >
                          Remove
                        </button>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="space-y-3 border-t border-white/10 bg-[#050806]/90 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-neutral-400">Estimated Total:</span>
                    <div className="flex flex-wrap items-center gap-2">
                      {cartTotals.map((t) => (
                        <span
                          key={t.currency}
                          className="font-mono-tabular text-base font-black text-[#FF7A00]"
                        >
                          {formatPrice(t.total, t.currency)}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setCartItems(clearMarketCart())}
                      className="rounded-xl border border-white/15 px-3 py-2.5 text-xs font-semibold text-neutral-300 hover:text-white"
                    >
                      Clear
                    </button>
                    <button
                      type="button"
                      disabled={checkingOut}
                      onClick={() => void handleCheckoutCart()}
                      className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-[#FF7A00] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#FF8C1A] disabled:opacity-50"
                    >
                      <PaperPlaneTilt size={15} weight="fill" />
                      {checkingOut ? 'Sending Order...' : 'Order Now via Seller Chat'}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      ) : null}

      {/* Sell Product Modal */}
      {sellOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <form
            onSubmit={(e) => void handlePublishProduct(e)}
            className="max-h-[92vh] w-full max-w-lg space-y-4 overflow-y-auto rounded-3xl border border-[#00FF66]/35 bg-[#0B110D] p-5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
                <Tag size={18} weight="duotone" className="text-[#FF7A00]" />
                <span>{brandLabel ? `Post Product to ${brandLabel}` : 'Post New Product'}</span>
              </h2>
              <button
                type="button"
                onClick={() => setSellOpen(false)}
                className="rounded-lg p-1 text-neutral-400 hover:text-white"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-white">
                  Product Pictures ({images.length}/6)
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-[#00FF66]/45 bg-[#00FF66]/10 px-3 py-1.5 text-[11px] font-bold text-[#00FF66] hover:bg-[#00FF66]/20">
                  <Camera size={14} weight="bold" />
                  <span>{uploadingPhoto ? 'Uploading...' : 'Add Photos'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    multiple
                    disabled={uploadingPhoto || images.length >= 6}
                    onChange={(e) => void handlePhotoUpload(e)}
                    className="hidden"
                  />
                </label>
              </div>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <LinkSimple
                    size={14}
                    weight="bold"
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#00FF66]"
                  />
                  <input
                    type="text"
                    value={imageUrlInput}
                    onChange={(e) => setImageUrlInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleAddImageUrl();
                      }
                    }}
                    disabled={images.length >= 6}
                    placeholder="Or paste image URL (https://...)"
                    className="w-full rounded-xl border border-white/15 bg-[#050806] py-2 pl-8 pr-3 text-xs text-white outline-none focus:border-[#00FF66] disabled:opacity-50"
                  />
                </div>
                <button
                  type="button"
                  onClick={handleAddImageUrl}
                  disabled={images.length >= 6 || !imageUrlInput.trim()}
                  className="shrink-0 rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/15 px-3 py-2 text-xs font-bold text-[#00FF66] hover:bg-[#00FF66]/25 disabled:opacity-45"
                >
                  Add URL
                </button>
              </div>
              {images.length > 0 ? (
                <div className="grid grid-cols-3 gap-2">
                  {images.map((url, idx) => (
                    <div
                      key={`${url.slice(0, 32)}-${idx}`}
                      className="relative aspect-square overflow-hidden rounded-xl border border-white/15 bg-black"
                    >
                      <img
                        src={url}
                        alt={`Product preview ${idx + 1}`}
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() => setImages((prev) => prev.filter((_, i) => i !== idx))}
                        aria-label="Remove photo"
                        className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/80 text-white hover:bg-rose-600"
                      >
                        <X size={12} weight="bold" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-white/15 bg-[#050806] px-3 py-4 text-center text-[11px] text-neutral-400">
                  Add clear photos of your product (up to 6 images).
                </p>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-medium text-neutral-300">Product Name</label>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="e.g. Wireless Bluetooth Speaker, Computer Clips, iPhone 15..."
                  className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-300">Category</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                >
                  {MARKET_CATEGORIES.filter((c) => c.id !== 'All').map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-300">Location</label>
                <input
                  type="text"
                  required
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder="e.g. Kigali, Remera"
                  className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-300">Price / Cost</label>
                <input
                  type="number"
                  required
                  min="0"
                  step="any"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  placeholder="e.g. 25000"
                  className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-neutral-300">Currency</label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                >
                  {CURRENCIES.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300">Description</label>
              <textarea
                rows={3}
                required
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe condition, specs, color, warranty, delivery options..."
                className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-neutral-300">
                Delivery / pickup note (optional)
              </label>
              <input
                type="text"
                value={contactNote}
                onChange={(e) => setContactNote(e.target.value)}
                placeholder="e.g. Free delivery in Kigali or pickup 9AM–6PM"
                className="mt-1 w-full rounded-xl border border-white/15 bg-[#050806] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
              />
            </div>

            {formError ? (
              <p className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-300">
                {formError}
              </p>
            ) : null}

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setSellOpen(false)}
                className="rounded-xl border border-white/15 px-4 py-2 text-xs font-semibold text-neutral-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || uploadingPhoto}
                className="rounded-xl bg-[#00FF66] px-5 py-2 text-xs font-extrabold text-[#050806] hover:bg-[#00E676] disabled:opacity-50"
              >
                {submitting ? 'Saving...' : 'Publish Product'}
              </button>
            </div>
          </form>
        </div>
      ) : null}

      {/* Product Detail & Ask Seller Modal */}
      {activeProduct ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-[#FF7A00]/35 bg-[#0B110D] shadow-2xl">
            <div className="relative aspect-video w-full overflow-hidden bg-black">
              <img
                src={activeProduct.images[galleryIndex] || activeProduct.images[0]}
                alt={activeProduct.title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-contain bg-black"
              />
              <button
                type="button"
                onClick={() => setActiveProduct(null)}
                className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-black/75 text-white hover:bg-[#FF7A00]"
              >
                <X size={16} weight="bold" />
              </button>
              {activeProduct.images.length > 1 ? (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setGalleryIndex(
                        (prev) => (prev - 1 + activeProduct.images.length) % activeProduct.images.length
                      )
                    }
                    className="absolute left-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/75 text-white"
                  >
                    <CaretLeft size={16} weight="bold" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setGalleryIndex((prev) => (prev + 1) % activeProduct.images.length)
                    }
                    className="absolute right-3 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full bg-black/75 text-white"
                  >
                    <CaretRight size={16} weight="bold" />
                  </button>
                </>
              ) : null}
            </div>

            <div className="space-y-4 p-5">
              {activeProduct.images.length > 1 ? (
                <div className="no-scrollbar flex gap-2 overflow-x-auto">
                  {activeProduct.images.map((img, i) => (
                    <button
                      key={`${img.slice(0, 32)}-${i}`}
                      type="button"
                      onClick={() => setGalleryIndex(i)}
                      className={`h-14 w-14 shrink-0 overflow-hidden rounded-lg border-2 ${
                        i === galleryIndex ? 'border-[#FF7A00]' : 'border-white/10'
                      }`}
                    >
                      <img src={img} alt="" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              ) : null}

              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold text-[#FF7A00]">
                    {activeProduct.category}
                  </span>
                  <h2 className="font-display text-lg font-extrabold text-white">
                    {activeProduct.title}
                  </h2>
                </div>
                <span className="font-mono-tabular text-lg font-black text-[#FF7A00]">
                  {formatPrice(activeProduct.price, activeProduct.currency)}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs text-neutral-300">
                <span className="inline-flex items-center gap-1">
                  <MapPin size={14} weight="fill" className="text-[#00FF66]" />
                  {activeProduct.location}
                </span>
                <span>
                  Seller:{' '}
                  <UserNameWithBadge
                    name={activeProduct.sellerName}
                    isVerified={activeProduct.sellerVerified}
                    badgeSize={13}
                    className="font-semibold text-white"
                  />
                </span>
                {activeProduct.status === 'sold' ? (
                  <span className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                    SOLD
                  </span>
                ) : null}
              </div>

              <p className="whitespace-pre-line text-xs leading-relaxed text-neutral-300">
                {activeProduct.description}
              </p>

              {activeProduct.contactNote ? (
                <p className="rounded-xl border border-white/10 bg-[#050806] px-3 py-2 text-xs text-neutral-300">
                  {activeProduct.contactNote}
                </p>
              ) : null}

              <button
                type="button"
                disabled={activeProduct.status === 'sold'}
                onClick={() => handleAddToCart(activeProduct)}
                className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[#FF7A00] px-4 py-2.5 text-xs font-extrabold text-white hover:bg-[#FF8C1A] disabled:opacity-50"
              >
                <ShoppingCart size={16} weight="fill" />
                {activeProduct.status === 'sold' ? 'Sold Out' : 'Add to Shopping Cart'}
              </button>

              {activeProduct.sellerId === user.id || user.isAdmin ? (
                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => void handleToggleStatus(activeProduct)}
                    className="rounded-xl border border-[#00FF66]/45 bg-[#00FF66]/10 px-4 py-2 text-xs font-bold text-[#00FF66]"
                  >
                    {activeProduct.status === 'sold' ? 'Mark Available' : 'Mark Sold'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteProduct(activeProduct.id)}
                    className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-2 text-xs font-bold text-rose-300"
                  >
                    Delete Listing
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={(e) => void handleSendInquiry(e)}
                  className="space-y-2.5 rounded-2xl border border-[#00FF66]/25 bg-[#050806] p-3.5"
                >
                  <label className="block text-xs font-bold text-white">
                    Ask{' '}
                    <UserNameWithBadge
                      name={activeProduct.sellerName}
                      isVerified={activeProduct.sellerVerified}
                      badgeSize={12}
                    />{' '}
                    about this product
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={askText}
                      onChange={(e) => setAskText(e.target.value)}
                      placeholder="Is this still available? Can we discuss price or delivery?"
                      className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0B110D] px-3 py-2 text-xs text-white outline-none focus:border-[#00FF66]"
                    />
                    <button
                      type="submit"
                      disabled={sendingAsk || !askText.trim()}
                      className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#00FF66] px-4 py-2 text-xs font-extrabold text-[#050806] hover:bg-[#00E676] disabled:opacity-50"
                    >
                      <PaperPlaneTilt size={14} weight="fill" />
                      {sendingAsk ? 'Sending...' : 'Send'}
                    </button>
                  </div>
                  {askError ? <p className="text-[11px] text-rose-300">{askError}</p> : null}
                </form>
              )}
            </div>
          </div>
        </div>
      ) : null}

      {/* Direct Buyer-Seller Messages Modal */}
      {inboxOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm">
          <div className="flex h-[82vh] max-h-[640px] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-[#00FF66]/35 bg-[#0B110D] shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 px-5 py-3.5">
              <div className="flex items-center gap-2">
                {mobileShowChat && threads.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setMobileShowChat(false)}
                    aria-label="Back to conversations"
                    className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/15 bg-[#050806] text-[#00FF66] md:hidden"
                  >
                    <ArrowLeft size={16} weight="bold" />
                  </button>
                ) : null}
                <h2 className="flex items-center gap-2 font-display text-base font-bold text-white">
                  <ChatCircleDots size={20} weight="fill" className="text-[#00FF66]" />
                  <span>{brandLabel ? `${brandLabel} Chat` : 'Seller Chat'}</span>
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setInboxOpen(false)}
                aria-label="Close chat"
                className="rounded-lg p-1 text-neutral-400 hover:text-white"
              >
                <X size={18} weight="bold" />
              </button>
            </div>

            {threads.length === 0 ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2.5 p-6 text-center text-xs text-neutral-400">
                <div className="flex h-14 w-14 items-center justify-center rounded-full border border-[#00FF66]/40 bg-[#00FF66]/10 text-[#00FF66]">
                  <ChatCircleDots size={30} weight="fill" />
                </div>
                <p className="font-semibold text-white">No chats yet</p>
                <p>Tap &ldquo;Chat Seller&rdquo; on any product or order from your Cart to start chatting.</p>
              </div>
            ) : (
              <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-12">
                <div
                  className={`${
                    mobileShowChat ? 'hidden md:block' : 'block'
                  } space-y-1.5 overflow-y-auto border-b border-white/10 p-2.5 md:col-span-4 md:border-b-0 md:border-r`}
                >
                  {threads.map((t) => {
                    const otherName = t.sellerId === user.id ? t.buyerName : t.sellerName;
                    const active = activeThread?.id === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => {
                          setActiveThreadId(t.id);
                          setMobileShowChat(true);
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-xl p-2.5 text-left transition-colors ${
                          active
                            ? 'border border-[#00FF66]/55 bg-[#00FF66]/12'
                            : 'border border-white/5 bg-[#050806]/60 hover:border-[#00FF66]/30 hover:bg-white/5'
                        }`}
                      >
                        <div className="relative shrink-0">
                          {t.productImage ? (
                            <img
                              src={t.productImage}
                              alt=""
                              className="h-11 w-11 rounded-xl object-cover bg-black"
                            />
                          ) : (
                            <UserAvatar name={otherName} sizeClass="h-11 w-11" textClass="text-sm" />
                          )}
                          <span className="absolute -bottom-1 -right-1 flex h-5 w-5 items-center justify-center rounded-full border border-[#0B110D] bg-[#00FF66] text-[#050806]">
                            <ChatCircleDots size={11} weight="fill" />
                          </span>
                        </div>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-white">{t.productTitle}</p>
                          <p className="truncate text-[11px] font-semibold text-[#00FF66]">
                            <UserNameWithBadge name={otherName} badgeSize={11} />
                          </p>
                          <p className="truncate text-[10px] text-neutral-400">{t.lastMessage}</p>
                        </div>
                      </button>
                    );
                  })}
                </div>

                <div
                  className={`${
                    mobileShowChat ? 'flex' : 'hidden md:flex'
                  } min-h-0 flex-col md:col-span-8`}
                >
                  {activeThread ? (
                    <>
                      <div className="flex items-center gap-3 border-b border-white/10 bg-[#050806]/50 px-4 py-2.5">
                        <UserAvatar
                          name={activeThread.sellerId === user.id ? activeThread.buyerName : activeThread.sellerName}
                          sizeClass="h-9 w-9 shrink-0"
                          textClass="text-xs"
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-xs font-bold text-white">
                            {activeThread.productTitle}
                          </p>
                          <p className="truncate text-[11px] text-[#FF7A00]">
                            {formatPrice(activeThread.productPrice, activeThread.productCurrency)} ·{' '}
                            {activeThread.sellerId === user.id ? (
                              <span>Buyer: {activeThread.buyerName}</span>
                            ) : (
                              <span>
                                Seller: <UserNameWithBadge name={activeThread.sellerName} badgeSize={11} />
                              </span>
                            )}
                          </p>
                        </div>
                        <ChatCircleDots size={20} weight="fill" className="shrink-0 text-[#00FF66]" />
                      </div>
                      <div className="flex-1 space-y-2.5 overflow-y-auto p-4">
                        {activeThread.messages.map((m) => {
                          const mine = m.senderId === user.id;
                          return (
                            <div
                              key={m.id}
                              className={`flex flex-col ${mine ? 'items-end' : 'items-start'}`}
                            >
                              <div
                                className={`max-w-[82%] whitespace-pre-line rounded-2xl px-3.5 py-2 text-xs ${
                                  mine
                                    ? 'bg-[#00FF66] font-medium text-[#050806]'
                                    : 'border border-white/10 bg-[#050806] text-white'
                                }`}
                              >
                                <p>{m.text}</p>
                              </div>
                              <span className="mt-0.5 text-[9px] text-neutral-500">
                                <UserNameWithBadge name={m.senderName} badgeSize={10} /> ·{' '}
                                {new Date(m.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                      <form
                        onSubmit={(e) => void handleSendReply(e)}
                        className="flex gap-2 border-t border-white/10 bg-[#050806]/60 p-3"
                      >
                        <input
                          type="text"
                          value={replyText}
                          onChange={(e) => setReplyText(e.target.value)}
                          placeholder="Write your message..."
                          className="min-w-0 flex-1 rounded-xl border border-white/15 bg-[#050806] px-3.5 py-2.5 text-xs text-white outline-none focus:border-[#00FF66]"
                        />
                        <button
                          type="submit"
                          disabled={sendingReply || !replyText.trim()}
                          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#00FF66] px-4 py-2.5 text-xs font-extrabold text-[#050806] hover:bg-[#00E676] disabled:opacity-50"
                        >
                          <PaperPlaneTilt size={17} weight="fill" />
                          <span>Send</span>
                        </button>
                      </form>
                    </>
                  ) : null}
                </div>
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
