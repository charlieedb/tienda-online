import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { PasswordResetPage } from "@/components/PasswordResetPage";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { createRemoteCatalog } from "@/catalog/remoteCatalog";
import type { CatalogManifest, Category, Product } from "@/catalog/types";
import {
  getCartItemPricing,
  getCartItemUnits,
  getRemainingStock,
  useCartStore,
} from "@/store/cart";
import { CartView } from "@/components/CartView";
import { CartExpiryGuard } from "@/components/CartExpiryGuard";
import { Icon, WhatsAppIcon } from "@/components/Icons";
import { ProductCard } from "@/components/ProductCard";
import { getProductThumbnailUrl, preloadImage } from "@/lib/productImages";
import { ProfileView } from "@/components/ProfileView";
import { BusinessPage } from "@/components/BusinessPage";
import { MyCouponsPage } from "@/components/MyCouponsPage";
import { AuthWelcome } from "@/components/AuthWelcome";
import { PublicRoutePage } from "@/components/PublicRoutePage";
import { NotificationBell } from "@/components/NotificationBell";
import { PwaInstallGuide, canShowIosInstallGuide } from "@/components/PwaInstallGuide";
import { AndroidInstallGuide, canShowAndroidInstallGuide } from "@/components/AndroidInstallGuide";
import { InstalledNotificationGuide } from "@/components/InstalledNotificationGuide";
import { isInstalledPwa } from "@/lib/pushNotifications";
import {
  StoreCreditBar,
  StoreInfoFooter,
  type StoreInfoPageKey,
} from "@/components/StoreFooter";
import { setDocumentMetadata } from "@/lib/seo";
import { WHATSAPP_URL } from "@/lib/whatsapp";
import { getDailyOfferUsage } from "@/lib/offerUsage";
import { useAuth } from "@/auth/AuthProvider";
import {
  getFeaturedProductsConfig,
  type StoreCarouselSlide,
} from "@/lib/featuredProducts";
import { calculateDiscount, validateDiscountCode } from "@/lib/discountCodes";
import { getActiveCatalog, type Product as DiscountProduct } from "@/lib/products";
import { trackEcommerce, trackEvent, trackPageView, trackPromotionClick, trackPromotionView, type PromotionContext } from "@/lib/analytics";

type Tab = "home" | "categories" | "search" | "cart" | "profile" | "business" | "coupons" | "info";
type InfoPage = StoreInfoPageKey;
const money = new Intl.NumberFormat("es-AR", {
  style: "currency",
  currency: "ARS",
  maximumFractionDigits: 0,
});
const showChristmasPreview = import.meta.env.DEV &&
  new URLSearchParams(window.location.search).get("navidad") === "1";

const christmasStartsAt = Date.parse("2026-12-17T00:00:00-03:00");
const christmasEndsAt = Date.parse("2026-12-26T00:00:00-03:00");

const carouselImageCache = new Map<string, HTMLImageElement>();

function isCampaignActive(start: string, end: string) {
  const today = new Date().toISOString().slice(0, 10);
  return (!start || start <= today) && (!end || end >= today);
}

function prioritizeCarouselSlides(slides: StoreCarouselSlide[]) {
  const sponsored = slides.filter((slide) => slide.campaignId && isCampaignActive(slide.campaignStart, slide.campaignEnd));
  const regular = slides.filter((slide) => !sponsored.includes(slide));
  return [...sponsored, ...regular];
}

function preloadCarouselImages(slides: StoreCarouselSlide[], desktop: boolean) {
  slides.forEach((slide, index) => {
    const imageUrl = desktop
      ? slide.desktopImageUrl || slide.mobileImageUrl
      : slide.mobileImageUrl || slide.desktopImageUrl;
    if (!imageUrl || carouselImageCache.has(imageUrl)) return;
    const image = new Image();
    image.decoding = "async";
    image.fetchPriority = index === 0 ? "high" : "auto";
    image.src = imageUrl;
    carouselImageCache.set(imageUrl, image);
  });
}

function ProductSkeletons({ count = 4 }: { count?: number }) {
  return (
    <div
      className="product-list"
      aria-label="Cargando productos"
      aria-busy="true"
    >
      {Array.from({ length: count }, (_, index) => (
        <div className="product-card skeleton-card" key={index}>
          <div className="skeleton-block image" />
          <div className="skeleton-lines">
            <i />
            <i />
            <i />
            <div />
          </div>
        </div>
      ))}
    </div>
  );
}

function ErrorState({
  message,
  retry,
}: {
  message: string;
  retry: () => void;
}) {
  return (
    <div className="error-state" role="alert">
      <Icon name="refresh" />
      <h3>No pudimos cargar</h3>
      <p>{message}</p>
      <button type="button" onClick={retry}>
        Reintentar
      </button>
    </div>
  );
}

