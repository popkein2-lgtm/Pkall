import type { MarketProduct } from '../types/pkall.ts';

export interface MarketCartItem {
  product: MarketProduct;
  quantity: number;
  addedAt: number;
}

const CART_STORAGE_KEY = 'pkall-ubucuruzi-cart-v1';
const PRODUCTS_CACHE_KEY = 'pkall-ubucuruzi-products-cache-v1';
const CART_EVENT = 'pkall-cart-updated';

export function loadCartItems(): MarketCartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is MarketCartItem =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          'product' in entry &&
          Boolean((entry as MarketCartItem).product?.id) &&
          typeof (entry as MarketCartItem).quantity === 'number' &&
          (entry as MarketCartItem).quantity > 0
      )
      .slice(0, 100);
  } catch {
    return [];
  }
}

export function saveCartItems(items: MarketCartItem[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(items));
    window.dispatchEvent(new CustomEvent(CART_EVENT, { detail: items }));
  } catch {
    // Ignore storage quota errors
  }
}

export function addProductToCart(product: MarketProduct, qty = 1): MarketCartItem[] {
  const current = loadCartItems();
  const idx = current.findIndex((entry) => entry.product.id === product.id);
  let next: MarketCartItem[];
  if (idx >= 0) {
    next = current.map((entry, i) =>
      i === idx
        ? { ...entry, product, quantity: Math.min(99, entry.quantity + qty) }
        : entry
    );
  } else {
    next = [{ product, quantity: Math.max(1, Math.min(99, qty)), addedAt: Date.now() }, ...current];
  }
  saveCartItems(next);
  return next;
}

export function updateCartQuantity(productId: string, quantity: number): MarketCartItem[] {
  const current = loadCartItems();
  const next =
    quantity <= 0
      ? current.filter((entry) => entry.product.id !== productId)
      : current.map((entry) =>
          entry.product.id === productId
            ? { ...entry, quantity: Math.min(99, Math.max(1, quantity)) }
            : entry
        );
  saveCartItems(next);
  return next;
}

export function removeProductFromCart(productId: string): MarketCartItem[] {
  const next = loadCartItems().filter((entry) => entry.product.id !== productId);
  saveCartItems(next);
  return next;
}

export function clearMarketCart(): MarketCartItem[] {
  saveCartItems([]);
  return [];
}

export function getCartTotalCount(items: MarketCartItem[]): number {
  return items.reduce((sum, entry) => sum + entry.quantity, 0);
}

export function getCartTotalsByCurrency(items: MarketCartItem[]): Array<{ currency: string; total: number }> {
  const map = new Map<string, number>();
  for (const entry of items) {
    const cur = (entry.product.currency || 'RWF').toUpperCase();
    map.set(cur, (map.get(cur) || 0) + entry.product.price * entry.quantity);
  }
  return Array.from(map.entries()).map(([currency, total]) => ({ currency, total }));
}

export function subscribeToCart(callback: (items: MarketCartItem[]) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const onCustom = (e: Event) => {
    const detail = (e as CustomEvent<MarketCartItem[]>).detail;
    callback(Array.isArray(detail) ? detail : loadCartItems());
  };
  const onStorage = (e: StorageEvent) => {
    if (e.key === CART_STORAGE_KEY) {
      callback(loadCartItems());
    }
  };
  window.addEventListener(CART_EVENT, onCustom);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(CART_EVENT, onCustom);
    window.removeEventListener('storage', onStorage);
  };
}

export function loadCachedMarketProducts(): MarketProduct[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PRODUCTS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as MarketProduct[]) : [];
  } catch {
    return [];
  }
}

export function saveCachedMarketProducts(products: MarketProduct[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify(products.slice(0, 120)));
  } catch {
    // Ignore storage quota errors
  }
}
