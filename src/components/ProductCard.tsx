import { memo, useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import type { Product } from "@/catalog/types";
import { getRemainingStock, useCartStore } from "@/store/cart";
import { Icon } from "./Icons";
import { trackEcommerce } from "@/lib/analytics";
import { navigateInStore, productPath } from "@/lib/seo";
import { getProductImageUrl, getProductOriginalUrl, getProductThumbnailUrl, isProductThumbnailUrl, preloadImage } from "@/lib/productImages";
import { getSponsoredProductCampaign } from "@/lib/featuredProducts";
import { trackPromotionClick, trackPromotionView, type PromotionContext } from "@/lib/analytics";

const money = new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: 0 });
const stockNumber = new Intl.NumberFormat("es-AR", { maximumFractionDigits: 2 });

function ProductImage({ product, eager, linkToDetail, preferHighQuality, offerExhausted = false }: { product: Product; eager: boolean; linkToDetail: boolean; preferHighQuality: boolean; offerExhausted?: boolean }) {
  const isReusableCombo = product.categoryId === "combos" && /^P/i.test(product.id.trim());
  const host = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(eager);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const generatedThumbnailUrl = isReusableCombo ? "" : getProductThumbnailUrl(product.id);
  const catalogThumbnailUrl = product.imageUrl && isProductThumbnailUrl(product.imageUrl) ? product.imageUrl : "";
  const primaryUrl = isReusableCombo ? "" : catalogThumbnailUrl || generatedThumbnailUrl;
  const originalUrl = isReusableCombo ? "" : product.imageFallbackUrl || (product.imageUrl && !isProductThumbnailUrl(product.imageUrl) ? product.imageUrl : "") || getProductOriginalUrl(product.id);
  const fallbackUrl = originalUrl;
  const [resolvedUrl, setResolvedUrl] = useState(primaryUrl);
  const storageAttempted = useRef(false);

  const resolveFromStorage = useCallback(async () => {
    if (isReusableCombo || storageAttempted.current) return false;
    storageAttempted.current = true;
    const url = await getProductImageUrl(product.id);
    if (!url) return false;
    setFailed(false);
    setLoaded(false);
    setResolvedUrl(url);
    return true;
  }, [isReusableCombo, product.id]);

  const preloadOriginal = useCallback(() => {
    if (!originalUrl || originalUrl === resolvedUrl) return;
    void preloadImage(originalUrl).then((url) => {
      setFailed(false);
      setResolvedUrl(url);
      setLoaded(true);
    }).catch(() => { /* conservar la miniatura disponible */ });
  }, [originalUrl, resolvedUrl]);

  useEffect(() => {
    storageAttempted.current = false;
    setResolvedUrl(primaryUrl);
    setLoaded(false);
    setFailed(false);
  }, [primaryUrl, product.id]);

  useEffect(() => {
    if (!visible || !preferHighQuality) return;
    preloadOriginal();
  }, [preferHighQuality, preloadOriginal, visible]);

  useEffect(() => {
    if (visible || !host.current) return;
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry?.isIntersecting) return;
      setVisible(true);
      observer.disconnect();
    }, { rootMargin: "500px" });
    observer.observe(host.current);
    return () => observer.disconnect();
  }, [visible]);

  useEffect(() => {
    if (!visible || resolvedUrl || isReusableCombo) return;
    let active = true;
    void resolveFromStorage().then((found) => {
      if (active && !found) setFailed(true);
    });
    return () => { active = false; };
  }, [isReusableCombo, resolveFromStorage, resolvedUrl, visible]);

  const imageContent = <div className={`product-image ${loaded ? "is-loaded" : ""} ${isReusableCombo ? "is-combo" : ""}`} ref={host}>
    {!isReusableCombo ? <div className="image-skeleton" aria-hidden="true" /> : null}
    {!isReusableCombo && visible && resolvedUrl && !failed ? <img src={resolvedUrl} alt={product.name} width="176" height="176" loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : "auto"} decoding="async" onLoad={() => {
      setLoaded(true);
    }} onError={() => {
      if (fallbackUrl && fallbackUrl !== resolvedUrl) {
        setLoaded(false);
        setResolvedUrl(fallbackUrl);
        return;
      }
      void resolveFromStorage().then((found) => {
        if (!found) setFailed(true);
      });
    }} /> : null}
    {isReusableCombo ? <div className="combo-product-mark" aria-label="Combo con descuento"><span aria-hidden="true">%</span><small>Combo</small></div> : null}
    {!isReusableCombo && (failed || !resolvedUrl) ? <div className="image-fallback"><span>{product.name.slice(0, 1)}</span><small>Sin foto</small></div> : null}
    {product.offer && !offerExhausted ? <span className="offer-badge">{product.offerCondition === "pack" ? "Oferta por caja" : product.offerCondition === "quantity" ? `Desde ${product.offerMinQty || 2} unid.` : product.offerDiscount ? `-${Math.round(product.offerDiscount)}%` : "Oferta"}</span> : null}
  </div>;

  if (linkToDetail) return <a className="product-image-link" href={productPath(product)} aria-label={`Ver ficha de ${product.name}`} onPointerEnter={preloadOriginal} onTouchStart={preloadOriginal} onClick={(event) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    trackEcommerce("select_item", { item_list_name: "Catálogo", items: [{ item_id: product.id, item_name: product.name, item_brand: product.brand, item_category: product.category }] });
    navigateInStore(productPath(product));
  }}>{imageContent}</a>;

  return <>
    <button type="button" className="product-image-link product-image-zoom-trigger" aria-label={`Ampliar foto de ${product.name}`} onClick={() => {
      setZoomed(true);
      preloadOriginal();
    }}>{imageContent}</button>
    <AnimatePresence>{zoomed ? <motion.div className="product-image-zoom" role="dialog" aria-modal="true" aria-label={`Foto ampliada de ${product.name}`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setZoomed(false)}>
      <button type="button" className="product-image-zoom-close" onClick={() => setZoomed(false)} aria-label="Cerrar foto ampliada">Cerrar</button>
      {resolvedUrl && !failed ? <motion.img src={resolvedUrl} alt={product.name} width="900" height="900" initial={{ scale: .96 }} animate={{ scale: 1 }} exit={{ scale: .96 }} onClick={(event) => event.stopPropagation()}/> : imageContent}
    </motion.div> : null}</AnimatePresence>
  </>;
}