function LiveDateTime() {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const day = new Intl.DateTimeFormat("es-AR", { day: "2-digit" }).format(now);
  const month = new Intl.DateTimeFormat("es-AR", { month: "long" }).format(now);
  const time = new Intl.DateTimeFormat("es-AR", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(now);
  return (
    <time
      className="hero-live-clock"
      dateTime={now.toISOString()}
      aria-label={`${day} de ${month}, ${time}`}
    >
      <strong>{day}</strong>
      <span>{month}</span>
      <small>{time}</small>
    </time>
  );
}

function HeroCarousel({
  slides,
  onCategories,
  onAction,
}: {
  slides: StoreCarouselSlide[];
  onCategories: () => void;
  onAction: (slide: StoreCarouselSlide) => void;
}) {
  const [slide, setSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [manualChange, setManualChange] = useState(0);
  const [showDesktopArrows, setShowDesktopArrows] = useState(false);
  const [referenceAspectRatio, setReferenceAspectRatio] = useState(12 / 7);
  const reduceMotion = useReducedMotion();
  const touchOrigin = useRef<{ x: number; y: number } | null>(null);
  const ignoreCarouselClickUntil = useRef(0);
  const slideCount = slides.length + 1;
  const hasActiveSponsoredSlide = slides.some((item) => item.campaignId && isCampaignActive(item.campaignStart, item.campaignEnd));
  const initializedSponsoredStart = useRef(false);

  useEffect(() => {
    if (initializedSponsoredStart.current || !hasActiveSponsoredSlide || !slides.length) return;
    initializedSponsoredStart.current = true;
    setSlide(1);
  }, [hasActiveSponsoredSlide, slides.length]);

  useEffect(() => {
    if (paused || slideCount < 2) return;
    const timer = window.setInterval(
      () => setSlide((current) => (current + 1) % slideCount),
      5000,
    );
    return () => window.clearInterval(timer);
  }, [manualChange, paused, slideCount]);

  useEffect(() => {
    if (slide >= slideCount) setSlide(0);
  }, [slide, slideCount]);

  const current = slide === 0 ? null : (slides[slide - 1] ?? null);
  const currentIsSponsored = Boolean(current?.campaignId && current && isCampaignActive(current.campaignStart, current.campaignEnd));
  const promotionContext: PromotionContext | null = current?.campaignId && current.campaignName && current.advertiser ? {
    campaignId: current.campaignId,
    campaignName: current.campaignName,
    advertiser: current.advertiser,
    creativeName: current.title || current.imageAlt || `Placa ${slide}`,
    creativeSlot: `hero-carousel-${slide}`,
  } : null;
  useEffect(() => {
    if (!current || !promotionContext) return;
    const today = new Date().toISOString().slice(0, 10);
    if ((current.campaignStart && today < current.campaignStart) || (current.campaignEnd && today > current.campaignEnd)) return;
    const timer = window.setTimeout(() => trackPromotionView(promotionContext), 1000);
    return () => window.clearTimeout(timer);
  }, [current, promotionContext?.campaignId, promotionContext?.creativeSlot]);
  const selectSlide = (nextSlide: number) => {
    setSlide((nextSlide + slideCount) % slideCount);
    setManualChange((value) => value + 1);
  };
  const previousSlide = () => selectSlide(slide - 1);
  const nextSlide = () => selectSlide(slide + 1);

  useEffect(() => {
    const desktopMedia = window.matchMedia("(min-width: 700px)");
    const preloadForViewport = () =>
      preloadCarouselImages(slides, desktopMedia.matches);
    preloadForViewport();
    desktopMedia.addEventListener("change", preloadForViewport);
    return () => desktopMedia.removeEventListener("change", preloadForViewport);
  }, [slides]);

  useEffect(() => {
    let active = true;
    const desktopMedia = window.matchMedia("(min-width: 700px)");
    const updateReferenceRatio = () => {
      const desktop = desktopMedia.matches;
      const referenceUrl = slides
        .map((item) => desktop ? item.desktopImageUrl || item.mobileImageUrl : item.mobileImageUrl || item.desktopImageUrl)
        .find(Boolean);
      setReferenceAspectRatio(desktop ? 24 / 7 : 12 / 7);
      if (!referenceUrl) return;
      const image = new Image();
      image.onload = () => {
        if (active && image.naturalWidth && image.naturalHeight) {
          setReferenceAspectRatio(image.naturalWidth / image.naturalHeight);
        }
      };
      image.src = referenceUrl;
    };
    updateReferenceRatio();
    desktopMedia.addEventListener("change", updateReferenceRatio);
    return () => {
      active = false;
      desktopMedia.removeEventListener("change", updateReferenceRatio);
    };
  }, [slides]);

  useEffect(() => {
    const controlsMedia = window.matchMedia(
      "(min-width: 700px) and (hover: hover) and (pointer: fine)",
    );
    const updateDesktopControls = () =>
      setShowDesktopArrows(controlsMedia.matches);
    updateDesktopControls();
    controlsMedia.addEventListener("change", updateDesktopControls);
    return () =>
      controlsMedia.removeEventListener("change", updateDesktopControls);
  }, []);

  return (
    <section
      className={`hero-card has-reference-ratio ${current ? "has-custom-slide" : "hero-slide-default"} ${current && (current.mobileImageUrl || current.desktopImageUrl) ? "has-custom-image" : ""}`}
      style={{ aspectRatio: referenceAspectRatio }}
      aria-roledescription="carrusel"
      aria-label="Novedades de JOMA Express"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onTouchStart={(event) => {
        if (
          (event.target as HTMLElement).closest(
            ".hero-carousel-controls button, a, input, select, textarea",
          )
        )
          return;
        const touch = event.changedTouches[0];
        touchOrigin.current = { x: touch.clientX, y: touch.clientY };
      }}
      onTouchEnd={(event) => {
        const origin = touchOrigin.current;
        touchOrigin.current = null;
        if (!origin || slideCount < 2) return;
        const touch = event.changedTouches[0];
        const deltaX = touch.clientX - origin.x;
        const deltaY = touch.clientY - origin.y;
        if (
          Math.abs(deltaX) < 42 ||
          Math.abs(deltaX) <= Math.abs(deltaY) * 1.15
        )
          return;
        ignoreCarouselClickUntil.current = Date.now() + 400;
        if (deltaX < 0) nextSlide();
        else previousSlide();
      }}
      onTouchCancel={() => {
        touchOrigin.current = null;
      }}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setPaused(false);
      }}
    >
      <AnimatePresence initial={false} mode="popLayout">
        {current && (current.mobileImageUrl || current.desktopImageUrl) ? (
          <motion.picture
            className={`hero-custom-picture ${current.targetType !== "none" ? "is-actionable" : ""}`}
            key={`hero-image-${slide}`}
            role={current.targetType !== "none" ? "link" : undefined}
            tabIndex={current.targetType !== "none" ? 0 : undefined}
            aria-label={current.targetType !== "none" ? current.buttonLabel || current.imageAlt || "Abrir contenido de la placa" : undefined}
            onClick={() => {
              if (current.targetType === "none" || Date.now() < ignoreCarouselClickUntil.current) return;
              if (promotionContext) trackPromotionClick(promotionContext);
              onAction(current);
            }}
            onKeyDown={(event) => {
              if (current.targetType === "none" || (event.key !== "Enter" && event.key !== " ")) return;
              event.preventDefault();
              if (promotionContext) trackPromotionClick(promotionContext);
              onAction(current);
            }}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: reduceMotion ? 0 : 0.8,
              ease: [0.22, 1, 0.36, 1],
            }}
          >
            <source
              media="(min-width: 700px)"
              srcSet={current.desktopImageUrl || current.mobileImageUrl}
            />
            <img
              src={current.mobileImageUrl || current.desktopImageUrl}
              alt=""
            />
          </motion.picture>
        ) : null}
      </AnimatePresence>
      <div className="hero-carousel-stage">
        <AnimatePresence initial={false}>
          <motion.div
            className="hero-carousel-slide"
            key={slide}
            initial={reduceMotion ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: reduceMotion ? 0 : 0.8,
              ease: [0.22, 1, 0.36, 1],
            }}
          >
            {!current ? (
              <>
                <h1>
                  Tu compra diaria,
                  <br />
                  <em>sin vueltas.</em>
                </h1>
                <LiveDateTime />
              </>
            ) : null}
            {current ? (
              <>
                {currentIsSponsored ? <span className="hero-sponsored-label">Patrocinado</span> : null}
              </>
            ) : null}
          </motion.div>
        </AnimatePresence>
      </div>
      {!current ? (
        <button
          type="button"
          className="hero-system-action"
          aria-label="Ver todas las categorías"
          onClick={() => {
            if (Date.now() < ignoreCarouselClickUntil.current) return;
            onCategories();
          }}
        />
      ) : null}
      <div className="hero-carousel-controls">
        {slideCount > 1 && showDesktopArrows ? (
          <button
            type="button"
            className="hero-carousel-arrow is-previous"
            onClick={previousSlide}
            aria-label="Mostrar placa anterior"
          >
            <Icon name="arrow" />
          </button>
        ) : null}
        {slideCount > 1 ? (
          <div
            className="hero-carousel-dots"
            role="group"
            aria-label="Elegir placa"
          >
            {Array.from({ length: slideCount }, (_, index) => (
              <button
                type="button"
                key={index}
                className={slide === index ? "is-active" : ""}
                onClick={() => selectSlide(index)}
                aria-label={`Mostrar placa ${index + 1}`}
                aria-current={slide === index ? "true" : undefined}
              />
            ))}
          </div>
        ) : (
          <div className="hero-carousel-dots" aria-hidden="true" />
        )}
        {slideCount > 1 && showDesktopArrows ? (
          <button
            type="button"
            className="hero-carousel-arrow"
            onClick={nextSlide}
            aria-label="Mostrar placa siguiente"
          >
            <Icon name="arrow" />
          </button>
        ) : null}
      </div>
    </section>
  );
}

function StoreInfoPage({
  page,
  onBack,
}: {
  page: InfoPage;
  onBack: () => void;
}) {
  const content: Record<InfoPage, { title: string; body: React.ReactNode }> = {
    envios: {
      title: "Envíos en Corrientes Capital",
      body: (
        <>
          <p>
            Realizamos entregas programadas dentro de Corrientes Capital. Al
            confirmar tu compra podrás elegir entre las fechas y franjas
            disponibles.
          </p>
          <p>
            La cobertura se valida con la dirección del pedido. Por el momento
            no realizamos entregas en otras localidades.
          </p>
        </>
      ),
    },
    locales: {
      title: "Nuestros locales en Corrientes",
      body: (
        <>
          <h2>JOMA GROUP</h2>
          <p>
            Distribuidora, mayorista y tienda online con atención en Av. Maipú
            7249, Corrientes Capital.
          </p>
          <h2>JOMA EXPRESS</h2>
          <p>
            Supermercado Mayorista y Minorista, con operación y presencia
            propias junto a JOMA GROUP.
          </p>
        </>
      ),
    },
    nosotros: {
      title: "Joma Group",
      body: (
        <p>
          Somos una empresa de Corrientes dedicada a la distribución y venta
          mayorista y minorista de productos de consumo diario. Nuestra tienda
          online permite consultar el catálogo y preparar pedidos desde
          cualquier dispositivo.
        </p>
      ),
    },
    contacto: {
      title: "Contacto",
      body: (
        <>
          <p>
            <strong>Dirección:</strong> Av. Maipú 7249, Corrientes Capital.
          </p>
          <p>
            <strong>Teléfono:</strong>{" "}
            <a href="tel:+543794390919">0379 439-0919</a>
          </p>
        </>
      ),
    },
    privacidad: {
      title: "Política de privacidad",
      body: (
        <>
          <p>
            Utilizamos los datos que ingresás para gestionar tu cuenta, preparar
            pedidos, coordinar entregas y responder consultas. No vendemos
            información personal a terceros.
          </p>
          <p>Con tu consentimiento usamos Google Analytics 4 para medir visitas, búsquedas, productos consultados y el embudo de compra. Si aceptás la medición de campañas, también medimos impresiones, clics y compras atribuidas a promociones durante siete días. No enviamos a Google tu nombre, correo, teléfono, dirección ni coordenadas.</p>
          <p>Podés aceptar, rechazar o modificar estas categorías en cualquier momento desde “Preferencias de privacidad” al pie de la tienda.</p>
          <p>
            Podés solicitar la actualización o eliminación de tus datos
            contactando a Joma Group.
          </p>
        </>
      ),
    },
  };
  return (
    <section className="store-info-page">
      <button type="button" className="store-info-back" onClick={onBack}>
        <Icon name="arrow" /> Volver a la tienda
      </button>
      <h1>{content[page].title}</h1>
      {content[page].body}
    </section>
  );
}

function ProductList({
  products,
  eagerCount = 2,
}: {
  products: Product[];
  eagerCount?: number;
}) {
  useEffect(() => {
    products.slice(eagerCount, eagerCount + 3).forEach((product) => {
      if (product.categoryId === "combos" && /^P/i.test(product.id.trim())) return;
      void preloadImage(getProductThumbnailUrl(product.id), "low").catch(() => {});
    });
  }, [products, eagerCount]);
  const isOutOfStock = (product: Product) =>
    !product.active ||
    (Number.isFinite(product.stockReal) && Number(product.stockReal) <= 0);
  const firstOutOfStockIndex = products.findIndex(isOutOfStock);

  return (
    <div className="product-list">
      {products.map((product, index) => (
        <Fragment key={product.id}>
          {index === firstOutOfStockIndex ? (
            <div className="product-stock-divider" role="separator">
              <span>Sin stock</span>
            </div>
          ) : null}
          <ProductCard product={product} eager={index < eagerCount} />
        </Fragment>
      ))}
    </div>
  );
}

