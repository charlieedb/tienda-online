"use client";

import { startTransition, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useAuth } from "@/auth/AuthProvider";
import { getAdminProfile, type AdminProfile } from "@/lib/adminAuth";
import { AdminUsersPanel } from "@/components/admin/AdminUsersPanel";
import { AdminStoreConfigPanel } from "@/components/admin/AdminStoreConfigPanel";
import { AdminNotificationsPanel } from "@/components/admin/AdminNotificationsPanel";
import { AdminCarouselPanel } from "@/components/admin/AdminCarouselPanel";
import { AdminCustomersPanel } from "@/components/admin/AdminCustomersPanel";
import { AdminCouponsPanel } from "@/components/admin/AdminCouponsPanel";
import { AdminAnalyticsPanel } from "@/components/admin/AdminAnalyticsPanel";
import { AdminAdvertisingPanel } from "@/components/admin/AdminAdvertisingPanel";
import { generateOrderRemitoPdf } from "@/lib/remitoPdf";
import {
  buildMetrics,
  dispatchOrder,
  fetchOrdersPage,
  fetchRecentSearchEvents,
  formatMoney,
  orderMoment,
  subscribeOrdersRealtime,
  rejectOrderAndRestoreStock,
  updateOrderWorkflow,
  requestOrderDispatchEmail,
  type OrderStatus,
  type OrderItem,
  type OrderRecord,
  type OrdersPage,
  type SearchEvent,
} from "@/lib/orders";

const STATUS_OPTIONS: Array<{ value: OrderStatus; label: string }> = [
  { value: "new", label: "Nuevo" },
  { value: "preparing", label: "Preparado" },
  { value: "dispatched", label: "Remitado" },
  { value: "delivered", label: "Cobrado" },
  { value: "rejected", label: "Rechazado" },
];

function adjustedLineSubtotal(item: OrderItem, units: number) {
  if (!units) return 0;
  if (units === item.cantidadUnidades) return item.subtotal;
  const promo = item.promoCaja;
  const subtotal = promo && promo.unidadesConPromo > 0 && promo.unidadesPrecioLista > 0
    ? Math.min(units, promo.unidadesConPromo) * promo.precioUnitarioPromo +
      Math.max(0, units - promo.unidadesConPromo) * (item.precioUnitarioBase || item.precioLista) *
      (1 - (item.descuentoCodigoPct || 0) / 100)
    : item.subtotal * (units / item.cantidadUnidades);
  return Math.round((subtotal + Number.EPSILON) * 100) / 100;
}

function statusLabel(status: OrderStatus) {
  return STATUS_OPTIONS.find((option) => option.value === status)?.label || status;
}

function statusPill(status: OrderStatus) {
  switch (status) {
    case "preparing":
      return "bg-[#fff3c9] text-[#7a4b00] border-[#f6d97a]";
    case "dispatched":
      return "bg-[#dff6eb] text-[#0f5c3a] border-[#87d3af]";
    case "delivered":
      return "bg-[#dce9ff] text-[#1a438f] border-[#96b6f7]";
    case "rejected":
      return "bg-[#fee7e7] text-[#8b1e24] border-[#efaaaa]";
    default:
      return "bg-white/85 text-black/75 border-black/10";
  }
}

function formatDateTime(value: string) {
  if (!value) return "Sin fecha";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("es-AR", {
    dateStyle: "short",
    timeStyle: "short",
  }).format(date);
}

function DashboardMetric({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint: string;
}) {
  return (
    <div className="admin-metric">
      <div className="admin-metric__label">{label}</div>
      <div className="admin-metric__value">{value}</div>
      <div className="admin-metric__hint">{hint}</div>
    </div>
  );
}

function MenuIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <path d="M4 6h16" />
      <path d="M4 12h16" />
      <path d="M4 18h16" />
    </svg>
  );
}

function LogoutIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <path d="M14 7.75V6.5A2.5 2.5 0 0 0 11.5 4h-4A2.5 2.5 0 0 0 5 6.5v11A2.5 2.5 0 0 0 7.5 20h4a2.5 2.5 0 0 0 2.5-2.5v-1.25" />
      <path d="M10 12h9" />
      <path d="m16 8 4 4-4 4" />
    </svg>
  );
}

function GoogleIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="admin-google-icon">
      <path fill="#4285F4" d="M21.6 12.2c0-.7-.1-1.4-.2-2H12v3.9h5.4a4.6 4.6 0 0 1-2 3v2.5h3.2c1.9-1.8 3-4.3 3-7.4Z" />
      <path fill="#34A853" d="M12 22c2.7 0 5-.9 6.6-2.4l-3.2-2.5c-.9.6-2 1-3.4 1a5.8 5.8 0 0 1-5.5-4H3.2v2.6A10 10 0 0 0 12 22Z" />
      <path fill="#FBBC05" d="M6.5 14.1a6 6 0 0 1 0-4.2V7.3H3.2a10 10 0 0 0 0 9.4l3.3-2.6Z" />
      <path fill="#EA4335" d="M12 5.9c1.5 0 2.8.5 3.8 1.5l2.9-2.8A9.7 9.7 0 0 0 12 2a10 10 0 0 0-8.8 5.3l3.3 2.6a5.8 5.8 0 0 1 5.5-4Z" />
    </svg>
  );
}

function ButtonSpinner() {
  return (
    <span
      aria-hidden="true"
      className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent"
    />
  );
}

function AdminLoadingScreen({ label }: { label: string }) {
  return (
    <main className="admin-shell admin-shell--loading" aria-busy="true" aria-live="polite">
      <section className="admin-loading-card">
        <img src="/joma-express.png" alt="JOMA Express" width="776" height="329" />
        <div className="admin-loading-card__pulse" aria-hidden="true"><span /><span /><span /></div>
        <strong>{label}</strong>
        <span>Esto puede tardar unos segundos.</span>
      </section>
    </main>
  );
}

function OrdersSkeleton() {
  return (
    <div className="admin-orders-skeleton" aria-label="Cargando pedidos">
      {Array.from({ length: 7 }, (_, index) => (
        <div className="admin-orders-skeleton__row" key={index}>
          <span /><span /><span /><span />
        </div>
      ))}
    </div>
  );
}