function ProductCardInner({ product, eager = false, linkImageToDetail = true, detailCompact = false, onPriceChange }: { product: Product; eager?: boolean; linkImageToDetail?: boolean; detailCompact?: boolean; onPriceChange?: (price: number) => void }) {
  const cardRef = useRef<HTMLElement>(null);
  const reduceMotion = useReducedMotion();
  const [variant, setVariant] = useState<"unit" | "pack">(() => product.offer && product.offerCondition === "pack" && product.pack ? "pack" : "unit");
  const items = useCartStore((state) => state.items);
  const usedOfferUnits = useCartStore((state) => Math.max(0, Math.trunc(Number(state.dailyOfferUsage[product.id] ?? state.dailyOfferUsage[product.id.toUpperCase()]) || 0)));
  const addItem = useCartStore((state) => state.addItem);
  const setItemQty = useCartStore((state) => state.setItemQty);
  const itemId = `${product.id}:${variant}`;
  const item = items.find((entry) => entry.id === itemId);
  const configuredOfferUnits = Math.max(0, Math.trunc(Number(product.offerMaxUnits) || 0));
  const offerExhausted = Boolean(product.offer && configuredOfferUnits > 0 && usedOfferUnits >= configuredOfferUnits);
  const catalogOption = variant === "pack" && product.pack ? product.pack : product.unit;
  const option = offerExhausted && catalogOption.listPrice && catalogOption.listPrice > catalogOption.price
    ? { ...catalogOption, price: catalogOption.listPrice, listPrice: undefined, discountPct: undefined }
    : catalogOption;
  const selectedUnits = (item?.qty || 0) * (variant === "pack" ? Math.max(1, product.pack?.qty || 1) : 1);
  const activeQuantityTier = !offerExhausted
    ? (product.offerTiers || [])
      .filter((tier) => selectedUnits >= tier.minQuantity && tier.finalPrice > 0)
      .sort((a, b) => b.minQuantity - a.minQuantity)[0]
    : undefined;
  const visibleOption = activeQuantityTier
    ? {
        ...option,
        price: activeQuantityTier.finalPrice * (variant === "pack" ? Math.max(1, product.pack?.qty || 1) : 1),
        listPrice: Math.max(option.price, Number(option.listPrice) || 0),
        discountPct: option.price > 0 ? (1 - activeQuantityTier.finalPrice / (option.price / (variant === "pack" ? Math.max(1, product.pack?.qty || 1) : 1))) * 100 : undefined,
      }
    : option;
  const disabledOfferPrice = offerExhausted
    ? product.offerCondition === "quantity" && product.offerUnitPrice
      ? product.offerUnitPrice * (variant === "pack" ? Math.max(1, product.pack?.qty || 1) : 1)
      : catalogOption.listPrice && catalogOption.listPrice > catalogOption.price
        ? catalogOption.price
        : undefined
    : undefined;
  const packUnitPriceFinal = variant === "pack" && product.pack
    ? visibleOption.price / Math.max(1, product.pack.qty)
    : null;
  const packHasPromo = variant === "pack" && Boolean(
    visibleOption.discountPct || (visibleOption.listPrice && visibleOption.listPrice > visibleOption.price),
  );
  const remainingStock = getRemainingStock(items, product.id, product.stockReal);
  const unitsNeeded = variant === "pack" ? Math.max(1, product.pack?.qty || 1) : 1;
  const available = product.active && (remainingStock === undefined || remainingStock >= unitsNeeded);
  const exhausted = product.active && remainingStock !== undefined && remainingStock <= 0;
  const sponsor = getSponsoredProductCampaign(product.id);
  const sponsorContext: PromotionContext | null = sponsor ? { campaignId: sponsor.campaignId, campaignName: sponsor.campaignName, advertiser: sponsor.advertiser, creativeName: product.name, creativeSlot: "sponsored-product", itemId: product.id, itemName: product.name } : null;

  useEffect(() => {
    if (!sponsorContext || !cardRef.current) return;
    let timer = 0;
    const observer = new IntersectionObserver(([entry]) => {
      if (entry?.intersectionRatio >= .5) timer = window.setTimeout(() => trackPromotionView(sponsorContext), 1000);
      else window.clearTimeout(timer);
    }, { threshold: [.5] });
    observer.observe(cardRef.current);
    return () => { window.clearTimeout(timer); observer.disconnect(); };
  }, [sponsorContext?.campaignId, product.id]);

  useEffect(() => {
    onPriceChange?.(visibleOption.price);
  }, [onPriceChange, visibleOption.price]);

  const add = () => {
    addItem({ id: itemId, productId: product.id, name: product.name, brand: product.brand, category: product.category, variant, label: option.label, price: option.price, listPrice: option.listPrice, discountPct: option.discountPct, unitPriceFinal: variant === "pack" ? option.price / Math.max(1, product.pack?.qty || 1) : option.price, unitsPerPack: variant === "pack" ? product.pack?.qty : 1, stockLimit: product.stockReal, promoPackQty: product.pack?.qty, promoPackUnitPrice: product.packPromoUnitPrice, offerMinQty: product.offerMinQty, offerUnitPrice: product.offerUnitPrice, offerAllowCoupons: product.offerAllowCoupons, offerMaxUnits: product.offerMaxUnits, offerTiers: product.offerTiers }, 1);
    trackEcommerce("add_to_cart", { value: option.price, items: [{ item_id: product.id, item_name: product.name, item_brand: product.brand, item_category: product.category, item_variant: variant, price: option.price, quantity: 1 }] });
  };

  return <motion.article ref={cardRef} onClickCapture={() => { if (sponsorContext) trackPromotionClick(sponsorContext); }} className={`product-card ${detailCompact ? "is-detail-compact" : ""} ${!product.active ? "is-unavailable" : ""} ${sponsor ? "is-sponsored" : ""}`} initial={false} animate={reduceMotion ? undefined : { opacity: 1, y: 0 }} transition={{ duration: 0.22 }}>
    <div className="product-media">
      <ProductImage product={product} eager={eager} linkToDetail={linkImageToDetail} preferHighQuality={detailCompact} offerExhausted={offerExhausted} />
      {!detailCompact ? remainingStock !== undefined ? <div className={`product-stock ${remainingStock <= 0 ? "is-empty" : ""}`}><span>Stock disponible:</span> <strong>{stockNumber.format(remainingStock)} unidades</strong></div> : <div className="product-stock is-unknown">Stock sin informar</div> : null}
    </div>
    <div className="product-content">
      {!detailCompact ? <><div className="product-copy">
        <div className="eyebrow-row"><span>{product.brand}</span>{sponsor ? <strong>Patrocinado</strong> : !product.active || exhausted ? <strong>Sin stock</strong> : null}</div>
        <h3>{product.name}</h3>
        <p>{option.label}</p>
      </div>
      <div className={`product-price ${visibleOption.listPrice && visibleOption.listPrice > visibleOption.price ? "has-offer" : ""}`} aria-live="polite" aria-atomic="true">
        {visibleOption.listPrice && visibleOption.listPrice > visibleOption.price ? <span>{money.format(visibleOption.listPrice)}</span> : null}
        <motion.strong key={visibleOption.price} initial={reduceMotion ? false : { opacity: .55, y: 3 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: .18 }}>{money.format(visibleOption.price)}</motion.strong>
        {disabledOfferPrice ? <small className="disabled-offer-price">Oferta <s>{money.format(disabledOfferPrice)}</s></small> : null}
        {activeQuantityTier ? <small className="unit-price-final is-promo">Precio promo desde {activeQuantityTier.minQuantity} unid.</small> : null}
        {packUnitPriceFinal !== null
          ? <small className={`unit-price-final ${packHasPromo ? "is-promo" : ""}`}>Pr. Unit. Final: <b>{money.format(packUnitPriceFinal)}</b></small>
          : !activeQuantityTier && visibleOption.discountPct ? <small>Ahorrás {Math.round(visibleOption.discountPct)}%</small> : null}
      </div></> : null}
      {!detailCompact && product.offer && configuredOfferUnits > 0 ? (
        <div className={`product-offer-limit ${offerExhausted ? "is-exhausted" : ""}`} role="note">
          <span aria-hidden="true">ⓘ</span>
          <p>{offerExhausted ? "Ya ocupaste el límite diario" : `Hasta ${configuredOfferUnits} por usuario`}</p>
        </div>
      ) : null}
      {product.pack ? <div className="variant-switch" role="group" aria-label={`Presentación de ${product.name}`}>
        <button type="button" className={variant === "unit" ? "is-active" : ""} onClick={() => setVariant("unit")} aria-pressed={variant === "unit"}>Unidad</button>
        <button type="button" className={variant === "pack" ? "is-active" : ""} onClick={() => setVariant("pack")} aria-pressed={variant === "pack"}>Caja</button>
      </div> : null}
      {!item ? <button type="button" className="add-button" onClick={add} disabled={!available}>Agregar</button> : <div className="stepper" aria-label={`Cantidad de ${product.name}`}>
        <button type="button" onClick={() => setItemQty(item.id, item.qty - 1)} aria-label="Quitar una unidad"><Icon name="minus" /></button>
        <output aria-live="polite">{item.qty}</output>
        <button type="button" onClick={() => setItemQty(item.id, item.qty + 1)} aria-label="Agregar una unidad" disabled={!available}><Icon name="plus" /></button>
      </div>}
    </div>
  </motion.article>;
}

export const ProductCard = memo(ProductCardInner);
