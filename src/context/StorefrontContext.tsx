import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  fetchProductsByIds,
  getLocalCatalogProducts,
} from '../services/catalogService';
import {
  clearGuestCartStorage,
  clearUserDbCart,
  deleteUserCartItem,
  fetchUserDbCart,
  loadGuestCartFromStorage,
  mergeCartItems,
  reconcileCartWithCatalog,
  saveGuestCartToStorage,
  syncFullUserDbCart,
  upsertUserCartItem,
} from '../services/cartService';
import { fetchUserOrders, placeOrder } from '../services/orderService';
import type {
  CartAdjustmentNotice,
  CartItem,
  CheckoutCustomerInput,
  OrderRecord,
  Product,
} from '../types/store';
import { calculateDeliveryFeeCents, MAX_ITEM_QUANTITY } from '../utils/cartHelpers';
import { useAuth } from './AuthContext';

interface StorefrontContextValue {
  products: Product[];
  cartItems: CartItem[];
  cartCount: number;
  cartSubtotalCents: number;
  deliveryFeeCents: number;
  cartTotalCents: number;
  cartLoading: boolean;
  cartSyncing: boolean;
  cartError: string | null;
  cartNotices: CartAdjustmentNotice[];
  orders: OrderRecord[];
  ordersLoading: boolean;
  ordersError: string | null;
  lastAddedMessage: string | null;
  getProductCartQuantity: (productId: string) => number;
  addToCart: (product: Product, variant?: string, quantity?: number) => void;
  updateCartQuantity: (productId: string, variant: string, quantity: number) => void;
  removeFromCart: (productId: string, variant: string) => void;
  clearCart: () => void;
  clearLastAddedMessage: () => void;
  dismissCartNotice: (id: string) => void;
  dismissAllCartNotices: () => void;
  clearCartError: () => void;
  refreshAndValidateCart: () => Promise<void>;
  refreshOrders: () => Promise<void>;
  submitCheckoutOrder: (
    customer: CheckoutCustomerInput,
    idempotencyKey: string,
  ) => Promise<OrderRecord>;
}

const StorefrontContext = createContext<StorefrontContextValue | null>(null);

function appendNoticeUnique(
  prev: CartAdjustmentNotice[],
  notice: CartAdjustmentNotice,
): CartAdjustmentNotice[] {
  const filtered = prev.filter((item) => item.id !== notice.id);
  return [notice, ...filtered];
}