function CategoryGrid({
  categories,
  selectedCategory,
  selectedSubcategory,
  onSelect,
  onSelectSubcategory,
}: {
  categories: Category[];
  selectedCategory: Category | null;
  selectedSubcategory: string | null;
  onSelect: (category: Category) => void;
  onSelectSubcategory: (category: Category, subcategoryId: string) => void;
}) {
  return (
    <div className="category-grid">
      {categories.map((category) => {
        const expanded = selectedCategory?.id === category.id;
        return (
          <div className={`category-branch ${expanded ? "is-expanded" : ""}`} key={category.id}>
            <button
              type="button"
              className={`category-card ${expanded ? "is-active" : ""}`}
              aria-expanded={expanded}
              onClick={() => onSelect(category)}
            >
              <span className="category-copy">
                <strong>{category.name}</strong>
                <em>
                  {category.count}{" "}
                  {category.count === 1 ? "producto disponible" : "productos disponibles"}
                </em>
              </span>
              <span className="category-arrow">
                <Icon name="arrow" />
              </span>
            </button>
            {expanded ? (
              <div className="category-submenu" aria-label={`Subcategorías de ${category.name}`}>
                {(category.subcategories ?? []).map((subcategory) => (
                  <button
                    type="button"
                    className={selectedSubcategory === subcategory.id ? "is-active" : ""}
                    onClick={() => onSelectSubcategory(category, subcategory.id)}
                    key={subcategory.id}
                  >
                    <span>{subcategory.name}</span>
                    <small>{subcategory.count}</small>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function DesktopCategoryRail({
  categories,
  selectedCategory,
  selectedSubcategory,
  tab,
  onShowAll,
  onSelect,
  onSelectSubcategory,
}: {
  categories: Category[];
  selectedCategory: Category | null;
  selectedSubcategory: string | null;
  tab: Tab;
  onShowAll: () => void;
  onSelect: (category: Category) => void;
  onSelectSubcategory: (category: Category, subcategoryId: string) => void;
}) {
  return (
    <aside
      className="desktop-rail desktop-category-rail"
      aria-label="Categorías"
    >
      <div className="desktop-rail-panel">
        <header>
          <div>
            <span>Explorar</span>
            <h2>Categorías</h2>
          </div>
        </header>
        <nav>
          <button
            type="button"
            className={
              tab === "categories" && !selectedCategory ? "is-active" : ""
            }
            onClick={onShowAll}
          >
            <span>
              <strong>Todas las categorías</strong>
              <small>Ver el listado completo</small>
            </span>
            <Icon name="arrow" />
          </button>
          {categories.map((category) => {
            const expanded = selectedCategory?.id === category.id;
            return (
              <div className={`desktop-category-branch ${expanded ? "is-expanded" : ""}`} key={category.id}>
                <button
                  type="button"
                  className={expanded ? "is-active" : ""}
                  aria-expanded={expanded}
                  onClick={() => onSelect(category)}
                >
                  <span>
                    <strong>{category.name}</strong>
                    <small>{category.count} disponibles</small>
                  </span>
                  <Icon name="arrow" />
                </button>
                {expanded ? (
                  <div className="desktop-category-submenu" aria-label={`Subcategorías de ${category.name}`}>
                    {(category.subcategories ?? []).map((subcategory) => (
                      <button
                        type="button"
                        className={selectedSubcategory === subcategory.id ? "is-active" : ""}
                        onClick={() => onSelectSubcategory(category, subcategory.id)}
                        key={subcategory.id}
                      >
                        <span><strong>{subcategory.name}</strong><small>{subcategory.count} productos</small></span>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}

function DesktopCartRail({ onOpenCart }: { onOpenCart: () => void }) {
  const { user } = useAuth();
  const items = useCartStore((state) => state.items);
  const setItemQty = useCartStore((state) => state.setItemQty);
  const removeItem = useCartStore((state) => state.removeItem);
  const clear = useCartStore((state) => state.clear);
  const appliedCode = useCartStore((state) => state.appliedDiscountCode);
  const setAppliedCode = useCartStore((state) => state.setAppliedDiscountCode);
  const [couponInput, setCouponInput] = useState("");
  const [couponError, setCouponError] = useState("");
  const [applyingCoupon, setApplyingCoupon] = useState(false);
  const total = items.reduce((sum, item) => sum + getCartItemPricing(item).total, 0);
  const finalTotal = Math.max(0, total - Number(appliedCode?.discountAmount || 0));

  useEffect(() => {
    if (!appliedCode || !items.length) return;
    let active = true;
    void getActiveCatalog().then((catalog) => {
      if (!active) return;
      const productsById = new Map<string, DiscountProduct>(catalog.map((product) => [product.id, product]));
      const recalculated = calculateDiscount(appliedCode, items, productsById);
      setAppliedCode(recalculated.eligibleItemIds.length ? recalculated : null);
    });
    return () => { active = false; };
  }, [items, appliedCode?.code, appliedCode?.percentage, setAppliedCode]);

  const applyCoupon = async () => {
    if (!couponInput.trim() || applyingCoupon) return;
    setApplyingCoupon(true);
    setCouponError("");
    try {
      const catalog = await getActiveCatalog();
      const productsById = new Map<string, DiscountProduct>(catalog.map((product) => [product.id, product]));
      setAppliedCode(await validateDiscountCode(couponInput, items, productsById, user?.uid));
      setCouponInput("");
    } catch (error) {
      setCouponError(error instanceof Error ? error.message : "No pudimos aplicar el código.");
    } finally {
      setApplyingCoupon(false);
    }
  };

  return (
    <aside className="desktop-rail desktop-cart-rail" aria-label="Carrito">
      <div className="desktop-rail-panel">
        <header>
          <div>
            <span>Tu compra</span>
            <h2>Carrito</h2>
          </div>
          {items.length ? (
            <button
              type="button"
              className="desktop-cart-clear"
              onClick={clear}
            >
              Vaciar
            </button>
          ) : null}
        </header>
        {!items.length ? (
          <div className="desktop-cart-empty">
            <Icon name="cart" />
            <strong>Tu carrito está vacío</strong>
            <span>Los productos que agregues aparecerán acá.</span>
          </div>
        ) : (
          <div className="desktop-cart-items">
            {items.map((item) => {
              const remaining = getRemainingStock(
                items,
                item.productId,
                item.stockLimit,
              );
              const canAdd =
                remaining === undefined ||
                remaining >= getCartItemUnits({ ...item, qty: 1 });
              const pricing = getCartItemPricing(item);
              const eligibleSubtotal = Number(appliedCode?.eligibleSubtotalByItem?.[item.id] || 0);
              const itemDiscount = eligibleSubtotal * Number(appliedCode?.percentage || 0) / 100;
              const itemTotal = Math.max(0, pricing.total - itemDiscount);
              const unitsPerItem = item.variant === "pack" ? Math.max(1, Number(item.unitsPerPack) || 1) : 1;
              const listUnitPrice = Math.max(Number(item.price) || 0, Number(item.listPrice) || 0) / unitsPerItem;
              const promoUnitPrice = pricing.promoUnits > 0 ? pricing.promoSubtotal / pricing.promoUnits : 0;
              const hasPromoUnitPrice = promoUnitPrice > 0 && promoUnitPrice < listUnitPrice;
              return (
                <article key={item.id} className={itemDiscount > 0 ? "has-coupon" : ""}>
                  <div>
                    <strong>{item.name}</strong>
                    <span>{item.label}</span>
                    <div className={`desktop-cart-unit-prices ${hasPromoUnitPrice ? "has-promo" : ""}`}>
                      <span>Lista: <b>{money.format(listUnitPrice)} c/u</b></span>
                      {hasPromoUnitPrice ? <span>Promo: <b>{money.format(promoUnitPrice)} c/u</b></span> : null}
                    </div>
                  </div>
                  <div className="desktop-cart-line-price">
                    {itemDiscount > 0 ? <del>{money.format(pricing.total)}</del> : null}
                    <b>{money.format(itemTotal)}</b>
                    {itemDiscount > 0 ? <small>Cupón {appliedCode?.percentage}%</small> : null}
                  </div>
                  <div className="desktop-cart-actions">
                    <button
                      type="button"
                      onClick={() => setItemQty(item.id, item.qty - 1)}
                      aria-label={`Disminuir ${item.name}`}
                    >
                      <Icon name="minus" />
                    </button>
                    <output>{item.qty}</output>
                    <button
                      type="button"
                      onClick={() => setItemQty(item.id, item.qty + 1)}
                      disabled={!canAdd}
                      aria-label={`Aumentar ${item.name}`}
                    >
                      <Icon name="plus" />
                    </button>
                    <button
                      type="button"
                      className="desktop-cart-remove"
                      onClick={() => removeItem(item.id)}
                      aria-label={`Quitar ${item.name}`}
                    >
                      <Icon name="trash" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        <footer>
          {items.length ? <div className={`desktop-cart-coupon ${appliedCode ? "is-valid" : couponError ? "is-invalid" : ""}`}>
            {appliedCode ? <div className="desktop-cart-coupon-applied"><span><b>{appliedCode.code}</b><small>{appliedCode.percentage}% aplicado</small></span><button type="button" onClick={() => { setAppliedCode(null); setCouponError(""); }}>Quitar</button></div> : <><label htmlFor="desktop-cart-coupon-input">Código de descuento</label><div><input id="desktop-cart-coupon-input" value={couponInput} onChange={(event) => { const value = event.target.value.toLocaleUpperCase("es-AR"); setCouponInput(value); if (!value.trim()) setCouponError(""); }} onKeyDown={(event) => { if (event.key === "Enter") void applyCoupon(); }} placeholder="Ingresá tu código" autoCapitalize="characters" maxLength={24}/><button type="button" onClick={() => void applyCoupon()} disabled={applyingCoupon || !couponInput.trim()}>{applyingCoupon ? "..." : "Aplicar"}</button></div>{couponError ? <small className="desktop-cart-coupon-error" role="alert">{couponError}</small> : null}</>}
          </div> : null}
          <div className="desktop-cart-total-row">
            <span>Subtotal</span>
            <strong>{money.format(total)}</strong>
          </div>
          {appliedCode ? <div className="desktop-cart-discount-row"><span>Descuento ({appliedCode.percentage}%)</span><b>− {money.format(appliedCode.discountAmount)}</b></div> : null}
          <div className="desktop-cart-total-row is-final"><span>Total</span><strong>{money.format(finalTotal)}</strong></div>
          <button type="button" onClick={onOpenCart} disabled={!items.length}>
            Revisar y confirmar
          </button>
        </footer>
      </div>
    </aside>
  );
}

function StoreApp({
  catalog,
  initialTab = "home",
  initialInfo = "envios",
  initialCategoryId = "",
  onRequestLogin,
  onRequestBusinessLogin,
  onSessionClosed,
}: {
  catalog: ReturnType<typeof createRemoteCatalog>;
  initialTab?: Tab;
  initialInfo?: InfoPage;
  initialCategoryId?: string;
  onRequestLogin: (mode?: "login" | "signup") => void;
  onRequestBusinessLogin: (mode?: "login" | "signup") => void;
  onSessionClosed: () => void;
}) {
  const { user, signOut } = useAuth();
  const [christmasActive, setChristmasActive] = useState(() => {
    const now = Date.now();
    return now >= christmasStartsAt && now < christmasEndsAt;
  });
  useEffect(() => {
    if (!christmasActive) return;
    const expire = () => setChristmasActive(false);
    const timer = window.setTimeout(expire, Math.max(0, christmasEndsAt - Date.now()));
    const checkExpiration = () => {
      if (Date.now() >= christmasEndsAt) expire();
    };
    document.addEventListener("visibilitychange", checkExpiration);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", checkExpiration);
    };
  }, [christmasActive]);

  const requestedSearch = new URLSearchParams(window.location.search).get("q")?.trim() ?? "";
  const [tab, setTab] = useState<Tab>(requestedSearch ? "search" : initialTab);
  const [infoPage, setInfoPage] = useState<InfoPage>(initialInfo);
  const [catalogRevision, setCatalogRevision] = useState(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const showIosInstallMenu = canShowIosInstallGuide();
  const showAndroidInstallMenu = canShowAndroidInstallGuide();
  const showNotificationMenu = isInstalledPwa() && "Notification" in window && Notification.permission !== "granted";
  const [manifest, setManifest] = useState<CatalogManifest | null>(null);
  const [featured, setFeatured] = useState<Product[]>([]);
  const [sponsoredProducts, setSponsoredProducts] = useState<Product[]>([]);
  const [offers, setOffers] = useState<Product[]>([]);
  const [carouselSlides, setCarouselSlides] = useState<StoreCarouselSlide[]>(
    [],
  );
  const [initialLoading, setInitialLoading] = useState(true);
  const [initialError, setInitialError] = useState("");
  const [pullDistance, setPullDistance] = useState(0);
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<Category | null>(
    null,
  );
  const [selectedSubcategory, setSelectedSubcategory] = useState<string | null>(null);
  const [categoryProducts, setCategoryProducts] = useState<Product[]>([]);
  const [categoryLoading, setCategoryLoading] = useState(false);
  const [categoryError, setCategoryError] = useState("");
  const [query, setQuery] = useState(requestedSearch);
  const [searchResults, setSearchResults] = useState<Product[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState("");
  const [settledSearchQuery, setSettledSearchQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const normalizedSearchQuery = query.trim().replace(/\s+/g, " ");
  const searchPending = normalizedSearchQuery.length >= 2
    && (searchLoading || settledSearchQuery !== normalizedSearchQuery);
  const regularFeatured = useMemo(() => featured.filter((product) => !sponsoredProducts.some((sponsored) => sponsored.id === product.id)), [featured, sponsoredProducts]);
  const selectedSubcategoryMeta = selectedCategory?.subcategories?.find(
    (subcategory) => subcategory.id === selectedSubcategory,
  ) ?? null;

  useEffect(() => {
    if (!user) {
      useCartStore.getState().setDailyOfferUsage({});
      return;
    }
    let active = true;
    let lastForegroundSyncAt = 0;
    const syncOfferUsage = (force = false) => {
      if (force) lastForegroundSyncAt = Date.now();
      void getDailyOfferUsage(user.uid, force).then((usage) => {
        if (active) useCartStore.getState().setDailyOfferUsage(usage);
      }).catch((error) => console.warn("No se pudo actualizar el cupo diario de ofertas", error));
    };
    syncOfferUsage(true);
    const onVisible = () => {
      if (document.visibilityState === "visible" && Date.now() - lastForegroundSyncAt > 5_000) syncOfferUsage(true);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [user]);

  const pendingStoreRefresh = useRef(false);
  const activeScreen = useRef(
    `${initialTab}:${initialCategoryId}:${initialInfo}`,
  );
  const categoryGridScroll = useRef(0);
  const pendingCategoryScroll = useRef<number | null>(null);
  const pendingSubcategoryTop = useRef(false);
  const initialCategoryApplied = useRef(false);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);
  const pullStart = useRef<{ x: number; y: number } | null>(null);
  const items = useCartStore((state) => state.items);
  const itemCount = useMemo(
    () => items.reduce((sum, item) => sum + item.qty, 0),
    [items],
  );
  const cartTotal = useMemo(
    () => items.reduce((sum, item) => sum + getCartItemPricing(item).total, 0),
    [items],
  );

  useEffect(() => {
    setDocumentMetadata(
      "Joma Group | Mayorista y tienda online en Corrientes",
      "Mayorista y tienda online de alimentos, bebidas y productos de consumo diario en Corrientes Capital.",
      "/",
      tab === "cart" || tab === "profile" || tab === "search",
    );
  }, [tab]);

  useEffect(() => {
    const path = tab === "home" ? "/" : `/?view=${tab}`;
    trackPageView(path);
    if (tab === "cart" && items.length) {
      trackEcommerce("view_cart", { value: cartTotal, items: items.map((item) => ({ item_id: item.productId, item_name: item.name, item_brand: item.brand, item_category: item.category, item_variant: item.variant, price: item.price, quantity: item.qty })) }, `${items.map((item) => `${item.id}:${item.qty}`).join("|")}:${cartTotal}`);
    }
  }, [cartTotal, items, tab]);

  useEffect(() => {
    if (tab !== "home" || (!regularFeatured.length && !offers.length)) return;
    const products = [...regularFeatured, ...offers].filter((product, index, all) => all.findIndex((item) => item.id === product.id) === index).slice(0, 30);
    trackEcommerce("view_item_list", { item_list_id: "home", item_list_name: "Inicio", items: products.map((product, index) => ({ item_id: product.id, item_name: product.name, item_brand: product.brand, item_category: product.category, price: product.unit.price, index })) }, products.map((product) => product.id).join("|"));
  }, [offers, regularFeatured, tab]);

  useEffect(() => {
    if (tab !== "home" || !sponsoredProducts.length) return;
    trackEcommerce("view_item_list", { item_list_id: "sponsored", item_list_name: "Patrocinados", items: sponsoredProducts.map((product, index) => ({ item_id: product.id, item_name: product.name, item_brand: product.brand, item_category: product.category, price: product.unit.price, index })) }, sponsoredProducts.map((product) => product.id).join("|"));
  }, [sponsoredProducts, tab]);

  useEffect(() => {
    const cleanQuery = query.trim().replace(/\s+/g, " ").slice(0, 100);
    if (tab !== "search" || cleanQuery.length < 2) return;
    const timer = window.setTimeout(() => trackEvent("search", { search_term: cleanQuery }, { dedupeKey: cleanQuery.toLocaleLowerCase("es-AR") }), 800);
    return () => window.clearTimeout(timer);
  }, [query, tab]);

  const loadInitial = (onSettled?: () => void) => {
    const controller = new AbortController();
    setInitialLoading(true);
    setInitialError("");
    Promise.all([
      catalog.getManifest(controller.signal),
      catalog.getFeaturedProducts(controller.signal),
      catalog.getOfferProducts(controller.signal),
      catalog.getAllProducts(controller.signal),
      getFeaturedProductsConfig({ refresh: true }),
    ])
      .then(
        ([
          nextManifest,
          featuredProducts,
          offerProducts,
          allProducts,
          storeConfig,
        ]) => {
          setManifest(nextManifest);
          setFeatured(featuredProducts);
          setOffers(offerProducts);
          const activeSponsoredProducts = storeConfig.sponsoredProducts.filter((campaign) => isCampaignActive(campaign.campaignStart, campaign.campaignEnd)).map((campaign) => allProducts.find((product) => product.id === campaign.productId)).filter((product): product is Product => Boolean(product?.active));
          setSponsoredProducts(activeSponsoredProducts);
          setCarouselSlides(prioritizeCarouselSlides(storeConfig.carouselSlides));
        },
      )
      .catch((error) => {
        if (!controller.signal.aborted)
          setInitialError(
            error instanceof Error ? error.message : "Error inesperado.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setInitialLoading(false);
        onSettled?.();
      });
    return controller;
  };

  const refreshHomeFromServer = async () => {
    if (pullRefreshing) return;
    setPullRefreshing(true);
    setPullDistance(72);
    try {
      await catalog.checkForUpdates?.();
    } catch {
      /* loadInitial conserva la caché disponible si falla la verificación. */
    }
    loadInitial(() => {
      setPullRefreshing(false);
      setPullDistance(0);
    });
  };

  useEffect(() => {
    if (tab !== "home") return;

    const handleTouchStart = (event: TouchEvent) => {
      if (pullRefreshing || window.scrollY > 1 || event.touches.length !== 1) return;
      const touch = event.touches[0];
      pullStart.current = { x: touch.clientX, y: touch.clientY };
    };
    const handleTouchMove = (event: TouchEvent) => {
      if (!pullStart.current || event.touches.length !== 1 || window.scrollY > 1) return;
      const touch = event.touches[0];
      const deltaY = touch.clientY - pullStart.current.y;
      const deltaX = Math.abs(touch.clientX - pullStart.current.x);
      if (deltaY <= 0 || deltaX > deltaY) return;
      const resistedDistance = Math.min(92, Math.round(deltaY * .46));
      setPullDistance(resistedDistance);
      if (resistedDistance > 8) event.preventDefault();
    };
    const handleTouchEnd = () => {
      pullStart.current = null;
      if (pullDistance >= 64) void refreshHomeFromServer();
      else setPullDistance(0);
    };

    window.addEventListener("touchstart", handleTouchStart, { passive: true });
    window.addEventListener("touchmove", handleTouchMove, { passive: false });
    window.addEventListener("touchend", handleTouchEnd, { passive: true });
    window.addEventListener("touchcancel", handleTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", handleTouchStart);
      window.removeEventListener("touchmove", handleTouchMove);
      window.removeEventListener("touchend", handleTouchEnd);
      window.removeEventListener("touchcancel", handleTouchEnd);
    };
  }, [catalog, pullDistance, pullRefreshing, tab]);

  useEffect(() => {
    const controller = loadInitial();
    return () => controller.abort();
  }, [catalog, catalogRevision]);

  useEffect(() => {
    if (initialCategoryApplied.current || !initialCategoryId || !manifest) return;
    initialCategoryApplied.current = true;
    const initialCategory = manifest.categories.find((category) => category.id === initialCategoryId);
    if (!initialCategory) return;
    setSelectedCategory(initialCategory);
    setSelectedSubcategory(null);
    setTab("categories");
    window.scrollTo({ top: 0, behavior: "auto" });
  }, [initialCategoryId, manifest]);

  useEffect(() => {
    const checkForUpdates = catalog.checkForUpdates;
    if (!checkForUpdates) return;
    let checking = false;
    let lastCheckAt = Date.now();
    const checkCatalogVersion = async () => {
      const now = Date.now();
      if (checking || now - lastCheckAt < 5 * 60 * 1000) return;
      checking = true;
      lastCheckAt = now;
      try {
        if (await checkForUpdates())
          pendingStoreRefresh.current = true;
      } catch {
        /* se conserva el catálogo cacheado */
      } finally {
        checking = false;
      }
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") void checkCatalogVersion();
    };
    const timer = window.setInterval(
      () => void checkCatalogVersion(),
      5 * 60 * 1000,
    );
    window.addEventListener("focus", checkCatalogVersion);
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", checkCatalogVersion);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [catalog]);

  useEffect(() => {
    const nextScreen = `${tab}:${selectedCategory?.id ?? ""}:${selectedSubcategory ?? ""}:${infoPage}`;
    if (activeScreen.current === nextScreen) return;
    activeScreen.current = nextScreen;
    if (!pendingStoreRefresh.current) return;
    pendingStoreRefresh.current = false;
    setCatalogRevision((current) => current + 1);
  }, [infoPage, selectedCategory?.id, selectedSubcategory, tab]);

  useEffect(() => {
    if (!selectedCategory || !selectedSubcategory) {
      setCategoryProducts([]);
      setCategoryLoading(false);
      setCategoryError("");
      return;
    }
    const controller = new AbortController();
    setCategoryLoading(true);
    setCategoryError("");
    catalog
      .getCategoryProducts(selectedCategory.id, selectedSubcategory, controller.signal)
      .then(setCategoryProducts)
      .catch((error) => {
        if (!controller.signal.aborted)
          setCategoryError(
            error instanceof Error ? error.message : "Error inesperado.",
          );
      })
      .finally(() => {
        if (!controller.signal.aborted) setCategoryLoading(false);
      });
    return () => controller.abort();
  }, [catalog, selectedCategory, selectedSubcategory, catalogRevision]);

  useEffect(() => {
    if (tab !== "search") return;
    window.setTimeout(() => {
      const input = searchRef.current;
      if (!input || document.activeElement === input) return;
      input.focus();
      const end = input.value.length;
      input.setSelectionRange(end, end);
    }, 80);
  }, [tab]);

  useEffect(() => {
    if (tab === "search") return;
    setQuery("");
    setSearchResults([]);
    setSearchLoading(false);
    setSearchError("");
    setSettledSearchQuery("");
  }, [tab]);

  useEffect(() => {
    if (!menuOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [menuOpen]);

  useEffect(() => {
    const value = normalizedSearchQuery;
    if (value.length < 2) {
      setSearchResults([]);
      setSearchLoading(false);
      setSearchError("");
      setSettledSearchQuery("");
      return;
    }
    const controller = new AbortController();
    setSearchLoading(true);
    setSearchError("");
    const timer = window.setTimeout(() => {
      catalog
        .searchProducts(value, controller.signal)
        .then((results) => {
          setSearchResults(results);
          setSettledSearchQuery(value);
        })
        .catch((error) => {
          if (!controller.signal.aborted) {
            setSettledSearchQuery(value);
            setSearchError(
              error instanceof Error ? error.message : "Error inesperado.",
            );
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearchLoading(false);
        });
    }, 260);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [catalog, query]);

  const collapseCategory = () => {
    setSelectedCategory(null);
    setSelectedSubcategory(null);
  };

  const restoreCategoryBrowser = () => {
    pendingCategoryScroll.current = categoryGridScroll.current;
    setSelectedSubcategory(null);
  };

  useEffect(() => {
    if (
      tab !== "categories" ||
      selectedSubcategory ||
      pendingCategoryScroll.current === null
    )
      return;
    const scrollTop = pendingCategoryScroll.current;
    pendingCategoryScroll.current = null;
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() =>
        window.scrollTo({ top: scrollTop, behavior: "auto" }),
      );
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedSubcategory, tab]);

  useEffect(() => {
    if (!selectedSubcategory || !pendingSubcategoryTop.current) return;
    pendingSubcategoryTop.current = false;
    const frame = window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "auto" }));
    });
    return () => window.cancelAnimationFrame(frame);
  }, [selectedSubcategory]);

  useEffect(() => {
    const handlePopState = () => {
      setQuery("");
      if (selectedSubcategory) restoreCategoryBrowser();
      else if (tab !== "home") {
        setMenuOpen(false);
        collapseCategory();
        setTab("home");
        window.scrollTo({ top: 0, behavior: "auto" });
      }
    };
    window.addEventListener("popstate", handlePopState);
    return () => window.removeEventListener("popstate", handlePopState);
  }, [selectedSubcategory, tab]);

  useEffect(() => {
    if (tab === "home") return;
    const handleTouchStart = (event: TouchEvent) => {
      if (document.querySelector(".checkout-sheet, .delivery-map-view")) {
        swipeStart.current = null;
        return;
      }
      const touch = event.touches[0];
      swipeStart.current = touch
        ? { x: touch.clientX, y: touch.clientY }
        : null;
    };
    const handleTouchEnd = (event: TouchEvent) => {
      if (document.querySelector(".checkout-sheet, .delivery-map-view")) {
        swipeStart.current = null;
        return;
      }
      const start = swipeStart.current;
      const touch = event.changedTouches[0];
      swipeStart.current = null;
      if (!start || !touch) return;
      const dx = touch.clientX - start.x;
      const dy = touch.clientY - start.y;
      if (dx < -80 && Math.abs(dx) > Math.abs(dy) * 1.5) {
        setQuery("");
        if (selectedSubcategory) {
          if (window.history.state?.jomaView === "subcategory")
            window.history.back();
          else restoreCategoryBrowser();
        } else if (selectedCategory) {
          collapseCategory();
        } else {
          setMenuOpen(false);
          setSelectedCategory(null);
          setSelectedSubcategory(null);
          setTab("home");
          window.scrollTo({ top: 0, behavior: "smooth" });
        }
      }
    };
    const app = document.querySelector<HTMLElement>(".store-app");
    app?.addEventListener("touchstart", handleTouchStart, { passive: true });
    app?.addEventListener("touchend", handleTouchEnd, { passive: true });
    return () => {
      app?.removeEventListener("touchstart", handleTouchStart);
      app?.removeEventListener("touchend", handleTouchEnd);
    };
  }, [selectedCategory, selectedSubcategory, tab]);

  const goTo = (next: Tab) => {
    categoryGridScroll.current = 0;
    pendingCategoryScroll.current = null;
    pendingSubcategoryTop.current = false;
    setMenuOpen(false);
    setSelectedCategory(null);
    setSelectedSubcategory(null);
    setTab(next);
    window.requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "auto" }));
  };
  const openInfo = (page: InfoPage) => {
    window.history.pushState(
      { ...window.history.state, jomaView: "info", infoPage: page },
      "",
      `/?info=${page}`,
    );
    setMenuOpen(false);
    setSelectedCategory(null);
    setSelectedSubcategory(null);
    setInfoPage(page);
    setTab("info");
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const closeInfo = () => {
    if (window.history.state?.jomaView === "info") window.history.back();
    else {
      window.history.replaceState(
        { ...window.history.state, jomaView: "home" },
        "",
        "/",
      );
      goTo("home");
    }
  };
  const openCategory = (category: Category) => {
    if (selectedCategory?.id === category.id) {
      collapseCategory();
      return;
    }
    setSelectedCategory(category);
    setSelectedSubcategory(null);
    setTab("categories");
  };
  const openSubcategory = (category: Category, subcategoryId: string) => {
    categoryGridScroll.current = window.scrollY;
    pendingSubcategoryTop.current = true;
    window.history.pushState(
      {
        ...window.history.state,
        jomaView: "subcategory",
        categoryId: category.id,
        subcategoryId,
      },
      "",
    );
    setSelectedCategory(category);
    setSelectedSubcategory(subcategoryId);
    setTab("categories");
  };
  const navigateBack = () => {
    setQuery("");
    if (selectedSubcategory) {
      if (window.history.state?.jomaView === "subcategory") window.history.back();
      else restoreCategoryBrowser();
      return;
    }
    goTo("home");
  };
  const openCombos = () =>
    openCategory(
      manifest?.categories.find((category) => category.id === "combos") ?? {
        id: "combos",
        name: "Combos",
        description: "Promociones de la app",
        color: "#d92822",
        image: "/joma-express-icon.png",
        count: 0,
        subcategories: [],
      },
    );
  const openCarouselDestination = (slide: StoreCarouselSlide) => {
    if (slide.targetType === "categories") return goTo("categories");
    if (slide.targetType === "cart") return goTo("cart");
    if (slide.targetType === "category") {
      const category = manifest?.categories.find(
        (item) => item.id === slide.targetValue,
      );
      if (category) openCategory(category);
      return;
    }
    if (slide.targetType === "search") {
      setQuery(slide.targetValue);
      setSelectedCategory(null);
      setSelectedSubcategory(null);
      setTab("search");
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
  };

  const closeSession = async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 2000));
      await signOut();
      onSessionClosed();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className={`store-app${tab === "business" ? " is-business-section" : ""}${showChristmasPreview || christmasActive ? " has-christmas-preview" : ""}`}>
      <div className="top-shell">
        {(showChristmasPreview || christmasActive) && (
          <div className="christmas-edge" aria-hidden="true">
            {Array.from({ length: 6 }, (_, index) => (
              <span className="christmas-edge__swag" key={index} />
            ))}
          </div>
        )}
        <header className="app-header">
          <div className="app-header__leading">
            <button type="button" className={`menu-button ${menuOpen ? "is-active" : ""}`} onClick={() => setMenuOpen((open) => !open)} aria-label="Abrir menú" aria-expanded={menuOpen}><Icon name="menu" /><span className="header-action-label">Menú</span></button>
            <button type="button" className={`business-header-button ${tab === "business" ? "is-active" : ""}`} onClick={() => goTo("business")} aria-label="Ingresar a JOMA para comercios" title="JOMA para comercios"><Icon name="store" /><span className="header-action-label">Tu Comercio</span></button>
          </div>
          <button
            type="button"
            className="brand-lockup"
            onClick={() => goTo("home")}
            aria-label="JOMA Express. Ir al inicio"
          >
            <img
              src="/joma-express-white.png"
              alt="JOMA Express"
              width="776"
              height="329"
            />
            {(showChristmasPreview || christmasActive) && <span className="brand-lockup__hat" aria-hidden="true" />}
          </button>
          <div className="app-header__actions">
            <a
              className="header-whatsapp"
              href={WHATSAPP_URL}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Consultar por WhatsApp"
              title="Consultar por WhatsApp"
            >
              <WhatsAppIcon />
              <span className="header-action-label">Consultas</span>
            </a>
            <button
              type="button"
              className={`header-cart ${tab === "cart" ? "is-active" : ""}`}
              onClick={() => goTo("cart")}
              aria-label={`Abrir carrito. ${itemCount} productos`}
            >
              <Icon name="cart" />
              <span className="header-action-label">Carrito</span>
              {itemCount ? <b>{itemCount > 99 ? "99+" : itemCount}</b> : null}
            </button>
          </div>
        </header>
        <div className={`search-dock ${tab !== "home" ? "has-back" : ""}`}>
          {tab !== "home" ? (
            <button
              type="button"
              className="search-back-button"
              onClick={navigateBack}
              aria-label={
                selectedSubcategory
                  ? "Volver a categorías y subcategorías"
                  : "Volver al inicio"
              }
            >
              <Icon name="arrow" />
            </button>
          ) : null}
          <div className="top-search">
            <Icon name="search" />
            <input
              ref={searchRef}
              value={query}
              onFocus={() => {
                if (tab !== "search") goTo("search");
              }}
              onChange={(event) => {
                setQuery(event.target.value);
                if (tab !== "search") setTab("search");
              }}
              placeholder="¿Qué necesitás?"
              aria-label="Buscar productos"
            />
            {query ? <button type="button" className="search-clear-button" onMouseDown={(event) => event.preventDefault()} onClick={() => { setQuery(""); setSearchResults([]); setSearchError(""); requestAnimationFrame(() => searchRef.current?.focus()); }} aria-label="Borrar búsqueda"><Icon name="close" /></button> : <span className={searchLoading ? "tiny-spinner" : ""} />}
          </div>
          <NotificationBell
            onSearch={(value) => { setQuery(value); goTo("search"); }}
            onOpenCatalog={() => goTo("categories")}
            onOpenCart={() => goTo("cart")}
            onOpenProduct={(productId) => window.location.assign(`/producto/${encodeURIComponent(productId)}`)}
          />
        </div>
        <AnimatePresence>
          {menuOpen ? (
            <>
              <motion.button
                type="button"
                className="drawer-scrim"
                aria-label="Cerrar menú"
                onClick={() => setMenuOpen(false)}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              />
              <motion.nav
                className="header-menu"
                aria-label="Menú principal"
                initial={{ x: "-100%" }}
                animate={{ x: 0 }}
                exit={{ x: "-100%" }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              >
                <div className="drawer-head">
                  <button
                    type="button"
                    className="drawer-close"
                    onClick={() => setMenuOpen(false)}
                    aria-label="Cerrar menú"
                  >
                    <Icon name="close" />
                  </button>
                  <img
                    src="/joma-express-white.png"
                    alt="JOMA Express"
                    width="776"
                    height="329"
                  />
                </div>
                <div className="drawer-content">
                  <button
                    type="button"
                    onClick={() => {
                      if (user) goTo("profile");
                      else {
                        setMenuOpen(false);
                        onRequestLogin();
                      }
                    }}
                  >
                    <Icon name="user" />
                    <span>
                      <strong>{user ? "Perfil" : "Iniciar sesión"}</strong>
                      <small>
                        {user
                          ? "Mis datos y dirección"
                          : "Ingresar a tu cuenta"}
                      </small>
                    </span>
                    <Icon name="arrow" />
                  </button>
                  <hr />
                  <button type="button" onClick={() => goTo("categories")}>
                    <Icon name="grid" />
                    <span>
                      <strong>Categorías</strong>
                      <small>Explorar productos</small>
                    </span>
                    <Icon name="arrow" />
                  </button>
                  <button type="button" className={!user ? "is-auth-locked" : ""} disabled={!user} aria-disabled={!user} title={!user ? "Iniciá sesión para registrar tu comercio" : undefined} onClick={() => goTo("business")}>
                    <Icon name="store" />
                    <span>
                      <strong>Registrar tu comercio</strong>
                      <small>{user ? "Accedé a beneficios para comercios" : "Iniciá sesión para habilitar esta opción"}</small>
                    </span>
                    <Icon name="arrow" />
                  </button>
                  <button type="button" className={!user ? "is-auth-locked" : ""} disabled={!user} aria-disabled={!user} title={!user ? "Iniciá sesión para ver tus cupones" : undefined} onClick={() => goTo("coupons")}>
                    <Icon name="ticket" />
                    <span><strong>Mis cupones</strong><small>{user ? "Ver beneficios vigentes" : "Iniciá sesión para habilitar esta opción"}</small></span>
                    <Icon name="arrow" />
                  </button>
                  {showIosInstallMenu ? <button type="button" className="drawer-install-link" onClick={() => { setMenuOpen(false); window.dispatchEvent(new Event("joma:open-install-guide")); }}>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v11"/><path d="m8 10 4 4 4-4"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>
                    <span><strong>Instalar JOMA</strong><small>Tener la tienda en tu inicio</small></span>
                    <Icon name="arrow" />
                  </button> : null}
                  {showAndroidInstallMenu ? <button type="button" className="drawer-install-link" onClick={() => { setMenuOpen(false); window.dispatchEvent(new Event("joma:open-android-install-guide")); }}>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 3v11"/><path d="m8 10 4 4 4-4"/><path d="M5 17v2a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-2"/></svg>
                    <span><strong>Instalar JOMA</strong><small>Tener la tienda entre tus apps</small></span>
                    <Icon name="arrow" />
                  </button> : null}
                  {showNotificationMenu ? <button type="button" className="drawer-notification-link" onClick={() => { setMenuOpen(false); window.dispatchEvent(new Event("joma:open-notification-guide")); }}>
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9"/><path d="M10 21h4"/></svg>
                    <span><strong>Activar notificaciones</strong><small>Recibir cupones y novedades</small></span>
                    <Icon name="arrow" />
                  </button> : null}
                  {user ? <a className="drawer-public-link drawer-whatsapp-link" href={WHATSAPP_URL} target="_blank" rel="noopener noreferrer">
                    <WhatsAppIcon className="drawer-whatsapp-icon" />
                    <span>
                      <strong>Consultas</strong>
                      <small>Escribinos y te ayudamos</small>
                    </span>
                    <Icon name="arrow" />
                  </a> : <button type="button" className="drawer-whatsapp-link is-auth-locked" disabled aria-disabled="true" title="Iniciá sesión para realizar una consulta">
                    <WhatsAppIcon className="drawer-whatsapp-icon" />
                    <span><strong>Consultas</strong><small>Iniciá sesión para habilitar esta opción</small></span>
                    <Icon name="arrow" />
                  </button>}
                  <button
                    type="button"
                    className={`drawer-logout ${user && !loggingOut ? "is-active" : "is-disabled"} ${loggingOut ? "is-closing" : ""}`}
                    disabled={!user || loggingOut}
                    aria-busy={loggingOut}
                    onClick={() => void closeSession()}
                  >
                    {loggingOut ? (
                      <span
                        className="drawer-action-spinner"
                        aria-hidden="true"
                      />
                    ) : (
                      <Icon name="logout" />
                    )}
                    <span aria-live="polite">
                      <strong>
                        {loggingOut ? "Cerrando sesión…" : "Cerrar sesión"}
                      </strong>
                      <small>
                        {loggingOut
                          ? "Un momento, por favor"
                          : user
                            ? "Salir de esta cuenta"
                            : "Sesión cerrada"}
                      </small>
                    </span>
                    {loggingOut ? <span /> : <Icon name="arrow" />}
                  </button>
                </div>
              </motion.nav>
            </>
          ) : null}
        </AnimatePresence>
      </div>

      <div
        className={`store-pull-refresh ${pullDistance > 8 ? "is-pulling" : ""} ${pullRefreshing ? "is-refreshing" : ""} ${pullDistance >= 64 ? "is-ready" : ""}`}
        style={{ "--pull-distance": `${pullDistance}px` } as React.CSSProperties}
        role="status"
        aria-live="polite"
      >
        <span className="store-pull-refresh__icon" aria-hidden="true">↻</span>
        <span>{pullRefreshing ? "Actualizando tienda…" : pullDistance >= 64 ? "Soltá para actualizar" : "Arrastrá para actualizar"}</span>
      </div>

      <div className={`desktop-layout ${tab === "cart" ? "is-cart-view" : ""} ${tab === "business" ? "is-business-view" : ""}`} style={tab === "home" && pullDistance ? { transform: `translateY(${pullDistance}px)` } : undefined}>
        <DesktopCategoryRail
          categories={manifest?.categories ?? []}
          selectedCategory={selectedCategory}
          selectedSubcategory={selectedSubcategory}
          tab={tab}
          onShowAll={() => goTo("categories")}
          onSelect={openCategory}
          onSelectSubcategory={openSubcategory}
        />
        <main id="main-content" className={itemCount ? "has-mini-cart" : ""}>
          <AnimatePresence mode="popLayout" initial={false}>
            {tab === "home" ? (
              <motion.div
                className="view"
                key="home"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <HeroCarousel
                  slides={carouselSlides}
                  onCategories={() => goTo("categories")}
                  onAction={openCarouselDestination}
                />
                {sponsoredProducts.length ? <section className="home-sponsored-section" aria-label="Productos patrocinados">
                  <ProductList products={sponsoredProducts} eagerCount={Math.min(sponsoredProducts.length, 4)} />
                </section> : null}
                <section>
                  <div className="section-heading">
                    <div>
                      <span>Elegidos para vos</span>
                      <h2>Destacados</h2>
                    </div>
                    <button type="button" onClick={() => goTo("categories")}>
                      Ver todo
                    </button>
                  </div>
                  {initialLoading ? (
                    <ProductSkeletons />
                  ) : initialError ? (
                    <ErrorState message={initialError} retry={loadInitial} />
                  ) : (
                    <ProductList
                      products={regularFeatured}
                      eagerCount={Math.min(regularFeatured.length, 4)}
                    />
                  )}
                </section>
                {initialLoading || offers.length ? (
                  <section className="home-offers-section">
                    <div className="section-heading">
                      <div>
                        <span>Precios especiales</span>
                        <h2>Ofertas</h2>
                      </div>
                    </div>
                    {initialLoading ? (
                      <ProductSkeletons count={2} />
                    ) : (
                      <ProductList products={offers} />
                    )}
                  </section>
                ) : null}
              </motion.div>
            ) : null}

            {tab === "categories" ? (
              <motion.div
                className="view"
                key="categories"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0, x: -10 }}
              >
                <section>
                  <div className={`category-mobile-browser ${selectedSubcategory ? "is-product-open" : ""}`}>
                    <div className="page-intro">
                      <span>Explorá sin apuro</span>
                      <h1>Categorías</h1>
                      <p>Elegí una categoría y después una subcategoría para ver sus productos.</p>
                    </div>
                    {initialLoading ? (
                      <div className="category-grid">
                        {[1, 2, 3].map((n) => (
                          <div
                            className="category-card skeleton-category"
                            key={n}
                          />
                        ))}
                      </div>
                    ) : initialError ? (
                      <ErrorState message={initialError} retry={loadInitial} />
                    ) : (
                      <CategoryGrid
                        categories={manifest?.categories ?? []}
                        selectedCategory={selectedCategory}
                        selectedSubcategory={selectedSubcategory}
                        onSelect={openCategory}
                        onSelectSubcategory={openSubcategory}
                      />
                    )}
                  </div>
                  <div className={`category-product-view ${selectedSubcategory ? "is-open" : ""}`}>
                    {selectedSubcategory && selectedCategory ? (
                      <>
                      <div className="section-heading category-title">
                        <div>
                          <span>{selectedCategory.name}</span>
                          <h1>{selectedSubcategoryMeta?.name}</h1>
                        </div>
                        <b>{selectedSubcategoryMeta?.count ?? 0}</b>
                      </div>
                      {categoryLoading ? (
                        <ProductSkeletons />
                      ) : categoryError ? (
                        <ErrorState
                          message={categoryError}
                          retry={() => {
                            const current = selectedSubcategory;
                            setSelectedSubcategory(null);
                            requestAnimationFrame(() => setSelectedSubcategory(current));
                          }}
                        />
                      ) : categoryProducts.length ? (
                        <ProductList products={categoryProducts} />
                      ) : (
                        <div className="empty-inline">No hay productos en esta subcategoría.</div>
                      )}
                      </>
                    ) : (
                      <div className="desktop-category-placeholder">
                        <span>Catálogo</span>
                        <h1>Elegí una subcategoría</h1>
                        <p>Abrí una categoría del panel y seleccioná una subcategoría para ver sus productos aquí.</p>
                      </div>
                    )}
                  </div>
                </section>
              </motion.div>
            ) : null}

            {tab === "search" ? (
              <motion.div
                className="view"
                key="search"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
              >
                <section>
                  {query.length < 2 ? (
                    <div className="search-start">
                      <p>Probá con</p>
                      <div>
                        {["Aceite", "Yerba", "Gaseosa", "Limpieza"].map(
                          (term) => (
                            <button
                              type="button"
                              onClick={() => setQuery(term)}
                              key={term}
                            >
                              {term}
                            </button>
                          ),
                        )}
                      </div>
                    </div>
                  ) : searchPending ? (
                    <div className="empty-state compact-empty search-pending-state" aria-live="polite">
                      <span className="search-state-spinner" aria-hidden="true" />
                      <h2>Buscando…</h2>
                      <p>Estamos revisando los productos disponibles.</p>
                    </div>
                  ) : searchError ? (
                    <ErrorState
                      message={searchError}
                      retry={() => setQuery((value) => `${value} `)}
                    />
                  ) : !searchLoading && !searchResults.length ? (
                    <div className="empty-state compact-empty">
                      <div className="empty-icon">
                        <Icon name="search" />
                      </div>
                      <h2>Sin coincidencias</h2>
                      <p>Probá con otra palabra o revisá cómo está escrito.</p>
                    </div>
                  ) : (
                    <>
                      <div className="result-count">
                        {searchResults.length}{" "}
                        {searchResults.length === 1
                          ? "resultado"
                          : "resultados"}
                      </div>
                      <ProductList products={searchResults} />
                    </>
                  )}
                </section>
              </motion.div>
            ) : null}

            {tab === "cart" ? (
              <motion.div
                className="view"
                key="cart"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
              >
                <CartView
                  onContinue={() => goTo("home")}
                  onRequireAuth={onRequestLogin}
                />
              </motion.div>
            ) : null}
            {tab === "profile" ? (
              <motion.div
                className="view"
                key="profile"
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
              >
                {user ? (
                  <ProfileView onOpenBusiness={() => goTo("business")} />
                ) : (
                  <section className="empty-state">
                    <h2>Ingresá para ver tu perfil</h2>
                    <p>Tu cuenta guarda direcciones y pedidos.</p>
                    <button
                      type="button"
                      className="primary-action"
                      onClick={() => onRequestLogin("login")}
                    >
                      Iniciar sesión
                    </button>
                  </section>
                )}
              </motion.div>
            ) : null}
            {tab === "business" ? (
              <motion.div className="view" key="business" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
                <BusinessPage onLogin={onRequestBusinessLogin} onBackToStore={() => goTo("home")} />
              </motion.div>
            ) : null}
            {tab === "coupons" ? <motion.div className="view" key="coupons" initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}><MyCouponsPage onLogin={() => onRequestLogin("login")} onUse={(code) => { window.sessionStorage.setItem("joma.pendingCoupon", code); window.dispatchEvent(new CustomEvent("joma:coupon-selected", { detail: code })); goTo("cart"); }} /></motion.div> : null}
            {tab === "info" ? (
              <motion.div
                className="view"
                key={`info-${infoPage}`}
                initial={{ opacity: 0, x: 10 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
              >
                <StoreInfoPage page={infoPage} onBack={closeInfo} />
              </motion.div>
            ) : null}
          </AnimatePresence>
        </main>
        {tab !== "cart" && tab !== "business" && tab !== "coupons" ? <DesktopCartRail onOpenCart={() => goTo("cart")} /> : null}
      </div>

      {tab === "home" ? <StoreInfoFooter onSelect={openInfo} /> : null}
      {tab !== "business" ? <StoreCreditBar onSelect={openInfo} /> : null}

      {itemCount && tab !== "cart" ? (
        <button
          type="button"
          className="mini-cart"
          onClick={() => goTo("cart")}
          aria-label={`Abrir carrito. Subtotal ${money.format(cartTotal)}`}
        >
          <span>Subtotal</span>
          <strong>{money.format(cartTotal)}</strong>
        </button>
      ) : null}
      <PwaInstallGuide />
      <AndroidInstallGuide />
      <InstalledNotificationGuide />
    </div>
  );
}

export function App() {
  const { user, loading } = useAuth();
  const prefersReducedMotion = useReducedMotion();
  const catalog = useMemo(() => createRemoteCatalog(), []);
  const [splashMinimumElapsed, setSplashMinimumElapsed] = useState(() => new URLSearchParams(window.location.search).has("jomaPush"));
  const [location, setLocation] = useState(
    () => `${window.location.pathname}${window.location.search}`,
  );
  useEffect(() => {
    const timer = window.setTimeout(() => setSplashMinimumElapsed(true), 520);
    return () => window.clearTimeout(timer);
  }, []);
  useEffect(() => {
    const syncLocation = () =>
      setLocation(`${window.location.pathname}${window.location.search}`);
    window.addEventListener("popstate", syncLocation);
    return () => window.removeEventListener("popstate", syncLocation);
  }, []);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let active = true;
    const pendingTargetKey = "/__joma_notification_open__";
    const openNotificationUrl = async (url: string) => {
      const incoming = new URL(url, window.location.origin);
      const target = new URL(`${incoming.pathname}${incoming.search}${incoming.hash}`, window.location.origin);
      target.searchParams.set("jomaPush", `${Date.now()}`);
      try {
        const cache = await caches.open("joma-notifications");
        await cache.delete(pendingTargetKey);
      } catch { /* El mensaje directo sigue siendo suficiente. */ }
      if (active) window.location.replace(target.href);
    };
    const consumePendingNotification = async () => {
      if (!("caches" in window) || document.visibilityState === "hidden") return;
      try {
        const cache = await caches.open("joma-notifications");
        const response = await cache.match(pendingTargetKey);
        if (!response) return;
        const pending = await response.json() as { url?: unknown; createdAt?: unknown };
        await cache.delete(pendingTargetKey);
        const createdAt = Number(pending.createdAt || 0);
        if (typeof pending.url === "string" && (!createdAt || Date.now() - createdAt < 5 * 60_000)) {
          await openNotificationUrl(pending.url);
        }
      } catch { /* iOS puede limitar Cache Storage mientras reactiva la PWA. */ }
    };
    const openNotificationTarget = (event: MessageEvent) => {
      if (event.data?.type !== "JOMA_NOTIFICATION_OPEN" || typeof event.data.url !== "string") return;
      void openNotificationUrl(event.data.url);
    };
    const resumeNotificationTarget = () => void consumePendingNotification();
    navigator.serviceWorker.addEventListener("message", openNotificationTarget);
    window.addEventListener("pageshow", resumeNotificationTarget);
    document.addEventListener("visibilitychange", resumeNotificationTarget);
    void consumePendingNotification();
    return () => {
      active = false;
      navigator.serviceWorker.removeEventListener("message", openNotificationTarget);
      window.removeEventListener("pageshow", resumeNotificationTarget);
      document.removeEventListener("visibilitychange", resumeNotificationTarget);
    };
  }, []);
  const currentUrl = new URL(location, window.location.origin);
  const path = currentUrl.pathname.replace(/\/+$/, "") || "/";
  const params = currentUrl.searchParams;
  const infoParam = params.get("info");
  const initialInfo: InfoPage =
    infoParam === "locales" ||
    infoParam === "nosotros" ||
    infoParam === "contacto" ||
    infoParam === "privacidad"
      ? infoParam
      : "envios";
  const loginRequested = params.get("login") === "1";
  const passwordResetCode = params.get("mode") === "resetPassword" ? params.get("oobCode") ?? "" : "";
  const requestLogin = (mode: "login" | "signup" = "login") => {
    const nextLocation = `/?login=1&mode=${mode}`;
    window.history.pushState(
      { ...window.history.state, jomaView: "login" },
      "",
      nextLocation,
    );
    setLocation(nextLocation);
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const requestBusinessLogin = (mode: "login" | "signup" = "login") => {
    const nextLocation = `/?login=1&mode=${mode}&return=business`;
    window.history.pushState(
      { ...window.history.state, jomaView: "login" },
      "",
      nextLocation,
    );
    setLocation(nextLocation);
    window.scrollTo({ top: 0, behavior: "auto" });
  };
  const remainInStoreAfterLogout = () => {
    const storeUrl = new URL(window.location.href);
    storeUrl.searchParams.delete("login");
    const nextLocation = `${storeUrl.pathname}${storeUrl.search}`;
    window.history.replaceState(
      { ...window.history.state, jomaView: "store" },
      "",
      nextLocation,
    );
    setLocation(nextLocation);
  };
  useEffect(() => {
    if (loginRequested)
      setDocumentMetadata(
        "Iniciar sesión | Joma Group",
        "Acceso de clientes de Joma Group.",
        "/",
        true,
      );
  }, [loginRequested]);
  useEffect(() => {
    if (!user || params.get("return") !== "business") return;
    const nextLocation = "/?view=business";
    window.history.replaceState({ ...window.history.state, jomaView: "business" }, "", nextLocation);
    setLocation(nextLocation);
  }, [user, location]);
  const content = passwordResetCode ? (
      <PasswordResetPage code={passwordResetCode} />
    ) : loginRequested && !loading && !user ? (
      <AuthWelcome initialMode={params.get("mode") === "signup" ? "signup" : "login"} />
    ) : path === "/" ? (
      <StoreApp
        catalog={catalog}
        initialTab={
          infoParam
            ? "info"
            : params.get("view") === "cart"
              ? "cart"
              : params.get("view") === "search"
                ? "search"
                : params.get("view") === "profile"
                  ? "profile"
                  : params.get("view") === "business"
                    ? "business"
                  : params.get("view") === "coupons"
                    ? "coupons"
                  : params.get("view") === "categories"
                    ? "categories"
                    : "home"
        }
        initialInfo={initialInfo}
        initialCategoryId={params.get("category") ?? ""}
        onRequestLogin={requestLogin}
        onRequestBusinessLogin={requestBusinessLogin}
        onSessionClosed={remainInStoreAfterLogout}
      />
    ) : (
      <PublicRoutePage catalog={catalog} path={path} />
    );

  return (
    <>
      <CartExpiryGuard allowPrompt={Boolean(user) && !loading} />
      {content}
      <AnimatePresence>
        {!splashMinimumElapsed || loading ? (
          <motion.div
            className="startup-splash"
            role="status"
            aria-label="Cargando Joma Group"
            initial={{ opacity: 1 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{
              duration: prefersReducedMotion ? 0 : 0.2,
              ease: [0.22, 1, 0.36, 1],
            }}
          >
            <div className="startup-splash__mark" aria-hidden="true">
              <span className="startup-splash__orbit" />
              <img src="/joma-express-black.png" alt="" width="800" height="329" />
            </div>
            <div className="startup-splash__status">
              <span>Preparando tu tienda</span>
              <span className="startup-splash__track" aria-hidden="true">
                <i />
              </span>
            </div>
          </motion.div>
        ) : null}
      </AnimatePresence>
    </>
  );
}
