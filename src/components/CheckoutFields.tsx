import type { Dispatch, SetStateAction } from "react";
import type { PaymentMethod } from "@/lib/checkoutPayment";
import type { buildDeliveryDates } from "@/lib/deliverySchedule";
import type { LatLng } from "@/lib/userProfile";
import { CheckoutPayment, PickupDetails } from "./CheckoutPayment";

export type CheckoutForm = { nombre: string; telefono: string; provincia: string; localidad: string; direccion: string; nota: string };
export const EMPTY_FORM: CheckoutForm = { nombre: "", telefono: "", provincia: "", localidad: "", direccion: "", nota: "" };
const ARGENTINA_PROVINCES = [
  "Buenos Aires", "Catamarca", "Chaco", "Chubut", "Ciudad Autónoma de Buenos Aires", "Córdoba", "Corrientes",
  "Entre Ríos", "Formosa", "Jujuy", "La Pampa", "La Rioja", "Mendoza", "Misiones", "Neuquén", "Río Negro",
  "Salta", "San Juan", "San Luis", "Santa Cruz", "Santa Fe", "Santiago del Estero", "Tierra del Fuego", "Tucumán",
];


type CheckoutFieldsProps = {
  form: CheckoutForm;
  setForm: Dispatch<SetStateAction<CheckoutForm>>;
  paymentMethod: PaymentMethod | "";
  onPaymentChange: (method: PaymentMethod | "") => void;
  deliveryDates: ReturnType<typeof buildDeliveryDates>;
  deliveryDate: string;
  setDeliveryDate: (date: string) => void;
  deliveryTimeRanges: string[];
  deliveryTimeRange: string;
  setDeliveryTimeRange: (range: string) => void;
  deliveryLoading?: boolean;
  submitting?: boolean;
  deliveryLocation: LatLng | null;
  clearDeliveryLocation: () => void;
  openDeliveryMap: () => void;
  pickupTotal: string;
  pickupFirst?: boolean;
};

export function CheckoutFields({
  form, setForm, paymentMethod, onPaymentChange,
  deliveryDates, deliveryDate, setDeliveryDate, deliveryTimeRanges, deliveryTimeRange, setDeliveryTimeRange,
  deliveryLoading = false, submitting = false, deliveryLocation, clearDeliveryLocation, openDeliveryMap,
  pickupTotal, pickupFirst = false,
}: CheckoutFieldsProps) {
  const isPickup = paymentMethod === "pickup";
  return (
    <>
      {pickupFirst ? (
        <section className="checkout-payment" aria-labelledby="checkout-fulfillment-title">
          <h3 id="checkout-fulfillment-title">¿Cómo querés recibir tu pedido?</h3>
          <div className="checkout-payment-options">
            <button type="button" className={!isPickup ? "is-active" : ""} aria-pressed={!isPickup} onClick={() => { if (isPickup) onPaymentChange(""); }}>Envío a domicilio</button>
            <button type="button" className={isPickup ? "is-active" : ""} aria-pressed={isPickup} onClick={() => onPaymentChange("pickup")}>Retiro en el local</button>
          </div>
          {isPickup ? <PickupDetails/> : null}
        </section>
      ) : null}
      {!isPickup ? <>
      <div className="checkout-coverage-notice" role="note" aria-label="Zona de entrega">
        <strong>Envíos únicamente en Corrientes Capital</strong>
        <span>Por el momento no realizamos entregas en otras localidades ni provincias.</span>
      </div>
      <fieldset className="checkout-delivery" disabled={submitting || deliveryLoading}>
        <h3>¿Cuándo querés recibir tu compra?</h3>
        <p>Elegí desde mañana. Los domingos no realizamos entregas.</p>
        {deliveryLoading ? <div className="checkout-notice"><span className="tiny-spinner"/> Consultando horarios…</div> : <>
          <div className="checkout-delivery-days">
            {deliveryDates.map((date, index) => <button id={index === 0 ? "checkout-delivery-first-day" : undefined} type="button" className={deliveryDate === date.value ? "is-active" : ""} onClick={() => setDeliveryDate(date.value)} aria-pressed={deliveryDate === date.value} key={date.value}>{date.shortLabel}</button>)}
          </div>
          <label className="checkout-delivery-time"><span>Franja de entrega</span><select id="checkout-delivery-time" value={deliveryTimeRange} onChange={(event) => setDeliveryTimeRange(event.target.value)}>
            {deliveryTimeRanges.map((timeRange) => <option value={timeRange} key={timeRange}>{timeRange}</option>)}
          </select></label>
        </>}
      </fieldset>
      </> : null}
      {pickupFirst && isPickup ? null : <CheckoutPayment value={paymentMethod} disabled={submitting} onChange={onPaymentChange} deliveryOnly={pickupFirst}/>}
      {isPickup ? <p className="checkout-payment-note">Total para retirar {pickupTotal}</p> : null}
      <label><span>Nombre y apellido</span><input id="checkout-name" value={form.nombre} onChange={(event) => setForm((current) => ({ ...current, nombre: event.target.value }))} autoComplete="name" placeholder="Tu nombre"/></label>
      <label><span>Teléfono</span><input id="checkout-phone" value={form.telefono} onChange={(event) => setForm((current) => ({ ...current, telefono: event.target.value }))} autoComplete="tel" inputMode="tel" placeholder="WhatsApp o teléfono"/></label>
      {!isPickup ? <>
      <div className="checkout-coverage-fields">
        <label><span>Provincia</span><select id="checkout-province" value={form.provincia} onChange={(event) => setForm((current) => ({ ...current, provincia: event.target.value, localidad: event.target.value === "Corrientes" ? current.localidad : "" }))} disabled={submitting} required>
          <option value="">Seleccioná tu provincia</option>
          {ARGENTINA_PROVINCES.map((province) => <option value={province} disabled={province !== "Corrientes"} key={province}>{province}{province === "Corrientes" ? "" : " — Muy pronto"}</option>)}
        </select></label>
        <label><span>Localidad</span><select id="checkout-city" value={form.localidad} onChange={(event) => setForm((current) => ({ ...current, localidad: event.target.value }))} disabled={submitting || form.provincia !== "Corrientes"} required>
          <option value="">Seleccioná tu localidad</option>
          <option value="Corrientes Capital">Corrientes Capital</option>
          <option value="other" disabled>Otras localidades — Muy pronto</option>
        </select></label>
      </div>
      <label><span>Dirección de entrega</span><input id="checkout-address" value={form.direccion} onChange={(event) => { setForm((current) => ({ ...current, direccion: event.target.value })); clearDeliveryLocation(); }} autoComplete="street-address" placeholder="Calle y número"/></label>
      <button type="button" className={`checkout-location-button ${deliveryLocation ? "is-marked" : ""}`} onClick={openDeliveryMap} disabled={submitting}><span aria-hidden="true">📍</span><span>{deliveryLocation ? "Ubicación guardada" : "Marcar punto de entrega"}</span>{deliveryLocation ? <small>{deliveryLocation.lat.toFixed(5)}, {deliveryLocation.lng.toFixed(5)}</small> : null}</button>
      </> : null}
      <label><span>Nota <em>Opcional</em></span><textarea value={form.nota} onChange={(event) => setForm((current) => ({ ...current, nota: event.target.value }))} rows={3} placeholder="Aclaraciones para el pedido"/></label>
    </>
  );
}