export function StorefrontProvider({ children }: { children: React.ReactNode }) {
  const { user, isAuthenticated, isConfigured, loading: authLoading } = useAuth();

  const [products, setProducts] = useState<Product[]>(() => getLocalCatalogProducts());
  const [cartItems, setCartItems] = useState<CartItem[]>(() => loadGuestCartFromStorage());
  const [cartLoading, setCartLoading] = useState<boolean>(true);
  const [cartSyncing, setCartSyncing] = useState<boolean>(false);
  const [cartError, setCartError] = useState<string | null>(null);
  const [cartNotices, setCartNotices] = useState<CartAdjustmentNotice[]>([]);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [ordersLoading, setOrdersLoading] = useState<boolean>(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [lastAddedMessage, setLastAddedMessage] = useState<string | null>(null);

  const cartItemsRef = useRef<CartItem[]>(cartItems);
  const activeCartIdRef = useRef<string | null>(null);
  const prevAuthUserIdRef = useRef<string | null>(null);
  const hasInitializedRef = useRef<boolean>(false);

  const setCartItemsSynced = useCallback((next: CartItem[]) => {
    cartItemsRef.current = next;
    setCartItems(next);
  }, []);

  const refreshOrders = useCallback(async () => {
    if (!isAuthenticated || !user) {
      setOrders([]);
      setOrdersError(null);
      setOrdersLoading(false);
      return;
    }

    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const loaded = await fetchUserOrders(user.id);
      setOrders(loaded);
    } catch (err) {
      setOrdersError(err instanceof Error ? err.message : 'Unable to load your order history.');
    } finally {
      setOrdersLoading(false);
    }
  }, [isAuthenticated, user]);

  useEffect(() => {
    if (authLoading) return;
    void refreshOrders();
  }, [authLoading, refreshOrders]);

  const refreshAndValidateCart = useCallback(async () => {
    const currentItems = cartItemsRef.current;
    setCartError(null);

    if (currentItems.length === 0) {
      if (isAuthenticated && isConfigured && user && activeCartIdRef.current) {
        try {
          setCartSyncing(true);
          const dbCart = await fetchUserDbCart(user.id);
          activeCartIdRef.current = dbCart.cartId;
          const reconciled = reconcileCartWithCatalog(dbCart.items, dbCart.catalogMap);
          setCartItemsSynced(reconciled.items);
          if (reconciled.notices.length > 0) {
            setCartNotices(reconciled.notices);
          }
          if (reconciled.changed && dbCart.cartId) {
            await syncFullUserDbCart(dbCart.cartId, reconciled.items);
          }
        } catch (err) {
          setCartError(
            err instanceof Error ? err.message : 'Unable to verify cart stock availability.',
          );
        } finally {
          setCartSyncing(false);
        }
      }
      return;
    }

    setCartSyncing(true);
    try {
      const productIds = currentItems.map((item) => item.productId);
      const catalogMap = await fetchProductsByIds(productIds);
      const reconciled = reconcileCartWithCatalog(currentItems, catalogMap);

      setCartItemsSynced(reconciled.items);
      if (reconciled.notices.length > 0) {
        setCartNotices((prev) => {
          const nextIds = new Set(reconciled.notices.map((n) => n.id));
          return [...reconciled.notices, ...prev.filter((p) => !nextIds.has(p.id))];
        });
      }

      if (isAuthenticated && isConfigured && user) {
        if (reconciled.changed && activeCartIdRef.current) {
          await syncFullUserDbCart(activeCartIdRef.current, reconciled.items);
        }
      } else if (reconciled.changed) {
        saveGuestCartToStorage(reconciled.items);
      }
    } catch (err) {
      setCartError(
        err instanceof Error ? err.message : 'Unable to verify latest inventory and pricing.',
      );
    } finally {
      setCartSyncing(false);
    }
  }, [isAuthenticated, isConfigured, setCartItemsSynced, user]);

  useEffect(() => {
    if (authLoading) return;

    let cancelled = false;
    const currentUserId = isAuthenticated && isConfigured && user ? user.id : null;
    const prevUserId = prevAuthUserIdRef.current;

    const runSync = async () => {
      // Transition: signed out
      if (hasInitializedRef.current && prevUserId && !currentUserId) {
        activeCartIdRef.current = null;
        prevAuthUserIdRef.current = null;
        setCartItemsSynced([]);
        setCartNotices([]);
        setCartError(null);
        setCartLoading(false);
        return;
      }

      // Same authenticated user already initialized
      if (hasInitializedRef.current && prevUserId === currentUserId && currentUserId !== null) {
        return;
      }

      // Guest initialization (only once unless signing out)
      if (!currentUserId) {
        prevAuthUserIdRef.current = null;
        hasInitializedRef.current = true;
        const guestItems = loadGuestCartFromStorage();
        if (guestItems.length === 0) {
          if (!cancelled) {
            setCartItemsSynced([]);
            setCartLoading(false);
          }
          return;
        }

        try {
          const catalogMap = await fetchProductsByIds(guestItems.map((i) => i.productId));
          if (cancelled) return;
          const reconciled = reconcileCartWithCatalog(guestItems, catalogMap);
          setCartItemsSynced(reconciled.items);
          if (reconciled.changed) {
            saveGuestCartToStorage(reconciled.items);
          }
          if (reconciled.notices.length > 0) {
            setCartNotices(reconciled.notices);
          }
        } catch (err) {
          if (!cancelled) {
            setCartItemsSynced(guestItems);
            setCartError(
              err instanceof Error
                ? err.message
                : 'Could not verify guest cart stock availability.',
            );
          }
        } finally {
          if (!cancelled) setCartLoading(false);
        }
        return;
      }

      // Authenticated initialization OR guest -> authenticated login/registration merge
      prevAuthUserIdRef.current = currentUserId;
      hasInitializedRef.current = true;
      setCartLoading(true);
      setCartError(null);

      try {
        const dbCart = await fetchUserDbCart(currentUserId);
        if (cancelled) return;

        activeCartIdRef.current = dbCart.cartId;
        const guestItems = loadGuestCartFromStorage();

        const combinedCatalogMap = new Map<string, Product>(dbCart.catalogMap);
        if (guestItems.length > 0) {
          const missingIds = guestItems
            .map((item) => item.productId)
            .filter((id) => !combinedCatalogMap.has(id));
          if (missingIds.length > 0) {
            const extraCatalog = await fetchProductsByIds(missingIds);
            extraCatalog.forEach((prod, id) => combinedCatalogMap.set(id, prod));
          }
        }

        if (cancelled) return;

        const { mergedItems, notices } = mergeCartItems(
          dbCart.items,
          guestItems,
          combinedCatalogMap,
        );

        const shouldSyncDb = guestItems.length > 0 || notices.length > 0;
        if (shouldSyncDb && dbCart.cartId) {
          await syncFullUserDbCart(dbCart.cartId, mergedItems);
        }
        if (guestItems.length > 0) {
          clearGuestCartStorage();
        }

        if (!cancelled) {
          setCartItemsSynced(mergedItems);
          if (notices.length > 0) {
            setCartNotices(notices);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setCartError(
            err instanceof Error
              ? err.message
              : 'Unable to synchronize your shopping cart with your account.',
          );
        }
      } finally {
        if (!cancelled) setCartLoading(false);
      }
    };

    void runSync();

    return () => {
      cancelled = true;
    };
  }, [authLoading, isAuthenticated, isConfigured, setCartItemsSynced, user]);

  const getProductCartQuantity = useCallback(
    (productId: string) =>
      cartItems
        .filter((item) => item.productId === productId)
        .reduce((sum, item) => sum + item.quantity, 0),
    [cartItems],
  );

  const persistProductMutation = useCallback(
    async (nextItems: CartItem[], productId: string) => {
      if (isAuthenticated && isConfigured && user) {
        try {
          setCartSyncing(true);
          const cartId =
            activeCartIdRef.current || (await fetchUserDbCart(user.id)).cartId;
          activeCartIdRef.current = cartId;

          const totalForProduct = nextItems
            .filter((item) => item.productId === productId)
            .reduce((sum, item) => sum + item.quantity, 0);

          if (totalForProduct <= 0) {
            await deleteUserCartItem(cartId, productId);
          } else {
            await upsertUserCartItem(cartId, productId, totalForProduct);
          }
        } catch (err) {
          setCartError(
            err instanceof Error
              ? err.message
              : 'Failed to sync cart update. Re-checking stock availability.',
          );
          await refreshAndValidateCart();
        } finally {
          setCartSyncing(false);
        }
      } else {
        saveGuestCartToStorage(nextItems);
      }
    },
    [isAuthenticated, isConfigured, refreshAndValidateCart, user],
  );

  const addToCart = useCallback(
    (product: Product, variant?: string, quantity = 1) => {
      if (product.stockQuantity <= 0) return;
      const chosenVariant = variant || product.variants[0] || 'Standard';
      const current = cartItemsRef.current;

      const totalAlreadyInCart = current
        .filter((item) => item.productId === product.id)
        .reduce((sum, item) => sum + item.quantity, 0);

      const remainingStock = Math.max(0, product.stockQuantity - totalAlreadyInCart);
      if (remainingStock <= 0) {
        setLastAddedMessage(`Maximum available stock (${product.stockQuantity}) already in cart.`);
        return;
      }

      const safeRequested = Number.isFinite(quantity) ? Math.max(1, Math.floor(quantity)) : 1;
      const quantityToAdd = Math.min(remainingStock, MAX_ITEM_QUANTITY, safeRequested);

      const existing = current.find(
        (item) => item.productId === product.id && item.variant === chosenVariant,
      );

      let nextItems: CartItem[];
      if (existing) {
        const nextQty = Math.min(
          existing.quantity + quantityToAdd,
          totalAlreadyInCart - existing.quantity <= product.stockQuantity
            ? product.stockQuantity - (totalAlreadyInCart - existing.quantity)
            : existing.quantity,
          MAX_ITEM_QUANTITY,
        );
        nextItems = current.map((item) =>
          item.productId === product.id && item.variant === chosenVariant
            ? {
                ...item,
                priceCents: product.priceCents,
                stockQuantity: product.stockQuantity,
                imageUrl: product.imageUrl,
                quantity: nextQty,
              }
            : item,
        );
      } else {
        nextItems = [
          ...current,
          {
            productId: product.id,
            slug: product.slug,
            name: product.name,
            categoryName: product.categoryName,
            variant: chosenVariant,
            priceCents: product.priceCents,
            stockQuantity: product.stockQuantity,
            imageUrl: product.imageUrl,
            quantity: quantityToAdd,
          },
        ];
      }

      setCartError(null);
      setCartItemsSynced(nextItems);
      setLastAddedMessage(`Added ${quantityToAdd} × ${product.name} to cart.`);
      void persistProductMutation(nextItems, product.id);
    },
    [persistProductMutation, setCartItemsSynced],
  );

  const removeFromCart = useCallback(
    (productId: string, variant: string) => {
      const current = cartItemsRef.current;
      const nextItems = current.filter(
        (item) => !(item.productId === productId && item.variant === variant),
      );
      setCartError(null);
      setCartItemsSynced(nextItems);
      void persistProductMutation(nextItems, productId);
    },
    [persistProductMutation, setCartItemsSynced],
  );

  const updateCartQuantity = useCallback(
    (productId: string, variant: string, quantity: number) => {
      if (!Number.isFinite(quantity)) return;
      const requested = Math.floor(quantity);
      if (requested <= 0) {
        removeFromCart(productId, variant);
        return;
      }

      const current = cartItemsRef.current;
      const target = current.find(
        (item) => item.productId === productId && item.variant === variant,
      );
      if (!target) return;

      const otherVariantsQty = current
        .filter((item) => item.productId === productId && item.variant !== variant)
        .reduce((sum, item) => sum + item.quantity, 0);

      const availableForVariant = Math.max(0, target.stockQuantity - otherVariantsQty);
      if (availableForVariant <= 0) {
        const nextItems = current.filter(
          (item) => !(item.productId === productId && item.variant === variant),
        );
        setCartItemsSynced(nextItems);
        setCartNotices((prev) =>
          appendNoticeUnique(prev, {
            id: `removed-${productId}-${variant}`,
            productId,
            type: 'removed',
            message: `${target.name} is currently out of stock and was removed from your cart.`,
          }),
        );
        void persistProductMutation(nextItems, productId);
        return;
      }

      const maxAllowed = Math.min(MAX_ITEM_QUANTITY, availableForVariant);
      const clampedQty = Math.min(requested, maxAllowed);

      if (requested > maxAllowed) {
        setCartNotices((prev) =>
          appendNoticeUnique(prev, {
            id: `cap-${productId}-${variant}`,
            productId,
            type: 'adjusted',
            message:
              availableForVariant < MAX_ITEM_QUANTITY
                ? `Only ${target.stockQuantity} ${target.stockQuantity === 1 ? 'unit' : 'units'} of ${target.name} currently in stock.`
                : `Maximum ${MAX_ITEM_QUANTITY} units allowed per line item.`,
          }),
        );
      }

      const nextItems = current.map((item) =>
        item.productId === productId && item.variant === variant
          ? { ...item, quantity: clampedQty }
          : item,
      );

      setCartError(null);
      setCartItemsSynced(nextItems);
      void persistProductMutation(nextItems, productId);
    },
    [persistProductMutation, removeFromCart, setCartItemsSynced],
  );

  const clearCart = useCallback(() => {
    setCartError(null);
    setCartNotices([]);
    setCartItemsSynced([]);

    if (isAuthenticated && isConfigured && user && activeCartIdRef.current) {
      setCartSyncing(true);
      void clearUserDbCart(activeCartIdRef.current)
        .catch((err) => {
          setCartError(err instanceof Error ? err.message : 'Unable to clear account cart.');
        })
        .finally(() => {
          setCartSyncing(false);
        });
    } else {
      clearGuestCartStorage();
    }
  }, [isAuthenticated, isConfigured, setCartItemsSynced, user]);

  const clearLastAddedMessage = useCallback(() => setLastAddedMessage(null), []);
  const dismissCartNotice = useCallback((id: string) => {
    setCartNotices((prev) => prev.filter((item) => item.id !== id));
  }, []);
  const dismissAllCartNotices = useCallback(() => setCartNotices([]), []);
  const clearCartError = useCallback(() => setCartError(null), []);

  const submitCheckoutOrder = useCallback(
    async (customer: CheckoutCustomerInput, idempotencyKey: string): Promise<OrderRecord> => {
      const currentItems = cartItemsRef.current;
      const order = await placeOrder({
        items: currentItems.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          variant: item.variant,
        })),
        customer,
        userId: isAuthenticated && user ? user.id : null,
        idempotencyKey,
      });

      // Clear active cart after successful atomic order creation
      clearGuestCartStorage();
      setCartItemsSynced([]);
      setCartNotices([]);
      setCartError(null);

      // Update local fallback catalog stock and refresh authenticated user order history
      setProducts(getLocalCatalogProducts());
      if (isAuthenticated && user) {
        setOrders((prev) => [order, ...prev.filter((o) => o.id !== order.id)]);
      }

      return order;
    },
    [isAuthenticated, setCartItemsSynced, user],
  );

  const cartCount = useMemo(
    () => cartItems.reduce((total, item) => total + item.quantity, 0),
    [cartItems],
  );

  const cartSubtotalCents = useMemo(
    () => cartItems.reduce((total, item) => total + item.priceCents * item.quantity, 0),
    [cartItems],
  );

  const deliveryFeeCents = useMemo(
    () => calculateDeliveryFeeCents(cartSubtotalCents),
    [cartSubtotalCents],
  );

  const cartTotalCents = cartSubtotalCents + deliveryFeeCents;

  return (
    <StorefrontContext.Provider
      value={{
        products,
        cartItems,
        cartCount,
        cartSubtotalCents,
        deliveryFeeCents,
        cartTotalCents,
        cartLoading,
        cartSyncing,
        cartError,
        cartNotices,
        orders,
        ordersLoading,
        ordersError,
        lastAddedMessage,
        getProductCartQuantity,
        addToCart,
        updateCartQuantity,
        removeFromCart,
        clearCart,
        clearLastAddedMessage,
        dismissCartNotice,
        dismissAllCartNotices,
        clearCartError,
        refreshAndValidateCart,
        refreshOrders,
        submitCheckoutOrder,
      }}
    >
      {children}
    </StorefrontContext.Provider>
  );
}

export function useStorefront() {
  const ctx = useContext(StorefrontContext);
  if (!ctx) {
    throw new Error('useStorefront must be used inside StorefrontProvider');
  }
  return ctx;
}