export function AdminPedidosPage() {
  const { user, loading, signInGoogle, signOut } = useAuth();
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null);
  const [checkingAdmin, setCheckingAdmin] = useState(true);
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [searches, setSearches] = useState<SearchEvent[]>([]);
  const [loadingData, setLoadingData] = useState(false);
  const [loadingOlderOrders, setLoadingOlderOrders] = useState(false);
  const [ordersCursor, setOrdersCursor] = useState<OrdersPage["cursor"]>(null);
  const [hasMoreOrders, setHasMoreOrders] = useState(false);
  const [savingOrderId, setSavingOrderId] = useState<string | null>(null);
  const [savingStatus, setSavingStatus] = useState<OrderStatus | null>(null);
  const [emailingOrderId, setEmailingOrderId] = useState<string | null>(null);
  const [editingDispatchedId, setEditingDispatchedId] = useState<string | null>(null);
  const [editingUpdatedAtIso, setEditingUpdatedAtIso] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [authError, setAuthError] = useState("");
  const [authAction, setAuthAction] = useState<"login" | null>(null);
  const [adminView, setAdminView] = useState<"orders" | "customers" | "users" | "notifications" | "configuration" | "coupons" | "carousel" | "advertising" | "reports">("orders");
  const [statusFilter, setStatusFilter] = useState<"all" | OrderStatus>("all");
  const [dateFilter, setDateFilter] = useState<"all" | "today" | "week">("all");
  const [searchText, setSearchText] = useState("");
  const deferredSearch = useDeferredValue(searchText);
  const [dispatchDrafts, setDispatchDrafts] = useState<Record<string, { remito: string; note: string }>>({});
  const [quantityDrafts, setQuantityDrafts] = useState<Record<string, Record<number, string>>>({});
  const [customerNoteDrafts, setCustomerNoteDrafts] = useState<Record<string, string>>({});
  const [dispatchError, setDispatchError] = useState("");
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [actionError, setActionError] = useState("");
  const [topMenuOpen, setTopMenuOpen] = useState(false);
  const topMenuRef = useRef<HTMLDivElement | null>(null);
  const paginationInitializedRef = useRef(false);
  const [todayKey] = useState(() => new Date().toISOString().slice(0, 10));
  const [weekStartMs] = useState(() => Date.now() - 7 * 24 * 60 * 60 * 1000);

  useEffect(() => {
    let cancelled = false;

    async function check() {
      if (!user) {
        if (!cancelled) {
          setAdminProfile(null);
          setCheckingAdmin(false);
        }
        return;
      }

      setCheckingAdmin(true);
      try {
        const profile = await getAdminProfile(user.uid);
        if (!cancelled) setAdminProfile(profile && profile.active ? profile : null);
      } catch {
        if (!cancelled) setAdminProfile(null);
      } finally {
        if (!cancelled) setCheckingAdmin(false);
      }
    }

    check();
    return () => {
      cancelled = true;
    };
  }, [user]);

  useEffect(() => {
    if (!adminProfile) return;

    let cancelled = false;
    paginationInitializedRef.current = false;
    setOrdersCursor(null);
    setHasMoreOrders(false);
    setLoadingData(true);
    const unsub = subscribeOrdersRealtime(
      (items, cursor, hasMore) => {
        if (cancelled) return;
        if (!paginationInitializedRef.current) {
          paginationInitializedRef.current = true;
          setOrdersCursor(cursor);
          setHasMoreOrders(hasMore);
        }
        startTransition(() => {
          setOrders((current) => {
            const liveIds = new Set(items.map((order) => order.id));
            const olderOrders = current.filter((order) => !liveIds.has(order.id));
            return items.concat(olderOrders).sort((a, b) => orderMoment(b).localeCompare(orderMoment(a)));
          });
        });
        setLoadingData(false);
      },
      () => {
        if (!cancelled) setLoadingData(false);
      },
    );

    fetchRecentSearchEvents()
      .then((recentSearches) => {
        if (!cancelled) setSearches(recentSearches);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      try {
        unsub?.();
      } catch {
        // La suscripción puede haberse cerrado antes durante el desmontaje.
      }
    };
  }, [adminProfile]);

  async function handleLoadOlderOrders() {
    if (!ordersCursor || loadingOlderOrders || !hasMoreOrders) return;
    setLoadingOlderOrders(true);
    setActionError("");
    try {
      const page = await fetchOrdersPage(ordersCursor);
      startTransition(() => {
        setOrders((current) => {
          const merged = new Map(current.map((order) => [order.id, order]));
          page.items.forEach((order) => merged.set(order.id, order));
          return Array.from(merged.values()).sort((a, b) => orderMoment(b).localeCompare(orderMoment(a)));
        });
      });
      setOrdersCursor(page.cursor);
      setHasMoreOrders(page.hasMore);
    } catch (error) {
      setActionError(String((error as Error)?.message || "No se pudieron cargar pedidos anteriores."));
    } finally {
      setLoadingOlderOrders(false);
    }
  }

  useEffect(() => {
    if (!topMenuOpen) return;
    const closeOutside = (event: MouseEvent) => {
      if (!topMenuRef.current?.contains(event.target as Node)) setTopMenuOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setTopMenuOpen(false);
    };
    document.addEventListener("mousedown", closeOutside);
    document.addEventListener("keydown", closeEscape);
    return () => {
      document.removeEventListener("mousedown", closeOutside);
      document.removeEventListener("keydown", closeEscape);
    };
  }, [topMenuOpen]);

  const filteredOrders = useMemo(() => {
    const tokens = deferredSearch
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/\s+/)
      .filter(Boolean);

    return orders.filter((order) => {
      if (statusFilter !== "all" && order.status !== statusFilter) return false;

      const created = orderMoment(order);
      if (dateFilter === "today" && created.slice(0, 10) !== todayKey) return false;
      if (dateFilter === "week") {
        const createdMs = new Date(created).getTime();
        if (Number.isNaN(createdMs) || createdMs < weekStartMs) return false;
      }

      if (!tokens.length) return true;
      const haystack = [
        order.id,
        order.cliente.nombre,
        order.cliente.telefono,
        order.cliente.direccion,
        order.cliente.preventistaReferido,
        ...order.items.flatMap((item) => [item.codigo, item.nombre]),
      ]
        .join(" ")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");

      return tokens.every((token) => haystack.includes(token));
    });
  }, [orders, deferredSearch, statusFilter, dateFilter, todayKey, weekStartMs]);

  const todayOrders = useMemo(
    () => orders.filter((order) => orderMoment(order).slice(0, 10) === todayKey),
    [orders, todayKey],
  );

  const selectedOrder = useMemo(
    () => filteredOrders.find((order) => order.id === selectedId) || null,
    [filteredOrders, selectedId],
  );

  const metrics = useMemo(() => buildMetrics(orders, searches), [orders, searches]);
  const filteredStats = useMemo(() => {
    const billable = filteredOrders.filter((order) => order.status !== "rejected");
    const total = billable.reduce((sum, order) => sum + order.totals.total, 0);
    return {
      orders: filteredOrders.length,
      total,
      average: billable.length ? total / billable.length : 0,
      units: billable.reduce((sum, order) => sum + order.metrics.totalUnits, 0),
      boxes: billable.reduce((sum, order) => sum + order.metrics.totalBoxes, 0),
      discounts: billable.reduce((sum, order) => sum + order.totals.discountTotal, 0),
    };
  }, [filteredOrders]);

  const draft = selectedOrder
    ? dispatchDrafts[selectedOrder.id] || {
        remito: selectedOrder.dispatch.remitoNumber || "",
        note: selectedOrder.dispatch.observaciones || "",
      }
    : null;
  const canEditQuantities = selectedOrder?.status === "new" || selectedOrder?.status === "preparing" || (selectedOrder?.status === "dispatched" && editingDispatchedId === selectedOrder.id);
  const lineDrafts = selectedOrder ? quantityDrafts[selectedOrder.id] : undefined;
  const quantitiesValid = selectedOrder?.items.every((item, index) => {
    const value = lineDrafts?.[index] ?? String(item.cantidadUnidades);
    return /^\d+$/.test(value) && Number(value) <= item.cantidadUnidades;
  });
  const hasProducts = selectedOrder?.items.some((item, index) =>
    Number(lineDrafts?.[index] ?? item.cantidadUnidades) > 0);
  const adjustedTotal = selectedOrder && lineDrafts && quantitiesValid
    ? selectedOrder.totals.total - selectedOrder.totals.subtotal +
      selectedOrder.items.reduce((sum, item, index) => {
        const units = Number(lineDrafts[index] ?? item.cantidadUnidades);
        return sum + adjustedLineSubtotal(item, units);
      }, 0)
    : null;

  async function handleAdminSignOut() {
    await signOut();
  }

  async function handleLogin() {
    if (authAction) return;
    setAuthError("");
    setAuthAction("login");
    try {
      await signInGoogle();
    } catch (error) {
      setAuthError(String((error as Error)?.message || error || "No se pudo iniciar sesión."));
    } finally {
      setAuthAction(null);
    }
  }

  async function handleStatusChange(order: OrderRecord, status: OrderStatus) {
    if (!user || savingOrderId) return;
    const actorName = adminProfile?.name || user.email || user.uid.replace(/^adminop_/, "");
    const draftValue = dispatchDrafts[order.id] || { remito: order.dispatch.remitoNumber || "", note: order.dispatch.observaciones || "" };
    const nowIso = new Date().toISOString();
    setSavingOrderId(order.id);
    setSavingStatus(status);
    setDispatchError("");
    try {
      if (status === "dispatched") {
        const quantities = order.items.map((item, index) =>
          Number(quantityDrafts[order.id]?.[index] ?? item.cantidadUnidades));
        const { historyEntry, ...confirmed } = await dispatchOrder({
          orderId: order.id,
          quantities,
          revision: order.status === "dispatched",
          expectedUpdatedAtIso: editingUpdatedAtIso,
          expectedItems: order.items.map((item) => ({ codigo: item.codigo, cantidadUnidades: item.cantidadUnidades })),
          remitoNumber: draftValue.remito,
          observaciones: draftValue.note,
          customerNote: customerNoteDrafts[order.id] ?? order.dispatch.customerNote ?? "",
          token: await user.getIdToken(),
        });
        const confirmedOrder: OrderRecord = {
          ...order,
          ...confirmed,
          ...(order.status === "dispatched" ? { dispatchEmail: { status: "pending", recipient: "", sentAtIso: "", error: "", reason: "" } } : {}),
          status,
          audit: {
            ...order.audit,
            updatedAtIso: historyEntry.atIso,
            lastActionBy: historyEntry.actor,
          },
          history: [...order.history, historyEntry],
        };
        setOrders((prev) => prev.map((entry) => entry.id === order.id ? confirmedOrder : entry));
        setEditingDispatchedId(null);
        setQuantityDrafts((prev) => { const next = { ...prev }; delete next[order.id]; return next; });
        try {
          await generateOrderRemitoPdf({
            order: confirmedOrder,
            actor: user,
            remitoNumber: confirmed.dispatch.remitoNumber || undefined,
          });
        } catch {
          setDispatchError("El pedido se confirmó. Usá Reimprimir remito para volver a generar el PDF.");
        }
        return;
      }

      const remitoNumber = draftValue.remito || order.dispatch.remitoNumber || "";
      await updateOrderWorkflow({
        orderId: order.id,
        status,
        actor: actorName,
        remitoNumber,
        observaciones: draftValue.note,
      });

      startTransition(() => {
        setOrders((prev) =>
          prev.map((entry) =>
            entry.id !== order.id
              ? entry
              : {
                  ...entry,
                  status,
                  dispatch: {
                    ...entry.dispatch,
                    remitoNumber: remitoNumber || null,
                    observaciones: draftValue.note,
                    remitidoAtIso: entry.dispatch.remitidoAtIso,
                  },
                  audit: {
                    ...entry.audit,
                    updatedAtIso: nowIso,
                    lastActionBy: actorName,
                  },
                  history: entry.history.concat({
                    status,
                    atIso: nowIso,
                    actor: actorName,
                    note:
                      [remitoNumber ? `Remito ${remitoNumber}` : "", draftValue.note]
                        .filter(Boolean)
                        .join(" · ") || `Estado cambiado a ${statusLabel(status)}.`,
                  }),
                },
          ),
        );
      });
    } catch (error) {
      setDispatchError(error instanceof Error ? error.message : "No se pudo actualizar el pedido.");
    } finally {
      setSavingOrderId(null);
      setSavingStatus(null);
    }
  }

  async function handleOpenRemito(order: OrderRecord) {
    await generateOrderRemitoPdf({
      order,
      actor: user,
      remitoNumber: order.dispatch.remitoNumber || undefined,
    });
  }

  async function handleSendDispatchEmail(order: OrderRecord) {
    if (!user || emailingOrderId) return;
    const actorName = adminProfile?.name || user.email || user.uid.replace(/^adminop_/, "");
    setDispatchError("");
    setEmailingOrderId(order.id);
    try {
      await requestOrderDispatchEmail({
        orderId: order.id,
        actor: actorName,
        customerNote: customerNoteDrafts[order.id] ?? order.dispatch.customerNote ?? "",
        revised: order.dispatch.revised,
      });
    } catch (error) {
      setDispatchError(String((error as Error)?.message || "No se pudo solicitar el envío del correo."));
    } finally {
      setEmailingOrderId(null);
    }
  }

  async function handleRejectOrder(order: OrderRecord) {
    if (!user || rejectReason.trim().length < 3) return;
    setSavingOrderId(order.id);
    setActionError("");
    try {
      const token = await user.getIdToken();
      await rejectOrderAndRestoreStock({
        orderId: order.id,
        reason: rejectReason,
        token,
      });
      setRejectingId(null);
      setRejectReason("");
    } catch (error) {
      setActionError(String((error as Error)?.message || "No se pudo rechazar el pedido."));
    } finally {
      setSavingOrderId(null);
    }
  }

  if (loading || checkingAdmin) {
    return <AdminLoadingScreen label="Verificando acceso seguro" />;
  }

  if (!user) {
    return (
      <main className="admin-shell">
        <section className="admin-card admin-login-card overflow-hidden">
          <div className="admin-card__head">
            <div>
              <h1 className="admin-title">Centro de control de pedidos</h1>
              <p className="admin-subtitle">
                Accedé con una cuenta de Google autorizada para administrar la tienda.
              </p>
            </div>
          </div>
          <div className="admin-card__body space-y-4">
            {authError ? <div className="admin-error">{authError}</div> : null}
            <div className="admin-login-actions">
              <button type="button" className="admin-google-button" onClick={() => void handleLogin()} disabled={Boolean(authAction)}>
                {authAction === "login" ? <><ButtonSpinner /> Abriendo Google...</> : <><GoogleIcon /> Acceder con Google</>}
              </button>
            </div>
            <p className="admin-login-note">El acceso se concede únicamente si el correo elegido está en la lista del panel.</p>
          </div>
        </section>
      </main>
    );
  }

  if (!adminProfile) {
    return (
      <main className="admin-shell">
        <section className="admin-card admin-login-card overflow-hidden">
          <div className="admin-card__head">
            <div>
              <h1 className="admin-title">Tu correo no está habilitado</h1>
              <p className="admin-subtitle">
                La cuenta {user.email || "seleccionada"} no figura en la lista de accesos autorizados.
              </p>
            </div>
          </div>
          <div className="admin-card__body flex justify-end">
            <button type="button" className="btn ghost" onClick={() => void handleAdminSignOut()}>
              Cerrar sesión
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <main className={`admin-shell ${loadingData || savingOrderId ? "is-busy" : ""}`} aria-busy={loadingData || Boolean(savingOrderId)}>
      <div className="admin-progress" aria-hidden="true"><span /></div>
      <div className="admin-operation-status" role="status" aria-live="polite">
        {savingOrderId ? `Procesando pedido: ${savingStatus ? statusLabel(savingStatus) : "actualizando"}` : loadingData ? "Sincronizando pedidos" : "Panel actualizado"}
      </div>
      <div className="admin-topbar">
        <div className="admin-topbar-menu" ref={topMenuRef}>
          <button
            type="button"
            className="admin-topbar__icon"
            aria-label="Abrir menú"
            aria-expanded={topMenuOpen}
            aria-controls="admin-main-menu"
            onClick={() => setTopMenuOpen((current) => !current)}
          >
            <MenuIcon />
          </button>
          {topMenuOpen ? (
            <nav id="admin-main-menu" className="admin-main-menu" aria-label="Menú del administrador">
              <button type="button" className={adminView === "orders" ? "is-active" : ""} onClick={() => { setAdminView("orders"); setTopMenuOpen(false); }}>Pedidos</button>
              <button type="button" className={adminView === "customers" ? "is-active" : ""} onClick={() => { setAdminView("customers"); setTopMenuOpen(false); }}>Clientes</button>
              <button type="button" className={adminView === "users" ? "is-active" : ""} onClick={() => { setAdminView("users"); setTopMenuOpen(false); }}>Accesos</button>
              <button type="button" className={adminView === "notifications" ? "is-active" : ""} onClick={() => { setAdminView("notifications"); setTopMenuOpen(false); }}>Notificaciones</button>
              <button type="button" className={adminView === "configuration" ? "is-active" : ""} onClick={() => { setAdminView("configuration"); setTopMenuOpen(false); }}>Configuración</button>
              <button type="button" className={adminView === "coupons" ? "is-active" : ""} onClick={() => { setAdminView("coupons"); setTopMenuOpen(false); }}>Cupones</button>
              <button type="button" className={adminView === "carousel" ? "is-active" : ""} onClick={() => { setAdminView("carousel"); setTopMenuOpen(false); }}>Editar carrusel</button>
              <button type="button" className={adminView === "advertising" ? "is-active" : ""} onClick={() => { setAdminView("advertising"); setTopMenuOpen(false); }}>Publicidad</button>
              <button type="button" className={adminView === "reports" ? "is-active" : ""} onClick={() => { setAdminView("reports"); setTopMenuOpen(false); }}>Reportes</button>
              <div className="admin-main-menu__separator" />
              <button
                type="button"
                className="admin-main-menu__logout"
                onClick={() => void handleAdminSignOut()}
              >
                <LogoutIcon />
                <span>Salir</span>
              </button>
            </nav>
          ) : null}
        </div>
        <button type="button" className="admin-topbar__center" onClick={() => setAdminView("orders")}>
          <img src="/joma-express-white.png" alt="JOMA Express" width="776" height="329" />
          <span>Admin</span>
        </button>
        <div className="admin-topbar__spacer" aria-hidden="true" />
      </div>

      <aside className="admin-sidebar" aria-label="Navegación del administrador">
        <button type="button" className="admin-sidebar__brand" onClick={() => setAdminView("orders")}>
          <img src="/joma-express-white.png" alt="JOMA Express" width="776" height="329" />
          <small>Centro de operaciones</small>
        </button>
        <nav className="admin-sidebar__nav">
          <button type="button" className={adminView === "customers" ? "is-active" : ""} onClick={() => setAdminView("customers")}><span aria-hidden="true">●</span><div><strong>Clientes</strong><small>Consumidores y comercios</small></div></button>
          <button type="button" className={adminView === "orders" ? "is-active" : ""} onClick={() => setAdminView("orders")}><span aria-hidden="true">▦</span><div><strong>Pedidos</strong><small>Gestión y estados</small></div></button>
          <button type="button" className={adminView === "users" ? "is-active" : ""} onClick={() => setAdminView("users")}><span aria-hidden="true">◎</span><div><strong>Accesos</strong><small>Correos autorizados</small></div></button>
          <button type="button" className={adminView === "notifications" ? "is-active" : ""} onClick={() => setAdminView("notifications")}><span aria-hidden="true">◉</span><div><strong>Notificaciones</strong><small>Campañas e historial</small></div></button>
          <button type="button" className={adminView === "configuration" ? "is-active" : ""} onClick={() => setAdminView("configuration")}><span aria-hidden="true">⚙</span><div><strong>Configuración</strong><small>Compra, entrega y destacados</small></div></button>
          <button type="button" className={adminView === "coupons" ? "is-active" : ""} onClick={() => setAdminView("coupons")}><span aria-hidden="true">◇</span><div><strong>Cupones</strong><small>Descuentos y destinatarios</small></div></button>
          <button type="button" className={adminView === "carousel" ? "is-active" : ""} onClick={() => setAdminView("carousel")}><span aria-hidden="true">▤</span><div><strong>Carrusel</strong><small>Imágenes destacadas</small></div></button>
          <button type="button" className={adminView === "advertising" ? "is-active" : ""} onClick={() => setAdminView("advertising")}><span aria-hidden="true">◆</span><div><strong>Publicidad</strong><small>Productos y carrusel</small></div></button>
          <button type="button" className={adminView === "reports" ? "is-active" : ""} onClick={() => setAdminView("reports")}><span aria-hidden="true">↗</span><div><strong>Reportes</strong><small>GA4 y publicidad</small></div></button>
        </nav>
        <div className="admin-sidebar__footer">
          <div><strong>{adminProfile.name}</strong><span>{user.email || "Administrador"}</span></div>
          <button type="button" onClick={() => void handleAdminSignOut()} aria-label="Cerrar sesión"><LogoutIcon /></button>
        </div>
      </aside>

      <div className="admin-content">
      {adminView === "customers" ? <AdminCustomersPanel /> : adminView === "users" ? <AdminUsersPanel /> : adminView === "notifications" && user ? <AdminNotificationsPanel user={user} /> : adminView === "configuration" && user ? <AdminStoreConfigPanel user={user} /> : adminView === "coupons" && user ? <AdminCouponsPanel user={user} /> : adminView === "carousel" && user ? <AdminCarouselPanel user={user} /> : adminView === "advertising" && user ? <AdminAdvertisingPanel user={user} /> : adminView === "reports" && user ? <AdminAnalyticsPanel user={user} /> : <>
      <section className="admin-card admin-overview overflow-hidden">
        <div className="admin-card__head">
          <div className="admin-headline">
            <h1 className="admin-title">Todos los pedidos</h1>
          </div>
          <div className={`admin-live-status ${loadingData ? "is-loading" : ""}`}><span aria-hidden="true" />{loadingData ? "Sincronizando" : "Datos en vivo"}</div>
        </div>
        <div className="admin-card__body">
          <div className="grid gap-3 md:grid-cols-3">
            <DashboardMetric
              label="Total de pedidos"
              value={String(orders.length)}
              hint="Todos los pedidos disponibles."
            />
            <DashboardMetric
              label="Nuevos"
              value={String(todayOrders.filter((order) => order.status === "new").length)}
              hint="Pendientes de tomar."
            />
            <DashboardMetric
              label="A preparar"
              value={String(todayOrders.filter((order) => order.status === "new" || order.status === "preparing").length)}
              hint="Pedidos que todavía requieren acción."
            />
          </div>
        </div>
      </section>

      <section className="admin-card admin-workspace overflow-hidden">
        <div className="admin-card__head">
          <div>
            <h2 className="admin-section-title">Bandeja de pedidos</h2>
          </div>
          <div className="admin-filters">
            <input
              className="admin-input md:min-w-64"
              value={searchText}
              onChange={(event) => setSearchText(event.target.value)}
              placeholder="Buscar cliente, código o producto"
            />
            <select
              className="admin-input"
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value as "all" | OrderStatus)}
            >
              <option value="all">Todos los estados</option>
              {STATUS_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
            <select
              className="admin-input"
              value={dateFilter}
              onChange={(event) => setDateFilter(event.target.value as "all" | "today" | "week")}
            >
              <option value="today">Hoy</option>
              <option value="week">Últimos 7 días</option>
              <option value="all">Todo el historial</option>
            </select>
          </div>
        </div>

        <div className="admin-card__body">
          <div className={`admin-orders-layout ${selectedOrder ? "has-open-detail" : ""}`}>
            <div className="admin-list-column">
            <div className="admin-table-wrap">
              {loadingData && !orders.length ? <OrdersSkeleton /> : <table className="admin-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Cliente</th>
                    <th>Estado</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredOrders.map((order) => (
                    <tr
                      key={order.id}
                      className={selectedOrder?.id === order.id ? "is-active" : ""}
                      onClick={() => {
                        setDispatchError("");
                        setSelectedId(order.id);
                      }}
                    >
                      <td className="admin-order-row__date" data-label="Fecha">{formatDateTime(orderMoment(order))}</td>
                      <td className="admin-order-row__client" data-label="Cliente">{order.cliente.nombre || "Sin nombre"}</td>
                      <td className="admin-order-row__status" data-label="Estado">
                        <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${statusPill(order.status)}`}>
                          {statusLabel(order.status)}
                        </span>
                      </td>
                      <td className="admin-order-row__total" data-label="Total">{formatMoney(order.totals.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>}
              {!loadingData && !filteredOrders.length ? (
                <div className="admin-empty-state">
                  <strong>No encontramos pedidos</strong>
                  <span>Probá cambiando el período, el estado o el texto de búsqueda.</span>
                  <button type="button" className="btn ghost" onClick={() => { setSearchText(""); setStatusFilter("all"); setDateFilter("today"); }}>Limpiar filtros</button>
                </div>
              ) : null}
            </div>

            <div className="admin-orders-pagination" aria-live="polite">
              <span>{orders.length} {orders.length === 1 ? "pedido cargado" : "pedidos cargados"}</span>
              {hasMoreOrders ? (
                <button
                  type="button"
                  className="btn ghost"
                  disabled={loadingOlderOrders}
                  onClick={() => void handleLoadOlderOrders()}
                >
                  {loadingOlderOrders ? <><ButtonSpinner /> Cargando…</> : "Cargar pedidos anteriores"}
                </button>
              ) : (
                <strong>Historial completo cargado</strong>
              )}
            </div>

            <section className="admin-list-stats" aria-label="Estadísticas de los pedidos filtrados">
              <div className="admin-list-stats__head">
                <div>
                  <h3>Resumen del listado</h3>
                  <p>Calculado con los filtros seleccionados.</p>
                </div>
              </div>
              <div className="admin-list-stats__grid">
                <div>
                  <span>Pedidos</span>
                  <strong>{filteredStats.orders}</strong>
                </div>
                <div>
                  <span>Facturación</span>
                  <strong>{formatMoney(filteredStats.total)}</strong>
                </div>
                <div>
                  <span>Ticket promedio</span>
                  <strong>{formatMoney(filteredStats.average)}</strong>
                </div>
                <div>
                  <span>Unidades</span>
                  <strong>{filteredStats.units}</strong>
                </div>
                <div>
                  <span>Cajas</span>
                  <strong>{filteredStats.boxes}</strong>
                </div>
                <div>
                  <span>Descuentos</span>
                  <strong>{formatMoney(filteredStats.discounts)}</strong>
                </div>
              </div>
            </section>
            </div>

            {selectedOrder ? (
            <>
              <button
                type="button"
                className="admin-detail-backdrop"
                aria-label="Cerrar detalle"
                onClick={() => setSelectedId(null)}
              />
            <div className="admin-detail-panel">
              <div className="admin-order-detail">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <div className="admin-detail-label">Detalle del pedido</div>
                    <h3 className="text-xl font-semibold text-[#1d2538]">
                      {selectedOrder ? selectedOrder.cliente.nombre || "Pedido sin nombre" : "Seleccioná un pedido"}
                    </h3>
                    <p className="mt-1 text-sm text-black/55">
                      {selectedOrder
                        ? `${selectedOrder.cliente.telefono || "Sin teléfono"} · ${selectedOrder.cliente.direccion || "Sin dirección"}`
                        : "El panel lateral muestra artículos, remito y acciones."}
                    </p>
                    <p className="mt-2 text-sm font-semibold text-[#394761]">
                      {selectedOrder.cliente.preventistaReferido
                        ? `Preventista: ${selectedOrder.cliente.preventistaReferido}`
                        : "Venta orgánica"}
                    </p>
                  </div>
                  {selectedOrder ? (
                    <div className="admin-detail-head-actions">
                      <span
                        className={`inline-flex rounded-full border px-3 py-1 text-xs font-semibold ${statusPill(selectedOrder.status)}`}
                      >
                        {statusLabel(selectedOrder.status)}
                      </span>
                      <button
                        type="button"
                        className="admin-detail-close"
                        aria-label="Cerrar detalle"
                        onClick={() => setSelectedId(null)}
                      >
                        ×
                      </button>
                    </div>
                  ) : null}
                </div>

                {selectedOrder ? (
                  <>
                    {selectedOrder.delivery?.date && selectedOrder.delivery.timeRange ? (
                      <div className="admin-delivery-summary">
                        <span>Entrega solicitada</span>
                        <strong>
                          {selectedOrder.delivery.dateLabel || selectedOrder.delivery.date}
                          {" · "}
                          {selectedOrder.delivery.timeRange}
                        </strong>
                      </div>
                    ) : null}
                    {canEditQuantities ? (
                      <p className="mt-4 text-sm text-black/65">
                        Reducí las unidades según el stock disponible. Ingresá 0 para quitar un renglón.
                      </p>
                    ) : null}
                    <div className="mt-4 space-y-3">
                      {selectedOrder.items.map((item, index) => (
                        <div
                          key={`${selectedOrder.id}-${index}`}
                          className="admin-detail-product"
                        >
                          <div className="admin-detail-product__name">
                            <strong>{item.nombre}</strong>
                            <span>{[item.codigo, item.presentacion].filter(Boolean).join(" · ")}</span>
                          </div>
                          <div className="admin-detail-product__facts">
                            <div>
                              <span>Unidades</span>
                              {canEditQuantities ? (
                                <input
                                  className="admin-input max-w-24 text-base"
                                  type="number"
                                  inputMode="numeric"
                                  min={0}
                                  max={item.cantidadUnidades}
                                  step={1}
                                  aria-label={`Unidades de ${item.nombre} (${item.presentacion || item.codigo}), renglón ${index + 1}`}
                                  value={lineDrafts?.[index] ?? item.cantidadUnidades}
                                  disabled={Boolean(savingOrderId)}
                                  onChange={(event) => {
                                    const value = event.target.value;
                                    setQuantityDrafts((prev) => ({
                                      ...prev,
                                      [selectedOrder.id]: { ...prev[selectedOrder.id], [index]: value },
                                    }));
                                  }}
                                />
                              ) : <strong>{item.cantidadUnidades}</strong>}
                            </div>
                            <div>
                              <span>Descuento</span>
                              <strong>{item.descuentoPct ? `${item.descuentoPct}%` : "0%"}</strong>
                            </div>
                            <div>
                              <span>Subtotal</span>
                              <strong>{formatMoney(canEditQuantities && quantitiesValid
                                ? adjustedLineSubtotal(item, Number(lineDrafts?.[index] ?? item.cantidadUnidades))
                                : item.subtotal)}</strong>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                    {canEditQuantities && adjustedTotal !== null && hasProducts ? (
                      <p className="mt-3 text-right text-sm" aria-live="polite">
                        Total ajustado <strong>{formatMoney(adjustedTotal)}</strong>
                      </p>
                    ) : null}

                    <div className="mt-5 grid gap-3 md:grid-cols-2">
                      <label className="space-y-2">
                        <span className="text-sm font-semibold text-black/65">Número de remito</span>
                        <input
                          className="admin-input"
                          value={draft?.remito || ""}
                          disabled={editingDispatchedId === selectedOrder.id}
                          onChange={(event) =>
                            setDispatchDrafts((prev) => ({
                              ...prev,
                              [selectedOrder.id]: {
                                remito: event.target.value,
                                note: prev[selectedOrder.id]?.note ?? selectedOrder.dispatch.observaciones ?? "",
                              },
                            }))
                          }
                          placeholder={`REM-${selectedOrder.id.slice(0, 6).toUpperCase()}`}
                        />
                      </label>
                      <label className="space-y-2">
                        <span className="text-sm font-semibold text-black/65">Observaciones</span>
                        <input
                          className="admin-input"
                          value={draft?.note || ""}
                          onChange={(event) =>
                            setDispatchDrafts((prev) => ({
                              ...prev,
                              [selectedOrder.id]: {
                                remito: prev[selectedOrder.id]?.remito ?? selectedOrder.dispatch.remitoNumber ?? "",
                                note: event.target.value,
                              },
                            }))
                          }
                          placeholder="Preparado por mostrador, retirar 14hs..."
                        />
                      </label>
                    </div>

                    {selectedOrder.status !== "rejected" ? (
                      <label className="mt-4 block space-y-2">
                        <span className="block text-sm font-semibold text-black/65">Nota para el cliente (opcional)</span>
                        <textarea
                          className="admin-input text-base"
                          rows={3}
                          maxLength={1000}
                          value={customerNoteDrafts[selectedOrder.id] ?? selectedOrder.dispatch.customerNote ?? ""}
                          placeholder="Ej. Disculpá, algunos artículos se agotaron. Ajustamos el total de tu pedido."
                          disabled={savingOrderId === selectedOrder.id || emailingOrderId === selectedOrder.id}
                          onChange={(event) => {
                            const value = event.target.value;
                            setCustomerNoteDrafts((prev) => ({ ...prev, [selectedOrder.id]: value }));
                          }}
                        />
                        <span className="block text-sm text-black/65">{editingDispatchedId === selectedOrder.id ? "Al confirmar los cambios se enviará esta nota y el pedido actualizado por correo." : "Se incluye en el aviso por correo."}</span>
                      </label>
                    ) : null}

                    {selectedOrder.rejection?.reason ? (
                      <div className="admin-rejection-note">
                        <strong>Pedido rechazado</strong>
                        <span>{selectedOrder.rejection.reason}</span>
                        <small>{selectedOrder.inventory?.status === "restored" ? "Stock restituido correctamente" : "Revisar restitución de stock"}</small>
                      </div>
                    ) : null}

                    {selectedOrder.dispatchEmail ? (
                      <div
                        className={`admin-rejection-note ${selectedOrder.dispatchEmail.status === "sent" ? "border-emerald-200 bg-emerald-50" : ""}`}
                        role="status"
                      >
                        <strong>
                          {selectedOrder.dispatchEmail.status === "pending"
                            ? "Enviando aviso al cliente"
                            : selectedOrder.dispatchEmail.status === "sent"
                            ? "Correo enviado"
                            : selectedOrder.dispatchEmail.status === "skipped"
                              ? "Correo de preparación omitido"
                              : "No se pudo enviar el correo de preparación"}
                        </strong>
                        <span>
                          {selectedOrder.dispatchEmail.status === "pending"
                            ? "El correo actualizado está pendiente de envío."
                            : selectedOrder.dispatchEmail.status === "sent"
                            ? `Enviado a ${selectedOrder.dispatchEmail.recipient}.`
                            : selectedOrder.dispatchEmail.reason || selectedOrder.dispatchEmail.error || "Revisá la configuración del servicio de correo."}
                        </span>
                      </div>
                    ) : null}

                    {dispatchError ? <div className="admin-error" role="alert">{dispatchError}</div> : null}
                    {canEditQuantities && !quantitiesValid ? (
                      <p className="admin-error">Ingresá cantidades enteras entre 0 y la cantidad pedida.</p>
                    ) : canEditQuantities && !hasProducts ? (
                      <p className="admin-error">Dejá al menos un producto o rechazá el pedido.</p>
                    ) : null}
                    <div className="admin-primary-actions">
                      {selectedOrder.status === "rejected" ? (
                        <div className="admin-actions-closed">Pedido rechazado</div>
                      ) : selectedOrder.status === "dispatched" && editingDispatchedId === selectedOrder.id ? (
                        <>
                          <button type="button" className="btn success" disabled={Boolean(savingOrderId) || !quantitiesValid || !hasProducts} onClick={() => void handleStatusChange(selectedOrder, "dispatched")}>{savingOrderId === selectedOrder.id ? "Confirmando..." : "Confirmar cambios e imprimir"}</button>
                          <button type="button" className="btn ghost" disabled={Boolean(savingOrderId)} onClick={() => { setEditingDispatchedId(null); setQuantityDrafts((prev) => { const next = { ...prev }; delete next[selectedOrder.id]; return next; }); }}>Cancelar edición</button>
                        </>
                      ) : selectedOrder.status === "dispatched" || selectedOrder.status === "delivered" ? (
                        <button
                          type="button"
                          className="btn primary"
                          onClick={() => void handleOpenRemito(selectedOrder)}
                          disabled={savingOrderId === selectedOrder.id}
                        >
                          Reimprimir remito
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn primary"
                          onClick={() => void handleStatusChange(selectedOrder, "dispatched")}
                          disabled={Boolean(savingOrderId) || !quantitiesValid || !hasProducts}
                        >
                          {savingOrderId === selectedOrder.id && savingStatus === "dispatched" ? (
                            <span className="inline-flex items-center gap-2">
                              <ButtonSpinner />
                              Generando...
                            </span>
                          ) : (
                            "Confirmar e imprimir"
                          )}
                        </button>
                      )}
                      {selectedOrder.status === "dispatched" && editingDispatchedId !== selectedOrder.id ? (
                        <button type="button" className="btn ghost" disabled={Boolean(savingOrderId)} onClick={() => { setEditingDispatchedId(selectedOrder.id); setEditingUpdatedAtIso(selectedOrder.audit.updatedAtIso || ""); }}>Editar pedido</button>
                      ) : null}
                      {selectedOrder.status !== "rejected" ? (
                        <button
                          type="button"
                          className="btn admin-danger"
                          onClick={() => {
                            setRejectingId(selectedOrder.id);
                            setRejectReason("");
                            setActionError("");
                          }}
                          disabled={savingOrderId === selectedOrder.id}
                        >
                          Rechazar
                        </button>
                      ) : null}
                      {selectedOrder.status === "dispatched" || selectedOrder.status === "delivered" ? (
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={() => void handleSendDispatchEmail(selectedOrder)}
                          disabled={emailingOrderId === selectedOrder.id || savingOrderId === selectedOrder.id || editingDispatchedId === selectedOrder.id}
                        >
                          {emailingOrderId === selectedOrder.id
                            ? "Solicitando envío..."
                            : selectedOrder.dispatchEmail?.status === "sent"
                              ? "Reenviar aviso por email"
                              : "Enviar aviso por email"}
                        </button>
                      ) : null}
                      {selectedOrder.status === "dispatched" ? (
                        <button
                          type="button"
                          className="btn success"
                          onClick={() => void handleStatusChange(selectedOrder, "delivered")}
                          disabled={savingOrderId === selectedOrder.id}
                        >
                          {savingOrderId === selectedOrder.id && savingStatus === "delivered" ? "Guardando..." : "Pagado"}
                        </button>
                      ) : null}
                    </div>

                    {rejectingId === selectedOrder.id ? (
                      <div className="admin-reject-box" role="region" aria-label="Rechazar pedido">
                        <div>
                          <strong>Rechazar y devolver stock</strong>
                          <p>Indicá el motivo. Las unidades reservadas volverán al catálogo una sola vez.</p>
                        </div>
                        <textarea
                          className="admin-input"
                          rows={3}
                          value={rejectReason}
                          onChange={(event) => setRejectReason(event.target.value)}
                          placeholder="Ej: el cliente canceló el pedido"
                          autoFocus
                        />
                        {actionError ? <div className="admin-error">{actionError}</div> : null}
                        <div className="admin-reject-actions">
                          <button type="button" className="btn ghost" onClick={() => setRejectingId(null)}>
                            Mantener pedido
                          </button>
                          <button
                            type="button"
                            className="btn admin-danger"
                            onClick={() => void handleRejectOrder(selectedOrder)}
                            disabled={rejectReason.trim().length < 3 || savingOrderId === selectedOrder.id}
                          >
                            {savingOrderId === selectedOrder.id ? "Devolviendo stock..." : "Confirmar rechazo"}
                          </button>
                        </div>
                      </div>
                    ) : null}

                    <div className="mt-5 rounded-[24px] border border-black/8 bg-[#f7f2eb] p-4">
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-sm font-semibold text-[#20283b]">Historial</div>
                        {selectedOrder.dispatch.remitoNumber ? (
                          <button
                            type="button"
                            className="text-xs font-semibold text-[#8b1e24] underline-offset-4 hover:underline"
                            onClick={() => void handleOpenRemito(selectedOrder)}
                          >
                            Abrir remito {selectedOrder.dispatch.remitoNumber}
                          </button>
                        ) : null}
                      </div>
                      <div className="mt-3 space-y-3">
                        {selectedOrder.history.slice().reverse().map((entry, index) => (
                          <div
                            key={`${entry.status}-${entry.atIso}-${index}`}
                            className="flex items-start justify-between gap-3 text-sm"
                          >
                            <div>
                              <div className="font-semibold text-[#20283b]">
                                {statusLabel(entry.status)}
                              </div>
                              <div className="text-black/55">{entry.note || "Sin nota operativa."}</div>
                              {entry.status === "dispatched" && selectedOrder.dispatch.remitoNumber ? (
                                <button
                                  type="button"
                                  className="mt-1 text-xs font-semibold text-[#8b1e24] underline-offset-4 hover:underline"
                                  onClick={() => void handleOpenRemito(selectedOrder)}
                                >
                                  Ver remito {selectedOrder.dispatch.remitoNumber}
                                </button>
                              ) : null}
                            </div>
                            <div className="text-right text-black/45">
                              <div>{entry.actor || "Sistema"}</div>
                              <div>{formatDateTime(entry.atIso)}</div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </>
                ) : null}
              </div>
            </div>
            </>
            ) : null}
          </div>
        </div>
      </section>

      <section className="admin-card overflow-hidden">
        <div className="admin-card__head">
          <div>
            <div className="admin-kicker">Resumen</div>
            <h2 className="admin-section-title">Promedios y rendimiento</h2>
          </div>
        </div>
        <div className="admin-card__body">
          <div className="grid gap-3 md:grid-cols-4">
            <DashboardMetric
              label="Ticket promedio"
              value={formatMoney(metrics.ticketPromedio)}
              hint="Promedio sobre todos los pedidos cargados."
            />
            <DashboardMetric
              label="Facturación"
              value={formatMoney(metrics.totalRevenue)}
              hint="Total acumulado del lote visible."
            />
            <DashboardMetric
              label="Despacho medio"
              value={metrics.averageDispatchMinutes ? `${Math.round(metrics.averageDispatchMinutes)} min` : "Sin datos"}
              hint="Tiempo promedio de nuevo a remitado."
            />
            <DashboardMetric
              label="Pedidos cargados"
              value={String(orders.length)}
              hint="Base usada para el resumen actual."
            />
          </div>

          <div className="mt-5 grid gap-4 md:grid-cols-2">
            <div className="rounded-[28px] border border-white/60 bg-white/78 p-5 shadow-[0_14px_30px_rgba(30,41,59,0.10)]">
              <div className="admin-kicker">Más vendidos</div>
              <div className="mt-3 space-y-3">
                {metrics.topProducts.map((product) => (
                  <div key={product.codigo} className="flex items-center justify-between gap-3 text-sm">
                    <div>
                      <div className="font-semibold text-[#20283b]">{product.nombre}</div>
                      <div className="text-black/48">
                        {product.codigo} · {product.unidades} unid. · {product.cajas} cajas
                      </div>
                    </div>
                    <div className="font-semibold text-[#20283b]">{formatMoney(product.total)}</div>
                  </div>
                ))}
                {!metrics.topProducts.length ? (
                  <div className="text-sm text-black/48">Todavía no hay ventas suficientes.</div>
                ) : null}
              </div>
            </div>

            <div className="rounded-[28px] border border-white/60 bg-white/78 p-5 shadow-[0_14px_30px_rgba(30,41,59,0.10)]">
              <div className="admin-kicker">Más buscados</div>
              <div className="mt-3 space-y-3">
                {metrics.topSearches.map((entry) => (
                  <div key={entry.query} className="flex items-center justify-between gap-3 text-sm">
                    <div className="font-semibold text-[#20283b]">{entry.query}</div>
                    <div className="text-black/55">{entry.count} busquedas</div>
                  </div>
                ))}
                {!metrics.topSearches.length ? (
                  <div className="text-sm text-black/48">Aun no hay busquedas registradas.</div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      </section>
      </>}
      </div>
    </main>
  );
}


